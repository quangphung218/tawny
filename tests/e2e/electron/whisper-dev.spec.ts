import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { devWhisperEnv, readDevWhisper } from '../../../scripts/whisper-dev-env.mjs';
import { launchApp, STORE_KEY, removeTempDir } from './launch';

/* whisper.cpp thật từ npm run whisper:dev, đi đúng đường của npm run electron:dev: cùng biến môi trường (scripts/whisper-dev-env.mjs),
   tiến trình chính chạy whisper-server (electron/whisper.ts), Tải file lên (src/transcript/import.ts) rồi renderer đổi sang WAV 16 kHz
   và gửi tới /inference (src/transcript/whisper.ts). File mẫu là câu tiếng Việt do `say -v Linh` đọc.
   Không dùng micro giả của Chromium (--use-file-for-fake-audio-capture): đã thử, whisper nghe ra câu khác hẳn và lặp lại,
   nên kết quả phụ thuộc micro giả chứ không chỉ whisper.
   Bỏ qua khi máy chưa chạy whisper:dev hoặc không có giọng Linh. */

const SENTENCE = 'Xin chào mọi người, hôm nay chúng ta họp về kế hoạch quý bốn.';
const state = readDevWhisper();
const linh = (() => { try { return /^Linh\s/m.test(execFileSync('say', ['-v', '?'], { encoding: 'utf8' })); } catch { return false; } })();

test.skip(process.platform !== 'darwin' || !state, 'Chưa có whisper.cpp từ npm run whisper:dev');

/** WAV 16 kHz mono: `seconds` giây nhiễu trắng rất nhỏ (biên độ `amp`), cố định theo hạt giống để lần chạy nào cũng như nhau */
function noiseWav(file: string, seconds: number, amp: number) {
  const n = seconds * 16000; const b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(16000, 24); b.writeUInt32LE(32000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  let seed = 1; for (let i = 0; i < n; i++) { seed = (seed * 1103515245 + 12345) & 0x7fffffff; b.writeInt16LE(Math.round((seed / 0x7fffffff * 2 - 1) * amp * 0x7fff), 44 + i * 2); }
  writeFileSync(file, b);
}

/** Ghi chú có file tải lên tên `name` trong dữ liệu đã lưu */
const importedNote = (page: Page, name: string) => page.evaluate(([k, f]) => {
  void k;
  return (window as any).tawny.notes.load().notes.find((n: any) => n.audio && n.audio.name === f) || null;
}, [STORE_KEY, name]);

test('whisper:dev → electron:dev: file tiếng Việt tải lên thành lời thoại whisper.cpp thật', async () => {
  test.skip(!linh, 'macOS chưa có giọng tiếng Việt Linh cho say');
  test.setTimeout(240_000);
  const tmp = mkdtempSync(path.join(tmpdir(), 'tawny-whisper-dev-'));
  const wav = path.join(tmp, 'xin-chao.wav');
  execFileSync('say', ['-v', 'Linh', '-o', wav, '--file-format=WAVE', '--data-format=LEI16@16000', SENTENCE]);
  const run = await launchApp({ env: devWhisperEnv({}, { state }).env });
  try {
    const { page } = run;
    expect(await page.evaluate(() => (window as any).tawny.whisper?.endpoint)).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/[0-9a-f]{32}$/);
    // Cài mới theo giao diện English nên ngôn ngữ cuộc họp mặc định là en; file mẫu nói tiếng Việt nên chọn ngôn ngữ cuộc họp tiếng Việt
    await page.evaluate(k => { const s = JSON.parse(localStorage.getItem(k) as string); s.settings.language = 'vi'; localStorage.setItem(k, JSON.stringify(s)); }, STORE_KEY);
    await page.reload();
    await expect(page.locator('#view h1').first()).toBeVisible();

    await page.evaluate(() => { location.hash = '#/recordings'; });
    const chooser = page.waitForEvent('filechooser');
    await page.locator('[data-action="import-audio"]').first().click();
    await (await chooser).setFiles(wav);

    await expect.poll(async () => (await importedNote(page, 'xin-chao.wav'))?.tsource, { timeout: 180_000 }).toBe('whisper-local');
    // Giữ khoảng trắng: chữ có dấu bị whisper tách giữa hai đoạn ("k" + "ế hoạch") phải được ghép lại (whisperLines).
    // Chỉ kiểm cụm model small nghe ổn định; nó có thể lệch dấu ở chữ khác ("hợp").
    const text = (await importedNote(page, 'xin-chao.wav')).transcript.map((l: any[]) => l[1]).join(' ').toLowerCase().replace(/\s+/g, ' ');
    expect(text).toContain('xin chào mọi người');
    expect(text).toContain('kế hoạch');
  } finally {
    await run.close();
    removeTempDir(tmp);
  }
});

