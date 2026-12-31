/* =====================================================================
   CHIA ĐOẠN TIẾNG NÓI CHO LỜI THOẠI TRỰC TIẾP (#61). Thuần: nhận mẫu 16 kHz, trả các đoạn đã đóng; transcript/live.ts gửi
   từng đoạn cho whisper-server. Luật theo Minuta (local_asr.rs Segmenter): bước 32 ms; mở đoạn lùi 256 ms trước bước có tiếng
   đầu tiên; đóng sau 800 ms im; bỏ đoạn có dưới 192 ms tiếng.
   Nói liền mạch (#330): đoạn đã có 2 giây mà người nói nghỉ 400 ms thì cắt ngay, để chữ của câu không phải chờ câu sau.
   Đoạn mở từ 6 giây thì cắt ở khoảng nghỉ dài nhất đã có, đoạn càng dài thì khoảng nghỉ cần càng ngắn.
   Tới 7,5 giây mà không có khoảng nghỉ nào thì cắt ở chỗ nhỏ tiếng nhất; đoạn sau lặp lại phần cuối đoạn trước (overlap) để không
   mất chữ nằm ở chỗ cắt, transcript/live.ts bỏ chữ lặp.
   Tiếng hay im theo RMS của bước so với sàn tiếng ồn tự học (chỉ học ở bước im), không thấp hơn MIN_RMS.
   Một Segmenter nghe một kênh (#287). Track "Bạn" của bản ghi hai kênh có thêm Bleed: bước chỉ có tiếng người khác lọt vào micro
   thì tính là im, và bị tắt tiếng trong đoạn. Bleed đổi kết luận khi nghe thêm, nên đoạn đang mở được tính lại ở mỗi bước.
   ===================================================================== */
import type { Bleed } from './bleed';

export const SEG_RATE = 16000;
/** Mẫu mỗi bước (32 ms ở 16 kHz) */
export const HOP = 512;
/** Số bước lùi lại khi mở đoạn (256 ms) */
export const PRE_HOPS = 8;
/** Số bước im liên tiếp thì đóng đoạn (800 ms) */
export const CLOSE_HOPS = 25;
/** Đoạn có ít hơn chừng này bước có tiếng thì bỏ (192 ms) */
export const MIN_SPEECH_HOPS = 6;
const hops = (sec: number) => Math.round(sec * SEG_RATE / HOP);
/** Đoạn mở từ chừng này thì tìm khoảng nghỉ để cắt (6 giây) */
export const SOFT_HOPS = hops(6);
/** Đoạn dài nhất (7,5 giây): không có khoảng nghỉ thì cắt ở chỗ nhỏ tiếng nhất */
export const MAX_HOPS = hops(7.5);
/** Khoảng nghỉ ngắn nhất được cắt: 400 ms khi đoạn vừa tới 6 giây, giảm dần còn 200 ms từ 7 giây */
const PAUSE_FROM = hops(0.4), PAUSE_TO = hops(0.2), PAUSE_EASE = hops(1);
/** Phần đầu sau khi cắt không ngắn hơn chừng này: đoạn quá ngắn thì whisper nghe kém */
const MIN_PART = hops(2);
/** Cắt không có khoảng nghỉ: tìm chỗ nhỏ tiếng nhất trong chừng này giây cuối, chừa lại một ít sau chỗ cắt */
const HARD_SEARCH = hops(4), HARD_TAIL = hops(0.5);
/** Phần âm thanh lặp lại ở đầu đoạn sau khi cắt không có khoảng nghỉ (khoảng 1 giây, chừng 3–4 chữ) */
export const OVERLAP_HOPS = hops(1);
/** Im ở cuối đoạn giữ lại khi đóng vì im (256 ms), phần im còn lại bỏ để whisper không bịa chữ trên tiếng ồn */
const TAIL_HOPS = 8;
/** RMS tối thiểu để tính là tiếng nói; sàn tiếng ồn nhân SNR cao hơn thì dùng sàn */
export const MIN_RMS = 0.01;
const SNR = 3;
/** Người nói liên tục vẫn có chỗ ngắt hơi trong chừng này bước (1 giây) */
const FLOOR_HOPS = hops(1);

