/* Hai giọng giả cho test hai track (#287). Mỗi âm tiết 0,2 giây là nhiễu qua hai bộ cộng hưởng có tần số ngẫu nhiên, nên phổ đổi theo thời gian
   như giọng nói (transcript/bleed.ts so phổ của hai kênh). Mỗi SLOT giây là một chữ: có tiếng 0,8 SLOT rồi im. */
export const RATE = 16000; export const SLOT = 0.5;
const LETTERS = 'abcdefghijklmnopqrstuvwxyz';
export const wordAt = (prefix: string, k: number) => `${prefix}${LETTERS[Math.floor(k / 26)]}${LETTERS[k % 26]}`;
function random(seed: number) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/** parts: các khoảng [từ, tới) giây có nói, là bội của SLOT */
export function voice(seconds: number, parts: [from: number, to: number][], seed: number, amp = 0.15): Float32Array {
  const out = new Float32Array(Math.round(seconds * RATE)); const rnd = random(seed);
  for (const [from, to] of parts) for (let s = from * RATE; s < to * RATE; s += 0.2 * RATE) {
    const len = 0.2 * RATE; const buf = new Float32Array(len);
    for (const f of [200 + rnd() * 900, 1000 + rnd() * 3500]) {
      const r = 0.97, c = 2 * r * Math.cos((2 * Math.PI * f) / RATE), g = 0.3 + rnd(); let a = 0, b = 0;
      for (let i = 0; i < len; i++) { const y = (rnd() * 2 - 1) + c * a - r * r * b; b = a; a = y; buf[i] += y * g; }
    }
    let e = 0; for (const x of buf) e += x * x; const k = (amp * (0.6 + 0.8 * rnd())) / Math.sqrt(e / len);
    for (let i = 0; i < len; i++) { const t = (s + i) / RATE; if (t < to && (t % SLOT) < 0.8 * SLOT) out[s + i] = buf[i] * k; }
  }
  return out;
}
/** Tiếng lọt vào micro: trễ và nhỏ đi */
export function leak(src: Float32Array, gain: number, delay = 0.08): Float32Array { const d = Math.round(delay * RATE); return src.map((_, i) => (i >= d ? src[i - d] * gain : 0)); }
export const mix = (a: Float32Array, b: Float32Array) => a.map((x, i) => x + b[i]);
/** Tiếng nền rất nhỏ của micro */
export const hiss = (a: Float32Array) => { const rnd = random(99); return a.map(x => x + (rnd() - 0.5) * 0.001); };

/** Whisper giả: trả các chữ nghe được trong pcm (bắt đầu ở giây start). Trong mỗi chữ chỉ nghe được giọng to hơn, và phải còn trọn chữ. */
export function hears(pcm: Float32Array, start: number, voices: { ref: Float32Array; prefix: string }[]): { start: number; end: number; text: string }[] {
  const from = Math.round(start * RATE); const out: { start: number; end: number; text: string }[] = []; const n = SLOT * RATE;
  for (let k = Math.ceil(from / n - 0.02); (k + 0.8) * n <= from + pcm.length + 160; k++) {
    let best = 0, text = '';
    for (const { ref, prefix } of voices) {
      let dot = 0, own = 0; for (let i = Math.max(from, k * n); i < (k + 0.8) * n && i - from < pcm.length; i++) { dot += (pcm[i - from] || 0) * ref[i]; own += ref[i] * ref[i]; }
      if (own < 0.01 || dot / own < 0.5) continue; if (dot > best) { best = dot; text = wordAt(prefix, k); }
    }
    if (text) out.push({ start: (k * n - from) / RATE, end: ((k + 0.8) * n - from) / RATE, text: ' ' + text });
  }
  return out;
}
