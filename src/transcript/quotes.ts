import type { Enhanced, Note } from '../data/types';
import { guessTime, lineTime, tokens } from './times';
import { isFiller, type Word, wordsOf } from './words';

/* ---------- Câu gốc của quyết định (#394) ----------
   Hàm thuần. Tìm một lần khi có biên bản rồi lưu giây bắt đầu của câu vào enhanced.sources, cùng thứ tự với enhanced.decisions.
   Câu sai tệ hơn không có câu: không chắc thì trả null, màn ghi "Chưa tìm thấy câu gốc". */

/** Câu trong lời thoại, dạng lưu. t, end: giây bắt đầu và hết câu; to: giây bắt đầu của dòng cuối; c: vị trí (ký tự) của phần chữ khớp, để
    cắt 160 ký tự quanh đó. Lời thoại không có giờ thì t là -1, tìm lại dòng theo i, size (số dòng lúc tìm) và head (chữ đầu dòng). */
export interface Place { t: number; to: number; end: number; who: string; c: number; i?: number; n?: number; size?: number; head?: string }
/** q: câu gốc, null là không tìm thấy; more: câu khác cũng nói về quyết định này. edited: người dùng đã sửa chữ của quyết định.
    ok: người dùng bấm Đúng rồi cho đúng câu chữ này */
/** seen: số dòng lời thoại lúc tìm mà không thấy. Lời thoại đổi (chép lại, ghi tiếp) thì tìm lại */
export interface Source { q: Place | null; seen?: number; more?: Place[]; edited?: true; ok?: string }
/** Câu đã định vị trong lời thoại: dòng i tới j, cùng người nói */
export interface Said { i: number; j: number; who: string; at: number; end: number; text: string; c: number }

type Lines = Pick<Note, 'transcript'>;
const flat = (s: unknown) => String(s || '').normalize('NFC').replace(/\s+/g, ' ').trim();
export const hasTimes = (n: Lines) => n.transcript.some(l => typeof l[2] === 'number');
/** Giây hết câu: mốc kết thúc của dòng cuối. Lời thoại cũ không có mốc đó thì tới dòng sau, lâu nhất 30 giây */
function endOf(n: Lines, j: number): number {
  const l = n.transcript[j]!; const at = lineTime(l, j); if (typeof l[3] === 'number' && l[3] > at) return l[3];
  const next = n.transcript[j + 1]; return Math.min(at + 30, next ? Math.max(at + 1, lineTime(next, j + 1)) : Infinity);
}
const saidOf = (n: Lines, i: number, j: number, c = 0): Said => ({ i, j, who: String(n.transcript[i]![0]), at: lineTime(n.transcript[i]!, i), end: endOf(n, j), text: n.transcript.slice(i, j + 1).map(l => flat(l[1])).filter(Boolean).join(' '), c });
function placeOf(n: Lines, s: Said): Place {
  const p = { t: s.at, to: lineTime(n.transcript[s.j]!, s.j), end: s.end, who: s.who, c: s.c };
  return hasTimes(n) ? p : { ...p, t: -1, i: s.i, n: s.j - s.i, size: n.transcript.length, head: flat(n.transcript[s.i]![1]).slice(0, 60) };
}