/** 'me': micro, tiếng của người dùng. 'them': âm thanh của máy, tiếng của người khác */
export type Track = 'me' | 'them';
/** Đoạn đã đóng: start là giây tính từ mẫu đầu tiên đưa vào (tức mốc trong file ghi, vì lúc tạm dừng không đưa mẫu).
    pcm: mẫu 16 kHz của kênh đang nghe. track: kênh nào, chỉ có ở bản ghi hai kênh.
    joined: nối liền đoạn ngay trước (cắt giữa lời đang nói, không có 800 ms im ở giữa).
    clipped: cắt khi đang nói, không có khoảng nghỉ; chữ cuối có thể bị cụt, đoạn sau lặp lại phần này.
    overlap: số giây ở đầu đoạn đã có trong đoạn trước.
    brief: tiếng nói ngắn tới mức đứng riêng thì đã bị bỏ (tiếng gõ bàn, tiếng ho); giữ vì có thể là phần cuối của lời đang nói.
    again: gửi lại đoạn mà request trước đã có (live.ts): không tính thêm lần nữa vào phiếu ngôn ngữ và tốc độ của model. */
export interface Segment { start: number; pcm: Float32Array; track?: Track; joined?: boolean; clipped?: boolean; overlap?: number; brief?: boolean; again?: boolean }

const rms = (a: Float32Array) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * a[i]; return Math.sqrt(s / Math.max(1, a.length)); };
function concat(parts: Float32Array[]) { const n = parts.reduce((s, p) => s + p.length, 0); const out = new Float32Array(n); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; }

/** loud: đủ to để là tiếng nói; speech: loud và không phải tiếng lọt vào */
interface Hop { pcm: Float32Array; level: number; loud: boolean; speech: boolean }
interface Open { start: number; hops: Hop[]; speech: number; quiet: number; joined: boolean; overlap: number }

/** Tắt tiếng các bước cách mọi bước có tiếng của người dùng hơn PRE_HOPS bước (tiếng lọt vào giữa hai câu) */
function muted(part: Hop[]): Float32Array[] {
  return part.map((h, i) => (part.slice(Math.max(0, i - PRE_HOPS), i + PRE_HOPS + 1).some(x => x.speech) ? h.pcm : new Float32Array(HOP)));
}

export class Segmenter {
  private hop = 0; // số bước đã xử lý
  private rest: Float32Array = new Float32Array(0); private restRef: Float32Array | null = null;
  private pre: Hop[] = [];
  private cur: Open | null = null;
  /** Bước bắt đầu im của khoảng nghỉ vừa cắt; tiếng tới trước khi im đủ 800 ms vẫn thuộc cùng lời nói */
  private cutAt = -Infinity;
  private floor = 0.003; private levels: number[] = [];
  /** echo: tìm tiếng của kênh kia lọt vào kênh này; có thì push phải nhận cả kênh kia */
  constructor(private track?: Track, private echo?: Bleed) {}

  /** Giây đã đưa vào */
  get seconds() { return (this.hop * HOP + this.rest.length) / SEG_RATE; }
  /** Giây bắt đầu của đoạn đang mở */
  get openStart(): number | null { return this.cur ? this.cur.start : null; }
  /** Phần đang nói, chưa đóng thành đoạn; null khi tiếng còn quá ngắn, có thể bị bỏ */
  get speaking(): { from: number; to: number; joined: boolean } | null {
    const c = this.cur; if (!c || (!c.joined && c.speech < MIN_SPEECH_HOPS)) return null;
    return { from: c.start + c.overlap * HOP / SEG_RATE, to: c.start + (c.hops.length - c.quiet) * HOP / SEG_RATE, joined: c.joined };
  }
  /** Đang có đoạn mở */
  get isOpen() { return !!this.cur; }

  /** Đưa thêm mẫu (độ dài bất kỳ); trả các đoạn vừa đóng. ref: kênh kia, cùng độ dài với pcm, chỉ dùng để tìm tiếng lọt vào. */
  push(pcm: Float32Array, ref: Float32Array | null = null): Segment[] { return this.take(pcm, ref); }
  /** Chừng này mẫu đã mất (#404): im lặng thế chỗ để mốc không lệch. Không phải tiếng nền của micro nên không dùng để học sàn tiếng ồn. */
  skip(samples: number, ref: boolean): Segment[] { return this.take(new Float32Array(samples), ref ? new Float32Array(samples) : null, true); }
  private take(pcm: Float32Array, ref: Float32Array | null, lost = false): Segment[] {
    const out: Segment[] = [];
    const m = this.rest.length ? concat([this.rest, pcm]) : pcm;
    const r = ref ? (this.restRef && this.restRef.length ? concat([this.restRef, ref]) : ref) : null;
    let i = 0;
    for (; i + HOP <= m.length; i += HOP) {
      const seg = this.step(m.subarray(i, i + HOP).slice(), r ? r.subarray(i, i + HOP) : null, lost);
      if (seg) out.push(seg);
    }
    this.rest = m.slice(i); this.restRef = r ? r.slice(i) : null;
    return out;
  }

