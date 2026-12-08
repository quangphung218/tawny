import { esc } from '../core/dom';
import { foldVi, hasDiacritics } from '../core/fold';
import { noteSearchText, whoName } from './query';
import { lineTime } from '../transcript/times';

/* ---------- Tìm ghi chú (ô tìm ở Ghi chú, bảng lệnh ⌘K) — #74 ----------
   Từ khoá không dấu ("phong van") khớp cả chữ có dấu ("Phỏng vấn"); từ khoá có dấu thì khớp đúng dấu như trước.
   Mọi chữ được đưa về NFC trước khi so (ghi chú dán từ nơi khác có thể ở dạng NFD).
   Kết quả kèm chỗ khớp (mục nào, vị trí trong chữ gốc, dòng lời thoại) để hiện đoạn trích và mở đúng dòng. */

export type SearchQuery = { text: string; folded: boolean; needle: string };
export type HitField = 'title' | 'notes' | 'summary' | 'tags' | 'people' | 'transcript';
export type Hit = { field: HitField; text: string; start: number; end: number; line?: number; t?: number };

/** null khi từ khoá rỗng. */
export function searchQuery(q: string): SearchQuery | null {
  const text = String(q || '').normalize('NFC').trim();
  if (!text) return null;
  const folded = !hasDiacritics(text);
  return { text, folded, needle: folded ? foldVi(text) : text.toLowerCase() };
}

/** Chữ đã gấp (hoặc chỉ viết thường) kèm bảng vị trí: map[j] là vị trí trong chữ gốc (NFC) của ký tự thứ j. */
function mapped(s: string, fold: boolean) {
  const src = String(s || '').normalize('NFC'); let out = ''; const map: number[] = [];
  for (let i = 0; i < src.length;) {
    // ASCII (phần lớn chữ của lời thoại): viết thường là đủ, không cần tách dấu (Thay tất cả 900 dòng < 50 ms, #153)
    const c = src.charCodeAt(i);
    if (c < 128) { map.push(i); out += c >= 65 && c <= 90 ? String.fromCharCode(c + 32) : src[i]; i++; continue; }
    const ch = String.fromCodePoint(src.codePointAt(i)!); const f = fold ? foldVi(ch) : ch.toLowerCase();
    for (let k = 0; k < f.length; k++) map.push(i);
    out += f; i += ch.length;
  }
  map.push(src.length);
  return { src, out, map };
}

/** Mọi chỗ khớp của q trong text: [đầu, cuối) theo chữ gốc (NFC). */
export function findAll(text: string, q: SearchQuery): Array<[number, number]> {
  const m = mapped(text, q.folded); const res: Array<[number, number]> = [];
  if (!q.needle) return res;
  for (let j = m.out.indexOf(q.needle); j >= 0; j = m.out.indexOf(q.needle, j + q.needle.length)) {
    const end = m.map[j + q.needle.length] ?? m.src.length;
    res.push([m.map[j], end > m.map[j] ? end : m.src.length]);
  }
  return res;
}

/* Chuỗi tìm của mỗi ghi chú đã gấp sẵn. Ghi chú được sửa tại chỗ nên giữ kèm chuỗi gốc: gốc đổi thì gấp lại. */
const folds = new WeakMap<object, { src: string; nfc: string; folded: string }>();
function haystack(n: any, q: SearchQuery) {
  const src = noteSearchText(n); let c = folds.get(n);
  if (!c || c.src !== src) { const nfc = src.normalize('NFC'); c = { src, nfc, folded: foldVi(nfc) }; folds.set(n, c); }
  return q.folded ? c.folded : c.nfc;
}

/** Ghi chú có khớp từ khoá không (tiêu đề, ghi chú, tóm tắt, việc cần làm, nhãn, người dự, lời thoại). */
export function noteMatches(n: any, q: SearchQuery | null): boolean {
  return !q || haystack(n, q).includes(q.needle);
}

/** Chỗ khớp đầu tiên, theo thứ tự tiêu đề → ghi chú → tóm tắt → nhãn → người dự → lời thoại. null nếu không khớp. */
export function noteHit(n: any, q: SearchQuery | null): Hit | null {
  if (!q) return null;
  const e = n.enhanced || {};
  const fields: Array<[HitField, string]> = [
    ['title', n.title],
    ['notes', n.raw],
    ...[e.summary, ...(e.points || []), ...(e.decisions || []), ...(e.actions || []).map((a: any) => a.text), ...(e.questions || [])].map(s => ['summary', s] as [HitField, string]),
    ...(n.tags || []).map((s: string) => ['tags', s] as [HitField, string]),
    ...(n.attendees || []).map((id: string) => ['people', whoName(n, id)] as [HitField, string]),
  ];
  for (const [field, text] of fields) {
    if (!text) continue;
    const at = findAll(text, q)[0];
    if (at) return { field, text: String(text).normalize('NFC'), start: at[0], end: at[1] };
  }
  const line = transcriptHit(n, q);
  if (line < 0) return null;
  const text = String(n.transcript[line][1]).normalize('NFC'); const at = findAll(text, q)[0];
  return { field: 'transcript', text, start: at[0], end: at[1], line, t: lineTime(n.transcript[line], line) };
}

/** Chỉ số dòng lời thoại đầu tiên khớp, -1 nếu không có. */
export function transcriptHit(n: any, q: SearchQuery | null): number {
  if (!q || !n.transcript) return -1;
  return n.transcript.findIndex((l: any) => l[1] && findAll(l[1], q).length > 0);
}

/** HTML đã escape, mọi chỗ khớp bọc trong <mark>. */
export function highlight(text: string, q: SearchQuery | null): string {
  const src = String(text || '').normalize('NFC');
  if (!q) return esc(src);
  let out = ''; let at = 0;
  for (const [s, e] of findAll(src, q)) { out += esc(src.slice(at, s)) + '<mark>' + esc(src.slice(s, e)) + '</mark>'; at = e; }
  return out + esc(src.slice(at));
}

/** Đoạn trích một dòng quanh chỗ khớp: tối đa `before` ký tự trước, `after` ký tự sau, cắt ở ranh giới từ, thêm "…". */
export function snippetParts(hit: Hit, before = 32, after = 64) {
  const { text, start, end } = hit;
  let a = Math.max(0, start - before); let b = Math.min(text.length, end + after);
  if (a > 0) { const sp = text.indexOf(' ', a); if (sp >= 0 && sp < start) a = sp + 1; }
  if (b < text.length) { const sp = text.lastIndexOf(' ', b); if (sp > end) b = sp; }
  return { pre: (a > 0 ? '…' : '') + text.slice(a, start), match: text.slice(start, end), post: text.slice(end, b) + (b < text.length ? '…' : '') };
}
