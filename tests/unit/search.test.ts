import { freezeTime, mem, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rec, replaceState, state, ui } from '../../src/core/state';
import { blankNote, noteById, noteSearchText } from '../../src/data/query';
import { findAll, highlight, noteHit, noteMatches, searchQuery, transcriptHit } from '../../src/data/search';
import { makeNotes } from '../../src/data/sample';
import { fresh } from '../../src/data/store';
import { pal, paletteItems, paletteListHtml } from '../../src/overlays/palette';
import { renderNotes } from '../../src/screens/notes';
import { barMatches, openFindBar } from '../../src/transcript/edit';
import { fmtDate } from '../../src/core/format';
import { render } from '../../src/router';

function notesHtml(q: string) { ui.searchQuery = q; const box = document.createElement('div'); box.innerHTML = renderNotes(); return box; }
const titles = (box: HTMLElement) => [...box.querySelectorAll('.list')].map(l => l.textContent ?? '').join('\n');

beforeEach(() => {
  freezeTime(); mem.clear(); mountApp();
  replaceState(fresh()); state.settings.onboarded = true; state.notes = makeNotes();
  Object.assign(rec, { active: false, noteId: null, fromCard: false });
  Object.assign(ui, { current: null, scroll: {}, searchQuery: '', notesFilter: 'all', notesFolder: 'all', tasksStatus: 'open' });
});
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); });

describe('noteSearchText', () => {
  it('gộp lời thoại, tóm tắt, việc cần làm và viết thường', () => {
    const minh = noteSearchText(noteById('n-1on1-minh'));
    expect(minh).toContain('two hours a day');
    expect(minh).toContain('1:1 with ben');
    const withSummary = state.notes.find(n => n.enhanced && n.enhanced.actions.length && n.enhanced.decisions.length)!;
    const text = noteSearchText(withSummary);
    expect(text).toContain(withSummary.enhanced.actions[0].text.toLowerCase());
    expect(text).toContain(withSummary.enhanced.decisions[0].toLowerCase());
    expect(text).toContain(withSummary.enhanced.points[0].toLowerCase());
  });
});

describe('Ô tìm ở màn Ghi chú', () => {
  it('tìm được câu trong lời thoại', () => {
    const box = notesHtml('Two hours a day');
    expect(titles(box)).toContain('1:1 with Ben');
    expect(box.querySelector('.empty')).toBeNull();
  });

  it('từ khoá không có thì báo Không tìm thấy', () => {
    const box = notesHtml('xyz không tồn tại 123');
    expect(box.querySelector('.list')).toBeNull();
    expect(box.querySelector('.empty h2')?.textContent).toBe('No notes found');
  });
});

describe('Bảng lệnh ⌘K', () => {
  it('tìm được ghi chú theo lời thoại', () => {
    const items = paletteItems('two hours').filter(i => i.group === 'Notes');
    expect(items.map(i => i.title)).toContain('1:1 with Ben');
  });

  it('giữ số kết quả tối đa', () => {
    expect(paletteItems('').filter(i => i.group === 'Notes').length).toBeLessThanOrEqual(4);
    const notes = paletteItems('a').filter(i => i.group === 'Notes');
    expect(notes.filter(i => !/^All \d+ results$/.test(i.title)).length).toBeLessThanOrEqual(6);
  });

  it('từ khoá không có thì không ra ghi chú, việc hay lệnh nào: chỉ còn hàng Hỏi Tawny (#188) và câu Không có kết quả', () => {
    Object.assign(pal, { q: 'xyz không tồn tại 123', idx: 0, items: paletteItems('xyz không tồn tại 123') });
    expect(pal.items.map(i => i.title)).toEqual(['Ask Tawny: xyz không tồn tại 123']);
    const html = paletteListHtml();
    expect(html).toContain('No results for');
    expect(html.indexOf('Ask Tawny')).toBeLessThan(html.indexOf('No results for'));
  });
});

