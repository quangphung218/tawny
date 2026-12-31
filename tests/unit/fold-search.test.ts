import { freezeTime, mem, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { foldVi, hasDiacritics, sameText, spellings } from '../../src/core/fold';
import { rec, replaceState, state, ui } from '../../src/core/state';
import { makeNotes } from '../../src/data/sample';
import { findAll, highlight, noteHit, noteMatches, rangesIn, searchQuery, snippetParts, transcriptHit } from '../../src/data/search';
import { rankNotes } from '../../src/ai/ask';
import { matchTags } from '../../src/data/tags';
import { type ShareOptions, sharePage } from '../../src/export/share-page';
import { replaceIn, transcriptMatches } from '../../src/transcript/edit';
import { fresh } from '../../src/data/store';
import { setLocale } from '../../src/i18n';
import { paletteItems } from '../../src/overlays/palette';
import { renderNotes } from '../../src/screens/notes';
import { noteRow } from '../../src/shell/widgets';

/* #74: tìm không dấu, chỗ khớp và đoạn trích. */
describe('foldVi', () => {
  it('bỏ dấu, viết thường, đ/Đ thành d', () => {
    expect(foldVi('Phỏng vấn Frontend')).toBe('phong van frontend');
    expect(foldVi('Đồng bộ lịch')).toBe('dong bo lich');
    expect(foldVi('đĐ')).toBe('dd');
    expect(foldVi('Ừ, được rồi')).toBe('u, duoc roi');
  });
  it('chuỗi NFD (dấu tách rời) ra cùng kết quả với NFC', () => {
    const nfd = 'Phỏng vấn'.normalize('NFD');
    expect(nfd).not.toBe('Phỏng vấn');
    expect(foldVi(nfd)).toBe('phong van');
  });
  it('hasDiacritics: có dấu hay đ thì true, chữ trơn thì false', () => {
    expect(hasDiacritics('phong van')).toBe(false);
    expect(hasDiacritics('phỏng')).toBe(true);
    expect(hasDiacritics('Đ')).toBe(true);
    expect(hasDiacritics('phỏng')).toBe(true);
  });
});

describe('searchQuery, findAll, highlight', () => {
  it('không dấu thì khớp chữ có dấu; có dấu thì khớp đúng dấu', () => {
    expect(findAll('Phỏng vấn Lan Anh', searchQuery('phong van')!)).toEqual([[0, 9]]);
    expect(findAll('Phỏng vấn Lan Anh', searchQuery('phỏng vấn')!)).toEqual([[0, 9]]);
    // "phòng" (dấu huyền) không phải "phỏng" (dấu hỏi)
    expect(findAll('Phỏng vấn', searchQuery('phòng')!)).toEqual([]);
  });
  it('vị trí trả về theo chữ gốc kể cả khi chữ gốc ở dạng NFD', () => {
    const text = 'Lỗi đồng bộ lịch'.normalize('NFD');
    const [[s, e]] = findAll(text, searchQuery('dong bo')!);
    expect(text.normalize('NFC').slice(s, e)).toBe('đồng bộ');
  });
  it('highlight escape HTML và bọc mọi chỗ khớp', () => {
    expect(highlight('<b>Đồng</b> và đồng', searchQuery('dong'))).toBe('&lt;b&gt;<mark>Đồng</mark>&lt;/b&gt; và <mark>đồng</mark>');
    expect(highlight('a < b', null)).toBe('a &lt; b');
  });
  it('đoạn trích cắt ở ranh giới từ, có dấu …', () => {
    const text = 'Một hai ba bốn năm sáu bảy tám chín mười, lỗi đồng bộ lịch Google đã fix, đang chạy thử trên máy của Hà và còn nhiều chữ nữa ở cuối câu này';
    const q = searchQuery('dong bo lich')!; const [[start, end]] = findAll(text, q);
    const p = snippetParts({ field: 'transcript', text, start, end }, 20, 30);
    expect(p.match).toBe('đồng bộ lịch');
    expect(p.pre.startsWith('…')).toBe(true);
    expect(p.post.endsWith('…')).toBe(true);
    expect(p.pre.slice(1).startsWith(' ')).toBe(false);
  });
});

describe('tìm ghi chú (dữ liệu mẫu tiếng Việt)', () => {
  beforeEach(() => {
    freezeTime(); mem.clear(); mountApp(); setLocale('vi');
    replaceState(fresh()); state.settings.onboarded = true; state.notes = makeNotes('vi');
    Object.assign(rec, { active: false, noteId: null, fromCard: false });
    Object.assign(ui, { current: null, scroll: {}, searchQuery: '', notesFilter: 'all', notesFolder: 'all', notesTag: '', notesPage: null });
  });
  afterEach(() => { setLocale('en'); vi.clearAllTimers(); vi.useRealTimers(); });

  const notesHtml = (q: string) => { ui.searchQuery = q; const box = document.createElement('div'); box.innerHTML = renderNotes(); return box; };

  it('"phong van" tìm được "Phỏng vấn Frontend – Lan Anh" ở màn Ghi chú và ⌘K; "phỏng vấn" vẫn khớp', () => {
    for (const q of ['phong van', 'phỏng vấn', 'PHONG VAN']) {
      expect(notesHtml(q).querySelector('.list')?.textContent, q).toContain('Phỏng vấn Frontend – Lan Anh');
      expect(paletteItems(q).filter(i => i.group === 'Ghi chú').map(i => i.title), q).toContain('Phỏng vấn Frontend – Lan Anh');
    }
  });

  it('ghi chú lưu ở dạng NFD vẫn tìm được, có dấu hay không dấu', () => {
    const n = state.notes.find(x => x.id === 'n-interview-lananh')!; n.title = n.title.normalize('NFD');
    expect(noteMatches(n, searchQuery('phỏng vấn'))).toBe(true);
    expect(noteMatches(n, searchQuery('phong van'))).toBe(true);
  });

  it('sửa ghi chú thì chuỗi tìm đã gấp được làm lại', () => {
    const n = state.notes[0]; const q = searchQuery('chu de rat la xyz')!;
    expect(noteMatches(n, q)).toBe(false);
    n.raw = (n.raw || '') + ' Chủ đề rất lạ XYZ';
    expect(noteMatches(n, q)).toBe(true);
  });

  it('khớp chỉ trong lời thoại: dòng kết quả có nhãn Lời thoại, mốc giờ, chữ khớp tô đậm và link ?q=', () => {
    const n = state.notes.find(x => x.transcript.length > 3)!;
    n.transcript.splice(2, 0, ['me', 'Nhắc lại chuyện quả dưa hấu màu tím nhé', 54]);
    const q = searchQuery('qua dua hau')!;
    expect(transcriptHit(n, q)).toBe(2);
    expect(noteHit(n, q)).toMatchObject({ field: 'transcript', line: 2, t: 54 });
    const row = [...notesHtml('qua dua hau').querySelectorAll('a.note-row')];
    expect(row.length).toBe(1);
    expect(row[0].getAttribute('href')).toBe(`#/note/${n.id}?q=qua%20dua%20hau`);
    const hit = row[0].querySelector('.search-hit')!;
    expect(hit.querySelector('.search-field')?.textContent).toBe('Lời thoại');
    expect(hit.querySelector('.search-time')?.textContent).toBe('00:54');
    expect(hit.querySelector('mark')?.textContent).toBe('quả dưa hấu');
    const pal = paletteItems('qua dua hau').filter(i => i.group === 'Ghi chú');
    expect(pal.map(i => i.title)).toEqual([n.title]);
    expect(pal[0].sub).toContain('Lời thoại 00:54 · ');
    expect(pal[0].sub).toContain('quả dưa hấu');
  });

  it('khớp tiêu đề: tô đậm trong tiêu đề, không có dòng đoạn trích', () => {
    const row = notesHtml('phong van').querySelector('a.note-row')!;
    expect(row.querySelector('strong mark')?.textContent).toBe('Phỏng vấn');
    expect(row.querySelector('.search-hit')).toBeNull();
  });

  it('⌘K: lệnh và việc cần làm cũng tìm không dấu', () => {
    expect(paletteItems('cai dat').map(i => i.title)).toContain('Mở Cài đặt');
  });

  it('Trang chủ (noteRow qua Array.map) không bị coi số thứ tự là từ khoá', () => {
    ui.current = '#/home';
    const row = document.createElement('div');
    row.innerHTML = [state.notes[0]].map(noteRow).join('');
    expect(row.querySelector('a')!.getAttribute('href')).toBe(`#/note/${state.notes[0].id}`);
  });
});

/* #396: hai cách gõ của cùng một chữ. Bảng này chạy qua mọi chỗ tìm; thêm một chỗ tìm thì thêm một dòng ở PLACES. */
describe('#396 vị trí dấu thanh và dấu nháy', () => {
  /** [chữ trong ghi chú, chữ người dùng gõ] */
  const SAME = [['Đỗ Thuỳ Trang', 'Đỗ Thùy Trang'], ['Uỷ quyền', 'Ủy quyền'], ['hoà giải', 'hòa giải'], ['khoẻ', 'khỏe'], ['ĐỖ THUỲ', 'đỗ thùy'], ["Sean O'Brien", 'Sean O’Brien'], ["Lê D'Oanh", 'Lê D’Oanh']];
  const OTHER = [['Đỗ Thuỳ', 'Đỗ Thúy'], ['hoà', 'hoá'], ['Uỷ', 'Úy']];
  beforeEach(() => {
    freezeTime(); mem.clear(); mountApp(); replaceState(fresh()); state.settings.onboarded = true; state.notes = [];
    Object.assign(rec, { active: false, noteId: null, fromCard: false }); Object.assign(ui, { current: null, scroll: {}, searchQuery: '', notesFilter: 'all', notesFolder: 'all', notesTag: '', notesPage: null, tBar: null, tFind: null });
  });
  afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); });
  const SUM = { summary: '', points: [], decisions: [], questions: [], actions: [] };
  const mk = (over: Record<string, unknown>): any => ({ id: 'n-1', title: 'Họp', date: '2026-12-01', start: '09:00', end: '', calendar: false, attendees: ['me'], folder: '', tags: [], template: 'general', duration: 0, raw: '', transcript: [], enhanced: null, ...over });
  const FIELDS: Record<string, (s: string) => any> = {
    title: s => mk({ title: `Gặp ${s} hôm nay` }), people: s => mk({ attendees: ['me', s] }), notes: s => mk({ raw: `Gặp ${s} hôm nay` }), summary: s => mk({ enhanced: { ...SUM, decisions: [`Gặp ${s} hôm nay`] } }), transcript: s => mk({ transcript: [['me', 'Chào', 0], ['me', `Gặp ${s} hôm nay`, 4]] }),
  };
  const pageFind = (n: any, q: string) => {
    const html = sharePage(n, { summary: false, transcript: true, notes: false, images: false, audio: false, filed: false, redact: false } as ShareOptions, {}).join('');
    const box = document.createElement('div'); box.innerHTML = new DOMParser().parseFromString(html, 'text/html').body.innerHTML; document.body.append(box);
    try { new Function(/<script>([\s\S]*)<\/script>/.exec(html)![1])(); const i = box.querySelector<HTMLInputElement>('#q')!; i.value = q; i.dispatchEvent(new Event('input')); return [...box.querySelectorAll<HTMLElement>('#lines > li')].filter(l => !l.hidden).length; } finally { box.remove(); }
  };
  const both = (pairs: string[][]) => pairs.flatMap(([a, b]) => [[a, b], [b, a], [a.normalize('NFD'), b]]);

  for (const [field, make] of Object.entries(FIELDS)) it(`${field}: cả hai chiều, chỗ khớp đúng chữ; khác dấu thì không khớp`, () => {
    for (const [text, q] of both(SAME)) {
      const n = make(text); const sq = searchQuery(`"${q}"`)!; const hit = noteHit(n, sq)!; expect(hit?.field, `${text} / ${q}`).toBe(field);
      expect(hit.text.slice(hit.start, hit.end)).toBe(text.normalize('NFC'));
      state.notes = [n]; expect(paletteItems(q).filter(i => i.group === 'Notes'), q).toHaveLength(1);
      ui.searchQuery = q; expect(renderNotes(), q).toContain('note-row');
    }
    for (const [text, q] of both(OTHER)) expect(noteMatches(make(text), searchQuery(q)), `${text} / ${q}`).toBe(false);
  });
  it('thanh Tìm của lời thoại, trang chia sẻ, Hỏi Tawny, gợi ý nhãn: cùng luật', () => {
    for (const [text, q] of both(SAME)) {
      const n = FIELDS.transcript(text); const [m] = transcriptMatches(n.transcript, searchQuery(q, true)); expect(m, `${text} / ${q}`).toMatchObject({ line: 1, start: 4, end: 4 + text.normalize('NFC').length });
      expect(pageFind(n, q), `trang: ${text} / ${q}`).toBe(1); expect(rankNotes([n], q, n.date)[0].hits, `hỏi: ${text} / ${q}`).toBeGreaterThan(0);
      state.notes = [mk({ tags: [text.toLowerCase()] })]; expect(matchTags(q), `nhãn: ${text} / ${q}`).toHaveLength(1);
    }
    for (const [text, q] of both(OTHER)) { const n = FIELDS.transcript(text); expect(transcriptMatches(n.transcript, searchQuery(q, true)), q).toEqual([]); expect(pageFind(n, q), q).toBe(0); }
  });
  it('tô đậm đúng chữ gốc; từ khoá gõ dở và chữ có phụ âm cuối vẫn khớp', () => {
    expect(highlight('Gặp Thuỳ và Thúy', searchQuery('Thùy'))).toBe('Gặp <mark>Thuỳ</mark> và Thúy');
    expect(highlight("Sean O'Brien đến", searchQuery('o’brien'))).toBe('Sean <mark>O&#39;Brien</mark> đến');
    for (const q of ['hoà', 'hòa', 'hoàn']) expect(highlight('hoàn thành', searchQuery(q)), q).toContain('<mark>');
    expect(highlight('quý khách, huỳnh, thuyền', searchQuery('quý'))).toBe('<mark>quý</mark> khách, huỳnh, thuyền');
  });
  it('spellings: chỉ đổi chỗ dấu thanh của oa, oe, uy; các cách dài bằng nhau', () => {
    expect(spellings('thùy').sort()).toEqual(['thuỳ', 'thùy'].sort()); expect(spellings('hoà thuỷ')).toHaveLength(4);
    for (const x of ['hoặc hoằng thuyền khuya oằn', 'của lúa mía', 'café zoë', 'họ khó tù']) expect(spellings(x)).toEqual([x]);
    expect(spellings('hoà '.repeat(20)).length).toBeLessThanOrEqual(32); expect(sameText('THUỲ')).toBe(sameText('Thùy')); expect(sameText('Thuỳ')).not.toBe(sameText('Thúy'));
  });
  /* Từ khoá ngắn là phần đầu của chữ khác nếu dời dấu thanh: "họ" không nằm trong "hoạt" */
  const INSIDE = [['Hoạt động', 'họ'], ['hoàn thành', 'hò'], ['khoá học', 'khó'], ['tuỳ bạn', 'tù'], ['Thuý đến', 'thú'], ['Thuỷ đến', 'thủ']];
  it('không khớp nửa chữ: danh sách, tô đậm, thanh Tìm và trang chia sẻ cùng kết quả', () => {
    for (const [text, q] of INSIDE) {
      const n = { ...FIELDS.transcript(text), title: 'Cuộc gọi' }; const sq = searchQuery(q)!; expect(findAll(text, sq), `${text} / ${q}`).toEqual([]); expect(noteMatches(n, sq), q).toBe(false); expect(pageFind(n, q), q).toBe(0);
    }
    expect(highlight('toàn bộ', searchQuery('àn'))).toBe('to<mark>àn</mark> bộ');
  });
  it('Thay tất cả: chỉ thay đúng chữ, cả hai cách viết, không đụng chữ khác', () => {
    const run = (line: string, q: string, rep: string) => { const lines: any = [['me', line, 0]]; replaceIn(lines, searchQuery(q, true)!, rep); return lines[0][1]; };
    expect(run('Hoạt động của họ', 'họ', 'khách hàng')).toBe('Hoạt động của khách hàng'); expect(run('Thuỷ và thủ kho', 'thủ', 'X')).toBe('Thuỷ và X kho');
    expect(run('Thùy, Thuỳ, Thúy và Thuỳ', 'Thuỳ', 'Trang')).toBe('Trang, Trang, Thúy và Trang'); expect(run("O'Brien, O’Brien", 'O’Brien', 'Lan')).toBe('Lan, Lan');
  });
  it('rangesIn: vị trí theo đúng chuỗi đưa vào, kể cả NFD', () => {
    const s = 'Gặp Đỗ Thuỳ hôm nay'.normalize('NFD'); const { ranges, best, all } = rangesIn(s, searchQuery('Đỗ Thùy')!); expect(all).toBe(true); expect(best).toEqual(ranges[0]); expect(s.slice(...ranges[0]).normalize('NFC')).toBe('Đỗ Thuỳ');
  });
});
