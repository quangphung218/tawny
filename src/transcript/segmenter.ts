/* =====================================================================
   CHIA ĐOẠN TIẾNG NÓI CHO LỜI THOẠI TRỰC TIẾP (#61). Thuần: nhận mẫu 16 kHz, trả các đoạn đã đóng; transcript/live.ts gửi
   từng đoạn cho whisper-server. Luật theo Minuta (local_asr.rs Segmenter): bước 32 ms; mở đoạn lùi 256 ms trước bước có tiếng
   đầu tiên; đóng sau 800 ms im; bỏ đoạn có dưới 192 ms tiếng; cắt ở 25 giây.
   Tiếng hay im theo RMS của bước so với sàn tiếng ồn tự học (chỉ học ở bước im), không thấp hơn MIN_RMS.
   ===================================================================== */
export const SEG_RATE = 16000;
/** Mẫu mỗi bước (32 ms ở 16 kHz) */
export const HOP = 512;
/** Số bước lùi lại khi mở đoạn (256 ms) */
export const PRE_HOPS = 8;
/** Số bước im liên tiếp thì đóng đoạn (800 ms) */
export const CLOSE_HOPS = 25;
/** Đoạn có ít hơn chừng này bước có tiếng thì bỏ (192 ms) */
export const MIN_SPEECH_HOPS = 6;
/** Đoạn dài nhất (25 giây) */
export const MAX_HOPS = Math.floor(25 * SEG_RATE / HOP);
/** Im ở cuối đoạn giữ lại khi đóng vì im (256 ms), phần im còn lại bỏ để whisper không bịa chữ trên tiếng ồn */
const TAIL_HOPS = 8;
/** RMS tối thiểu để tính là tiếng nói; sàn tiếng ồn nhân SNR cao hơn thì dùng sàn */
export const MIN_RMS = 0.01;
const SNR = 3;

/** Đoạn đã đóng: start là giây tính từ mẫu đầu tiên đưa vào (tức mốc trong file ghi, vì lúc tạm dừng không đưa mẫu).
    mic/sys: mẫu 16 kHz của kênh micro và kênh âm thanh máy (null khi chỉ ghi micro). */
export interface Segment { start: number; mic: Float32Array; sys: Float32Array | null }

const rms = (a: Float32Array) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * a[i]; return Math.sqrt(s / Math.max(1, a.length)); };
function concat(parts: Float32Array[]) { const n = parts.reduce((s, p) => s + p.length, 0); const out = new Float32Array(n); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; }

export class Segmenter {
  private hop = 0; // số bước đã xử lý
  private restMic: Float32Array = new Float32Array(0); private restSys: Float32Array | null = null;
  private pre: { mic: Float32Array; sys: Float32Array | null }[] = [];
  private cur: { start: number; mic: Float32Array[]; sys: (Float32Array | null)[]; speech: number; quiet: number } | null = null;
  private floor = 0.003;

  /** Giây đã đưa vào */
  get seconds() { return (this.hop * HOP + this.restMic.length) / SEG_RATE; }
  /** Đang có đoạn mở */
  get isOpen() { return !!this.cur; }

  /** Đưa thêm mẫu (độ dài bất kỳ); trả các đoạn vừa đóng. sys cùng độ dài với mic hoặc null. */
  push(mic: Float32Array, sys: Float32Array | null = null): Segment[] {
    const out: Segment[] = [];
    let m = this.restMic.length ? concat([this.restMic, mic]) : mic;
    let s = sys ? (this.restSys && this.restSys.length ? concat([this.restSys, sys]) : sys) : null;
    let i = 0;
    for (; i + HOP <= m.length; i += HOP) {
      const seg = this.step(m.subarray(i, i + HOP).slice(), s ? s.subarray(i, i + HOP).slice() : null);
      if (seg) out.push(seg);
    }
    this.restMic = m.slice(i); this.restSys = s ? s.slice(i) : null;
    m = new Float32Array(0); s = null;
    return out;
  }

  private step(mic: Float32Array, sys: Float32Array | null): Segment | null {
    const level = Math.max(rms(mic), sys ? rms(sys) : 0);
    const speech = level > Math.max(MIN_RMS, this.floor * SNR);
    if (!speech) this.floor = this.floor * 0.95 + level * 0.05;
    const at = this.hop++;
    let closed: Segment | null = null;
    if (!this.cur) {
      if (speech) {
        this.cur = { start: (at - this.pre.length) * HOP / SEG_RATE, mic: [...this.pre.map(p => p.mic), mic], sys: [...this.pre.map(p => p.sys), sys], speech: 1, quiet: 0 };
        this.pre = [];
      } else {
        this.pre.push({ mic, sys }); if (this.pre.length > PRE_HOPS) this.pre.shift();
      }
      return null;
    }
    const c = this.cur;
    c.mic.push(mic); c.sys.push(sys);
    if (speech) { c.speech++; c.quiet = 0; } else c.quiet++;
    if (c.quiet >= CLOSE_HOPS) closed = this.close(c.quiet - TAIL_HOPS);
    else if (c.mic.length >= MAX_HOPS) closed = this.close(0);
    return closed;
  }

  /** Đóng đoạn đang mở, bỏ `trim` bước ở cuối. Đoạn quá ít tiếng thì bỏ, trả null. */
  private close(trim: number): Segment | null {
    const c = this.cur; this.cur = null; if (!c) return null;
    const keep = Math.max(1, c.mic.length - Math.max(0, trim));
    // Bước im vừa bỏ ở cuối thành phần lùi lại của đoạn sau
    this.pre = c.mic.slice(keep).map((m, k) => ({ mic: m, sys: c.sys[keep + k] })).slice(-PRE_HOPS);
    if (c.speech < MIN_SPEECH_HOPS) return null;
    const hasSys = c.sys.some(x => x);
    return { start: c.start, mic: concat(c.mic.slice(0, keep)), sys: hasSys ? concat(c.sys.slice(0, keep).map((x, k) => x || new Float32Array(c.mic[k].length))) : null };
  }

  /** Bản chụp đoạn đang mở (cho bản xem trước), tối đa `maxSeconds` giây cuối; không có đoạn mở thì null */
  peek(maxSeconds = 25): Segment | null {
    const c = this.cur; if (!c) return null;
    const n = Math.min(c.mic.length, Math.ceil(maxSeconds * SEG_RATE / HOP)); const from = c.mic.length - n;
    const hasSys = c.sys.some(x => x);
    return { start: c.start + from * HOP / SEG_RATE, mic: concat(c.mic.slice(from)), sys: hasSys ? concat(c.sys.slice(from).map((x, k) => x || new Float32Array(c.mic[from + k].length))) : null };
  }

  /** Đóng đoạn đang mở ngay (dừng, tạm dừng): bỏ phần im ở cuối như khi đóng vì im. Sau đó không giữ phần lùi lại:
      mẫu đưa vào sau lần này (tiếp tục sau tạm dừng) không liền với mẫu trước. */
  flush(): Segment | null {
    const c = this.cur;
    const seg = c ? this.close(Math.max(0, c.quiet - TAIL_HOPS)) : null;
    this.pre = [];
    return seg;
  }
}