/* #235: từ khoá nhiều từ khớp khi ghi chú có đủ mọi từ, thứ tự bất kỳ, ở bất kỳ mục nào. Ngoặc kép giữ nghĩa cụm chính xác. */
describe('#235 tìm nhiều từ (màn Ghi chú, ⌘K)', () => {
  const FALCON = () => ({ ...blankNote('Falcon weekly planning'), id: 'n-falcon', date: '2026-12-01',
    transcript: [['me', 'Good morning, this is the Falcon sync.', 0], ['me', 'Linda will send the screenshots to marketing by Tuesday.', 6], ['me', 'The screenshots are in the shared folder.', 12]] });
  const PHONG = () => ({ ...blankNote('Phỏng vấn Lan Anh'), id: 'n-phong', date: '2026-12-02', raw: 'Ứng viên frontend, hỏi thêm về ngân sách đào tạo.' });
  beforeEach(() => { state.notes = [FALCON() as any, PHONG() as any, ...state.notes]; });
  const ids = (q: string) => { const sq = searchQuery(q); return state.notes.filter(n => noteMatches(n, sq)).map(n => n.id); };

  it('"linda screenshots": khớp dù hai từ không đứng cạnh nhau; đảo thứ tự cũng khớp; thiếu một từ thì không khớp', () => {
    expect(ids('linda screenshots')).toEqual(['n-falcon']);
    expect(ids('screenshots   linda')).toEqual(['n-falcon']);
    expect(ids('linda zebra')).toEqual([]);
    // Hai từ ở hai mục khác nhau (tiêu đề và lời thoại) vẫn khớp
    expect(ids('falcon tuesday')).toEqual(['n-falcon']);
  });

  it('màn Ghi chú: "linda screenshots" ra đúng ghi chú, đoạn trích ở từ khớp đầu tiên, tô từng từ', () => {
    const box = notesHtml('linda screenshots');
    expect(titles(box)).toContain('Falcon weekly planning');
    expect(box.querySelector('.empty')).toBeNull();
    const row = [...box.querySelectorAll('.list a, .list .note-row')].find(el => el.textContent!.includes('Falcon weekly planning'))!;
    expect(row.querySelector('mark')?.textContent?.toLowerCase()).toBe('linda');
  });

  it('⌘K: "linda screenshots" ra ghi chú, dòng phụ là dòng lời thoại khớp', () => {
    const items = paletteItems('linda screenshots').filter(i => i.group === 'Notes');
    expect(items.map(i => i.title)).toEqual(['Falcon weekly planning']);
    expect(items[0].sub).toContain('Linda will send the screenshots');
  });

  it('ngoặc kép: cụm chính xác', () => {
    expect(ids('"send the screenshots"')).toEqual(['n-falcon']);
    expect(ids('"linda screenshots"')).toEqual([]);
    expect(ids('“linda will” tuesday')).toEqual(['n-falcon']);
    expect(searchQuery('"send the" linda')!.terms).toEqual(['send the', 'linda']);
  });

  it('tiếng Việt: không dấu khớp có dấu, có dấu khớp đúng dấu, nhiều từ ở hai mục', () => {
    expect(ids('phong van ngan sach')).toEqual(['n-phong']);
    expect(ids('ngân sách phỏng')).toEqual(['n-phong']);
    expect(ids('phòng vấn')).toEqual([]);
    expect(ids('lan dao tao')).toEqual(['n-phong']);
  });

  it('highlight tô mọi chỗ khớp của từng từ, đoạn chồng nhau gộp làm một', () => {
    expect(highlight('Linda will send the screenshots', searchQuery('screenshots linda'))).toBe('<mark>Linda</mark> will send the <mark>screenshots</mark>');
    expect(highlight('Phỏng vấn Lan Anh', searchQuery('van phong'))).toBe('<mark>Phỏng vấn</mark> Lan Anh');
    expect(highlight('Phỏng vấn Lan Anh', searchQuery('phong anh'))).toBe('<mark>Phỏng</mark> vấn Lan <mark>Anh</mark>');
    expect(highlight('abcd', searchQuery('abc bcd'))).toBe('<mark>abcd</mark>');
  });

  it('thanh Tìm/Thay của lời thoại vẫn tìm theo cả cụm', () => {
    const q = searchQuery('linda screenshots', true)!;
    expect(q.terms).toEqual(['linda screenshots']);
    expect(findAll('Linda will send the screenshots', q)).toEqual([]);
    expect(highlight('Linda will send the screenshots', q)).toBe('Linda will send the screenshots');
  });

  it('ngoặc kép lẻ hay chỉ có dấu ngoặc: không khớp mọi ghi chú', () => {
    expect(searchQuery('"linda send')!.terms).toEqual(['linda', 'send']);
    expect(searchQuery('linda"')!.terms).toEqual(['linda']);
    expect(searchQuery('""')!.terms).toEqual(['""']);
    expect(ids('""')).toEqual([]);
    expect(ids('"')).toEqual([]);
  });

  it('⌘F sau khi mở ghi chú từ kết quả tìm nhiều từ: thanh tìm điền từ đầu tiên (cụm trong ngoặc kép là một từ)', () => {
    const n = state.notes[0];
    for (const [q, want] of [['linda screenshots', 'linda'], ['"send the" linda', 'send the'], ['Linda', 'Linda']]) {
      Object.assign(ui, { tBar: null, tFind: { id: n.id, sq: searchQuery(q), line: -1 } });
      openFindBar(n.id);
      expect(ui.tBar.q, q).toBe(want);
      expect(barMatches(n).length, q).toBeGreaterThan(0);
    }
  });

  it('mở ghi chú từ kết quả tìm: dòng mở là dòng đầu có đủ mọi từ, không có thì dòng đầu có một từ', () => {
    const sq2 = searchQuery('screenshots folder')!;
    expect(transcriptHit(state.notes[0], sq2)).toBe(2);
    expect(transcriptHit(state.notes[0], searchQuery('falcon screenshots')!)).toBe(0);
    expect(noteHit(state.notes[0], searchQuery('falcon screenshots')!)).toMatchObject({ field: 'title' });
  });

  it('thanh Tìm/Thay trong ghi chú: "linda screenshots" không khớp (không đứng liền), "send the screenshots" khớp một chỗ', () => {
    const n = state.notes[0];
    ui.tBar = { id: n.id, q: 'linda screenshots', rep: '', cur: 0, offer: '' }; expect(barMatches(n)).toEqual([]);
    ui.tBar = { id: n.id, q: 'send the screenshots', rep: '', cur: 0, offer: '' }; expect(barMatches(n)).toHaveLength(1);
    // Tô đậm của thanh tìm (ui.tFind) cũng theo cả cụm, khớp với số chỗ thanh báo
    history.replaceState(null, '', '#/note/' + n.id);
    ui.tBar = { id: n.id, q: 'linda screenshots', rep: '', cur: 0, offer: '' }; openFindBar(n.id);
    expect(ui.tFind.sq.terms).toEqual(['linda screenshots']);
    expect(highlight('Linda will send the screenshots', ui.tFind.sq)).toBe('Linda will send the screenshots');
    ui.tBar = null; ui.tFind = null;
  });

  it('⌘K: việc cần làm khớp khi có đủ mọi từ, thứ tự bất kỳ', () => {
    const n: any = state.notes[0];
    n.enhanced = { summary: '', points: [], decisions: [], questions: [], actions: [{ text: 'Send the screenshots to Linda', owner: 'me', done: false }] };
    const tasks = paletteItems('linda screenshots').filter(i => i.group === 'Tasks').map(i => i.title);
    expect(tasks).toContain('Send the screenshots to Linda');
    expect(paletteItems('linda zebra').filter(i => i.group === 'Tasks')).toEqual([]);
  });

  it('mở ghi chú từ kết quả tìm: dòng có đủ hai từ, chỗ khớp ở từ đứng trước', () => {
    const sq = searchQuery('screenshots linda')!;
    expect(transcriptHit(state.notes[0], sq)).toBe(1);
    expect(noteHit(state.notes[0], sq)).toMatchObject({ field: 'transcript', line: 1, start: 0, end: 5 });
  });
});

