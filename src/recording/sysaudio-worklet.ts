/* =====================================================================
   AudioWorklet phát âm thanh của máy (PCM float32 mono từ tawny-helper) vào đồ thị âm thanh.
   Nạp bằng `?worker&url` (src/recording/sysaudio.ts) để Vite biên dịch TypeScript khi build.
   PCM tới thẳng từ tiến trình pcm-relay (electron/pcm-relay.ts), không qua luồng chính của trang.
   ===================================================================== */

/** Mẫu có biên độ từ mức này trở xuống (-46 dB) là im lặng, và bị bỏ khi đang trễ. Giọng nhỏ có biên độ khoảng 0,01: nâng mức này thì mất giọng đó */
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
  /** Bỏ `count` mẫu mới nhất */
  cut(count: number) { this.n -= Math.min(this.n, Math.max(0, Math.round(count))); }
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
    Dồn quá `high` giây là đang trễ. Trước khi ghi (chưa gọi live) và lúc bắt đầu ghi: bỏ phần cũ, còn `low`. Đó là tiếng trong lúc đếm ngược.
    Đang ghi: không bỏ tiếng. Mẩu tới trễ vẫn được phát; để khớp lại với micro thì bỏ mẫu im lặng và phát nhanh hơn một chút (CATCH_UP). Chứa tối đa `seconds` giây; quá mức đó thì
    phần cũ nhất mất, và khoảng đó trong file đã là im lặng đúng độ dài. Tạm dừng (hold): giữ phần thu trước đó, ghi tiếp thì phát; tiếng thu trong lúc tạm dừng bị bỏ.
    Dừng ghi (drain): phát nốt phần thu trước đó. Mọi số tính bằng giây, trừ giờ hệ thống (mili giây). */
export class SysAudioQueue {
  readonly ring: SampleRing; private began = false; private held = false; private draining = false; private behind = false; private silent = 0;
  /** Các khoảng giờ không được ghi (trước khi ghi, lúc tạm dừng). Khoảng cuối chưa đóng thì kết thúc là Infinity */
  private gaps: [from: number, to: number][] = []; private last = -Infinity;
  /** Còn nhiều tiếng chưa vào file hơn lúc bình thường (0,25 giây): dừng ghi phải chờ drain */
  late = false;
  private low: number; private high: number; private wait: number; private clock: () => number;
  /** clock: giờ hệ thống lúc gọi (mili giây) */
  constructor(private rate: number, { seconds = 5, low = 0.15, high = 0.5, wait = 0.3, clock = () => Date.now() } = {}) {
    this.clock = clock;
    this.ring = new SampleRing(rate * seconds); this.low = Math.round(rate * low); this.high = Math.round(rate * high); this.wait = Math.round(rate * wait);
  }
  /** Bắt đầu ghi, hay ghi tiếp sau khi tạm dừng. now: giờ hệ thống, cùng đồng hồ với `at` của từng mẩu */
  live(now: number) {
    if (!this.began) {
      this.began = true; this.ring.drop(this.ring.size - this.low);
      // Mẩu cũ hơn `low` tới trễ từ lúc đếm ngược thì bỏ. Không so với giờ của mẩu gần nhất: đó là giờ đọc, mẩu đó đọc trễ thì mẩu kế tiếp mất đúng chừng ấy
      this.gaps = [[-Infinity, now - this.low * 1000 / this.rate]];
    }
    else if (this.held) this.gaps.at(-1)![1] = now;
    this.held = false;
  }
  /** Tạm dừng từ giờ `now` */
  hold(now: number) {
    if (this.held) return;
    // Mẩu thu sau `now` có thể đã tới trước tin này. Mẩu gần nhất có giờ ở tương lai là giờ hệ thống vừa lùi: không biết phần nào thu sau `now` nên giữ cả
    this.held = true; if (this.last <= this.clock()) this.ring.cut((this.last - now) * this.rate / 1000); this.gaps.push([now, Infinity]);
  }
  /** Dừng ghi ở giờ `now`, hay ở lúc tạm dừng nếu đang tạm dừng */
  drain(now: number) { this.hold(now); this.draining = true; }
  /** Phần chờ đã ra hết, kèm một đoạn im lặng để mẫu cuối đi hết đồ thị âm thanh tới recorder */
  get drained() { return this.draining && this.silent >= this.low; }
  push(pcm: Float32Array, at: number) {
    const n = pcm.length; const index = (t: number) => Math.min(n, Math.max(0, Math.round(n - (at - t) * this.rate / 1000))); let i = 0;
    // Mẩu tới theo thứ tự thu: đã thấy mẩu sau một mốc thì không so giờ với mốc đó nữa, nên giờ hệ thống lùi không làm mất tiếng hay lọt tiếng
    const back = at < this.last; this.last = at;
    // Giờ lùi trong lúc tạm dừng: không biết mẩu này thu trước hay sau mốc nên bỏ
    if (this.held && back) this.gaps.at(-1)![0] = -Infinity;
    for (const [from, to] of this.gaps) { const k = index(from); if (k > i) this.ring.push(pcm.subarray(i, k)); i = Math.max(i, index(to)); }
    if (i < n) this.ring.push(pcm.subarray(i));
    this.gaps = this.gaps.filter(g => g[1] === Infinity || (g[1] > at && !back));
    if (this.began) this.late ||= this.ring.size > this.wait;
    // Chưa ghi (đếm ngược), hay ghi thử (sound-test.ts, không gọi live): không để trễ dồn lên
    else if (this.ring.size > this.high) this.ring.drop(this.ring.size - this.low);
  }
  pull(out: Float32Array, step = 1) {
    if (this.held && !this.draining) { out.fill(0); return; }
    if (this.began) {
      if (this.draining || this.ring.size > this.high) this.behind = true;
      if (this.behind) this.ring.dropQuiet(this.draining ? 0 : this.low);
      if (this.ring.size < this.low + QUIET_BLOCK) { this.behind = this.draining; this.late = false; }
    }
    this.ring.pull(out, this.behind ? step * CATCH_UP : step);
    // Nội suy giữ lại một mẫu
    if (this.draining && this.ring.size < 2) this.silent += out.length * step;
  }
}

