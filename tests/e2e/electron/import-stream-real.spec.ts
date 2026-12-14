import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { launchApp, ROOT, type Launched, removeTempDir } from './launch';
import { wavChunks } from '../../../src/transcript/whisper-chunks';
import type { Pcm } from '../../../src/transcript/pcm';

/* Tương đương (#224): tawny-helper decode thật (AVFoundation) so với đường cũ (decodeAudioData ở 16 kHz trong renderer, trộn đều
   các kênh, đổi 16-bit như wavBytes). Cùng file phải ra cùng số mẫu (lệch ≤ 0,1 %), lệch thời gian ≤ 5 ms (đo bằng tương quan chéo),
   phổ theo dải (khung 25 ms, 40 dải tới 8 kHz) lệch trung bình ≤ 1 dB (hai bộ resample lệch nhau một phần mẫu nên không so từng mẫu), và ranh giới đoạn 30 giây lệch ≤ 30 ms (một khung tìm chỗ im).
   Chỉ chạy trên macOS có helper thật đã build (node scripts/build-native.mjs); CI không build helper nên bỏ qua.
   File thử tạo bằng say + afconvert (có sẵn trên macOS) trong thư mục tạm, xoá sau. */

const HELPER = path.join(ROOT, 'resources', 'native', 'tawny-helper');
const hasHelper = process.platform === 'darwin' && existsSync(HELPER) && spawnSync(HELPER, ['decode', '--probe']).stdout?.toString().includes('"ok":true');
test.skip(!hasHelper, 'cần tawny-helper thật có lệnh decode (node scripts/build-native.mjs)');
test.describe.configure({ mode: 'serial' });

let run: Launched;
let page: Page;
const tmp = mkdtempSync(path.join(tmpdir(), 'tawny-decode-eq-'));
test.beforeAll(async () => { test.setTimeout(180_000); run = await launchApp({ env: { TAWNY_HELPER: HELPER } }); ({ page } = run); });
test.afterAll(async () => { await run?.close().catch(() => {}); removeTempDir(tmp); });

function makeFiles() {
  const aiff = path.join(tmp, 'speech.aiff');
  const text = 'Xin chào các anh chị. Hôm nay chúng ta họp về kế hoạch phát hành phiên bản mới. Đầu tiên là phần nhập file dài, sau đó là phần chạy nền và tiến độ. ';
  execFileSync('say', ['-o', aiff, text.repeat(4)]);
  const m4a = path.join(tmp, 'speech-44k-stereo.m4a');
  execFileSync('afconvert', ['-f', 'm4af', '-d', 'aac@44100', '-c', '2', '-b', '128000', aiff, m4a]);
  const wav = path.join(tmp, 'speech-44k-stereo.wav');
  execFileSync('afconvert', ['-f', 'WAVE', '-d', 'LEI16@44100', '-c', '2', aiff, wav]);
  const mono = path.join(tmp, 'speech-48k-mono.m4a');
  execFileSync('afconvert', ['-f', 'm4af', '-d', 'aac@48000', '-c', '1', '-b', '96000', aiff, mono]);
  return [m4a, wav, mono];
}

/** Giải mã trong trang bằng hai đường; trả hai mảng Int16 (base64) */
async function decodeBoth(file: string) {
  const b64 = readFileSync(file).toString('base64');
  const r = await page.evaluate(async ([b, ext]) => {
    const bytes = Uint8Array.from(atob(b), c => c.charCodeAt(0));
    // Đường cũ (src/transcript/whisper.ts toWav16k khi decodeAudioData ra 16 kHz): trung bình các kênh, đổi 16-bit như wavBytes
    const ctx = new AudioContext({ sampleRate: 16000 });
    const audio = await ctx.decodeAudioData(bytes.slice().buffer); await ctx.close();
    const chans = Array.from({ length: audio.numberOfChannels }, (_, c) => audio.getChannelData(c));
    const old = new Int16Array(audio.length);
    for (let i = 0; i < audio.length; i++) { let s = 0; for (const ch of chans) s += ch[i]; s = Math.max(-1, Math.min(1, s / chans.length)); old[i] = Math.trunc(s < 0 ? s * 0x8000 : s * 0x7fff); }
    // Đường mới: tawny-helper decode qua IPC
    const d = (window as any).tawny.decode; const id = await d.begin(ext);
    await d.write(id, bytes); const res = await d.run(id);
    const parts: Uint8Array[] = [];
    for (let at = 0; at < res.samples; at += 16000 * 120) parts.push(await d.read(id, at, Math.min(res.samples, at + 16000 * 120)));
    await d.end(id);
    const out = new Uint8Array(res.samples * 2); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
    const enc = (u: Uint8Array) => { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
    if (!res.ok) throw new Error("decode: " + JSON.stringify(res));
    return { old: enc(new Uint8Array(old.buffer)), neu: enc(out), rate: audio.sampleRate, channels: audio.numberOfChannels, ok: res.ok };
  }, [b64, path.extname(file).slice(1)] as const);
  const dec = (s: string) => { const b = Buffer.from(s, 'base64'); return new Int16Array(b.buffer, b.byteOffset, b.byteLength / 2); };
  return { ...r, old: dec(r.old), neu: dec(r.neu) };
}

/** FFT radix-2 tại chỗ (re, im cùng độ dài 2^k) */
function fft(re: Float64Array, im: Float64Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) {
    const a = (-2 * Math.PI) / len;
    for (let i = 0; i < n; i += len) for (let k = 0; k < len / 2; k++) {
      const wr = Math.cos(a * k), wi = Math.sin(a * k); const xr = re[i + k + len / 2], xi = im[i + k + len / 2];
      const tr = xr * wr - xi * wi, ti = xr * wi + xi * wr;
      re[i + k + len / 2] = re[i + k] - tr; im[i + k + len / 2] = im[i + k] - ti; re[i + k] += tr; im[i + k] += ti;
    }
  }
}
/** Năng lượng theo dải như whisper nhìn thấy (khung 25 ms, bước 10 ms, 40 dải đều tới 8 kHz, dB). Không phụ thuộc lệch pha
    dưới một mẫu giữa hai bộ resample. Trả độ lệch dB trung bình trên các khung có tiếng. */