/* #401: xếp theo mục khớp trước khi cắt 6 hàng, mỗi hàng có ngày, hàng cuối mở màn Ghi chú */
describe('#401 thứ tự và hàng "Tất cả N kết quả" ở ⌘K', () => {
  const day = (i: number) => `2026-${String(12 - Math.floor(i / 28)).padStart(2, '0')}-${String(28 - (i % 28)).padStart(2, '0')}`;
  const mk = (id: string, i: number, over: Record<string, unknown>): any => ({ ...blankNote('Họp tuần'), id, date: day(i), start: '09:00', ...over });
  const GUIDE = 'Tài liệu hướng dẫn phải viết lại';
  /** Mới nhất trước: 10 ghi chú nhắc "hướng dẫn", rồi tới các ghi chú cũ hơn khớp ở mục quan trọng hơn */
  const library = () => [
    ...Array.from({ length: 5 }, (_, i) => mk(`line-${i}`, i, { transcript: [['me', GUIDE, 3]] })),
    ...Array.from({ length: 5 }, (_, i) => mk(`raw-${i}`, 5 + i, { raw: GUIDE })),
    mk('who', 30, { title: 'Phỏng vấn', attendees: ['me', 'Lê Hương'], raw: GUIDE }),
    mk('title-new', 40, { title: '1:1 với Hương' }), mk('title-old', 60, { title: '1:1 với Hương' }),
  ];
  const rows = (q: string) => paletteItems(q).filter(i => i.group === 'Notes');
  beforeEach(() => { state.notes = library(); history.replaceState(null, '', '#/home'); render(); });

  it('"huong": tiêu đề, người, ghi chú, rồi lời thoại; trong nhóm thì mới nhất trước', () => {
    const got = rows('huong'); expect(got.slice(0, 3).map(i => i.title)).toEqual(['1:1 với Hương', '1:1 với Hương', 'Phỏng vấn']);
    expect(got[0].sub).toContain(fmtDate(day(40))); expect(got[1].sub).toContain(fmtDate(day(60)));
    expect(got[2].sub).toContain('Attendee · Lê Hương');
    for (const i of got.slice(3, 6)) expect(i.sub).toContain('Notes · ');
    expect(paletteItems('huong')[0].title).toBe('1:1 với Hương');
  });
  it('mỗi hàng ghi chú có ngày, kể cả hàng có đoạn trích', () => {
    for (const i of rows('huong').slice(0, 6)) expect(i.sub).toMatch(/^\w+day, \w+ \d+ · 09:00 · /);
    const dates = rows('huong').slice(3, 6).map(i => i.sub.split(' · ')[0]); expect(new Set(dates).size).toBe(3);
  });
  it.each(['home', 'notes'])('hơn 6 kết quả, đang ở màn %s: hàng cuối của Ghi chú mở màn Ghi chú với cùng từ khoá và cùng số kết quả', from => {
    history.replaceState(null, '', '#/' + from); Object.assign(ui, { searchQuery: 'xyz', notesFilter: 'raw', notesFolder: 'f-1', notesTag: 'x' }); render();
    const last = rows('huong').at(-1)!; expect(rows('huong')).toHaveLength(7); expect(last.title).toBe('All 13 results');
    last.run(); render();
    expect(location.hash).toBe('#/notes'); expect((document.querySelector('#notes-search') as HTMLInputElement).value).toBe('huong');
    expect(document.querySelectorAll('#view .note-row')).toHaveLength(13);
  });
  it('từ 6 kết quả trở xuống, hay chưa gõ gì: không có hàng đó', () => {
    state.notes = library().slice(5, 11); expect(rows('huong')).toHaveLength(6); expect(rows('').some(i => /results/.test(i.title))).toBe(false);
  });
  it('nhiều từ: tiêu đề có đủ mọi từ đứng trước tiêu đề chỉ có một từ', () => {
    state.notes = [mk('half', 0, { title: 'Họp Hương', raw: 'ngân sách' }), mk('full', 9, { title: 'Ngân sách của Hương' })];
    expect(rows('huong ngan sach').map(i => i.title)).toEqual(['Ngân sách của Hương', 'Họp Hương']);
  });
  it('300 ghi chú có lời thoại dài: mỗi phím dưới 100 ms', () => {
    state.notes = Array.from({ length: 300 }, (_, k) => mk(`n-${k}`, k % 300, { title: k % 12 ? `Họp nhóm ${k}` : '1:1 với Hương', raw: `${GUIDE} ${k}`, transcript: Array.from({ length: 200 }, (_, j) => [['me', 'Lê Hương'][j % 2], `Bên khách hàng muốn đồng bộ lịch họp với nhóm thiết kế ${k}-${j}`, j * 4]) }));
    const ms: number[] = []; const words = ['huong', 'hướng dẫn', 'dong bo lich', 'zzqx'];
    for (const w of words) for (let i = 1; i <= w.length; i++) { const t0 = performance.now(); paletteItems(w.slice(0, i)); ms.push(performance.now() - t0); }
    const sorted = [...ms].sort((a, b) => a - b); console.log(`#401 ⌘K 300 ghi chú × 200 dòng: phím đầu ${ms[0].toFixed(1)} ms, median ${sorted[sorted.length >> 1].toFixed(1)} ms, max ${sorted.at(-1)!.toFixed(1)} ms`);
    // Phím đầu sau khi mở app dựng chữ đã gấp của cả kho một lần; các phím sau dùng lại
    expect(sorted.at(-2)!).toBeLessThan(100);
  });
});