/* ---------- Lượt nói và câu ---------- */
interface Turn { from: number; to: number; text: string; starts: number[] }
/** Các dòng liền nhau của một người là một lượt: nhiều dòng chỉ là nửa câu, nên nối lại trước khi so */
function turnsOf(n: Lines): Turn[] {
  const out: Turn[] = [];
  n.transcript.forEach((l, i) => {
    const s = flat(l[1]); let cur = out[out.length - 1]; if (!cur || n.transcript[i - 1]![0] !== l[0]) { cur = { from: i, to: i, text: '', starts: [] }; out.push(cur); }
    if (cur.text && s) cur.text += ' '; cur.starts.push(cur.text.length); cur.text += s; cur.to = i;
  });
  return out;
}
const lineOf = (u: Turn, pos: number) => { let k = 0; while (k + 1 < u.starts.length && u.starts[k + 1]! <= pos) k++; return u.from + k; };
/** Câu dài hơn chừng này mà không có dấu chấm (máy nghe không đánh dấu câu): chia theo dòng */
const LONG = 240;
interface Sentence { i: number; j: number; words: Word[]; at: number; end: number }
function sentencesOf(n: Lines): Sentence[] {
  const out: Sentence[] = [];
  for (const u of turnsOf(n)) {
    const words = wordsOf(u.text); const cuts = [0];
    for (const m of u.text.matchAll(/[.?!…]+(?=\s)|[。？！]/gu)) cuts.push(m.index + m[0].length); cuts.push(u.text.length);
    const spans: [number, number][] = [];
    for (let k = 1; k < cuts.length; k++) {
      const [a, b] = [cuts[k - 1]!, cuts[k]!]; if (b - a <= LONG) { spans.push([a, b]); continue; }
      for (let x = a; x < b;) { const line = u.starts.filter(s => s > x + LONG / 2 && s < b); const y = line[0] ?? b; spans.push([x, y]); x = y; }
    }
    let w = 0;
    for (const [a, b] of spans) {
      const mine: Word[] = []; while (w < words.length && words[w]!.from < b) { if (words[w]!.from >= a) mine.push(words[w]!); w++; }
      if (!mine.length) continue; const i = lineOf(u, mine[0]!.from); const j = lineOf(u, mine[mine.length - 1]!.from);
      const shift = u.starts[i - u.from]!; out.push({ i, j, words: mine.map(x => ({ ...x, from: x.from - shift, to: x.to - shift })), at: lineTime(n.transcript[i]!, i), end: endOf(n, j) });
    }
  }
  return out;
}

/* ---------- So quyết định với các câu ---------- */
/** Quanh giờ của AI bao nhiêu giây */
const NEAR = 30;
/** Phần chữ có nghĩa của quyết định phải có trong câu: gần giờ của AI thì ít hơn, so cả lời thoại thì nhiều hơn */
const NEAR_SHARE = 0.34; const FAR_SHARE = 0.5;
/** Câu nhì đạt từ chừng này điểm của câu nhất, ở chỗ khác, mà không có giờ để phân xử: không chắc */
const RIVAL = 0.92;
interface Match { s: Sentence; score: number; share: number; hits: number; c: number }
/** weight: điểm của từng từ trong quyết định. Từ lặp lại chỉ tính một lần */
function match(want: Word[], weight: number[], s: Sentence): Match {
  const have = new Map<string, Word>(); for (const w of s.words) for (const k of w.keys) if (!have.has(k)) have.set(k, w);
  let score = 0, real = 0, all = 0, hits = 0; const spots: number[] = [];
  want.forEach((w, k) => {
    const filler = isFiller(w); if (!filler) all += weight[k]!; const hit = w.keys.map(x => have.get(x)).find(Boolean); if (!hit) return;
    score += weight[k]!; if (!filler) { real += weight[k]!; hits += w.num ? 2 : 1; spots.push(hit.from); }
  });
  spots.sort((a, b) => a - b); return { s, score, share: all ? real / all : 0, hits, c: spots[spots.length >> 1] ?? 0 };
}
const unique = (words: Word[]) => { const seen = new Set<string>(); return words.filter(w => (seen.has(w.keys[w.keys.length - 1]!) ? false : (seen.add(w.keys[w.keys.length - 1]!), true))); };

