import { expect, test } from '@playwright/test';
import { FAKE_MEDIA_ARGS, waitRecording } from '../recording/helpers';
import { launchApp, STORE_KEY, type Launched } from './launch';

/* #140: cửa sổ chính đặt backgroundThrottling: false nên requestAnimationFrame vẫn chạy 60 khung/giây khi ẩn.
   Đang ghi mà ẩn cửa sổ (đóng xuống thanh menu để vào cuộc họp): thanh mức âm không được vẽ nữa, đồng hồ vẫn chạy.
   Hiện lại thì thanh mức âm chạy tiếp trong vòng 1 giây. Đếm số lần ghi style lên .lvl i bằng MutationObserver. */

let run: Launched | null = null;
test.afterEach(async () => { await run?.close(); run = null; });

test('đang ghi, ẩn cửa sổ: thanh mức âm không vẽ khung nào, đồng hồ vẫn chạy; hiện lại thì vẽ tiếp', async () => {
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
  await expect(page.locator('.lvl i').first()).toBeAttached();
  await page.evaluate(() => {
    const w = window as any; w.__writes = 0;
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
  await expect.poll(writes, { timeout: 1_000 }).toBeGreaterThan(0);

  await page.locator('[data-action="rec-stop"]').first().click();
});