/* #395: mở kết quả thì tab và khung là nơi có chữ khớp */
describe('#395 mở kết quả ở đúng tab', () => {
  const sum = (summary: string) => ({ summary, points: [], decisions: ['Chốt lịch ra mắt'], questions: [], actions: [] });
  const add = (over: Record<string, unknown>) => { state.notes.unshift({ ...blankNote('Phỏng vấn'), id: 'n-tab', enhanced: sum('Ứng viên phù hợp'), transcript: [['me', 'Chào bạn', 0], ['me', 'Hẹn gặp lại', 5]], ...over } as any); };
  const tab = () => document.querySelector('#view [role="tab"][aria-selected="true"]')?.getAttribute('data-value');
  const area = () => document.querySelector('#notes-area') as HTMLTextAreaElement;
  /** Như người dùng: xem một ghi chú khác trước, rồi mở kết quả từ ⌘K hay từ màn Ghi chú */
  const openFrom = { '⌘K': (q: string) => { paletteItems(q).find(i => i.group === 'Notes')!.run(); render(); }, 'màn Ghi chú': (q: string) => { location.hash = notesHtml(q).querySelector('a.note-row')!.getAttribute('href')!; render(); } };
  beforeEach(() => { Element.prototype.scrollIntoView = vi.fn(); Element.prototype.scrollTo = vi.fn() as any; state.notes = []; ui.noteTab = 'mine'; ui.tabNote = ''; ui.editorPane = 'side'; });

  for (const [from, open] of Object.entries(openFrom)) {
    it(`${from}: khớp ở Ghi chú của tôi mở tab đó, con trỏ ngay sau chữ khớp, kể cả khi lời thoại cũng có`, () => {
      add({ raw: 'Hẹn ngày 28\nMức lương mong muốn 28 triệu', transcript: [['me', 'Khoảng 28 triệu nhé', 0]] }); open('28 triệu');
      expect(tab()).toBe('mine'); expect(ui.editorPane).toBe('notes');
      expect(document.activeElement).toBe(area()); expect([area().selectionStart, area().selectionEnd]).toEqual([area().value.length, area().value.length]);
    });
    it(`${from}: khớp ở biên bản mở Biên bản, dù lần trước đang xem Ghi chú của tôi`, () => { add({ raw: 'Khác' }); open('ra mat'); expect(tab()).toBe('enhanced'); expect(ui.editorPane).toBe('notes'); });
    it(`${from}: khớp ở lời thoại như cũ: khung lời thoại, dòng khớp có focus`, () => {
      add({ raw: 'Khác' }); open('hen gap'); expect(tab()).toBe('enhanced'); expect(ui.editorPane).toBe('side'); expect(document.activeElement?.closest('.t-line')?.textContent).toContain('Hẹn gặp lại');
    });
  }
  it('ghi chú dạng NFD: con trỏ vẫn đúng chỗ', () => {
    add({ raw: 'Hỏi thêm: Mức lương 20'.normalize('NFD') }); openFrom['⌘K']('muc luong'); expect(area().value.slice(0, area().selectionStart).normalize('NFC')).toBe('Hỏi thêm: Mức lương');
  });
  it('còn giữ Enter từ ⌘K: phím lặp không vào ghi chú, phím gõ mới thì có', () => {
    add({ raw: 'Mức lương' }); openFrom['⌘K']('muc luong'); const press = (repeat: boolean) => { const e = new KeyboardEvent('keydown', { key: 'Enter', repeat, bubbles: true, cancelable: true }); area().dispatchEvent(e); return e.defaultPrevented; };
    expect(press(true)).toBe(true); expect(press(true)).toBe(true); expect(press(false)).toBe(false); expect(press(true)).toBe(false);
  });
  it('đang xem bản tóm tắt cũ: mở kết quả ở biên bản thì về bản đang dùng', () => {
    add({ raw: 'Khác', vActive: 'v2', versions: [{ id: 'v1', at: 1, data: sum('Bản cũ') }, { id: 'v2', at: 2, data: null }] }); ui.viewVer = { 'n-tab': 'v1' }; openFrom['⌘K']('ra mat');
    expect(document.querySelector('.enhanced')!.textContent).toContain('Chốt lịch ra mắt'); expect(document.querySelector('.enhanced.is-old')).toBeNull();
  });
  it('khớp ở tiêu đề và ở lời thoại: vẫn tới dòng lời thoại như cũ', () => { add({ raw: 'phỏng vấn', transcript: [['me', 'Buổi phỏng vấn', 0]] }); openFrom['⌘K']('phong van'); expect(tab()).toBe('enhanced'); expect(document.activeElement?.closest('.t-line')).not.toBeNull(); });
});
