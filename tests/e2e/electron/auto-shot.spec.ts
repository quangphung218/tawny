import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { FAKE_MEDIA_ARGS, STORE_KEY, captureFromMenu, noteOf, passPrecheck, waitRecording } from '../recording/helpers';
import { launchApp, removeTempDir, todayAt, type Launched } from './launch';

/* #266 Tự chụp cửa sổ họp khi slide đổi (src/media/auto-shot.ts, electron/capture-source.ts). desktopCapturer.getSources trả danh sách
   giả; display-media-hook.cjs ghi nguồn mà app trả cho getDisplayMedia (__answers), như window-picker.spec.ts. Luồng hình là canvas
   1280×720 mà test vẽ slide lên. Âm thanh của máy lấy từ tawny-helper giả, để kiểm luồng hình không làm ngắt âm thanh. */

test.describe.configure({ mode: 'serial' });

const HOOK = path.join(import.meta.dirname, 'display-media-hook.cjs');
const tmp = mkdtempSync(path.join(tmpdir(), 'tawny-autoshot-'));
let run: Launched | null = null; let pidsFile = ''; let launches = 0;
test.afterEach(async () => {
  const stop = run?.page.locator('[data-action="rec-stop"]').first();
  if (stop && await stop.isVisible().catch(() => false)) { await stop.click(); await expect(stop).toBeHidden({ timeout: 15_000 }).catch(() => {}); }
  await run?.close().catch(() => {}); run = null;
});
test.afterAll(() => { removeTempDir(tmp); });

const helperAlive = () => readFileSync(pidsFile, 'utf8').split('\n').filter(Boolean).map(Number).some(pid => { try { process.kill(pid, 0); return true; } catch { return false; } });

async function open(recording: Record<string, unknown> = {}) {
  pidsFile = path.join(tmp, `pids-${++launches}`);
  run = await launchApp({
    args: ['-r', HOOK, ...FAKE_MEDIA_ARGS.filter(a => a !== '--use-fake-ui-for-media-stream')], now: todayAt(13, 45),
    env: { TAWNY_HELPER: path.join(import.meta.dirname, 'fake-helper.mjs'), FAKE_HELPER_MODE: '', FAKE_HELPER_PIDS: pidsFile },
  });
  const { app, page } = run;
  await app.evaluate(({ desktopCapturer, dialog, nativeImage, session, systemPreferences }) => {
    const g = globalThis as any; g.__windows = ['window:42:0'];
    session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === 'media'));
    session.defaultSession.setPermissionCheckHandler((_wc, permission) => permission === 'media');
    dialog.showMessageBoxSync = () => 1;
    (systemPreferences as any).getMediaAccessStatus = () => 'granted';
    const px = nativeImage.createFromBitmap(Buffer.from([255, 0, 0, 255]), { width: 1, height: 1 });
    (desktopCapturer as any).getSources = async (o: { types: string[] }) => [{ id: 'screen:1:0', name: 'Entire screen', thumbnail: px }, ...g.__windows.map((id: string) => ({ id, name: 'Zoom Meeting', thumbnail: px }))].filter(s => o.types.includes(s.id.split(':')[0]));
  });
  await page.evaluate(([k, rec]) => {
    const s = JSON.parse(localStorage.getItem(k as string) as string);
    s.settings.autoEnhance = false;
    s.settings.recording = { ...(s.settings.recording || {}), source: 'mic-tab', countdown: false, ...(rec as object) };
    localStorage.setItem(k as string, JSON.stringify(s));
  }, [STORE_KEY, recording] as const);
  await page.reload();
  await expect(page.locator('#view h1').first()).toBeVisible();
  // Gọi getDisplayMedia thật (qua setDisplayMediaRequestHandler), rồi trả luồng canvas có slide do test vẽ
  await page.evaluate(() => {
    const w = window as any; const md = navigator.mediaDevices; const real = md.getDisplayMedia.bind(md);
    w.__streams = []; w.__slide = { id: 1, lines: 4 };
    const cv = document.createElement('canvas'); cv.width = 1280; cv.height = 720; const g = cv.getContext('2d')!;
    const draw = () => {
      const { id, lines } = w.__slide; g.fillStyle = '#fff'; g.fillRect(0, 0, 1280, 720); g.fillStyle = '#222';
      g.font = 'bold 56px sans-serif'; g.fillText(`Slide ${id}: ${['Doanh thu quý ba', 'Kế hoạch tuyển dụng', 'Rủi ro và hạn chót'][id - 1]}`, 70, 110);
      g.font = '34px sans-serif'; for (let i = 0; i < lines; i++) g.fillText(`${i + 1}. Nội dung số ${id * 10 + i} của slide, ${'việc '.repeat(id + i)}`, 90, 220 + i * 100);
    };
    draw(); setInterval(draw, 200);
    md.getDisplayMedia = async (c?: DisplayMediaStreamOptions) => {
      const s = await real(c); s.getTracks().forEach(x => x.stop());
      const out = cv.captureStream(5); w.__streams.push(out); return out;
    };
  });
  return run;
}
const slide = (page: Page, id: number, lines = 4) => page.evaluate(s => { (window as any).__slide = s; }, { id, lines });
const answers = (r: Launched) => r.app.evaluate(() => ((globalThis as any).__answers as ({ id: string; audio: string | null } | null)[]).map(a => a && { id: a.id, audio: a.audio }));
const button = (page: Page) => page.locator('.rec-toolbar .rec-auto');
const shots = async (page: Page, id: string) => ((await noteOf(page, id)).shots || []) as { id: string; t: number; auto?: boolean }[];

