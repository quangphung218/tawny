import { freezeTime, mem, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rec, replaceState, state, ui } from '../../src/core/state';
import { makeNotes } from '../../src/data/sample';
import { findAll, highlight, noteHit, noteMatches, searchQuery, transcriptHit } from '../../src/data/search';
import { fresh } from '../../src/data/store';
import { setLocale } from '../../src/i18n';
import { paletteItems } from '../../src/overlays/palette';
import { renderNotes } from '../../src/screens/notes';
import { transcriptMatches } from '../../src/transcript/edit';

/* #235: từ khoá nhiều từ khớp ghi chú có đủ mọi từ, theo thứ tự bất kỳ, không cần liền nhau. Cụm trong ngoặc kép khớp nguyên cụm.
   Bỏ dấu như #74. Chỗ khớp ưu tiên mục (dòng lời thoại) có đủ mọi từ; đoạn trích tô mọi từ. Tìm và thay trong lời thoại vẫn khớp
   nguyên cụm. */
const LINE = 'Linda will send the screenshots to marketing by Tuesday.';

beforeEach(() => {
  freezeTime(); mem.clear(); mountApp(); setLocale('vi');
  replaceState(fresh()); state.settings.onboarded = true; state.notes = makeNotes('vi');
  Object.assign(rec, { active: false, noteId: null, fromCard: false });
  Object.assign(ui, { current: null, scroll: {}, searchQuery: '', notesFilter: 'all', notesFolder: 'all', notesTag: '', notesPage: null });
});
afterEach(() => { setLocale('en'); vi.clearAllTimers(); vi.useRealTimers(); });

/** Ghi chú "Falcon weekly planning" như issue: dòng 1 chỉ có "screenshots", dòng 3 có cả hai từ */
function falcon() {
  const n = state.notes.find(x => x.transcript.length > 3)!;
  n.title = 'Falcon weekly planning';
  n.transcript.splice(1, 0, ['me', 'We still need screenshots for the deck', 20]);
  n.transcript.splice(3, 0, ['me', LINE, 42]);
  return n;
}
const notesHtml = (q: string) => { ui.searchQuery = q; const box = document.createElement('div'); box.innerHTML = renderNotes(); return box; };
const palNotes = (q: string) => paletteItems(q).filter(i => i.group === 'Ghi chú');

describe('#235 searchQuery tách từ', () => {
  it('tách theo dấu cách, bỏ từ trùng; cụm trong ngoặc kép (thẳng hay cong) là một từ; ngoặc lẻ bị bỏ qua', () => {
    expect(searchQuery('linda  screenshots')!.words).toEqual(['linda', 'screenshots']);
    expect(searchQuery('Linda linda')!.words).toEqual(['linda']);
    expect(searchQuery('"send the" linda')!.words).toEqual(['send the', 'linda']);
    expect(searchQuery('“send  the”')!.words).toEqual(['send the']);
    expect(searchQuery('"linda scr')!.words).toEqual(['linda', 'scr']);
    expect(searchQuery('""')!.words).toEqual(['""']);
    expect(searchQuery('Phỏng VẤN')!.words).toEqual(['phỏng', 'vấn']);
    expect(searchQuery('phong van')!.words).toEqual(['phong', 'van']);
  });
  it('phrase: một từ duy nhất là cả từ khoá (thanh Tìm và thay)', () => {
    expect(searchQuery('linda screenshots', { phrase: true })!.words).toEqual(['linda screenshots']);
  });
});

