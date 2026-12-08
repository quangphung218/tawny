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
type Mapped = { src: string; out: string; map: number[] };
function mapped(s: string, fold: boolean, withMap = true): Mapped {
  const src = String(s || '').normalize('NFC'); let out = ''; const map: number[] = [];
  for (let i = 0; i < src.length;) {
    // ASCII (phần lớn chữ của lời thoại): viết thường là đủ, không cần tách dấu (Thay tất cả 900 dòng < 50 ms, #153)
    const c = src.charCodeAt(i);
    if (c < 128) { map.push(i); out += c >= 65 && c <= 90 ? String.fromCharCode(c + 32) : src[i]; i++; continue; }
    const ch = String.fromCodePoint(src.codePointAt(i)!); const f = fold ? foldVi(ch) : ch.toLowerCase();
    if (withMap) for (let k = 0; k < f.length; k++) map.push(i);
    out += f; i += ch.length;
  }
  map.push(src.length);
  return { src, out, map };
}

/** Mọi chỗ khớp của q trong text: [đầu, cuối) theo chữ gốc (NFC). */
export function findAll(text: string, q: SearchQuery): Array<[number, number]> {
  return matchesIn(mapped(text, q.folded), q);
}
function matchesIn(m: Mapped, q: SearchQuery): Array<[number, number]> {
  const res: Array<[number, number]> = [];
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
  const e = n.enhanced || {}; const own = fieldCache(n);
  /* Đi từng mục theo thứ tự, dừng ở mục khớp đầu tiên: phần lớn ghi chú khớp ngay ở tiêu đề nên không cần dựng cả danh sách
     (tên người dự, việc cần làm…). Mục nào không chứa từ khoá (so trên chữ gấp sẵn) thì không chạy findAll (#152). */
  const at = (field: HitField, text: unknown): Hit | null => {
    if (!text || !q.needle) return null;
    const c = fieldFold(own, String(text));
    if (!outOf(c, q.folded).includes(q.needle)) return null;
    const m = firstIn(c, q);
    return m ? { field, text: String(text).normalize('NFC'), start: m[0], end: m[1] } : null;
  };
  const each = (field: HitField, xs: unknown[] | undefined, f?: (x: any) => unknown) => { for (const x of xs || []) { const h = at(field, f ? f(x) : x); if (h) return h; } return null; };
  const hit = at('title', n.title) || at('notes', n.raw) || at('summary', e.summary) || each('summary', e.points) || each('summary', e.decisions)
    || each('summary', e.actions, (a: any) => a.text) || each('summary', e.questions) || each('tags', n.tags) || each('people', n.attendees, (id: string) => whoName(n, id));
  if (hit) return hit;
  const line = transcriptHit(n, q);
  if (line < 0) return null;
  const src = String(n.transcript[line][1]); const m = firstIn(lineFolds.get(n.transcript)![line], q)!;
  return { field: 'transcript', text: src.normalize('NFC'), start: m[0], end: m[1], line, t: lineTime(n.transcript[line], line) };
}

/* #152: chữ đã gấp / viết thường của từng dòng lời thoại, tính bằng đúng vòng của mapped() nên includes trên nó cho cùng kết quả
   với findAll(). Mỗi ô giữ chuỗi gốc của dòng: dòng bị sửa (chuỗi khác) thì bỏ cả hai dạng; lời thoại ngắn lại thì các ô thừa
   không bao giờ được đọc (chỉ đi tới transcript.length). */
type LineFold = { src: string; low?: string; fold?: string; lowMap?: Mapped; foldMap?: Mapped };
const lineFolds = new WeakMap<object, LineFold[]>();
function outOf(c: LineFold, fold: boolean): string {
  if (fold) return c.fold ?? (c.fold = mapped(c.src, true, false).out);
  return c.low ?? (c.low = mapped(c.src, false, false).out);
}
/** Chỗ khớp đầu tiên trong chuỗi đã cache: bảng vị trí chỉ dựng cho mục thật sự khớp, rồi giữ lại cho các phím sau */
function firstIn(c: LineFold, q: SearchQuery): [number, number] | undefined {
  const m = q.folded ? (c.foldMap ??= mapped(c.src, true)) : (c.lowMap ??= mapped(c.src, false));
  return matchesIn(m, q)[0];
}
function lineOut(cache: LineFold[], i: number, src: string, fold: boolean): string {
  let c = cache[i];
  if (!c || c.src !== src) c = cache[i] = { src };
  return outOf(c, fold);
}
/* Cùng cách đó cho tiêu đề, ghi chú tay, tóm tắt, nhãn, tên người dự của từng ghi chú (noteHit chỉ chạy findAll ở mục khớp).
   Tra theo chính chuỗi; chuỗi cũ sau mỗi lần sửa thì bỏ khi quá FIELD_MAX mục. */
const FIELD_MAX = 64;
const fieldFolds = new WeakMap<object, Map<string, LineFold>>();
/** Số chuỗi đang cache cho một ghi chú (test giữ giới hạn bộ nhớ) */
export function fieldCacheSize(n: object): number { return fieldFolds.get(n)?.size ?? 0; }
function fieldCache(n: object): Map<string, LineFold> { let m = fieldFolds.get(n); if (!m) { m = new Map(); fieldFolds.set(n, m); } return m; }
function fieldFold(m: Map<string, LineFold>, src: string): LineFold {
  let c = m.get(src);
  if (!c) { if (m.size >= FIELD_MAX) m.clear(); c = { src }; m.set(src, c); }
  return c;
}

/** Chỉ số dòng lời thoại đầu tiên khớp, -1 nếu không có. */
export function transcriptHit(n: any, q: SearchQuery | null): number {
  if (!q || !n.transcript || !q.needle) return -1;
  const tr = n.transcript; let cache = lineFolds.get(tr);
  if (!cache) { cache = []; lineFolds.set(tr, cache); }
  for (let i = 0; i < tr.length; i++) {
    const s = tr[i] && tr[i][1];
    if (s && lineOut(cache, i, String(s), q.folded).includes(q.needle)) return i;
  }
  return -1;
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
