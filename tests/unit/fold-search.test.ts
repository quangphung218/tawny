import { freezeTime, mem, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { foldVi, hasDiacritics } from '../../src/core/fold';
import { rec, replaceState, state, ui } from '../../src/core/state';
import { makeNotes } from '../../src/data/sample';
import { findAll, highlight, noteHit, noteMatches, searchQuery, snippetParts, transcriptHit } from '../../src/data/search';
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
    const q = searchQuery('"dong bo lich"')!; const [[start, end]] = findAll(text, q); // ngoặc kép: không khớp từng từ "bo" trong "bốn" (#235)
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
