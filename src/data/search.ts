import { esc } from '../core/dom';
import { foldVi, hasDiacritics } from '../core/fold';
import { noteSearchText, whoName } from './query';
import { lineTime } from '../transcript/times';

/* ---------- Tìm ghi chú (ô tìm ở Ghi chú, bảng lệnh ⌘K) — #74 ----------
   Từ khoá không dấu ("phong van") khớp cả chữ có dấu ("Phỏng vấn"); từ khoá có dấu thì khớp đúng dấu như trước.
   Mọi chữ được đưa về NFC trước khi so (ghi chú dán từ nơi khác có thể ở dạng NFD).
   Kết quả kèm chỗ khớp (mục nào, vị trí trong chữ gốc, dòng lời thoại) để hiện đoạn trích và mở đúng dòng.
   #235: từ khoá tách theo dấu cách thành các từ; ghi chú khớp khi chứa đủ mọi từ, theo thứ tự bất kỳ. Cụm trong dấu ngoặc kép
   ("send the") là một từ, khớp nguyên cụm. Tô sáng và đoạn trích tính mọi từ. Thanh Tìm và thay của lời thoại khớp nguyên cụm. */

/** needle: cả từ khoá (đã gấp hay viết thường), cho nơi khớp nguyên cụm. words: các từ phải có đủ (#235). */
export type SearchQuery = { text: string; folded: boolean; needle: string; words: string[] };
export type HitField = 'title' | 'notes' | 'summary' | 'tags' | 'people' | 'transcript';
export type Hit = { field: HitField; text: string; start: number; end: number; line?: number; t?: number };

/* Cụm trong ngoặc kép (thẳng hay cong) hoặc một chuỗi không có dấu cách. Dấu ngoặc lẻ (chưa đóng) bị bỏ qua. */
const WORD_RE = /["\u201C\u201D]([^"\u201C\u201D]*)["\u201C\u201D]|[^\s"\u201C\u201D]+/g;
/** null khi từ khoá rỗng. phrase: khớp nguyên cụm (thanh Tìm và thay), không tách từ. */
export function searchQuery(q: string, { phrase = false }: { phrase?: boolean } = {}): SearchQuery | null {
  const text = String(q || '').normalize('NFC').trim();
  if (!text) return null;
  const folded = !hasDiacritics(text); const low = (s: string) => folded ? foldVi(s) : s.toLowerCase();
  const needle = low(text);
  if (phrase) return { text, folded, needle, words: [needle] };
  const words: string[] = [];
  for (const m of text.matchAll(WORD_RE)) {
    const w = low((m[1] ?? m[0]).trim().replace(/\s+/g, ' '));
    if (w && !words.includes(w)) words.push(w);
  }
  return { text, folded, needle, words: words.length ? words : [needle] };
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
  return outSpans(m, q).map(([j, k]) => toSrc(m, j, k));
}
function toSrc(m: Mapped, j: number, k: number): [number, number] {
  const end = m.map[k] ?? m.src.length; return [m.map[j], end > m.map[j] ? end : m.src.length];
}
/** Chỗ khớp theo vị trí trên chữ đã gấp. Nhiều từ (#235): xếp theo chỗ bắt đầu; hai đoạn chồng lên nhau ("lin", "linda")
    hay chỉ cách nhau dấu cách ("phỏng" "vấn") gộp thành một đoạn, để cụm liền nhau vẫn tô một lần như trước. */
function outSpans(m: Mapped, q: SearchQuery): Array<[number, number]> {
  const spans: Array<[number, number]> = []; const many = q.words.length > 1;
  for (const w of q.words) {
    if (!w) continue;
    for (let j = m.out.indexOf(w); j >= 0; j = m.out.indexOf(w, j + w.length)) spans.push([j, j + w.length]);
  }
  if (!many) return spans;
  spans.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const res: Array<[number, number]> = []; let last: [number, number] | null = null;
  for (const [j, k] of spans) {
    if (last && (j <= last[1] || /^\s+$/.test(m.out.slice(last[1], j)))) { if (k > last[1]) last[1] = k; continue; }
    last = [j, k]; res.push(last);
  }
  return res;
}
/** Chữ (đã gấp như q) có đủ mọi từ của q không. */
const hasAll = (out: string, q: SearchQuery) => q.words.every(w => out.includes(w));
/** Có ít nhất một từ của q không. */
const hasAny = (out: string, q: SearchQuery) => q.words.some(w => w && out.includes(w));
/** Chữ bất kỳ (lệnh, việc cần làm ở ⌘K) có đủ mọi từ của q không; q rỗng thì có. */
export function textMatches(s: string, q: SearchQuery | null): boolean {
  return !q || hasAll(q.folded ? foldVi(String(s).normalize('NFC')) : String(s).normalize('NFC').toLowerCase(), q);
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
  return !q || hasAll(haystack(n, q), q);
}