test('file gần như im lặng (nhiễu rất nhỏ, 60 giây): whisper.cpp thật không bịa ra đoạn lời thoại nào', async () => {
  test.skip(!state?.vad, 'Kết quả whisper:dev chưa có model VAD, chạy lại npm run whisper:dev');
  test.setTimeout(240_000);
  const tmp = mkdtempSync(path.join(tmpdir(), 'tawny-whisper-dev-'));
  const wav = path.join(tmp, 'im-lang.wav');
  noiseWav(wav, 60, 0.003);
  const run = await launchApp({ env: devWhisperEnv({}, { state }).env });
  try {
    const { page } = run;
    await page.evaluate(() => { location.hash = '#/recordings'; });
    const chooser = page.waitForEvent('filechooser');
    await page.locator('[data-action="import-audio"]').first().click();
    await (await chooser).setFiles(wav);
    await expect(page.getByText('whisper.cpp didn’t hear any speech in this file.')).toBeVisible({ timeout: 180_000 });
    const note = await importedNote(page, 'im-lang.wav');
    expect(note.tsource).not.toBe('whisper-local');
    expect(note.transcript).toEqual([]);
  } finally {
    await run.close();
    removeTempDir(tmp);
  }
});

/* #192: file mở đầu bằng 40 giây gần như im lặng. Đoạn ≤ 30 giây đầu tiên không có tiếng (VAD không giữ gì); trước khi có request
   làm nóng (electron/whisper.ts), whisper.cpp v1.7.6 chết (SIGSEGV) ở đoạn đó vì đó là request đầu tiên của server vừa chạy. */
test('file mở đầu bằng 40 giây im lặng rồi mới nói: server không chết, có lời thoại', async () => {
  test.skip(!linh, 'macOS chưa có giọng tiếng Việt Linh cho say');
  test.skip(!state?.vad, 'Kết quả whisper:dev chưa có model VAD, chạy lại npm run whisper:dev');
  test.setTimeout(240_000);
  const tmp = mkdtempSync(path.join(tmpdir(), 'tawny-whisper-dev-'));
  const speech = path.join(tmp, 'speech.wav'); const quiet = path.join(tmp, 'quiet.wav'); const wav = path.join(tmp, 'wait-then-talk.wav');
  execFileSync('say', ['-v', 'Linh', '-o', speech, '--file-format=WAVE', '--data-format=LEI16@16000', SENTENCE]);
  noiseWav(quiet, 40, 0.003);
  // Ghép PCM: nhiễu 40 giây rồi câu nói (say ghi WAV có thể có chunk khác ngoài fmt/data: lấy đúng chunk data)
  const pcmOf = (f: string) => { const b = readFileSync(f); let o = 12; while (o + 8 <= b.length) { const id = b.toString('latin1', o, o + 4); const len = b.readUInt32LE(o + 4); if (id === 'data') return b.subarray(o + 8, o + 8 + len); o += 8 + len + (len & 1); } throw new Error('no data chunk: ' + f); };
  const pcm = Buffer.concat([pcmOf(quiet), pcmOf(speech)]);
  const head = Buffer.from(readFileSync(quiet).subarray(0, 44)); head.writeUInt32LE(36 + pcm.length, 4); head.writeUInt32LE(pcm.length, 40);
  writeFileSync(wav, Buffer.concat([head, pcm]));
  const run = await launchApp({ env: devWhisperEnv({}, { state }).env });
  try {
    const { page } = run;
    await page.evaluate(k => { const s = JSON.parse(localStorage.getItem(k) as string); s.settings.language = 'vi'; localStorage.setItem(k, JSON.stringify(s)); }, STORE_KEY);
    await page.reload();
    await expect(page.locator('#view h1').first()).toBeVisible();
    await page.evaluate(() => { location.hash = '#/recordings'; });
    const chooser = page.waitForEvent('filechooser');
    await page.locator('[data-action="import-audio"]').first().click();
    await (await chooser).setFiles(wav);
    await expect.poll(async () => (await importedNote(page, 'wait-then-talk.wav'))?.tsource, { timeout: 180_000 }).toBe('whisper-local');
    const text = (await importedNote(page, 'wait-then-talk.wav')).transcript.map((l: any[]) => l[1]).join(' ').toLowerCase().replace(/\s+/g, ' ');
    expect(text).toContain('xin chào mọi người');
    // Server đóng gói lỗi thì tiêu đề là "Couldn’t create the transcript" (#191)
    await expect(page.getByText(/Couldn.t connect to whisper\.cpp|Couldn.t create the transcript/)).toHaveCount(0);
    expect(readFileSync(path.join(run.userData, 'logs', 'whisper-server.log'), 'utf8')).not.toContain('SIGSEGV');
  } finally {
    await run.close();
    removeTempDir(tmp);
  }
});
