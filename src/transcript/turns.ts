/* =====================================================================
   CHIA LỜI THOẠI CHÉP TỪ CẢ FILE THEO LƯỢT NÓI (#389). Mỗi track của bản ghi hai kênh được gửi riêng, nên lượt của người kia là im lặng ở track này.
   whisper-server chạy với VAD: im lặng bị cắt bỏ trước khi nghe, nên một segment có thể chứa lời trước và sau lượt của người kia.
   Mốc của segment đã được đổi về mốc trong file, còn mốc của từng token (words) là mốc trong âm thanh đã cắt im lặng: giữa hai token không có
   khoảng trống nào để dựa vào. Vì vậy chỗ chia tính từ âm thanh:
   1. Tìm các khoảng track này im mà người kia nói (Turns.gaps).
   2. Segment vắt qua một khoảng như vậy: đo tiếng nói của track này trước và sau khoảng đó, rồi chia các token theo cùng tỉ lệ.
   Segment không vắt qua lượt của người kia thì giữ nguyên, kể cả khi người nói nghỉ lâu. Thuần, không DOM.
   ===================================================================== */
import { cjkEdge, hasCjk } from '../core/cjk';
import { HOP, MIN_RMS, MIN_SPEECH_HOPS, SEG_RATE, type Track } from './segmenter';

/** Tiếng nói to hơn nền ít nhất chừng này lần (như segmenter.ts) */
const SNR = 3;
/** Nền của track: mức mà chừng này phần số bước không vượt quá */
const FLOOR_SHARE = 0.1;
/** Khoảng im ngắn tới chừng này bước (khoảng 100 ms) thì VAD không cắt */
const KEPT_HOPS = 3;
/** Im từ chừng này bước (khoảng 0,5 giây) mà người kia nói thì là hết lượt */
const TURN_HOPS = 16;
/** Im ngắn hơn thế, từ chừng này bước (khoảng 0,3 giây), khi hai người nói chồng nhau: chỉ chia ở chỗ có dấu câu, để không cắt giữa câu */
const SHORT_HOPS = 10;
/** Chừa lại chừng này bước ở hai mép khoảng im, cho âm đầu và âm cuối nhỏ tiếng */
const EDGE_HOPS = 3;
/** Người nói đổi lượt ở cuối câu: chỗ có dấu câu được coi là gần hơn chừng này giây */
const MARK_NEAR = 0.3, END_NEAR = 0.6;
/** Ít tiếng hơn chừng này giây ở một bên khoảng im thì bên đó có thể không có chữ nào: mốc của whisper lệch cỡ này */
const MIN_SIDE = 0.2;
const at = (hop: number) => hop * HOP / SEG_RATE;

/** RMS của từng bước HOP mẫu */
export function hopLevels(samples: number, sample: (i: number) => number): Float32Array {
  const out = new Float32Array(Math.ceil(samples / HOP));
  for (let h = 0; h < out.length; h++) { let e = 0; const to = Math.min(samples, (h + 1) * HOP); for (let i = h * HOP; i < to; i++) { const v = sample(i); e += v * v; } out[h] = Math.sqrt(e / HOP); }
  return out;
}
/** Bước nào có tiếng nói */
export function speech(levels: Float32Array): Uint8Array {
  const floor = levels.slice().sort()[Math.floor(levels.length * FLOOR_SHARE)] || 0; const min = Math.max(MIN_RMS, floor * SNR);
  return Uint8Array.from(levels, v => (v > min ? 1 : 0));
}

/** Lượt nói của một track. gaps: các khoảng (giây) track này im mà người kia nói trong đó; sure: im đủ lâu để là hết lượt */
export class Turns {
  readonly gaps: [from: number, to: number, sure: boolean][] = [];
  /** Số bước có tiếng, cộng dồn. Khoảng nghỉ rất ngắn giữa hai chữ cũng tính, vì VAD giữ lại nó */
  private sum: Uint32Array;
  constructor(own: Uint8Array, other: Uint8Array) {
    const kept = own.slice(); this.sum = new Uint32Array(own.length + 1);
    for (let i = 0; i < own.length;) {
      if (own[i]) { i++; continue; }
      let j = i; let heard = 0; while (j < own.length && !own[j]) heard += other[j++] || 0;
      if (j - i <= KEPT_HOPS) kept.fill(1, i, j);
      if (j - i >= SHORT_HOPS && heard >= MIN_SPEECH_HOPS) this.gaps.push([at(i ? i + EDGE_HOPS : 0), at(j < own.length ? j - EDGE_HOPS : j), j - i >= TURN_HOPS]);
      i = j;
    }
    kept.forEach((v, i) => { this.sum[i + 1] = this.sum[i] + v; });
  }
  /** Giây có tiếng của track này trong khoảng [from, to) */
  voiced(from: number, to: number): number {
    const hop = (t: number) => Math.min(this.sum.length - 1, Math.max(0, Math.round(t * SEG_RATE / HOP)));
    return Math.max(0, at(this.sum[hop(to)] - this.sum[hop(from)]));
  }
}
/** Lượt nói của hai track, từ mức âm của từng bước (đã tắt tiếng lọt vào) */
export function turnsOf(levels: Record<Track, Float32Array>): Record<Track, Turns> {
  const me = speech(levels.me), them = speech(levels.them);
  return { me: new Turns(me, them), them: new Turns(them, me) };
}

