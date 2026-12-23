import { expect, test, type Page } from '@playwright/test';
import { BASE_SETTINGS, FAKE_MEDIA_ARGS, openApp, recordFromHome } from './recording/helpers';

/* #70: app rảnh vẫn tốn ~2 % CPU và 122 lần đánh thức GPU mỗi giây vì mascot ở sidebar (và mascot idle/sleep/done trên màn)
   chạy animation lặp mãi. Lúc rảnh không còn animation vô hạn nào chạy; đang ghi thì mascot nghe vẫn chuyển động. */
test.use({ permissions: ['microphone'], launchOptions: { args: FAKE_MEDIA_ARGS } });

/** Animation lặp mãi đang chạy trên trang: tên keyframes và class của phần tử (để báo lỗi dễ đọc) */
const infinite = (page: Page) => page.evaluate(() => document.getAnimations()
  .filter(a => a.playState === 'running' && a.effect?.getTiming().iterations === Infinity)
  .map(a => `${(a as CSSAnimation).animationName} @ ${((a.effect as KeyframeEffect).target as Element | null)?.getAttribute('class') || '?'}`));

test('lúc rảnh: Trang chủ, Ghi chú, Cài đặt, Việc cần làm không có animation lặp mãi nào chạy', async ({ page }) => {
  await openApp(page, { settings: BASE_SETTINGS });
  for (const route of ['home', 'notes', 'settings', 'tasks']) {
    await page.evaluate(r => { location.hash = '#/' + r; }, route);
    await expect(page.locator('#sidebar .mascot-slot .mascot')).toBeVisible();
    // Đợi animation vào màn (screen-in, stagger) chạy xong
    await page.waitForTimeout(600);
    expect(await infinite(page), route).toEqual([]);
  }
});

test('rê chuột vào logo: mascot chớp mắt một lần rồi đứng yên', async ({ page }) => {
  await openApp(page, { settings: BASE_SETTINGS });
  await page.locator('#sidebar .brand').hover();
  const blinks = () => page.evaluate(() => document.getAnimations().filter(a => (a as CSSAnimation).animationName === 'blink').map(a => a.effect?.getTiming().iterations));
  await expect.poll(blinks).toEqual([1, 1]);
  await expect.poll(blinks, { timeout: 3_000 }).toEqual([]);
});

test('đang ghi, ở màn khác: mascot nghe ở sidebar vẫn chuyển động; màn đang ghi (#329): cú và sóng không có chuyển động lặp', async ({ page }) => {
  await openApp(page, { settings: BASE_SETTINGS });
  await recordFromHome(page);
  await expect(page.locator('.rl-owl .mascot')).toBeVisible(); expect((await infinite(page)).filter(a => !a.includes('rec-dot'))).toEqual([]);
  await page.evaluate(() => { location.hash = '#/home'; });
  await expect(page.locator('#sidebar .mascot-slot[data-mascot="listening"] .mascot--listening')).toBeVisible();
  await expect.poll(async () => (await infinite(page)).filter(a => a.startsWith('wiggle @ m-body')).length).toBeGreaterThan(0);
});
