/* =====================================================================
   AudioWorklet lấy mẫu cho lời thoại trực tiếp (#61): hạ về 16 kHz, gửi về main thread từng khối ~100 ms.
   Kênh 0 là micro, kênh 1 là âm thanh của máy khi stereoIsSys (đồ thị trộn 2 kênh của recording/capture.ts); không thì trộn
   mọi kênh thành micro. Nạp bằng `?worker&url` (recording/live-tap.ts) như sysaudio-worklet.ts.
   ===================================================================== */
export const LIVE_TAP_WORKLET = 'tawny-live-tap';
export const LIVE_RATE = 16000;
export interface LiveTapOptions { stereoIsSys: boolean }
/** Một khối gửi về main thread. late: giờ hệ thống lúc nhận khung trừ thời lượng các mẫu đã nhận trước nó (mili giây, mức nhỏ nhất trong khối). Hiệu số này chỉ
    tăng hẳn khi có mẫu bị mất. currentTime của AudioContext không dùng được: nó cũng chỉ đếm khung đã chạy (#404). */
export interface LiveBlock { mic: Float32Array; sys: Float32Array | null; late?: number }
/** Khung tới trễ thêm từ chừng này mili giây thì có thể vừa mất mẫu */
const JUMP_MS = 40;

/** Hạ mẫu bằng trung bình các mẫu nguồn rơi vào mỗi mẫu đích (lọc thông thấp đơn giản, đủ cho nhận dạng giọng nói) */
export class Downsampler {
  private acc = 0; private n = 0; private pos = 0;
  constructor(private ratio: number) {}
  /** Đẩy mẫu nguồn, trả mẫu 16 kHz mới */
  push(src: Float32Array): Float32Array {
    if (this.ratio <= 1) return src.slice();
    const out = new Float32Array(Math.ceil((src.length + this.pos) / this.ratio) + 1); let k = 0;
    for (let i = 0; i < src.length; i++) {
      this.acc += src[i]; this.n++; this.pos++;
      if (this.pos >= this.ratio) { out[k++] = this.acc / this.n; this.acc = 0; this.n = 0; this.pos -= this.ratio; }
    }
    return out.subarray(0, k).slice();
  }
}

const scope = globalThis as any;
if (typeof scope.registerProcessor === 'function' && typeof scope.AudioWorkletProcessor === 'function') {
  class LiveTapProcessor extends scope.AudioWorkletProcessor {
    private dsMic: Downsampler; private dsSys: Downsampler; private stereo: boolean; private done = false;
    private mic: Float32Array[] = []; private sys: Float32Array[] = []; private size = 0;
    /** Số mẫu nguồn đã nhận; độ trễ của khung trước và mức nhỏ nhất trong khối đang gom (LiveBlock.late) */
    private got = 0; private last = Infinity; private late = Infinity;
    constructor(opts: { processorOptions: LiveTapOptions }) {
      super();
      const ratio = scope.sampleRate / LIVE_RATE;
      this.dsMic = new Downsampler(ratio); this.dsSys = new Downsampler(ratio);
      this.stereo = !!(opts.processorOptions && opts.processorOptions.stereoIsSys);
      (this as any).port.onmessage = (e: MessageEvent) => { if (e.data === 'stop') this.done = true; };
    }
    process(inputs: Float32Array[][]) {
      const chans = inputs[0] || [];
      if (chans.length) {
        const late = Date.now() - this.got / scope.sampleRate * 1000; this.got += chans[0].length;
        // Vừa có một khoảng trống: đóng khối cũ trước, để chỗ mất nằm đúng giữa hai khối
        if (late - this.last >= JUMP_MS && this.size) this.flush();
        this.last = late; this.late = Math.min(this.late, late);
        let mic: Float32Array; let sys: Float32Array | null = null;
        if (this.stereo && chans.length >= 2) { mic = chans[0]; sys = chans[1]; }
        else if (chans.length === 1) mic = chans[0];
        else { mic = new Float32Array(chans[0].length); for (const c of chans) for (let i = 0; i < c.length; i++) mic[i] += c[i] / chans.length; }
        const m = this.dsMic.push(mic); this.mic.push(m); this.size += m.length;
        if (this.stereo) this.sys.push(sys ? this.dsSys.push(sys) : new Float32Array(m.length));
        if (this.size >= LIVE_RATE / 10) this.flush();
      }
      return !this.done;
    }
    private flush() {
      const join = (parts: Float32Array[]) => { const out = new Float32Array(parts.reduce((s, p) => s + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };
      const mic = join(this.mic); const sys = this.stereo ? join(this.sys) : null;
      // Hai kênh hạ mẫu riêng có thể lệch một mẫu: cắt về cùng độ dài
      const n = sys ? Math.min(mic.length, sys.length) : mic.length;
      const m = mic.slice(0, n); const s = sys ? sys.slice(0, n) : null;
      (this as any).port.postMessage({ mic: m, sys: s, late: this.late } satisfies LiveBlock, s ? [m.buffer, s.buffer] : [m.buffer]);
      this.mic = []; this.sys = []; this.size = 0; this.late = Infinity;
    }
  }
  scope.registerProcessor(LIVE_TAP_WORKLET, LiveTapProcessor);
}
