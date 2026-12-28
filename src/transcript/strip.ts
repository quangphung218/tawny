import type { TranscriptLine } from '../data/types';

/* ---------- Dải cuộc họp (#351): cột sóng, chương và cờ quyết định ----------
   Hàm thuần, không đụng DOM. Dùng cho trang biên bản (export/minutes-page.ts), dải trên ghi chú (#351) và Trang chủ (#352).
   Chiều cao của cột là số từ nói trong lát thời gian đó, không phải độ to. Lời thoại không có mốc giờ (nhập từ .txt) thì mọi hàm
   trả rỗng: nơi gọi vẽ hàng chấm phẳng.
   Đọc lời thoại một lần bằng readTalk() rồi đưa kết quả cho bars() và chapters(): đếm từ là phần tốn thời gian nhất. */

/** Người dùng app trong lời thoại */
const ME = 'me';
/** Người nói nhiều nhất lát đó gấp chưa tới chừng này lần thì bạn và người khác được coi là nói ngang nhau */
const EVEN = 1.5;
/** Chương luôn tính với 100 lát, không theo bề rộng cửa sổ: mọi cỡ cửa sổ hiện cùng tên và cùng giờ */
export const CHAPTER_SLICES = 100;
/** Một người dẫn chương khi nói từ 60% số từ */
const LEAD = 0.6;
/** Chương ngắn hơn chừng này lát thì nhập vào chương kề */
const MIN_SLICES = 4;
/** Ranh giới chương dời tối đa chừng này lát để về đúng chỗ đổi người: 2 lát do xét chung với lát kề, 3 lát do nhập đoạn ngắn */
const SHIFT = 5;
/** Khoảng im lặng từ chừng này lát và chừng này giây thì không thuộc chương nào */
const GAP_SLICES = 3;
const GAP_SECONDS = 30;
/** Tốc độ nói để đoán câu dài bao lâu khi dòng không có giờ kết thúc (từ mỗi giây) */
const WORDS_PER_SECOND = 3;

/** Lát thời gian: số từ của từng người nói */
interface Slice { words: number; by: Map<string, number> }

const WORD = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]|[\p{L}\p{N}][\p{L}\p{M}\p{N}'’]*/gu;
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;
/** Dấu cách, xuống dòng và các khoảng trắng Unicode, như \s */
const isSpace = (c: number) => c === 32 || (c >= 9 && c <= 13) || (c >= 160 && (c === 160 || c === 0x1680 || (c >= 0x2000 && c <= 0x200a) || c === 0x2028 || c === 0x2029 || c === 0x202f || c === 0x205f || c === 0x3000 || c === 0xfeff));
/** Số từ của câu. Chữ Hán và kana không có dấu cách: hai chữ tính là một từ. Một vòng lặp, không tạo mảng: hàm này chạy cho mọi dòng */
function countWords(s: string): number {
  let spaced = 0; let inWord = false; let far = false;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); if (c >= 0x2e80) far = true; if (isSpace(c)) inWord = false; else if (!inWord) { inWord = true; spaced++; } }
  // Mọi chữ Hán và kana đều từ U+2E80 trở đi: câu không có ký tự nào tới đó thì khỏi tìm
  if (!far || !CJK.test(s)) return spaced;
  let n = 0; for (const [w] of s.matchAll(WORD)) n += CJK.test(w) ? 0.5 : 1;
  return n;
}

interface Timed { who: string; from: number; to: number; words: number }
/** Lời thoại đã đếm từ, và độ dài của dải (giây) dùng chung cho cột, chương và cờ. Không dòng nào có mốc giờ thì seconds là 0. */
export interface Talk { readonly lines: readonly Timed[]; readonly seconds: number }
/** duration: độ dài file ghi âm (giây), 0 khi không có. Dải dài bằng file đó khi mọi dòng bắt đầu trong file; không thì tới hết dòng cuối. */
export function readTalk(transcript: TranscriptLine[], duration = 0): Talk {
  const lines: Timed[] = [];
  for (const [who, text, t, end] of transcript) {
    if (typeof t !== 'number' || !Number.isFinite(t) || t < 0) continue;
    const words = countWords(String(text || ''));
    lines.push({ who, from: t, to: typeof end === 'number' && end > t ? end : t + Math.max(1, words / WORDS_PER_SECOND), words });
  }
  const seconds = lines.length && duration > 0 && lines.every(l => l.from <= duration) ? duration : lines.reduce((m, l) => Math.max(m, l.to), 0);
  return { lines, seconds };
}

