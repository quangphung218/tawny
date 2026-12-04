/* Word error rate cho benchmark whisper tiếng Việt (#62). Không phụ thuộc whisper: tests/unit/wer.test.ts kiểm riêng. */

const DIGITS = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín'];

/** Đọc số nguyên 0..999 999 999 bằng chữ tiếng Việt theo cách nói thường ("350" → "ba trăm năm mươi") */
export function viNumber(n: number): string {
  if (!Number.isInteger(n) || n < 0 || n > 999_999_999) return String(n);
  if (n < 10) return DIGITS[n];
  const below1000 = (x: number, full: boolean): string[] => {
    const h = Math.floor(x / 100); const t = Math.floor((x % 100) / 10); const u = x % 10; const w: string[] = [];
    if (h || full) w.push(DIGITS[h], 'trăm');
    if (t === 0) { if (u && (h || full)) w.push('lẻ'); }
    else if (t === 1) w.push('mười');
    else w.push(DIGITS[t], 'mươi');
    if (u) w.push(t >= 2 && u === 1 ? 'mốt' : t >= 1 && u === 5 ? 'lăm' : t >= 2 && u === 4 ? 'tư' : DIGITS[u]);
    return w;
  };
  const parts: string[] = []; const units = ['', 'nghìn', 'triệu'];
  const groups = [Math.floor(n / 1e6), Math.floor((n % 1e6) / 1000), n % 1000];
  let started = false;
  groups.forEach((g, i) => {
    if (!g) return;
    parts.push(...below1000(g, started)); if (units[2 - i]) parts.push(units[2 - i]); started = true;
  });
  return parts.join(' ');
}

/** Chuẩn hoá để so chữ: NFC, chữ thường, số viết bằng chữ, % → phần trăm, bỏ dấu câu */
export function normWords(s: string): string[] {
  return String(s || '').normalize('NFC').toLowerCase()
    .replace(/(\d)[.,](\d{3})\b/g, '$1$2')
    .replace(/%/g, ' phần trăm ')
    .replace(/\d+/g, d => ` ${viNumber(+d)} `)
    .replace(/[\p{P}\p{S}]+/gu, ' ')
    .split(/\s+/).filter(Boolean);
}

/** WER = (thay + xoá + chèn) / số chữ của bản chuẩn, khoảng cách sửa theo chữ */
export function wer(ref: string, hyp: string): number {
  const r = normWords(ref); const h = normWords(hyp);
  if (!r.length) return h.length ? 1 : 0;
  let prev = Array.from({ length: h.length + 1 }, (_, j) => j);
  for (let i = 1; i <= r.length; i++) {
    const cur = [i];
    for (let j = 1; j <= h.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (r[i - 1] === h[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[h.length] / r.length;
}

/** PCM16 mono từ WAV 16 kHz (fixture do say tạo: header 44 byte hoặc có thêm chunk) */
export function readWav(buf: Buffer): { rate: number; samples: Float32Array } {
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') throw new Error('not a WAV file');
  let off = 12; let rate = 16000; let ch = 1;
  while (off + 8 <= buf.length) {
    const id = buf.toString('ascii', off, off + 4); const size = buf.readUInt32LE(off + 4);
    if (id === 'fmt ') { ch = buf.readUInt16LE(off + 10); rate = buf.readUInt32LE(off + 12); }
    if (id === 'data') {
      const n = Math.floor(size / 2 / ch); const out = new Float32Array(n);
      for (let i = 0; i < n; i++) out[i] = buf.readInt16LE(off + 8 + i * 2 * ch) / 0x8000;
      return { rate, samples: out };
    }
    off += 8 + size + (size % 2);
  }
  throw new Error('WAV has no data chunk');
}
export function writeWav(samples: Float32Array, rate = 16000): Buffer {
  const n = samples.length; const b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) { const s = Math.max(-1, Math.min(1, samples[i])); b.writeInt16LE(Math.round(s < 0 ? s * 0x8000 : s * 0x7fff), 44 + i * 2); }
  return b;
}

/** Micro USB ồn giả lập, cố định theo seed: nhiễu trắng + tiếng ù 50 Hz (và hài 150 Hz), giọng nhỏ đi (để xa micro), 1 giây im ở đầu.
    snrDb tính trên RMS cả câu (kể cả khoảng nghỉ); 10 dB làm whisper đổi dấu câu nhưng WER không đổi, nên mặc định 0 dB. */
export function noisy(samples: Float32Array, seed: number, snrDb = 0, rate = 16000): Float32Array {
  let x = seed * 2654435761 >>> 0;
  const rnd = () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 0xffffffff * 2 - 1; };
  let sig = 0; for (const v of samples) sig += v * v; sig = Math.sqrt(sig / samples.length) || 1e-6;
  const gain = 0.4; const noiseRms = (sig * gain) / Math.pow(10, snrDb / 20);
  const lead = rate; const out = new Float32Array(samples.length + lead);
  const phase = seed;
  for (let i = 0; i < out.length; i++) {
    const t = i / rate;
    const hum = 0.5 * Math.sin(2 * Math.PI * 50 * t + phase) + 0.25 * Math.sin(2 * Math.PI * 150 * t + phase * 2);
    const n = (rnd() * 0.85 + hum * 0.3) * noiseRms * 1.6;
    out[i] = (i >= lead ? samples[i - lead] * gain : 0) + n;
  }
  return out;
}
