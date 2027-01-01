import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { launchApp, type Launched } from './launch';

/* #70: cửa sổ ẩn (bấm đóng trên macOS chỉ ẩn) vẫn vẽ animation lặp mãi vì backgroundThrottling: false.
   Tiến trình chính báo hiện/ẩn, renderer gắn html.is-window-hidden và CSS dừng animation vô hạn (states.css). */

test.describe.configure({ mode: 'serial' });

let run: Launched;
let app: ElectronApplication;
let page: Page;

test.beforeAll(async () => {
  test.setTimeout(180_000);
  run = await launchApp();
  ({ app, page } = run);
  await expect(page.locator('#sidebar .mascot-slot .mascot')).toBeVisible();
  // Mascot đang nghe (như lúc ghi) để có animation lặp mãi mà không cần ghi thật
  await page.evaluate(() => {
    const m = (document.querySelector('#tpl-mascot') as HTMLTemplateElement).content.firstElementChild!.cloneNode(true) as Element;
    m.classList.add('mascot--listening'); m.id = 'probe-mascot';
    document.body.append(m);
  });
});

test.afterAll(async () => { await run?.close(); });

/** Trạng thái chạy của animation lặp mãi trong mascot thử */
const states = () => page.evaluate(() => [...new Set(document.getAnimations()
  .filter(a => ((a.effect as KeyframeEffect).target as Element | null)?.closest('#probe-mascot') && a.effect?.getTiming().iterations === Infinity)
  .map(a => a.playState))]);
const hidden = () => page.evaluate(() => document.documentElement.classList.contains('is-window-hidden'));
const win = (op: 'hide' | 'show' | 'minimize' | 'restore') => app.evaluate(({ BrowserWindow }, o) => { BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/index.html'))![o](); }, op);

test('cửa sổ hiện: mascot chuyển động, html không có is-window-hidden', async () => {
  expect(await hidden()).toBe(false);
  expect(await states()).toEqual(['running']);
});

test('ẩn cửa sổ: visibilityState vẫn là visible nhưng animation lặp mãi dừng; hiện lại thì chạy tiếp', async () => {
  await win('hide');
  await expect.poll(hidden).toBe(true);
  // Lý do phải báo từ tiến trình chính: backgroundThrottling: false giữ Page Visibility ở visible
  expect(await page.evaluate(() => document.visibilityState)).toBe('visible');
  await expect.poll(states).toEqual(['paused']);
  await win('show');
  await expect.poll(hidden).toBe(false);
  await expect.poll(states).toEqual(['running']);
});

test('thu nhỏ cửa sổ cũng dừng animation, mở lại thì chạy tiếp', async () => {
  await win('minimize');
  await expect.poll(hidden).toBe(true);
  await expect.poll(states).toEqual(['paused']);
  await win('restore');
  await expect.poll(hidden).toBe(false);
  await expect.poll(states).toEqual(['running']);
});

test('trang nạp lại khi cửa sổ đang ẩn: vẫn biết là đang ẩn', async () => {
  await win('hide');
  await expect.poll(hidden).toBe(true);
  await page.reload();
  await expect(page.locator('#sidebar .mascot-slot .mascot')).toBeAttached();
  await expect.poll(hidden).toBe(true);
  await win('show');
  await expect.poll(hidden).toBe(false);
});