  private step(pcm: Float32Array, ref: Float32Array | null, lost: boolean): Segment | null {
    const level = rms(pcm);
    const loud = level > Math.max(MIN_RMS, this.floor * SNR);
    if (!loud && !lost) this.floor = this.floor * 0.95 + this.noise(level) * 0.05;
    if (this.echo && ref) this.echo.push(pcm, ref);
    const at = this.hop++; const speech = loud && (!this.echo || this.echo.own(at)); const h: Hop = { pcm, level, loud, speech };
    const c = this.cur;
    if (!c) {
      if (speech) {
        this.cur = { start: (at - this.pre.length) * HOP / SEG_RATE, hops: [...this.pre, h], speech: 1, quiet: 0, joined: at - this.cutAt < CLOSE_HOPS, overlap: 0 };
        this.pre = [];
      } else {
        this.pre.push(h); if (this.pre.length > PRE_HOPS) this.pre.shift();
      }
      return null;
    }
    c.hops.push(h);
    if (speech) { c.speech++; c.quiet = 0; } else c.quiet++;
    this.recheck(c);
    if (c.quiet >= CLOSE_HOPS) return this.close(c.quiet - TAIL_HOPS);
    return this.cutLong(c);
  }

  /** Mức để học sàn tiếng ồn. Bản ghi hai kênh: mức nhỏ nhất trong FLOOR_HOPS bước gần nhất, vì tiếng lọt vào nhỏ mà kéo dài sẽ đẩy sàn
      lên và che giọng của người dùng. Tiếng ồn đều thì mức nhỏ nhất vẫn bằng tiếng ồn. */
  private noise(level: number): number {
    if (!this.track) return level;
    this.levels.push(level); if (this.levels.length > FLOOR_HOPS) this.levels.shift();
    return Math.min(...this.levels);
  }

  /** Hỏi lại Bleed về mọi bước của đoạn đang mở, rồi bỏ phần đầu chỉ có tiếng lọt vào */
  private recheck(c: Open) {
    if (!this.echo?.found) return;
    const first = this.hop - c.hops.length; let from = -1;
    c.speech = 0; c.quiet = 0;
    c.hops.forEach((h, i) => {
      h.speech = h.loud && this.echo!.own(first + i);
      if (h.speech) { c.speech++; c.quiet = 0; if (from < 0) from = i; } else c.quiet++;
    });
    const drop = from - PRE_HOPS;
    if (drop > 0 && !c.overlap) { c.hops.splice(0, drop); c.start += drop * HOP / SEG_RATE; }
  }

  /** Đoạn đủ dài mà người nói chưa nghỉ đủ 800 ms: cắt ngay khi nghỉ PAUSE_FROM; không có thì từ 6 giây cắt ở khoảng nghỉ dài nhất, hết 7,5 giây
      thì cắt ở chỗ nhỏ tiếng nhất */
  private cutLong(c: Open): Segment | null {
    const n = c.hops.length; const said = n - c.quiet;
    // Giữ phần im ở cuối bằng lúc đóng vì im: nghỉ dài hơn 800 ms thì đoạn này có đúng âm thanh như khi đóng vì im, chỉ đóng sớm hơn
    if (said >= MIN_PART && c.quiet >= PAUSE_FROM) return this.split(c, said + TAIL_HOPS, 0);
    if (n < SOFT_HOPS) return null;
    const need = Math.max(PAUSE_TO, Math.round(PAUSE_FROM - (PAUSE_FROM - PAUSE_TO) * (n - SOFT_HOPS) / PAUSE_EASE));
    // Đang nghỉ: chờ nói tiếp hay đủ 800 ms im. Câu kết thúc bằng khoảng nghỉ thường thì đóng y như câu ngắn
    if (c.quiet && n < MAX_HOPS) return null;
    let best = 0; let bestLen = 0; let run = 0;
    for (let i = 0; i <= n; i++) {
      if (i < n && !c.hops[i].speech) { run++; continue; }
      // Khoảng nghỉ [i - run, i): cắt ở giữa. Bằng nhau thì lấy khoảng sau
      const mid = i - Math.ceil(run / 2);
      if (run >= need && run >= bestLen && mid >= MIN_PART) { best = mid; bestLen = run; }
      run = 0;
    }
    if (best) return this.split(c, best, 0);
    if (n < MAX_HOPS) return null;
    let low = Infinity; let cut = n - HARD_TAIL;
    for (let i = n - HARD_SEARCH; i <= n - HARD_TAIL; i++) {
      const e = c.hops[i - 1].level + c.hops[i].level + c.hops[i + 1].level;
      if (e <= low) { low = e; cut = i; }
    }
    return this.split(c, cut, OVERLAP_HOPS);
  }

