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
    expect(paletteItems('a').filter(i => i.group === 'Notes').length).toBeLessThanOrEqual(6);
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
