import { execFileSync } from 'node:child_process';
import { accessSync, constants, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { launchApp, ROOT, type Launched } from './launch';

/* Tách người nói thật trong Electron (không phải Node): app chạy binary sherpa-onnx-offline-speaker-diarization và model
   ở resources/diarize (npm run diarize:fetch) qua đúng IPC cu-not:diarize mà renderer gọi. Addon sherpa-onnx-node từng chạy
   được bằng Node nhưng hỏng trong Electron ("External buffers are not allowed"), nên test này phải chạy qua app thật.
   Audio: hai câu tiếng Anh do `say` đọc bằng hai giọng khác nhau, ghép thành WAV 16 kHz mono 16 bit như renderer gửi. */

const DIR = path.join(ROOT, 'resources', 'diarize');
const ready = (() => {
  try { accessSync(path.join(DIR, 'bin', 'sherpa-onnx-offline-speaker-diarization'), constants.X_OK); } catch { return false; }
  return ['pyannote-segmentation-3-0.onnx', '3dspeaker_speech_campplus_sv_en_voxceleb_16k.onnx'].every(f => existsSync(path.join(DIR, f)));
})();
test.skip(process.platform !== 'darwin' || !ready, 'Chưa có binary và model tách người nói: npm run diarize:fetch');

const RATE = 16000;
let run: Launched | null = null;
const tmp = mkdtempSync(path.join(tmpdir(), 'cu-not-diarize-native-'));
test.afterEach(async () => { await run?.close().catch(() => {}); run = null; });
test.afterAll(() => { rmSync(tmp, { recursive: true, force: true }); });

/** PCM 16 bit trong chunk data của file WAVE do say ghi (có thể có chunk khác trước data) */
function pcmOf(file: string) {
  const b = readFileSync(file); let i = 12;
  while (i + 8 <= b.length) {
    const id = b.toString('ascii', i, i + 4), size = b.readUInt32LE(i + 4);
    if (id === 'data') return b.subarray(i + 8, i + 8 + size);
    i += 8 + size + (size & 1);
  }
  throw new Error(`${file} không có chunk data`);
}
function wav(pcm: Buffer) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVE', 8); h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(RATE, 24); h.writeUInt32LE(RATE * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}
/** Hai giọng khác nhau có trên máy (giọng mặc định nếu thiếu), mỗi giọng một câu, cách nhau 1 giây im lặng */
function speech() {
  const installed = execFileSync('say', ['-v', '?'], { encoding: 'utf8' });
  const voices = ['Samantha', 'Daniel', 'Karen', 'Moira', 'Fred', 'Alex'].filter(v => new RegExp(`^${v}\\s`, 'm').test(installed));
  const lines = ['Good morning everyone, thanks for joining the weekly planning meeting today.', 'Thanks. I finished the report yesterday and I will share it with the team this afternoon.'];
  const parts = lines.map((text, i) => {
    const out = path.join(tmp, `cau-${i}.wav`);
    execFileSync('say', [...(voices[i] ? ['-v', voices[i]] : []), '-o', out, '--file-format=WAVE', `--data-format=LEI16@${RATE}`, text]);
    return pcmOf(out);
  });
  return wav(Buffer.concat([parts[0], Buffer.alloc(RATE * 2), parts[1]]));
}

test('Electron chạy binary sherpa-onnx qua cu-not:diarize: trả khúc người nói và ghi diarize.log', async () => {
  test.setTimeout(180_000);
  const audio = speech();
  const seconds = (audio.length - 44) / 2 / RATE;
  run = await launchApp({ env: { CU_NOT_DIARIZE_DIR: DIR } });
  const { app, page, userData } = run;
  // Tiến trình chính là Electron, không phải Node
  expect(await app.evaluate(() => process.versions.electron)).toBeTruthy();
  const r = await page.evaluate(([bytes, s]) => (window as any).cuNot.diarize.run(1, new Uint8Array(bytes), s), [[...audio], seconds] as const);
  expect(r.ok).toBe(true);
  expect(r.segments.length).toBeGreaterThan(0);
  for (const [start, end, speaker] of r.segments) {
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    expect(end).toBeLessThanOrEqual(seconds + 0.5);
    expect(Number.isInteger(speaker) && speaker >= 0).toBe(true);
  }
  const log = readFileSync(path.join(userData, 'logs', 'diarize.log'), 'utf8');
  expect(log).toMatch(/done: \d+ s of audio in \d+ s, \d+ speakers, RSS \d+ MB, peak RSS \d+ MB/);
  expect(log).not.toContain('External buffers');
  // Tiến trình tách đã thoát (pgrep thoát mã 1 khi không tìm thấy)
  expect(leftover()).toBe('');
});

test('audio 1 giây xong trước lần lấy mẫu ps đầu tiên: diarize.log vẫn có đỉnh RSS > 0 (rusage của tiến trình con)', async () => {
  test.setTimeout(120_000);
  const out = path.join(tmp, 'ngan.wav');
  execFileSync('say', ['-o', out, '--file-format=WAVE', `--data-format=LEI16@${RATE}`, 'Hello everyone.']);
  const pcm = Buffer.alloc(RATE * 2); pcmOf(out).copy(pcm);
  run = await launchApp({ env: { CU_NOT_DIARIZE_DIR: DIR } });
  const { page, userData } = run;
  const r = await page.evaluate(bytes => (window as any).cuNot.diarize.run(2, new Uint8Array(bytes), 1), [...wav(pcm)]);
  expect(r.ok).toBe(true);
  const log = readFileSync(path.join(userData, 'logs', 'diarize.log'), 'utf8');
  const peak = Number(log.match(/peak RSS (\d+) MB/)?.[1]);
  expect(peak).toBeGreaterThan(0);
  expect(leftover()).toBe('');
});

function leftover() {
  try { return execFileSync('pgrep', ['-f', path.join(DIR, 'bin')], { encoding: 'utf8' }).trim(); } catch { return ''; }
}
