/* =====================================================================
   AudioWorklet phát âm thanh của máy (PCM float32 mono từ tawny-helper) vào đồ thị âm thanh.
   Nạp bằng `?worker&url` (src/recording/sysaudio.ts) để Vite biên dịch TypeScript khi build.
   PCM tới thẳng từ tiến trình pcm-relay (electron/pcm-relay.ts), không qua luồng chính của trang.
   ===================================================================== */

/** Mẫu nhỏ hơn mức này là im lặng (-46 dB) */
const QUIET = 0.005;
const QUIET_BLOCK = 128;
/** Đang trễ thì phát nhanh hơn chừng này lần: trễ 1,5 giây mà nguồn có tiếng liên tục thì khớp lại sau khoảng 30 giây, lời vẫn nghe rõ */
const CATCH_UP = 1.05;

/** Ring buffer mẫu float32. Đầy thì bỏ mẫu cũ nhất; thiếu dữ liệu thì phần còn lại của khung ra im lặng. */
export class SampleRing {
  private buf: Float32Array; private r = 0; private n = 0; private frac = 0;
  constructor(capacity: number) { this.buf = new Float32Array(Math.max(2, Math.floor(capacity))); }
  get size() { return this.n; }
  get capacity() { return this.buf.length; }
  push(data: Float32Array) {
    const cap = this.buf.length;
    for (let i = 0; i < data.length; i++) {
      if (this.n === cap) { this.r = (this.r + 1) % cap; this.n--; }
      this.buf[(this.r + this.n) % cap] = data[i]; this.n++;
    }
  }
  /** Bỏ `count` mẫu cũ nhất */
  drop(count: number) { const k = Math.min(this.n, Math.max(0, Math.floor(count))); this.r = (this.r + k) % this.buf.length; this.n -= k; }
  /** Bỏ các khối im lặng ở đầu cho tới khi chỉ còn `keep` mẫu. Gặp tiếng thì dừng: không bao giờ bỏ tiếng. */
  dropQuiet(keep: number) {
    const cap = this.buf.length;
    while (this.n - QUIET_BLOCK >= keep) {
      for (let i = 0; i < QUIET_BLOCK; i++) if (Math.abs(this.buf[(this.r + i) % cap]) > QUIET) return;
      this.drop(QUIET_BLOCK);
    }
  }
  /** Đổ mẫu vào `out`; `step` = tần số nguồn / tần số context (khác 1 thì nội suy tuyến tính). Trả số mẫu có dữ liệu thật. */
  pull(out: Float32Array, step = 1) {
    const cap = this.buf.length; let i = 0;
    for (; i < out.length; i++) {
      if (step === 1) {
        if (!this.n) break;
        out[i] = this.buf[this.r]; this.r = (this.r + 1) % cap; this.n--;
        continue;
      }
      if (this.n < 2) break;
      const a = this.buf[this.r]; const b = this.buf[(this.r + 1) % cap];
      out[i] = a + (b - a) * this.frac;
      this.frac += step;
      while (this.frac >= 1 && this.n > 1) { this.frac -= 1; this.r = (this.r + 1) % cap; this.n--; }
    }
    out.fill(0, i);
    return i;
  }
}

/** Hàng chờ giữa helper và đồ thị âm thanh. Thiếu mẫu thì ra im lặng, nên file ghi luôn đúng độ dài.
    Dồn quá `high` giây là đang trễ. Trước khi ghi (chưa gọi live): bỏ phần cũ, còn `low`. Đó là tiếng trong lúc đếm ngược.
    Đang ghi: không bỏ tiếng. Mẩu tới trễ vẫn được phát; để khớp lại với micro thì bỏ mẫu im lặng và phát nhanh hơn một chút (CATCH_UP). Chứa tối đa `seconds` giây; quá mức đó thì
    phần cũ nhất mất, và khoảng đó trong file đã là im lặng đúng độ dài. Mọi số tính bằng giây. */
export class SysAudioQueue {
  readonly ring: SampleRing; private since = Infinity; private behind = false;
  private low: number; private high: number;
  constructor(rate: number, { seconds = 5, low = 0.15, high = 0.5 } = {}) {
    this.ring = new SampleRing(rate * seconds); this.low = Math.round(rate * low); this.high = Math.round(rate * high);
  }
  /** Bắt đầu ghi, hay ghi tiếp sau khi tạm dừng. now: giờ hệ thống, cùng đồng hồ với `at` của từng mẩu */
  live(now: number) { this.since = now; if (this.ring.size > this.low) this.ring.drop(this.ring.size - this.low); }
  push(pcm: Float32Array, at: number) {
    this.ring.push(pcm);
    // Mẩu đọc được trước khi ghi mà giờ mới tới đây cũng là phần dồn
    if (at < this.since && this.ring.size > this.high) this.ring.drop(this.ring.size - this.low);
  }
  pull(out: Float32Array, step = 1) {
    if (this.since !== Infinity) {
      if (this.ring.size > this.high) this.behind = true;
      if (this.behind) this.ring.dropQuiet(this.low);
      if (this.ring.size < this.low + QUIET_BLOCK) this.behind = false;
    }
    this.ring.pull(out, this.behind ? step * CATCH_UP : step);
  }
}

/** Tuỳ chọn của processor */
export interface SysAudioWorkletOptions { sourceRate: number; contextRate: number }
export const SYSAUDIO_WORKLET = 'tawny-sysaudio';

const scope = globalThis as any;
if (typeof scope.registerProcessor === 'function' && typeof scope.AudioWorkletProcessor === 'function') {
  class SysAudioProcessor extends scope.AudioWorkletProcessor {
    private queue: SysAudioQueue; private step: number; private pcm: MessagePort | null = null; private done = false;
    constructor(opts: { processorOptions: SysAudioWorkletOptions }) {
      super();
      const o = opts.processorOptions;
      this.queue = new SysAudioQueue(o.sourceRate);
      this.step = o.sourceRate / o.contextRate;
      (this as any).port.onmessage = (e: MessageEvent) => {
        if (e.data === 'stop') { this.done = true; this.pcm?.close(); this.pcm = null; return; }
        if (e.data === 'live') { this.queue.live(Date.now()); return; }
        if (!e.data.pcm) return;
        this.pcm = e.data.pcm as MessagePort;
        this.pcm.onmessage = m => this.queue.push(new Float32Array(m.data.pcm), m.data.at);
      };
    }
    process(_in: Float32Array[][], outputs: Float32Array[][]) {
      const out = outputs[0] && outputs[0][0];
      if (out) this.queue.pull(out, this.step);
      return !this.done;
    }
  }
  scope.registerProcessor(SYSAUDIO_WORKLET, SysAudioProcessor);
}
