import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { devWhisperEnv, readDevWhisper } from '../../../scripts/whisper-dev-env.mjs';
import { FAKE_MEDIA_ARGS, noteOf, recordFor, recordFromHome } from '../recording/helpers';
import { launchApp } from './launch';

/* whisper.cpp thật từ npm run whisper:dev, đi đúng đường của npm run electron:dev: cùng biến môi trường (scripts/whisper-dev-env.mjs),
   tiến trình chính chạy whisper-server (electron/whisper.ts), ghi từ micro rồi renderer gửi WAV tới /inference (src/transcript/whisper.ts).
   Micro giả của Chromium phát câu tiếng Việt do `say -v Linh` đọc. Bỏ qua khi máy chưa chạy whisper:dev hoặc không có giọng Linh. */

const SENTENCE = 'Xin chào mọi người, hôm nay chúng ta họp về kế hoạch quý bốn.';
const state = readDevWhisper();
const linh = (() => { try { return /^Linh\s/m.test(execFileSync('say', ['-v', '?'], { encoding: 'utf8' })); } catch { return false; } })();

test.skip(process.platform !== 'darwin' || !state, 'Chưa có whisper.cpp từ npm run whisper:dev');
test.skip(!linh, 'macOS chưa có giọng tiếng Việt Linh cho say');

test('whisper:dev → electron:dev: câu tiếng Việt ghi từ micro thành lời thoại whisper.cpp thật', async () => {
  test.setTimeout(240_000);
  const tmp = mkdtempSync(path.join(tmpdir(), 'cu-not-whisper-dev-'));
  const wav = path.join(tmp, 'xin-chao.wav');
  execFileSync('say', ['-v', 'Linh', '-o', wav, '--file-format=WAVE', '--data-format=LEI16@16000', SENTENCE]);
  const run = await launchApp({ args: [...FAKE_MEDIA_ARGS, `--use-file-for-fake-audio-capture=${wav}`], env: devWhisperEnv({}, { state }).env });
  try {
    const { app, page } = run;
    await app.evaluate(({ session }) => {
      session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === 'media'));
      session.defaultSession.setPermissionCheckHandler((_wc, permission) => permission === 'media');
    });
    expect(await page.evaluate(() => (window as any).cuNot.whisper?.endpoint)).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);

    const id = await recordFromHome(page);
    await recordFor(page, 8);
    await page.locator('[data-action="rec-stop"]').first().click();

    await expect.poll(async () => (await noteOf(page, id)).tsource, { timeout: 180_000 }).toBe('whisper-local');
    const text = (await noteOf(page, id)).transcript.map((l: any[]) => l[1]).join(' ').toLowerCase();
    expect(text).toContain('chào');
    expect(text).toMatch(/họp|kế hoạch/);
  } finally {
    await run.close();
    rmSync(tmp, { recursive: true, force: true });
  }
});
