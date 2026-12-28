import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { FAKE_MEDIA_ARGS, noteOf, pendingAudio, recordFor, recordFromHome } from '../recording/helpers';
import { closeApp, editStore, killApp, launchApp, relaunchApp, removeTempDir } from './launch';

/* #358 tắt app thật trước khi chép lời xong, mở lại cùng thư mục dữ liệu: app chép tiếp rồi tóm tắt, không bấm gì.
   whisper-server giả giữ mọi request khi file HOLD còn, nên lúc tắt app thì lượt chép chắc chắn đang dở. */
test.describe.configure({ mode: 'serial' });
const tmp = mkdtempSync(path.join(tmpdir(), 'tawny-resume-'));
const HOLD = path.join(tmp, 'hold'); const PIDS = path.join(tmp, 'pids'); const bin = path.join(tmp, 'whisper-server'); const model = path.join(tmp, 'ggml-test.bin');
const env = { TAWNY_WHISPER_BIN: bin, TAWNY_WHISPER_MODEL: model, FAKE_WHISPER_PIDS: PIDS, FAKE_WHISPER_HOLD: HOLD };
let app: ElectronApplication | null = null; let page: Page; let userData = '';

async function allowMic() {
  await app!.evaluate(({ session }) => {
    session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === 'media'));
    session.defaultSession.setPermissionCheckHandler((_wc, permission) => permission === 'media');
  });
}
/** Về Trang chủ, thay micro. Micro có tiếng 1,2 giây rồi im 1,4 giây, lặp lại: mỗi lần "nói" thành một đoạn (như live-transcribe.spec.ts) */
async function burstMic() {
  await page.evaluate(() => {
    location.hash = '#/home';
    navigator.mediaDevices.getUserMedia = async () => {
      const ctx = new AudioContext(); const osc = ctx.createOscillator(); const gain = ctx.createGain();
      osc.frequency.value = 220; gain.gain.value = 0; osc.connect(gain);
      const dest = ctx.createMediaStreamDestination(); gain.connect(dest); osc.start();
      let on = false; const flip = () => { on = !on; gain.gain.setValueAtTime(on ? 0.3 : 0, ctx.currentTime); setTimeout(flip, on ? 1200 : 1400); };
      flip();
      return dest.stream;
    };
  });
}
async function reopen(hold = false) {
  if (!hold) rmSync(HOLD, { force: true });
  ({ app, page } = await relaunchApp(userData, env, undefined, FAKE_MEDIA_ARGS)); await allowMic();
}
/** Lời thoại của cả file (n.whisper không có live) và bản tóm tắt tự có */
async function finished(id: string) {
  await expect.poll(async () => { const n = await noteOf(page, id); return { source: n.tsource, live: !!n.whisper?.live, text: n.transcript.map((l: string[]) => l[1]).join(' '), waits: !!n.whisperQueue, summary: !!n.enhanced }; }, { timeout: 40_000 })
    .toEqual({ source: 'whisper-local', live: false, text: expect.stringContaining('Hôm nay mình chốt phương án hai.'), waits: false, summary: true });
  await page.evaluate(x => { location.hash = '#/note/' + x; }, id);
  await expect(page.locator('#transcript-list')).toContainText('Hôm nay mình chốt phương án hai.');
  await expect(page.locator('.editor-head .badge')).toHaveCount(0); await expect(page.locator('.toolbar [data-action="open-share"]')).toHaveText('Send minutes');
}

test.beforeAll(async () => {
  test.setTimeout(180_000);
  writeFileSync(bin, `#!/bin/sh\nexec "${process.execPath}" "${path.join(import.meta.dirname, 'fake-whisper-server.mjs')}" "$@"\n`, { mode: 0o755 }); writeFileSync(model, 'fake model');
  const run = await launchApp({ args: FAKE_MEDIA_ARGS, env }); ({ app, page, userData } = run); await allowMic();
  // Lọc ồn của WebRTC coi sóng sin đều là tiếng ồn: tắt cho micro giả
  await editStore(page, s => { s.settings.language = 'vi'; s.settings.autoEnhance = true; s.settings.recording = { ...(s.settings.recording || {}), noise: false, echo: false, agc: false }; });
  await page.reload(); await expect(page.locator('#view h1').first()).toBeVisible();
});
test.afterAll(async () => {
  rmSync(HOLD, { force: true });
  if (app) await closeApp(app).catch(() => {});
  try { for (const pid of readFileSync(PIDS, 'utf8').split('\n').filter(Boolean)) try { process.kill(Number(pid), 'SIGKILL'); } catch { /* đã thoát */ } } catch { /* chưa chạy server */ }
  if (userData) removeTempDir(userData);
  removeTempDir(tmp);
});

for (const [name, end] of [['kill -9', killApp], ['⌘Q', closeApp]] as const) {
  test(`RESUME-01 ${name} ngay sau khi dừng ghi, mới có phần đầu lời thoại: mở lại thì có đủ lời thoại và tóm tắt`, async () => {
    test.setTimeout(150_000);
    await burstMic();
    const id = await recordFromHome(page, { precheck: end === killApp });
    await expect(page.locator('#transcript-list .t-line').first()).toBeVisible({ timeout: 30_000 });
    writeFileSync(HOLD, ''); await recordFor(page, 9);
    await page.locator('[data-action="rec-stop"]').first().click();
    await expect.poll(async () => !!(await noteOf(page, id)).audio, { timeout: 15_000 }).toBe(true);
    const n = await noteOf(page, id); expect(n.tsource).toBe('whisper-pending'); expect(n.transcript.length).toBeGreaterThan(0); expect(n.enhanced).toBeFalsy();
    await end(app!); app = null;
    await reopen(); await finished(id);
  });
}

test('RESUME-03 đang gõ ghi chú lúc app chép tiếp rồi tóm tắt: chữ gõ sau đó vẫn vào ô ghi chú', async () => {
  test.setTimeout(150_000);
  await burstMic();
  const id = await recordFromHome(page, { precheck: false });
  await expect(page.locator('#transcript-list .t-line').first()).toBeVisible({ timeout: 30_000 });
  writeFileSync(HOLD, ''); await page.locator('[data-action="rec-stop"]').first().click();
  await expect.poll(async () => !!(await noteOf(page, id)).audio, { timeout: 15_000 }).toBe(true);
  await killApp(app!); app = null;
  await reopen(true);
  await page.evaluate(x => { location.hash = '#/note/' + x; }, id);
  await page.locator('#notes-area').click(); await page.keyboard.type('abc ');
  rmSync(HOLD, { force: true });
  await expect.poll(async () => !!(await noteOf(page, id)).enhanced, { timeout: 40_000 }).toBe(true);
  await page.keyboard.type('can nhac lai');
  await expect(page.locator('#notes-area')).toHaveValue('abc can nhac lai'); await expect(page.locator('#notes-area')).toBeFocused();
  await finished(id);
});

test('RESUME-02 kill -9 giữa lúc ghi, bấm Khôi phục: bản ghi tự có lời thoại và tóm tắt', async () => {
  test.setTimeout(150_000);
  writeFileSync(HOLD, ''); await burstMic();
  const id = await recordFromHome(page, { precheck: false });
  await expect.poll(async () => (await pendingAudio(page)).parts, { timeout: 30_000 }).toBeGreaterThan(1);
  await killApp(app!); app = null;
  await reopen();
  await page.locator('[data-action="recover-save"]').click();
  await finished(id); expect((await noteOf(page, id)).audio.recovered).toBe(true);
});
