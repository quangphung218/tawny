/* =====================================================================
   AudioWorklet phát âm thanh của máy (PCM float32 mono từ cunot-helper) vào đồ thị âm thanh.
   Nạp bằng `?worker&url` (src/recording/sysaudio.ts) để Vite biên dịch TypeScript khi build.
   ===================================================================== */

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

/** Tuỳ chọn của processor: nguồn gửi mẩu ~100 ms nên giữ trễ trong khoảng [low, high] giây, chứa tối đa ~1 giây. */
export interface SysAudioWorkletOptions { sourceRate: number; contextRate: number; seconds?: number; low?: number; high?: number }
export const SYSAUDIO_WORKLET = 'cu-not-sysaudio';

const scope = globalThis as any;
if (typeof scope.registerProcessor === 'function' && typeof scope.AudioWorkletProcessor === 'function') {
  class SysAudioProcessor extends scope.AudioWorkletProcessor {
    private ring: SampleRing; private step: number; private low: number; private high: number; private done = false;
    constructor(opts: { processorOptions: SysAudioWorkletOptions }) {
      super();
      const o = opts.processorOptions;
      this.ring = new SampleRing(o.sourceRate * (o.seconds ?? 1));
      this.step = o.sourceRate / o.contextRate;
      this.low = Math.round(o.sourceRate * (o.low ?? 0.15)); this.high = Math.round(o.sourceRate * (o.high ?? 0.5));
      (this as any).port.onmessage = (e: MessageEvent) => {
        if (e.data === 'stop') { this.done = true; return; }
        if (e.data instanceof ArrayBuffer) this.ring.push(new Float32Array(e.data));
      };
    }
    process(_in: Float32Array[][], outputs: Float32Array[][]) {
      // Dữ liệu dồn lại (ví dụ trong lúc đếm ngược) thì bỏ phần cũ để âm thanh máy không trễ so với micro
      if (this.ring.size > this.high) this.ring.drop(this.ring.size - this.low);
      const out = outputs[0] && outputs[0][0];
      if (out) this.ring.pull(out, this.step);
      return !this.done;
    }
  }
  scope.registerProcessor(SYSAUDIO_WORKLET, SysAudioProcessor);
}