/** Tin trang gửi worklet; at: giờ hệ thống lúc người dùng bấm */
export type SysAudioCommand = { do: 'live' | 'hold' | 'drain'; at: number };
/** Tin worklet gửi trang */
export type SysAudioNews = { late: boolean } | { drained: true };
/** Tuỳ chọn của processor */
export interface SysAudioWorkletOptions { sourceRate: number; contextRate: number }
export const SYSAUDIO_WORKLET = 'tawny-sysaudio';

const scope = globalThis as any;
if (typeof scope.registerProcessor === 'function' && typeof scope.AudioWorkletProcessor === 'function') {
  class SysAudioProcessor extends scope.AudioWorkletProcessor {
    private queue: SysAudioQueue; private step: number; private pcm: MessagePort | null = null; private done = false; private told = false;
    constructor(opts: { processorOptions: SysAudioWorkletOptions }) {
      super();
      const o = opts.processorOptions;
      this.queue = new SysAudioQueue(o.sourceRate);
      this.step = o.sourceRate / o.contextRate;
      (this as any).port.onmessage = (e: MessageEvent) => {
        if (e.data === 'stop') { this.done = true; this.pcm?.close(); this.pcm = null; return; }
        if (e.data.do) { const c = e.data as SysAudioCommand; this.queue[c.do](c.at); return; }
        if (!e.data.pcm) return;
        this.pcm = e.data.pcm as MessagePort;
        this.pcm.onmessage = m => { this.queue.push(new Float32Array(m.data.pcm), m.data.at); this.tellLate(); };
      };
    }
    process(_in: Float32Array[][], outputs: Float32Array[][]) {
      const out = outputs[0] && outputs[0][0];
      if (out) this.queue.pull(out, this.step);
      this.tellLate(); if (this.queue.drained && !this.done) { this.done = true; this.tell({ drained: true }); }
      return !this.done;
    }
    private tell(m: SysAudioNews) { (this as any).port.postMessage(m); }
    private tellLate() { if (this.queue.late !== this.told) this.tell({ late: this.told = this.queue.late }); }
  }
  scope.registerProcessor(SYSAUDIO_WORKLET, SysAudioProcessor);
}
