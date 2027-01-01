import { expect, test, type Page } from '@playwright/test';
import { FAKE_MEDIA_ARGS, STORE_KEY, captureFromMenu, noteOf, passPrecheck, waitRecording } from '../recording/helpers';
import path from 'node:path';
import { launchApp, type Launched } from './launch';

/* #125 Hộp chọn màn hình hay cửa sổ cho Chụp màn hình và phím ⌘⌥⇧S trên desktop (src/media/picker.ts, electron/capture-source.ts).
   desktopCapturer.getSources được thay bằng danh sách giả: một màn hình, một cửa sổ. Mọi lần gọi getSources ghi lại loại nguồn
   được xin. display-media-hook.cjs ghi lại nguồn mà setDisplayMediaRequestHandler của app trả (__answers) rồi cho Chromium chụp
   khung trang của app thay cho nguồn giả: chụp thật 'window:42:0' cần cửa sổ đó có trên máy và quyền Ghi màn hình, máy CI
   macOS không có cả hai. Phím chụp toàn cục được gọi qua hàm nghe đã đăng ký với globalShortcut. */

test.describe.configure({ mode: 'serial' });

let run: Launched | null = null;
// Đóng app khi đang ghi thì trang hỏi beforeunload: dừng ghi trước
test.afterEach(async () => {
  const stop = run?.page.locator('[data-action="rec-stop"]').first();
  if (stop && await stop.isVisible().catch(() => false)) { await stop.click(); await expect(stop).toBeHidden({ timeout: 15_000 }).catch(() => {}); }
  await run?.close().catch(() => {}); run = null;
});

const HOOK = path.join(import.meta.dirname, 'display-media-hook.cjs');
const SHOT_ACC = 'CommandOrControl+Alt+Shift+S';
const shots = async (page: Page, id: string) => ((await noteOf(page, id)).shots || []).length;
const errorToasts = (page: Page) => page.locator('#toast-root .toast-error');

async function open() {
  // Không dùng --use-fake-ui-for-media-stream: cờ đó tự trả lời getDisplayMedia, bỏ qua setDisplayMediaRequestHandler
  run = await launchApp({ args: ['-r', HOOK, ...FAKE_MEDIA_ARGS.filter(a => a !== '--use-fake-ui-for-media-stream')] });
  const { app, page } = run;
  await app.evaluate(({ desktopCapturer, dialog, globalShortcut, nativeImage, session, systemPreferences }) => {
    const g = globalThis as any;
    g.__calls = [] as string[][]; g.__keys = new Map<string, () => void>();
    session.defaultSession.setPermissionRequestHandler((wc, permission, cb, details) => (permission === 'media' ? cb(true) : g.__appPermissions.request(wc, permission, cb, details)));
    session.defaultSession.setPermissionCheckHandler((wc, permission, origin, details) => permission === 'media' || g.__appPermissions.check(wc, permission, origin, details));
    dialog.showMessageBoxSync = () => 1;
    (systemPreferences as any).getMediaAccessStatus = () => 'granted';
    const reg = globalShortcut.register.bind(globalShortcut);
    (globalShortcut as any).register = (acc: string, cb: () => void) => { g.__keys.set(acc, cb); return reg(acc, cb); };
    // Ảnh 1×1 (BGRA): màn hình đỏ, cửa sổ xanh dương
    const red = nativeImage.createFromBitmap(Buffer.from([0, 0, 255, 255]), { width: 1, height: 1 });
    const blue = nativeImage.createFromBitmap(Buffer.from([255, 0, 0, 255]), { width: 1, height: 1 });
    (desktopCapturer as any).getSources = async (o: { types: string[] }) => {
      g.__calls.push([...o.types]);
      const all = [{ id: 'screen:1:0', name: 'Entire screen', thumbnail: red }, { id: 'window:42:0', name: 'Design review — Slides', thumbnail: blue }];
      return all.filter(s => o.types.includes(s.id.split(':')[0]));
    };
  });
  await page.evaluate(k => {
    const s = JSON.parse(localStorage.getItem(k) as string);
    s.settings.autoEnhance = false;
    s.settings.recording = { ...(s.settings.recording || {}), source: 'mic', countdown: false };
    localStorage.setItem(k, JSON.stringify(s));
  }, STORE_KEY);
  await page.reload();
  await expect(page.locator('#view h1').first()).toBeVisible();
  await wrapDisplayMedia(page);
  return run;
}

/** Gọi getDisplayMedia thật (qua setDisplayMediaRequestHandler và display-media-hook.cjs), ghi lại lần gọi
    rồi trả luồng canvas 4×4 để renderer chụp được một khung hình */