  /** Cắt đoạn đang mở ở bước `cut`: trả phần đầu, phần sau (lùi lại `overlap` bước) mở tiếp hoặc thành phần lùi lại nếu chỉ có im */
  private split(c: Open, cut: number, overlap: number): Segment {
    const head = this.build({ ...c, hops: c.hops.slice(0, cut) });
    this.cutAt = this.hop - c.quiet;
    const rest = c.hops.slice(cut); const speech = rest.filter(h => h.speech).length;
    if (speech) this.cur = { start: c.start + (cut - overlap) * HOP / SEG_RATE, hops: c.hops.slice(cut - overlap), speech, quiet: c.quiet, joined: true, overlap };
    else { this.cur = null; this.pre = rest.slice(-PRE_HOPS); }
    return overlap ? { ...head, clipped: true } : head;
  }

  /** Đóng đoạn đang mở, bỏ `trim` bước ở cuối. Đoạn quá ít tiếng thì bỏ, trả null; phần nối tiếp của đoạn vừa cắt thì luôn giữ,
      vì đó là phần cuối của lời đang nói. */
  private close(trim: number): Segment | null {
    const c = this.cur; this.cur = null; if (!c) return null;
    const keep = Math.max(1, c.hops.length - Math.max(0, trim));
    // Bước im vừa bỏ ở cuối thành phần lùi lại của đoạn sau
    this.pre = c.hops.slice(keep).slice(-PRE_HOPS);
    if (!c.speech || (!c.joined && c.speech < MIN_SPEECH_HOPS)) return null;
    return this.build({ ...c, hops: c.hops.slice(0, keep) });
  }

  private build(c: Open, from = 0): Segment {
    const part = c.hops.slice(from);
    return {
      start: c.start + from * HOP / SEG_RATE, pcm: concat(this.echo?.found ? muted(part) : part.map(h => h.pcm)),
      ...(this.track ? { track: this.track } : {}), ...(c.joined ? { joined: true } : {}), ...(c.overlap ? { overlap: c.overlap * HOP / SEG_RATE } : {}), ...(c.speech < MIN_SPEECH_HOPS ? { brief: true } : {}),
    };
  }

  /** Đóng đoạn đang mở ngay (dừng, tạm dừng): bỏ phần im ở cuối như khi đóng vì im. Sau đó không giữ phần lùi lại:
      mẫu đưa vào sau lần này (tiếp tục sau tạm dừng) không liền với mẫu trước. */
  flush(): Segment | null {
    const c = this.cur;
    const seg = c ? this.close(Math.max(0, c.quiet - TAIL_HOPS)) : null;
    this.pre = []; this.cutAt = -Infinity;
    return seg;
  }
}

/** Ghép b vào sau a, b nối liền a (b.joined): bỏ phần b lặp lại, phần im đã bỏ ở giữa thay bằng mẫu 0 để mốc không lệch */
export function joinSegments(a: Segment, b: Segment): Segment {
  const gap = Math.round((b.start - a.start) * SEG_RATE) - a.pcm.length;
  const pcm = new Float32Array(a.pcm.length + gap + b.pcm.length); pcm.set(a.pcm); pcm.set(gap < 0 ? b.pcm.subarray(-gap) : b.pcm, a.pcm.length + Math.max(0, gap));
  return { ...a, clipped: b.clipped, brief: a.brief && b.brief, pcm };
}