/** Lời thoại đã tách sẵn, dùng cho nhiều quyết định */
export function indexSaid(n: Lines) {
  const all = sentencesOf(n); const df = new Map<string, number>();
  for (const s of all) for (const k of new Set(s.words.flatMap(w => w.keys))) df.set(k, (df.get(k) || 0) + 1);
  const timed = hasTimes(n);
  /** Giờ in trong prompt là giây nguyên: câu ở 174,7 được in 02:54, nên so theo giây nguyên */
  const gap = (s: Sentence, t: number) => (t < Math.floor(s.at) ? Math.floor(s.at) - t : t > s.end ? t - s.end : 0);
  const from = (s: Sentence, t: number) => Math.abs(Math.floor(s.at) - t);
  function find(text: string, given: number | null): Said | null {
    const want = unique(wordsOf(text)); if (!want.length) return null; const base = want.map(w => (w.num ? 2 : 1)); const t = timed ? given : null;
    const pick = (list: Match[]) => list.reduce<Match | null>((a, b) => (!a || b.score > a.score + 1e-9 || (Math.abs(b.score - a.score) <= 1e-9 && t !== null && from(b.s, t) < from(a.s, t)) ? b : a), null);
    if (t !== null) {
      const best = pick(all.filter(s => gap(s, t) <= NEAR).map(s => match(want, base, s)));
      if (best && best.hits >= 2 && best.share >= NEAR_SHARE) return saidOf(n, best.s.i, best.s.j, best.c);
    }
    const rare = want.map((w, k) => base[k]! * Math.log(1 + all.length / (1 + Math.max(...w.keys.map(x => df.get(x) || 0)))));
    const list = all.map(s => match(want, rare, s)); const best = pick(list); if (!best || best.hits < 3 || best.share < FAR_SHARE) return null;
    if (t === null && list.some(m => m !== best && m.score >= best.score * RIVAL && (m.s.j < best.s.i || m.s.i > best.s.j))) return null;
    return saidOf(n, best.s.i, best.s.j, best.c);
  }
  /** Câu khác gần đó cũng nói về quyết định này. Câu đáp như "Great" không có từ nào chung nên không tính */
  function more(text: string, q: Said): Said[] {
    const want = unique(wordsOf(text)); const base = want.map(w => (w.num ? 2 : 1)); const out: Match[] = [];
    for (const s of all) {
      if ((s.i <= q.j && s.j >= q.i) || (timed ? s.at > q.end + NEAR || s.end < q.at - NEAR : s.i > q.j + 3 || s.j < q.i - 3)) continue;
      const m = match(want, base, s); if (m.hits >= 2 && m.share >= 0.25 && !out.some(o => o.s.i <= s.j && o.s.j >= s.i)) out.push(m);
    }
    return out.sort((a, b) => b.score - a.score).slice(0, 3).sort((a, b) => a.s.i - b.s.i).map(m => saidOf(n, m.s.i, m.s.j, m.c));
  }
  return { find, more };
}

/** Tìm đúng câu `text` trong lời thoại (tóm tắt nhanh chép nguyên câu, có thể nối từ nhiều dòng của một người). Câu lặp lại nhiều lần thì
    lấy chỗ gần giây `near` nhất. null: câu không có trong lời thoại, ví dụ câu lấy từ ghi chú tay. */
export function exactSaid(n: Lines, text: string, near: number | null = null): Said | null {
  const want = flat(text).toLowerCase(); if (!want) return null; let best: Said | null = null;
  for (const u of turnsOf(n)) {
    const all = u.text.toLowerCase();
    for (let at = all.indexOf(want); at >= 0; at = all.indexOf(want, at + want.length)) {
      const i = lineOf(u, at); const x = saidOf(n, i, lineOf(u, at + want.length - 1), at - u.starts[i - u.from]!);
      if (!best || (near !== null && Math.abs(x.at - near) < Math.abs(best.at - near))) best = x;
    }
  }
  return best;
}

