// Đo tách người nói với model thật (resources/diarize, npm run diarize:fetch) trên máy dev:
//   node node_modules/typescript/bin/tsc -p electron && node scripts/diarize-measure.mjs [file.wav]
// Có file WAV 16 kHz mono thì đo trên file đó; không có thì tạo audio giả 10 phút (2 giọng tổng hợp xen kẽ, có khoảng lặng).
// Chạy đúng startJob của electron/diarize-worker.ts (binary sherpa-onnx) với cấu hình của app, in thời gian, số người và đỉnh RSS.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { DIARIZE_DIR } from './fetch-diarize.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const { startJob, BINARY, DIARIZE_CONFIG, SEGMENTATION_FILE, EMBEDDING_FILE } = await import(pathToFileURL(path.join(ROOT, 'dist-electron', 'diarize-worker.js')).href);

const RATE = 16000;
/** Giọng giả: chuỗi hoạ âm quanh f0, rung nhẹ, bật tắt theo nhịp âm tiết ~4 Hz, thêm chút nhiễu */
function synth(minutes) {
  const n = minutes * 60 * RATE; const pcm = new Int16Array(n);
  const voices = [{ f0: 115, h: [1, 0.6, 0.4, 0.25, 0.15] }, { f0: 215, h: [1, 0.3, 0.5, 0.1, 0.2] }, { f0: 160, h: [1, 0.8, 0.2, 0.3, 0.05] }];
  let t = 0, v = 0, phase = 0;
  while (t < n) {
    const len = Math.round((5 + ((t / RATE) * 7.3 % 10)) * RATE); const gap = Math.round(0.6 * RATE); const voice = voices[v % voices.length];
    for (let i = 0; i < len && t + i < n; i++) {
      const s = (t + i) / RATE; const f = voice.f0 * (1 + 0.03 * Math.sin(2 * Math.PI * 5 * s)); phase += 2 * Math.PI * f / RATE;
      const env = Math.max(0, Math.sin(2 * Math.PI * 4 * s)) ** 0.5;
      let x = 0; voice.h.forEach((a, k) => { x += a * Math.sin((k + 1) * phase); });
      pcm[t + i] = Math.max(-32767, Math.min(32767, (x * 0.18 * env + (Math.random() - 0.5) * 0.01) * 32767));
    }
    t += len + gap; v++;
  }
  return pcm;
}
function wavFile(pcm, file) {
  const b = Buffer.alloc(44 + pcm.length * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + pcm.length * 2, 4); b.write('WAVE', 8); b.write('fmt ', 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(RATE, 24); b.writeUInt32LE(RATE * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(pcm.length * 2, 40);
  Buffer.from(pcm.buffer).copy(b, 44); writeFileSync(file, b);
}

const dir = mkdtempSync(path.join(tmpdir(), 'tawny-diarize-measure-'));
const wav = process.argv[2] || path.join(dir, 'gia-10-phut.wav');
if (!process.argv[2]) wavFile(synth(10), wav);
const t0 = Date.now();
const r = await startJob({ wav, bin: path.join(DIARIZE_DIR, BINARY), segmentation: path.join(DIARIZE_DIR, SEGMENTATION_FILE), embedding: path.join(DIARIZE_DIR, EMBEDDING_FILE), ...DIARIZE_CONFIG }).done;
rmSync(dir, { recursive: true, force: true });
const mb = b => Math.round(b / 1048576);
if (!r.ok) { console.error(`✗ ${r.kind}: ${r.message}`); process.exit(1); }
console.log(`Audio: ${process.argv[2] ? wav : 'giả 10 phút'} (${Math.round(r.seconds)} s)`);
console.log(`Thời gian: ${Math.round((Date.now() - t0) / 1000)} s, ${new Set(r.segments.map(s => s[2])).size} người, ${r.segments.length} khúc`);
console.log(`RSS của tiến trình tách lần đo cuối: ${mb(r.rss)} MB, đỉnh RSS: ${mb(r.maxRss)} MB`);
