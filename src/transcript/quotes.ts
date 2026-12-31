import type { Note } from '../data/types';
import { lineTime } from './times';

/* ---------- Câu gốc của quyết định (#394) ----------
   Hàm thuần: từ chữ của một quyết định tới đúng các dòng lời thoại mà câu đó được nói ra. */

/** Một câu trong lời thoại: dòng i tới j, cùng người nói. at, end: giây bắt đầu và giây hết câu */
export interface Said { i: number; j: number; who: string; at: number; end: number }

const flat = (s: unknown) => String(s || '').normalize('NFC').replace(/\s+/g, ' ').trim();
/** Giây hết câu: mốc kết thúc của dòng cuối. Lời thoại cũ không có mốc đó thì tới dòng sau, lâu nhất 30 giây */
function endOf(n: Pick<Note, 'transcript'>, j: number): number {
  const l = n.transcript[j]!; const at = lineTime(l, j); if (typeof l[3] === 'number' && l[3] > at) return l[3];
  const next = n.transcript[j + 1]; return Math.min(at + 30, next ? Math.max(at + 1, lineTime(next, j + 1)) : Infinity);
}
export const saidOf = (n: Pick<Note, 'transcript'>, i: number, j: number): Said => ({ i, j, who: String(n.transcript[i]![0]), at: lineTime(n.transcript[i]!, i), end: endOf(n, j) });

/** Tìm đúng câu `text` trong lời thoại (tóm tắt nhanh chép nguyên câu, có thể nối từ nhiều dòng của một người). Câu lặp lại nhiều lần thì
    lấy chỗ gần giây `near` nhất. null: câu không có trong lời thoại, ví dụ câu lấy từ ghi chú tay. */
export function exactSaid(n: Pick<Note, 'transcript'>, text: string, near: number | null = null): Said | null {
  const want = flat(text).toLowerCase(); if (!want) return null; let best: Said | null = null;
  for (let a = 0; a < n.transcript.length;) {
    const who = n.transcript[a]![0]; let all = ''; const starts: number[] = []; let b = a;
    for (; b < n.transcript.length && n.transcript[b]![0] === who; b++) { const s = flat(n.transcript[b]![1]).toLowerCase(); if (all && s) all += ' '; starts.push(all.length); all += s; }
    const lineOf = (pos: number) => { let k = 0; while (k + 1 < starts.length && starts[k + 1]! <= pos) k++; return a + k; };
    for (let at = all.indexOf(want); at >= 0; at = all.indexOf(want, at + want.length)) {
      const x = saidOf(n, lineOf(at), lineOf(at + want.length - 1));
      if (!best || (near !== null && Math.abs(x.at - near) < Math.abs(best.at - near))) best = x;
    }
    a = b;
  }
  return best;
}