/* ---------- Tìm và lưu ---------- */
/** given: giờ do AI ghi trước quyết định, null là AI không ghi. copied: tóm tắt nhanh, câu chép nguyên */
export function findSources(n: Lines, decisions: unknown[], given: (number | null)[], copied = false): Source[] {
  const list = decisions.map(d => String(d || '').trim()); if (!n.transcript.length || !list.some(Boolean)) return list.map(() => ({ q: null }));
  const said = copied ? null : indexSaid(n);
  return list.map((d, i) => {
    const q = !d ? null : said ? said.find(d, given[i] ?? null) : exactSaid(n, d, given[i] ?? null); if (!q) return { q: null, seen: n.transcript.length };
    const more = said ? said.more(d, q) : []; return { q: placeOf(n, q), ...(more.length ? { more: more.map(m => placeOf(n, m)) } : {}) };
  });
}
/** Biên bản có trước #394: mốc giờ đã lưu là của AI, trừ mốc app tự đoán theo chữ */
function givenTimes(n: Lines, e: Enhanced): (number | null)[] {
  let toks: string[][] | null = null; const cut = () => toks || (toks = n.transcript.map(l => tokens(l[1])));
  return e.decisions.map((d, i) => { const x = e.times?.decisions?.[i]; return typeof x === 'number' && x !== guessTime(n, String(d || ''), cut) ? x : null; });
}
const placeOk = (p: any) => !!p && typeof p === 'object' && [p.t, p.to, p.end, p.c].every(Number.isFinite) && typeof p.who === 'string' && (p.t >= 0 || [p.i, p.n, p.size].every(Number.isInteger));
const sourceOk = (s: any) => !!s && typeof s === 'object' && (s.q === null || placeOk(s.q)) && (s.more === undefined || (Array.isArray(s.more) && s.more.every(placeOk)));
/** Đủ và đúng dạng. File sao lưu sửa tay có thể mang dạng khác */
export const hasSources = (e: Enhanced) => Array.isArray(e.sources) && e.sources.length === (e.decisions || []).length && e.sources.every(sourceOk);
const made = new WeakMap<Enhanced, { lines: Note['transcript']; size: number; list: Source[] }>();
/** Câu gốc của từng quyết định. Chưa lưu thì tìm và nhớ trong bộ nhớ, không ghi vào ghi chú (keepSources ghi).
    size: đang ghi thì câu mới được chèn vào chính mảng đó */
export function sourcesOf(n: Lines, e: Enhanced): Source[] {
  if (hasSources(e)) return e.sources; const old = made.get(e); if (old && old.lines === n.transcript && old.size === n.transcript.length && old.list.length === (e.decisions || []).length) return old.list;
  const list = findSources(n, e.decisions || [], givenTimes(n, e), e.by?.provider === 'local'); made.set(e, { lines: n.transcript, size: n.transcript.length, list }); return list;
}
/** Ghi kết quả vào biên bản. Trả true khi có gì mới để lưu. Không có quyết định nào thì không ghi: mở xem không đổi ghi chú */
export function keepSources(n: Lines, e: Enhanced): boolean { if (hasSources(e) || !n.transcript.length || (!(e.decisions || []).length && !e.sources)) return false; e.sources = sourcesOf(n, e); return true; }

/* ---------- Từ chỗ đã lưu tới các dòng hiện nay ---------- */
const near = (a: number, b: number) => Math.abs(a - b) < 0.05;
/** Lời thoại sửa được sau khi lưu. Dòng còn giờ cũ là dòng đó, dù chữ hay người nói đã đổi. Tách người nói cắt dòng làm nhiều phần: lấy
    phần có nhiều chữ của quyết định nhất. Không còn dòng nào thì trả null. */