/** Dải chia thành `count` lát bằng nhau. Từ của một dòng rải đều từ lúc bắt đầu tới lúc kết thúc. Không dòng nào có mốc giờ thì rỗng. */
function slice({ lines, seconds: total }: Talk, count: number): { slices: Slice[]; step: number } {
  if (!lines.length || count < 1) return { slices: [], step: 0 };
  const step = total / count;
  const slices: Slice[] = Array.from({ length: count }, () => ({ words: 0, by: new Map() }));
  for (const { who, from, to: end, words } of lines) {
    if (!words) continue;
    const to = Math.min(end, total); const a = Math.min(count - 1, Math.floor(from / step)); const b = Math.min(count - 1, Math.max(a, Math.ceil(to / step) - 1));
    for (let i = a; i <= b; i++) {
      const part = a === b ? words : words * Math.max(0, Math.min(to, (i + 1) * step) - Math.max(from, i * step)) / (to - from);
      if (!part) continue;
      const s = slices[i]!; s.words += part; s.by.set(who, (s.by.get(who) || 0) + part);
    }
  }
  return { slices, step };
}

/** Người nói nhiều nhất và số từ của người đó */
function top(by: Map<string, number>): [who: string, words: number] {
  let who = ''; let most = 0; for (const [id, w] of by) if (w > most) { who = id; most = w; }
  return [who, most];
}

export interface Bar {
  /** 0 tới 1. Lát không ai nói là 0: vẽ một chấm */
  height: number;
  /** Người nói nhiều từ nhất, '' khi không ai nói */
  who: string;
  /** Bạn và người khác nói gần bằng nhau: nửa trên là người khác (who), nửa dưới là bạn. Chiều cao 0 tới 1 của từng nửa */
  split?: { up: number; down: number };
}
/** Cột của dải, mỗi lát một cột. Không có mốc giờ thì mảng rỗng. */
export function bars(talk: Talk, count: number): Bar[] {
  const { slices } = slice(talk, count);
  // So với lát ở mức 95%, không so với lát cao nhất: một đoạn chép lời lặp chữ không làm mọi cột khác thấp đi
  const sorted = slices.map(s => s.words).filter(Boolean).sort((a, b) => a - b);
  const full = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] || 1;
  const high = (w: number) => Math.min(1, w / full);
  return slices.map(({ words, by }) => {
    const [who] = top(by); if (!who) return { height: 0, who: '' };
    const me = by.get(ME) || 0; const others = words - me;
    if (!me || !others || Math.max(me, others) / Math.min(me, others) >= EVEN) return { height: high(words), who };
    const [other] = top(new Map([...by].filter(([id]) => id !== ME)));
    return { height: high(words), who: other, split: { up: high(others), down: high(me) } };
  });
}

export interface Chapter {
  /** Giây bắt đầu và kết thúc */
  from: number; to: number;
  /** Người nói từ 60% số từ của chương; null là trao đổi */
  who: string | null;
}
interface Run { a: number; b: number; who: string | null }
/** Các chương theo thứ tự thời gian. Khoảng im lặng dài nằm giữa hai chương, không thuộc chương nào. */
export function chapters(talk: Talk): Chapter[] {
  const { slices, step } = slice(talk, CHAPTER_SLICES);
  /** Người dẫn các lát a..b; b không tính */
  const leader = (a: number, b: number): string | null => {
    const by = new Map<string, number>(); let words = 0;
    for (let i = a; i < b; i++) for (const [id, w] of slices[i]!.by) { by.set(id, (by.get(id) || 0) + w); words += w; }
    const [who, most] = top(by); return words && most / words >= LEAD ? who : null;
  };
  const out: Run[] = [];
  for (const [start, end] of talks(slices, step)) {
    // Mỗi lát xét cùng hai lát hai bên: một câu chen ngang không cắt đôi chương
    let runs: Run[] = [];
    for (let i = start; i < end; i++) runs.push({ a: i, b: i + 1, who: leader(Math.max(start, i - 2), Math.min(end, i + 3)) });
    runs = join(runs);
    while (runs.length > 1) {
      const i = runs.reduce((k, r, j) => (r.b - r.a < runs[k]!.b - runs[k]!.a ? j : k), 0); if (runs[i]!.b - runs[i]!.a >= MIN_SLICES) break;
      const len = (r?: Run) => (r ? r.b - r.a : -1); const j = len(runs[i - 1]) >= len(runs[i + 1]) ? i - 1 : i;
      const [x, y] = [runs[j]!, runs[j + 1]!]; runs.splice(j, 2, { a: x.a, b: y.b, who: leader(x.a, y.b) }); runs = join(runs);
    }
    settle(runs, slices);
    // Tên tính lại trên đúng các lát của chương, để luật 60% đúng với chương hiện ra
    out.push(...join(runs.map(r => ({ ...r, who: leader(r.a, r.b) }))));
  }
  return out.map(r => ({ from: r.a * step, to: r.b * step, who: r.who }));
}
/** Xét chung với lát kề làm đoạn nói liền (nhiều từ) lấn sang đoạn trao đổi (ít từ) tới 2 lát. Dời từng ranh giới tới chỗ có ít lát nằm
    sai bên nhất. Bằng nhau thì chương của một người ngắn hơn: giờ hiện ra là lúc người đó nói liền. */
