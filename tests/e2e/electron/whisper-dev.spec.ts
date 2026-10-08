import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { devWhisperEnv, readDevWhisper } from '../../../scripts/whisper-dev-env.mjs';
import { launchApp, STORE_KEY } from './launch';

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
test.skip(!linh, 'macOS chưa có giọng tiếng Việt Linh cho say');

/** Ghi chú có file tải lên tên `name` trong dữ liệu đã lưu */
const importedNote = (page: Page, name: string) => page.evaluate(([k, f]) => {
  const s = JSON.parse(localStorage.getItem(k) as string);
  return s.notes.find((n: any) => n.audio && n.audio.name === f) || null;
}, [STORE_KEY, name]);

test('whisper:dev → electron:dev: file tiếng Việt tải lên thành lời thoại whisper.cpp thật', async () => {
  test.setTimeout(240_000);
  const tmp = mkdtempSync(path.join(tmpdir(), 'cu-not-whisper-dev-'));
  const wav = path.join(tmp, 'xin-chao.wav');
  execFileSync('say', ['-v', 'Linh', '-o', wav, '--file-format=WAVE', '--data-format=LEI16@16000', SENTENCE]);
  const run = await launchApp({ env: devWhisperEnv({}, { state }).env });
  try {
    const { page } = run;
    expect(await page.evaluate(() => (window as any).cuNot.whisper?.endpoint)).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);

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
    rmSync(tmp, { recursive: true, force: true });
  }
});