async function startRecording(page: Page) {
  await page.locator('[data-action="new-rec"]').first().click();
  await expect(page).toHaveURL(/#\/note\/n-/);
  await passPrecheck(page); await waitRecording(page);
  return page.evaluate(() => location.hash.replace(/^#\/note\//, '').split('?')[0]);
}
const choose = (page: Page) => page.locator('.modal .cap-src[data-cap-src="window:42:0"]').click();

test('AS-01 bật từ menu +: mỗi slide một ảnh, slide hiện thêm dòng thì thay ảnh, quay lại thì không chụp lại; xoá từng ảnh và xoá hết', async () => {
  test.setTimeout(120_000);
  const r = await open(); const { page } = r;
  const id = await startRecording(page);
  await expect(button(page)).toBeHidden();
  await captureFromMenu(page, 'media-auto');
  await expect(page.locator('.modal #modal-title')).toHaveText('Choose the meeting window');
  await expect(page.locator('.modal')).toContainText('Remember to tell everyone before you capture what they share.');
  await expect(page.locator('.modal .cap-src')).toHaveCount(1);
  await choose(page);
  await expect(button(page)).toHaveText(/Capturing slides · 0/);
  await expect(button(page)).toHaveAttribute('aria-pressed', 'true');
  expect((await answers(r)).at(-1)).toEqual({ id: 'window:42:0', audio: null });
  // Số ảnh đọc được ở nút, không nằm trong vùng aria-live nào
  expect(await button(page).evaluate(b => !!b.closest('[aria-live]:not([aria-live="off"]), [role="status"], [role="alert"], [role="log"]'))).toBe(false);

  await expect.poll(() => shots(page, id).then(s => s.length), { timeout: 15_000 }).toBe(1);
  await expect(page.locator('#toast-root .toast', { hasText: /Screenshot saved/ })).toHaveCount(0);
  await slide(page, 2, 1);
  await expect.poll(() => shots(page, id).then(s => s.length), { timeout: 15_000 }).toBe(2);
  const before = (await shots(page, id))[1];
  // Con trỏ và focus ở nút xoá giữ nguyên khi ảnh mới tới
  await page.locator('.media-shot [data-action="shot-del"]').first().focus();
  await slide(page, 2, 4);
  await expect.poll(async () => (await shots(page, id))[1].id, { timeout: 15_000 }).not.toBe(before.id);
  expect((await shots(page, id))[1].t).toBe(before.t);
  expect(await page.evaluate(() => (document.activeElement as HTMLElement)?.dataset.action)).toBe('shot-del');
  await slide(page, 1); await page.waitForTimeout(8000);
  expect(await shots(page, id)).toHaveLength(2);
  await expect(button(page)).toHaveText(/Capturing slides · 2/);
  await expect(page.locator('.media-preview .media-shot img[src^="blob:"]')).toHaveCount(2);
  // Âm thanh của máy vẫn đang thu
  expect(helperAlive()).toBe(true);

  // Tạm dừng ghi: slide mới không được chụp; ghi tiếp thì chụp
  await page.locator('.rec-toolbar [data-action="rec-toggle-pause"]').click();
  await expect(button(page)).toHaveText(/Slide capture paused/);
  await slide(page, 3); await page.waitForTimeout(7000);
  expect(await shots(page, id)).toHaveLength(2);
  await page.locator('.rec-toolbar [data-action="rec-toggle-pause"]').click();
  await expect.poll(() => shots(page, id).then(s => s.length), { timeout: 15_000 }).toBe(3);
  if (process.env.AUTO_SHOT_PICS) await page.screenshot({ path: path.join(process.env.AUTO_SHOT_PICS, 'recording.png') });

  // Chụp tay thêm một ảnh, rồi dừng ghi
  await captureFromMenu(page, 'media-shot'); await choose(page);
  await expect.poll(() => shots(page, id).then(s => s.length)).toBe(4);
  expect((await answers(r)).at(-1)).toEqual({ id: 'window:42:0', audio: null });
  await page.locator('[data-action="rec-stop"]').first().click();
  await expect(page.locator('[data-action="rec-stop"]')).toHaveCount(0, { timeout: 15_000 });
  expect(await page.evaluate(() => (window as any).__streams.every((s: MediaStream) => s.getTracks().every(t => t.readyState === 'ended')))).toBe(true);
  await expect.poll(async () => (await noteOf(page, id)).audio?.channels).toBe('mic+system');
  await page.waitForTimeout(500);
  if (await page.locator('.modal').count()) { await page.keyboard.press('Escape'); await expect(page.locator('.modal')).toHaveCount(0); }

  await page.locator('[data-action="shot-del"]').first().click();
  await page.locator('[data-action="confirm-ok"]').click();
  await expect.poll(() => shots(page, id).then(s => s.length)).toBe(3);
  await expect(page.locator('.media-auto')).toContainText('2 slides captured automatically');
  await page.locator('[data-action="shots-auto-clear"]').click();
  await page.locator('[data-action="confirm-ok"]').click();
  await expect.poll(() => shots(page, id).then(s => s.map(x => !!x.auto))).toEqual([false]);
  await expect.poll(() => page.evaluate(() => new Promise(res => { const o = indexedDB.open('tawny-media', 1); o.onsuccess = () => { const q = o.result.transaction('items').objectStore('items').count(); q.onsuccess = () => res(q.result); }; }))).toBe(1);
});

test('AS-02 bật ở Cài đặt: bắt đầu ghi là hỏi cửa sổ; cửa sổ đóng trước khi chụp thì không chụp gì, đóng giữa chừng thì dừng và báo', async () => {
  test.setTimeout(90_000);
  const r = await open(); const { page } = r;
  await page.evaluate(() => { location.hash = '#/settings#mic'; });
  const sw = page.locator('[data-key="recording.autoShot"]'); await expect(sw).not.toBeChecked();
  await page.locator('label.switch', { has: sw }).click(); await expect(sw).toBeChecked();
  if (process.env.AUTO_SHOT_PICS) await page.screenshot({ path: path.join(process.env.AUTO_SHOT_PICS, 'settings.png') });
  await page.evaluate(() => { location.hash = '#/'; });
  const id = await startRecording(page);
  await expect(page.locator('.modal #modal-title')).toHaveText('Choose the meeting window');
  if (process.env.AUTO_SHOT_PICS) await page.screenshot({ path: path.join(process.env.AUTO_SHOT_PICS, 'picker.png') });
  // Cửa sổ đóng sau khi danh sách hiện: app trả rỗng, không chụp màn hình thay
  await r.app.evaluate(() => { (globalThis as any).__windows = []; });
  await choose(page);
  await expect(page.locator('#toast-root .toast-error')).toContainText('Could not capture slides from this window');
  expect((await answers(r)).at(-1)).toBeNull();
  await expect(button(page)).toHaveText(/^Capture slides/);

  await r.app.evaluate(() => { (globalThis as any).__windows = ['window:42:0']; });
  await button(page).click(); await choose(page);
  await expect.poll(() => shots(page, id).then(s => s.length), { timeout: 15_000 }).toBe(1);
  await page.evaluate(() => { const tr = (window as any).__streams.at(-1).getVideoTracks()[0]; tr.stop(); tr.dispatchEvent(new Event('ended')); });
  await expect(button(page)).toHaveText(/Slide capture stopped · 1/);
  await expect(page.locator('#toast-root')).toContainText('The recording continues.');
  await slide(page, 2); await page.waitForTimeout(6000);
  expect(await shots(page, id)).toHaveLength(1);
  await expect(page.locator('[data-action="rec-stop"]').first()).toBeVisible();
  expect((await answers(r)).filter(a => a && a.id.startsWith('screen:'))).toEqual([]);
});