export function locate(n: Lines, p: Place, decision: string): Said | null {
  const L = n.transcript;
  if (p.t < 0) {
    let i = -1; L.forEach((l, k) => { if (flat(l[1]).slice(0, 60) === p.head && (i < 0 || Math.abs(k - p.i!) < Math.abs(i - p.i!))) i = k; });
    if (i < 0 && L.length === p.size && L[p.i!]) i = p.i!; if (i < 0) return null;
    let j = i; while (j - i < p.n! && L[j + 1]?.[0] === L[i]![0]) j++; return saidOf(n, i, j, p.c);
  }
  const at = L.map((l, i) => (typeof l[2] === 'number' && near(l[2], p.t) ? i : -1)).filter(i => i >= 0); if (!at.length) return null;
  const i = at.find(k => L[k]![0] === p.who) ?? at[0]!;
  const run = (a: number, last: number) => { let j = a; while (L[j + 1] && L[j + 1]![0] === L[a]![0] && lineTime(L[j + 1]!, j + 1) <= last + 0.05) j++; return j; };
  const whole = saidOf(n, i, run(i, p.to), p.c); if (whole.who === p.who || whole.end >= p.end - 0.5) return whole;
  const want = unique(wordsOf(decision)); const base = want.map(w => (w.num ? 2 : 1)); let best = whole; let most = -1;
  for (let a = i; a < L.length && lineTime(L[a]!, a) < p.end - 0.05;) { const j = run(a, p.end - 0.1); const s = saidOf(n, a, j); const m = match(want, base, { i: a, j, words: wordsOf(s.text), at: s.at, end: s.end }); if (m.score > most) { most = m.score; best = { ...s, c: m.c }; } a = j + 1; }
  return best;
}
export interface Quote { q: Said | null; more: Said[]; edited: boolean; ok: boolean }
const again = new WeakMap<Source, { lines: string; q: Said | null; more: Said[] }>();
/** Câu gốc để hiện. Dòng đã lưu không còn (xoá dòng, chép lại lời thoại) thì tìm lại, không lưu: xoá dòng còn Hoàn tác được */
export function quoteOf(n: Lines, e: Enhanced, i: number): Quote {
  const s: Source = sourcesOf(n, e)[i] || { q: null }; const d = String(e.decisions?.[i] || '').trim(); const own = { edited: !!s.edited, ok: !!s.ok && s.ok === d };
  const here = (p: Place) => locate(n, p, d); if (!s.q && (s.seen === undefined || s.seen === n.transcript.length)) return { q: null, more: [], ...own };
  const q = s.q && here(s.q); if (q) return { q, more: (s.more || []).map(here).filter((x): x is Said => !!x && (x.j < q.i || x.i > q.j)), ...own };
  const lines = `${n.transcript.length}|${JSON.stringify(n.transcript[0] || '')}|${d}`; let old = again.get(s);
  if (!old || old.lines !== lines) { const x = indexSaid(n); const found = x.find(d, s.q && s.q.t >= 0 ? Math.floor(s.q.t) : null); old = { lines, q: found, more: found ? x.more(d, found) : [] }; again.set(s, old); }
  return { q: old.q, more: old.more, ...own };
}
/** Giây bắt đầu câu gốc của từng quyết định, cho cờ trên dải và trên trang biên bản. null: không có câu gốc hay lời thoại không có giờ */
export const sourceTimes = (n: Lines, e: Enhanced): (number | null)[] => { const timed = hasTimes(n); return (e.decisions || []).map((_, i) => (timed ? quoteOf(n, e, i).q?.at ?? null : null)); };

/** Nhiều nhất 160 ký tự quanh phần khớp, cắt ở đầu chữ */
export const QUOTE_MAX = 160;
export function clip(s: Pick<Said, 'text' | 'c'>, max = QUOTE_MAX): { text: string; cut: boolean } {
  const x = s.text; if (x.length <= max) return { text: x, cut: false }; const room = max - 2;
  let a = Math.max(0, Math.min(x.length - room, s.c - (room >> 1))); if (a > 0) { const sp = x.indexOf(' ', a); if (sp >= 0 && sp - a < 24) a = sp + 1; }
  let b = Math.min(x.length, a + room); if (b < x.length) { const sp = x.lastIndexOf(' ', b); if (sp > b - 24) b = sp; }
  return { text: `${a > 0 ? '…' : ''}${x.slice(a, b).trim()}${b < x.length ? '…' : ''}`, cut: true };
}