interface Word { word: string; start: number; end: number }
/** Token của segment kèm mốc. Server không trả words (hay words không ghép lại thành text): chia đều theo độ dài chữ */
function wordsOf(s: any): Word[] {
  const text = String(s.text || ''); const w: any[] = Array.isArray(s.words) ? s.words.filter((x: any) => x && String(x.word || '')) : [];
  if (w.length && w.map(x => x.word).join('').trim() === text.trim() && w.every(x => Number.isFinite(+x.start) && Number.isFinite(+x.end))) return w.map(x => ({ word: String(x.word), start: +x.start, end: +x.end }));
  let n = 0; return (hasCjk(text) ? [...text] : text.match(/\s*\S+/g) || []).map(word => { const start = n; n += word.length; return { word, start, end: n }; });
}
const text = (w: Word[]) => w.map(x => x.word).join('');
/** Token đầu tiên của phần sau, khi track này nói `before` giây trước chỗ chia và `after` giây sau đó. 0 khi không có chỗ chia. Một bên chỉ có một chút tiếng thì
    chỉ chia ở chỗ có dấu câu gần đó: whisper hay để chữ đầu của lượt sau ở cuối segment ("… chiều nay, ngân" / "sách …") */
function cutAt(words: Word[], before: number, after: number, sure: boolean): number {
  const from = words[0].start; const perSec = (words[words.length - 1].end - from) / (before + after); const want = from + before * perSec;
  const slight = !sure || Math.min(before, after) < MIN_SIDE; let best = 0, bestOff = slight ? 0 : Infinity, said = words[0].word;
  for (let i = 1; i < words.length; i++) {
    const w = words[i].word;
    if ((/^\s/.test(w) || cjkEdge(said, w)) && /[\p{L}\p{N}]/u.test(w)) {
      const mark = /[.?!…。？！]["'”’)]*$/u.test(said) ? END_NEAR : /[,;:，、]$/u.test(said) ? MARK_NEAR : 0;
      const off = Math.abs(words[i].start - want) - mark * perSec; if (off < bestOff) { best = i; bestOff = off; }
    }
    said += w;
  }
  return best;
}

/** Chia các segment vắt qua lượt của người kia, và kẹp mốc của segment ra ngoài lượt đó (phụ đề không kéo dài qua lời người kia).
    data: verbose_json với mốc tính từ đầu file. */
export function splitTurns(data: any, turns?: Turns): any {
  if (!turns?.gaps.length || !Array.isArray(data?.segments)) return data;
  return { ...data, segments: data.segments.flatMap((s: any) => pieces(s, turns, 0)) };
}
function pieces(s: any, t: Turns, next: number): any[] {
  const from = +s.start, to = +s.end; if (!(to > from)) return [s];
  for (let k = next; k < t.gaps.length; k++) {
    const [a, b, sure] = t.gaps[k]; if (b <= from) continue; if (a >= to) break;
    const before = t.voiced(from, a), after = t.voiced(b, to);
    // Không có tiếng nào của track này ở hai bên: mốc của segment không đáng tin, giữ nguyên
    if (Math.max(before, after) < MIN_SIDE) continue;
    const head = (x: any) => ({ ...x, offsets: undefined, end: Math.max(from, a) }), tail = (x: any) => ({ ...x, offsets: undefined, start: Math.min(to, b) });
    const words = before && after ? wordsOf(s) : []; const cut = words.length ? cutAt(words, before, after, sure) : 0;
    if (!cut && !sure) continue;
    if (!cut) return before >= after ? [head(s)] : pieces(tail(s), t, k + 1);
    const own = Array.isArray(s.words); const part = (w: Word[]) => ({ ...s, text: text(w), ...(own ? { words: w } : {}) });
    return [head(part(words.slice(0, cut))), ...pieces(tail(part(words.slice(cut))), t, k + 1)];
  }
  return [s];
}