describe('#235 tìm ghi chú nhiều từ', () => {
  it('"linda screenshots" (không liền nhau) tìm thấy ở màn Ghi chú và ⌘K, đảo thứ tự cũng thấy', () => {
    const n = falcon();
    for (const q of ['linda screenshots', 'screenshots linda', 'LINDA   Screenshots']) {
      expect(noteMatches(n, searchQuery(q)), q).toBe(true);
      expect(notesHtml(q).querySelector('.list')?.textContent, q).toContain('Falcon weekly planning');
      expect(palNotes(q).map(i => i.title), q).toEqual(['Falcon weekly planning']);
    }
  });

  it('ghi chú phải có đủ mọi từ: thiếu một từ thì không khớp', () => {
    const n = falcon();
    expect(noteMatches(n, searchQuery('linda zzqx'))).toBe(false);
    expect(notesHtml('linda zzqx').querySelector('a.note-row')).toBeNull();
    expect(palNotes('linda zzqx')).toEqual([]);
  });

  it('ngoặc kép khớp nguyên cụm', () => {
    const n = falcon();
    expect(noteMatches(n, searchQuery('"linda screenshots"'))).toBe(false);
    expect(noteMatches(n, searchQuery('"send the screenshots"'))).toBe(true);
    expect(noteMatches(n, searchQuery('"the screenshots" linda'))).toBe(true);
    expect(palNotes('"linda screenshots"')).toEqual([]);
  });

  it('bỏ dấu như #74: "phong frontend" khớp "Phỏng vấn Frontend"; có dấu thì đúng dấu', () => {
    const n = state.notes.find(x => x.id === 'n-interview-lananh')!;
    expect(noteMatches(n, searchQuery('frontend phong'))).toBe(true);
    expect(noteMatches(n, searchQuery('frontend phỏng'))).toBe(true);
    expect(noteMatches(n, searchQuery('frontend phòng zzqx'))).toBe(false);
    expect(noteHit(n, searchQuery('frontend phong'))).toMatchObject({ field: 'title' });
  });

  it('dòng lời thoại: dòng đầu tiên có đủ mọi từ, trước dòng sớm hơn chỉ có một từ', () => {
    const n = falcon();
    expect(transcriptHit(n, searchQuery('screenshots'))).toBe(1);
    expect(transcriptHit(n, searchQuery('linda screenshots'))).toBe(3);
    expect(noteHit(n, searchQuery('linda screenshots'))).toMatchObject({ field: 'transcript', line: 3, t: 42 });
  });

  it('các từ nằm ở hai mục khác nhau: ghi chú vẫn khớp, chỗ khớp là mục đầu tiên có ít nhất một từ', () => {
    const n = falcon();
    const sq = searchQuery('falcon tuesday')!;
    expect(noteMatches(n, sq)).toBe(true);
    expect(noteHit(n, sq)).toMatchObject({ field: 'title', start: 0, end: 6 });
    // Từ ở lời thoại, từ kia ở tiêu đề: không dòng nào đủ cả hai, transcriptHit lấy dòng đầu có một từ
    expect(transcriptHit(n, sq)).toBe(3);
  });

  it('mục có đủ mọi từ đứng trước tiêu đề chỉ có một từ', () => {
    const n = falcon();
    expect(noteHit(n, searchQuery('falcon'))).toMatchObject({ field: 'title' });
    n.transcript.push(['me', 'Falcon launch slipped to Tuesday', 99]);
    expect(noteHit(n, searchQuery('falcon tuesday'))).toMatchObject({ field: 'transcript', line: n.transcript.length - 1 });
  });

  it('đoạn trích ở màn Ghi chú tô mọi từ; ⌘K có đoạn trích chứa cả hai từ', () => {
    falcon();
    const row = notesHtml('linda screenshots').querySelector('a.note-row')!;
    const hit = row.querySelector('.search-hit')!;
    expect(hit.querySelector('.search-field')?.textContent).toBe('Lời thoại');
    expect([...hit.querySelectorAll('mark')].map(m => m.textContent)).toEqual(['Linda', 'screenshots']);
    const sub = palNotes('linda screenshots')[0].sub;
    expect(sub).toContain('Linda will send the screenshots');
  });

  it('highlight tô mọi từ; từ liền nhau hay chồng nhau gộp một đoạn', () => {
    expect(highlight(LINE, searchQuery('screenshots linda'))).toBe('<mark>Linda</mark> will send the <mark>screenshots</mark> to marketing by Tuesday.');
    expect(findAll('Phỏng vấn Lan Anh', searchQuery('van phong')!)).toEqual([[0, 9]]);
    expect(findAll('Linda', searchQuery('lin linda')!)).toEqual([[0, 5]]);
    // Một từ: giữ nguyên như trước (mỗi lần xuất hiện một đoạn)
    expect(findAll('test test', searchQuery('test')!)).toEqual([[0, 4], [5, 9]]);
  });

  it('chỗ khớp ưu tiên cụm liền nhau khi có', () => {
    const n = falcon();
    n.transcript.splice(3, 1);
    n.transcript.push(['me', 'Send it now. We send screenshots daily.', 120]);
    const h = noteHit(n, searchQuery('send screenshots'))!;
    expect(h).toMatchObject({ field: 'transcript', line: n.transcript.length - 1 });
    expect(h.text.slice(h.start, h.end)).toBe('send screenshots');
    // Không có cụm liền nhau theo thứ tự từ khoá: đoạn đầu tiên
    const h2 = noteHit(n, searchQuery('screenshots send'))!;
    expect(h2.text.slice(h2.start, h2.end)).toBe('Send');
  });

  it('⌘K: lệnh và việc cần làm khớp đủ mọi từ, thứ tự bất kỳ', () => {
    expect(paletteItems('dat mo').map(i => i.title)).toContain('Mở Cài đặt');
    expect(paletteItems('dat zzqx').map(i => i.title)).not.toContain('Mở Cài đặt');
  });

  it('Tìm và thay trong lời thoại vẫn khớp nguyên cụm', () => {
    const n = falcon();
    expect(transcriptMatches(n.transcript, searchQuery('linda screenshots', { phrase: true }))).toEqual([]);
    expect(transcriptMatches(n.transcript, searchQuery('the screenshots', { phrase: true }))).toEqual([{ line: 3, start: 16, end: 31 }]);
  });
});