async function wrapDisplayMedia(page: Page) {
  await page.evaluate(() => {
    const md = navigator.mediaDevices; const real = md.getDisplayMedia.bind(md); const w = window as any; w.__got = [];
    md.getDisplayMedia = async (c?: DisplayMediaStreamOptions) => {
      const s = await real(c);
      w.__got.push({ video: s.getVideoTracks().length });
      s.getTracks().forEach(x => x.stop());
      const cv = document.createElement('canvas'); cv.width = 4; cv.height = 4;
      const g = cv.getContext('2d')!; const draw = () => { g.fillStyle = '#0a0'; g.fillRect(0, 0, 4, 4); }; draw(); setInterval(draw, 50);
      return cv.captureStream(10);
    };
  });
}
const got = (page: Page) => page.evaluate(() => (window as any).__got as { video: number }[]);
/** Nguồn mà setDisplayMediaRequestHandler của app trả, theo thứ tự (display-media-hook.cjs) */
const answers = (r: Launched) => r.app.evaluate(() => (globalThis as any).__answers as ({ id: string; name: string; audio: string | null } | null)[]);

/** Trang chủ › Ghi âm ngay; hộp kiểm tra trước khi ghi chỉ hiện lần đầu */
async function startRecording(page: Page, { precheck = true } = {}) {
  await page.locator('[data-action="new-rec"]').first().click();
  await expect(page).toHaveURL(/#\/note\/n-/);
  if (precheck) await passPrecheck(page);
  await waitRecording(page);
  return page.evaluate(() => location.hash.replace(/^#\/note\//, '').split('?')[0]);
}
const calls = (r: Launched) => r.app.evaluate(() => (globalThis as any).__calls as string[][]);
const pressShot = (r: Launched) => r.app.evaluate((_e, acc) => { const cb = (globalThis as any).__keys.get(acc); if (!cb) throw new Error('shot shortcut not registered'); cb(); }, SHOT_ACC);

test('WP-01 Chụp màn hình mở hộp chọn; Esc huỷ thì không chụp, không báo lỗi, không gọi getDisplayMedia', async () => {
  const r = await open(); const { page } = r;
  const id = await startRecording(page);
  await captureFromMenu(page, 'media-shot');
  const modal = page.locator('.modal');
  await expect(modal.locator('#modal-title')).toHaveText('Choose what to capture');
  await expect(modal.locator('.cap-src')).toHaveCount(2);
  await expect(modal.locator('.cap-src[data-cap-src="screen:1:0"]')).toContainText('Entire screen');
  await expect(modal.locator('.cap-src[data-cap-src="window:42:0"]')).toContainText('Design review — Slides');
  await expect(modal.locator('.cap-group')).toHaveText(['Screens', 'Windows']);
  await expect(modal.locator('.cap-src[aria-pressed="true"]')).toHaveCount(0);
  expect(await modal.locator('.cap-src img').evaluateAll(imgs => imgs.every(i => (i as HTMLImageElement).src.startsWith('data:image/png')))).toBe(true);
  expect(await calls(r)).toEqual([['screen', 'window']]);
  await page.keyboard.press('Escape');
  await expect(page.locator('.modal')).toHaveCount(0);
  await page.waitForTimeout(500);
  expect(await shots(page, id)).toBe(0);
  await expect(errorToasts(page)).toHaveCount(0);
  // Renderer không gọi getDisplayMedia, setDisplayMediaRequestHandler không liệt kê nguồn
  expect(await got(page)).toEqual([]);
  expect(await calls(r)).toEqual([['screen', 'window']]);
  // Nút Huỷ cũng vậy
  await captureFromMenu(page, 'media-shot');
  await page.locator('.modal-foot [data-action="close-modal"]').click();
  await expect(page.locator('.modal')).toHaveCount(0);
  await page.waitForTimeout(300);
  expect(await shots(page, id)).toBe(0);
  await expect(errorToasts(page)).toHaveCount(0);
  expect(await calls(r)).toEqual([['screen', 'window'], ['screen', 'window']]);
  // Quay màn hình cũng hỏi chọn nguồn; Esc thì không quay
  await captureFromMenu(page, 'media-clip');
  await expect(page.locator('.modal #modal-title')).toHaveText('Choose what to capture');
  await page.keyboard.press('Escape');
  await expect(page.locator('.modal')).toHaveCount(0);
  await page.waitForTimeout(300);
  await expect(page.locator('[data-action="media-clip"]')).toHaveAttribute('aria-pressed', 'false');
  expect(await got(page)).toEqual([]);
  await expect(errorToasts(page)).toHaveCount(0);
});

test('WP-02 chọn cửa sổ: chụp đúng cửa sổ đó, phím chụp dùng lại nó trong bản ghi; dừng ghi thì quên', async () => {
  test.setTimeout(60_000);
  const r = await open(); const { page } = r;
  const id = await startRecording(page);
  await captureFromMenu(page, 'media-shot');
  await page.locator('.modal .cap-src[data-cap-src="window:42:0"]').click();
  await expect(page.locator('#toast-root .toast', { hasText: /Screenshot saved at/ })).toBeVisible({ timeout: 10_000 });
  await expect.poll(() => shots(page, id)).toBe(1);
  // Lần liệt kê của hộp chọn, rồi lần của setDisplayMediaRequestHandler: có cả cửa sổ vì nguồn đã chọn là cửa sổ
  expect(await calls(r)).toEqual([['screen', 'window'], ['screen', 'window']]);
  await expect(page.locator('.media-preview .media-shot img')).toHaveCount(1);
  expect(await answers(r)).toEqual([{ id: 'window:42:0', name: 'Design review — Slides', audio: null }]);
  expect(await got(page)).toEqual([{ video: 1 }]);

  // Phím ⌘⌥⇧S: chụp cửa sổ đã chọn (ảnh thu nhỏ màu xanh của nguồn giả), không phải màn hình chính
  await pressShot(r);
  await expect.poll(() => shots(page, id)).toBe(2);
  expect((await calls(r)).at(-1)).toEqual(['screen', 'window']);
  const px = await page.evaluate(async ({ k, id }) => {
    const n = (window as any).tawny.notes.load().notes.find((x: any) => x.id === id);
    const mid = n.shots[1].id as string;
    const blob: Blob = await new Promise((res, rej) => {
      const o = indexedDB.open('tawny-media', 1);
      o.onsuccess = () => { const q = o.result.transaction('items').objectStore('items').get(mid); q.onsuccess = () => res(q.result.blob); q.onerror = () => rej(q.error); };
    });
    const bmp = await createImageBitmap(blob); const c = new OffscreenCanvas(1, 1); const g = c.getContext('2d')!; g.drawImage(bmp, 0, 0);
    return [...g.getImageData(0, 0, 1, 1).data];
  }, { k: STORE_KEY, id });
  expect(px.slice(0, 3)).toEqual([0, 0, 255]);

  // Đường âm thanh của máy dự phòng (src/recording/capture.ts, getDisplayMedia có audio) giữ hành vi cũ dù đã chọn cửa sổ:
  // màn hình chính kèm loopback, chỉ xin danh sách màn hình, không hỏi chọn nguồn
  const before = (await calls(r)).length;
  await page.evaluate(() => navigator.mediaDevices.getDisplayMedia({ video: true, audio: true }));
  expect((await answers(r)).at(-1)).toEqual({ id: 'screen:1:0', name: 'Entire screen', audio: 'loopback' });
  expect((await calls(r)).slice(before)).toEqual([['screen']]);
  await expect(page.locator('.modal')).toHaveCount(0);

  // Mở lại hộp chọn: cửa sổ đã chọn được đánh dấu
  await captureFromMenu(page, 'media-shot');
  await expect(page.locator('.modal .cap-src[aria-pressed="true"]')).toHaveAttribute('data-cap-src', 'window:42:0');
  await page.keyboard.press('Escape');
  await expect(page.locator('.modal')).toHaveCount(0);

  // Dừng ghi rồi ghi lại: phím chụp quay về màn hình chính (chỉ xin màn hình)
  await page.locator('[data-action="rec-stop"]').first().click();
  await expect(page.locator('[data-action="rec-stop"]')).toHaveCount(0, { timeout: 15_000 });
  // Tiến trình chính biết đã dừng ghi (rec-state gửi mỗi giây): phím chụp đã gỡ
  await expect.poll(() => r.app.evaluate(({ globalShortcut }, acc) => globalShortcut.isRegistered(acc), SHOT_ACC)).toBe(false);
  // Hộp sau khi dừng ghi (Review recording…) nếu có: đóng
  await page.waitForTimeout(500);
  if (await page.locator('.modal').count()) { await page.keyboard.press('Escape'); await expect(page.locator('.modal')).toHaveCount(0); }
  await page.evaluate(() => { location.hash = '#/'; });
  const id2 = await startRecording(page, { precheck: false });
  await expect.poll(() => r.app.evaluate(({ globalShortcut }, acc) => globalShortcut.isRegistered(acc), SHOT_ACC)).toBe(true);
  await pressShot(r);
  await expect.poll(() => shots(page, id2)).toBe(1);
  await expect.poll(async () => (await calls(r)).at(-1)).toEqual(['screen']);
});
