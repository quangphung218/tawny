import { expect, test } from '@playwright/test';
import { FAKE_MEDIA_ARGS, waitRecording } from '../recording/helpers';
import { launchApp, STORE_KEY, type Launched } from './launch';

/* #140: cửa sổ chính đặt backgroundThrottling: false nên requestAnimationFrame vẫn chạy 60 khung/giây khi ẩn.
   Đang ghi mà ẩn cửa sổ (đóng xuống thanh menu để vào cuộc họp): thanh mức âm không được vẽ nữa, đồng hồ vẫn chạy.
   Hiện lại thì chạy tiếp trong vòng 1 giây. Màn đang ghi (#329) vẽ sóng trên canvas: đếm clearRect. Thanh nổi ở màn khác có
   vạch mức âm: đếm số lần ghi style lên .lvl i bằng MutationObserver. */

let run: Launched | null = null;
test.afterEach(async () => { await run?.close(); run = null; });

for (const at of ['màn đang ghi', 'thanh nổi ở Trang chủ']) test(`${at}, ẩn cửa sổ: mức âm không vẽ khung nào, đồng hồ vẫn chạy; hiện lại thì vẽ tiếp`, async () => {
  test.setTimeout(120_000);
  run = await launchApp({ args: FAKE_MEDIA_ARGS });
  const { app, page } = run;
  await app.evaluate(({ dialog, session }) => {
    session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === 'media'));
    session.defaultSession.setPermissionCheckHandler((_wc, permission) => permission === 'media');
    dialog.showMessageBoxSync = () => 1;
  });
  await page.evaluate(k => {
    const s = JSON.parse(localStorage.getItem(k) as string);
    s.settings.autoEnhance = false;
    s.settings.recording = { ...(s.settings.recording || {}), source: 'mic', countdown: false, precheck: false };
    localStorage.setItem(k, JSON.stringify(s));
  }, STORE_KEY);
  await page.reload();
  await expect(page.locator('#view h1').first()).toBeVisible();

  await page.locator('[data-action="new-rec"]').first().click();
  await waitRecording(page);
  const home = at !== 'màn đang ghi'; if (home) await page.evaluate(() => { location.hash = '#/home'; });
  await expect(page.locator(home ? '#recbar-root .lvl i' : '.rl-wave').first()).toBeAttached();
  await page.evaluate(() => {
    const w = window as any; w.__writes = 0;
    const clear = CanvasRenderingContext2D.prototype.clearRect; CanvasRenderingContext2D.prototype.clearRect = function (...a) { w.__writes++; clear.apply(this, a); };
    new MutationObserver(l => { w.__writes += l.filter(m => (m.target as Element).matches('.lvl i')).length; })
      .observe(document.body, { subtree: true, attributes: true, attributeFilter: ['style'] });
  });
  const writes = () => page.evaluate(() => (window as any).__writes as number);
  const reset = () => page.evaluate(() => { (window as any).__writes = 0; });
  const timer = () => page.locator('[data-rec-timer]').first().textContent();
  const win = (op: 'hide' | 'show') => app.evaluate(({ BrowserWindow }, o) => { BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/index.html'))![o](); }, op);
  const hidden = () => page.evaluate(() => document.documentElement.classList.contains('is-window-hidden'));

  await expect.poll(writes).toBeGreaterThan(0);

  await win('hide');
  await expect.poll(hidden).toBe(true);
  await page.waitForTimeout(100);
  await reset();
  const before = await timer();
  await page.waitForTimeout(2_000);
  expect(await writes()).toBe(0);
  expect(await timer()).not.toBe(before);

  await win('show');
  await expect.poll(hidden).toBe(false);
  await reset();
  // Micro giả của Chromium kêu mỗi giây một tiếng bíp, sóng chỉ vẽ khi có tiếng
  await expect.poll(writes, { timeout: 2_000 }).toBeGreaterThan(0);

  await page.locator('[data-action="rec-stop"]').first().click();
});