function settle(runs: Run[], slices: Slice[]) {
  // Nói liền: từ 60% số từ của lát, và từ nửa mức trung bình của người đó trong chương. Lát trao đổi thưa có thể tình cờ nghiêng về một người
  const usual = runs.map(r => { let w = 0; if (r.who !== null) for (let i = r.a; i < r.b; i++) w += slices[i]!.by.get(r.who) || 0; return w / (r.b - r.a); });
  const steady = (i: number, k: number) => { const s = slices[i]!; const w = s.by.get(runs[k]!.who!) || 0; return w > 0 && w >= s.words * LEAD && w >= usual[k]! / 2; };
  /** Lát i nằm trong chương k là sai bên, khi chương kề là j */
  const wrong = (i: number, k: number, j: number) => (runs[k]!.who === null ? runs[j]!.who !== null && steady(i, j) : !steady(i, k));
  for (let k = 1; k < runs.length; k++) {
    const x = runs[k - 1]!; const y = runs[k]!; const from = Math.max(x.a + MIN_SLICES, y.a - SHIFT); const to = Math.min(y.b - MIN_SLICES, y.a + SHIFT); if (from >= to) continue;
    let best = y.a; let least = Infinity;
    for (let c = from; c <= to; c++) {
      let bad = 0; for (let i = from; i < to; i++) if (i < c ? wrong(i, k - 1, k) : wrong(i, k, k - 1)) bad++;
      if (bad < least || (bad === least && y.who !== null)) { least = bad; best = c; }
    }
    x.b = y.a = best;
  }
}
/** Nối các đoạn kề nhau cùng người dẫn */
function join(runs: Run[]): Run[] {
  const out: Run[] = [];
  for (const r of runs) { const last = out[out.length - 1]; if (last && last.who === r.who) last.b = r.b; else out.push({ ...r }); }
  return out;
}
/** Các đoạn có người nói, cắt ở khoảng im lặng dài và bỏ im lặng ở hai đầu */
function talks(slices: Slice[], step: number): [from: number, to: number][] {
  const out: [number, number][] = []; const gap = Math.max(GAP_SLICES, GAP_SECONDS / step);
  slices.forEach((s, i) => {
    if (!s.words) return;
    const last = out[out.length - 1]; if (last && i - last[1] < gap) last[1] = i + 1; else out.push([i, i + 1]);
  });
  return out;
}

/** Cờ gần nhau hơn chừng này px thì thành một cờ */
export const FLAG_GAP = 36;
export interface Flag { /** px từ đầu dải */ x: number; /** giây của quyết định đầu tiên trong cờ */ t: number; /** số thứ tự các quyết định, từ 1, tăng dần */ numbers: number[] }
/** Cờ của các quyết định trên dải rộng `width` px. times[i] là giây của quyết định i + 1; quyết định không có giờ thì không có cờ. */
export function flags(times: readonly (number | null | undefined)[], duration: number, width: number, gap = FLAG_GAP): Flag[] {
  if (!(duration > 0) || !(width > 0)) return [];
  const at = times.flatMap((t, i) => (typeof t === 'number' && Number.isFinite(t) && t >= 0 ? [{ t, x: Math.min(1, t / duration) * width, n: i + 1 }] : [])).sort((a, b) => a.t - b.t || a.n - b.n);
  const out: Flag[] = [];
  for (const { t, x, n } of at) { const last = out[out.length - 1]; if (last && x - last.x < gap) last.numbers.push(n); else out.push({ x, t, numbers: [n] }); }
  for (const f of out) f.numbers.sort((a, b) => a - b);
  return out;
}
/** Chữ trên cờ: "2", "2–3", "1, 3–5" */
export function flagLabel(numbers: readonly number[]): string {
  const runs: [number, number][] = [];
  for (const n of numbers) { const last = runs[runs.length - 1]; if (last && n === last[1] + 1) last[1] = n; else runs.push([n, n]); }
  return runs.map(([a, b]) => (a === b ? `${a}` : `${a}–${b}`)).join(', ');
}