function bandDiffDb(x: Int16Array, y: Int16Array) {
  const N = 512, W = 400, H = 160, B = 40; let sum = 0, cnt = 0;
  const bands = (s: Int16Array, at: number) => {
    const re = new Float64Array(N), im = new Float64Array(N);
    for (let i = 0; i < W; i++) re[i] = (s[at + i] / 32768) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (W - 1)));
    fft(re, im); const e = new Float64Array(B);
    for (let k = 1; k < N / 2; k++) e[Math.min(B - 1, Math.floor((k * B) / (N / 2)))] += re[k] * re[k] + im[k] * im[k];
    return e;
  };
  for (let at = 0; at + W < Math.min(x.length, y.length); at += H) {
    const a = bands(x, at), b = bands(y, at); const tot = a.reduce((p, v) => p + v, 0);
    if (tot < 1e-3) continue; // khung im
    for (let k = 0; k < B; k++) { if (a[k] < tot * 1e-4) continue; sum += Math.abs(10 * Math.log10(a[k] / Math.max(b[k], 1e-12))); cnt++; }
  }
  return sum / cnt;
}
const pcmOf = (a: Int16Array): Pcm => ({ samples: a.length, read: async (f, t) => new Uint8Array(a.buffer, a.byteOffset + f * 2, (t - f) * 2), close() {} });

for (const name of ['speech-44k-stereo.m4a', 'speech-44k-stereo.wav', 'speech-48k-mono.m4a']) {
  test(`tương đương với đường cũ: ${name}`, async () => {
    test.setTimeout(120_000);
    if (!existsSync(path.join(tmp, name))) makeFiles();
    const { old, neu, rate, ok } = await decodeBoth(path.join(tmp, name));
    expect(ok).toBe(true);
    expect(rate).toBe(16000);
    // Số mẫu
    expect(Math.abs(neu.length - old.length) / old.length).toBeLessThanOrEqual(0.001);
    // Lệch thời gian: tương quan chéo trên 10 giây có tiếng, lag trong ±1600 mẫu (100 ms)
    const from = 16000 * 2, len = 16000 * 10;
    let best = 0, bestC = -Infinity;
    for (let lag = -1600; lag <= 1600; lag += 1) {
      let c = 0; for (let i = from; i < from + len; i += 4) c += old[i] * neu[i + lag];
      if (c > bestC) { bestC = c; best = lag; }
    }
    // Lệch dưới một mẫu (đỉnh tương quan nội suy parabol): hai bộ resample có độ trễ nhóm khác nhau một phần mẫu, sai số từng mẫu
    // vì vậy lớn (khoảng 14 % RMS) dù âm thanh như nhau. So phổ theo dải như whisper nhìn thấy thay cho so từng mẫu.
    const corr = (lag: number) => { let c = 0; for (let i = from; i < from + len; i += 4) c += old[i] * neu[i + lag]; return c; };
    const [cm, c0, cp] = [corr(best - 1), corr(best), corr(best + 1)];
    const frac = best + (cm - cp) / (2 * (cm - 2 * c0 + cp));
    const db = bandDiffDb(old.subarray(Math.max(0, -best)), neu.subarray(Math.max(0, best)));
    // Ranh giới đoạn 30 giây
    const a = await wavChunks(pcmOf(old)); const b = await wavChunks(pcmOf(neu));
    const drift = a.length === b.length ? Math.max(...a.map((c, i) => Math.abs(c.to - b[i].to))) / 16 : Infinity;
    console.log(`${name}: ${old.length} vs ${neu.length} mẫu, lệch ${(frac / 16).toFixed(3)} ms (${frac.toFixed(2)} mẫu), phổ theo dải lệch trung bình ${db.toFixed(2)} dB, ${a.length} đoạn, ranh giới lệch tối đa ${drift.toFixed(1)} ms`);
    expect(Math.abs(best) / 16).toBeLessThanOrEqual(5);
    expect(db).toBeLessThanOrEqual(1);
    expect(b.length).toBe(a.length);
    expect(drift).toBeLessThanOrEqual(30);
  });
}
