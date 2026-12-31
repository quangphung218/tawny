/* File webm một track Opus như MediaRecorder của Chromium ghi: Segment và Cluster không biết trước cỡ, mỗi gói 60 ms một SimpleBlock. times: mốc (ms) của từng gói. */
const id = (n: number) => { const b: number[] = []; for (let x = n; x > 0; x = Math.floor(x / 256)) b.unshift(x & 255); return b; };
const el = (n: number, body: number[]) => [...id(n), 0x10 | ((body.length >>> 24) & 15), (body.length >>> 16) & 255, (body.length >>> 8) & 255, body.length & 255, ...body];
const open = (n: number) => [...id(n), 0x01, 255, 255, 255, 255, 255, 255, 255];
const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const ascii = (s: string) => [...s].map(c => c.charCodeAt(0));
export const PACKET_MS = 60;
/** TOC: SILK 60 ms, một khung */
const TOC = 0x58;
export function webm(times: number[], opts: { codec?: string; before?: number[][] } = {}): Uint8Array<ArrayBuffer> {
  const out: number[] = [...el(0x1a45dfa3, el(0x4282, ascii('webm'))), ...open(0x18538067), ...el(0x1549a966, el(0x2ad7b1, [0x0f, 0x42, 0x40]))];
  out.push(...el(0x1654ae6b, [...(opts.before || []).flat(), ...el(0xae, [...el(0xd7, [1]), ...el(0x83, [2]), ...el(0x86, ascii(opts.codec || 'A_OPUS'))])]));
  let base = -Infinity;
  for (const t of times) { if (t - base > 10_000) { base = t; out.push(...open(0x1f43b675), ...el(0xe7, u32(t))); } const rel = t - base; out.push(...el(0xa3, [0x81, (rel >> 8) & 255, rel & 255, 0x80, TOC, 1, 2, 3])); }
  return new Uint8Array(out);
}
export const videoTrack = () => el(0xae, [...el(0xd7, [2]), ...el(0x83, [1]), ...el(0x86, ascii('V_VP8'))]);
/** Mốc các gói của `seconds` giây âm thanh khi các khoảng gone (giây) bị mất */
export function times(seconds: number, gone: [number, number][] = []): number[] {
  const out: number[] = []; for (let k = 0; (k + 1) * PACKET_MS <= seconds * 1000; k++) { const t = k * PACKET_MS; if (!gone.some(([a, b]) => t >= a * 1000 && t < b * 1000)) out.push(t); } return out;
}