/** Chỗ khớp đầu tiên, theo thứ tự tiêu đề → ghi chú → tóm tắt → nhãn → người dự → lời thoại. null nếu không khớp. */
export function noteHit(n: any, q: SearchQuery | null): Hit | null {
  if (!q) return null;
  const e = n.enhanced || {}; const own = fieldCache(n);
  /* Đi từng mục theo thứ tự, dừng ở mục khớp đầu tiên: phần lớn ghi chú khớp ngay ở tiêu đề nên không cần dựng cả danh sách
     (tên người dự, việc cần làm…). Mục nào không chứa từ khoá (so trên chữ gấp sẵn) thì không chạy findAll (#152). */
  /* Nhiều từ (#235): lượt đầu tìm mục có đủ mọi từ (theo cùng thứ tự, lời thoại cuối cùng); không mục nào có đủ thì lượt hai
     lấy mục đầu tiên có ít nhất một từ. */
  const pass = (all: boolean): Hit | null => {
    const at = (field: HitField, text: unknown): Hit | null => {
      if (!text || !q.needle) return null;
      const c = fieldFold(own, String(text)); const out = outOf(c, q.folded);
      if (!(all ? hasAll(out, q) : hasAny(out, q))) return null;
      const m = firstIn(c, q);
      return m ? { field, text: String(text).normalize('NFC'), start: m[0], end: m[1] } : null;
    };
    const each = (field: HitField, xs: unknown[] | undefined, f?: (x: any) => unknown) => { for (const x of xs || []) { const h = at(field, f ? f(x) : x); if (h) return h; } return null; };
    const hit = at('title', n.title) || at('notes', n.raw) || at('summary', e.summary) || each('summary', e.points) || each('summary', e.decisions)
      || each('summary', e.actions, (a: any) => a.text) || each('summary', e.questions) || each('tags', n.tags) || each('people', n.attendees, (id: string) => whoName(n, id));
    if (hit) return hit;
    const line = lineIndex(n, q, all);
    if (line < 0) return null;
    const src = String(n.transcript[line][1]); const m = firstIn(lineFolds.get(n.transcript)![line], q)!;
    return { field: 'transcript', text: src.normalize('NFC'), start: m[0], end: m[1], line, t: lineTime(n.transcript[line], line) };
  };
  return pass(true) || (q.words.length > 1 ? pass(false) : null);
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
/** Chỗ khớp đầu tiên trong chuỗi đã cache: bảng vị trí chỉ dựng cho mục thật sự khớp, rồi giữ lại cho các phím sau.
    Nhiều từ: đoạn chứa cả cụm liền nhau (nếu có) được chọn trước đoạn đầu tiên (#235). */
function firstIn(c: LineFold, q: SearchQuery): [number, number] | undefined {
  const m = q.folded ? (c.foldMap ??= mapped(c.src, true)) : (c.lowMap ??= mapped(c.src, false));
  const spans = outSpans(m, q); if (!spans.length) return undefined;
  let best = spans[0];
  if (q.words.length > 1) { const j = m.out.indexOf(q.words.join(' ')); if (j >= 0) best = spans.find(s => s[0] <= j && j < s[1]) || best; }
  return toSrc(m, best[0], best[1]);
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

/** Chỉ số dòng lời thoại khớp, -1 nếu không có. Nhiều từ (#235): dòng đầu tiên có đủ mọi từ; không dòng nào có đủ thì
    dòng đầu tiên có ít nhất một từ (ghi chú vẫn phải có đủ mọi từ mới vào kết quả, noteMatches). */
export function transcriptHit(n: any, q: SearchQuery | null): number {
  if (!q) return -1;
  const i = lineIndex(n, q, true);
  return i >= 0 || q.words.length < 2 ? i : lineIndex(n, q, false);
}
/** Dòng đầu tiên có đủ mọi từ (all) hay ít nhất một từ của q, -1 nếu không có */
function lineIndex(n: any, q: SearchQuery, all: boolean): number {
  if (!n.transcript || !q.needle) return -1;
  const tr = n.transcript; let cache = lineFolds.get(tr);
  if (!cache) { cache = []; lineFolds.set(tr, cache); }
  for (let i = 0; i < tr.length; i++) {
    const s = tr[i] && tr[i][1];
    if (s && (all ? hasAll : hasAny)(lineOut(cache, i, String(s), q.folded), q)) return i;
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
