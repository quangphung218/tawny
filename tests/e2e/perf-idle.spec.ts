import { expect, test, type Page } from '@playwright/test';
import { BASE_SETTINGS, FAKE_MEDIA_ARGS, openApp, recordFromHome } from './recording/helpers';
import { loud, say, startLive } from './recording/live-helpers';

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

test('dừng ghi (#351): chuyển động từ màn đang ghi sang dải chạy xong thì trình duyệt không vẽ khung hình nào nữa', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 820 }); await startLive(page, { both: true }); await loud(page, 'sys', true); await say(page, 'Cảm ơn em, hẹn cả nhà thứ Sáu.'); await page.waitForTimeout(800);
  const cdp = await page.context().newCDPSession(page); const ev: any[] = []; cdp.on('Tracing.dataCollected', d => ev.push(...d.value));
  const count = async (act: () => Promise<unknown>) => {
    ev.length = 0; await cdp.send('Tracing.start', { transferMode: 'ReportEvents', traceConfig: { includedCategories: ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'disabled-by-default-devtools.timeline.frame'] } } as any); await act();
    const end = new Promise(r => cdp.once('Tracing.tracingComplete', r)); await cdp.send('Tracing.end'); await end; const n = (k: string) => ev.filter(e => e.name === k).length; return { paint: n('Paint'), frames: n('DrawFrame') };
  };
  const motion = await count(async () => { await page.locator('[data-action="rec-stop"]').click(); await expect(page.locator('html.is-landing')).toHaveCount(1); await expect(page.locator('html.is-landing')).toHaveCount(0); });
  // Hộp Xem lại và các thông báo có chuyển động riêng: đóng hộp, chờ thông báo tự mất
  await page.locator('.modal').getByRole('button', { name: 'Save', exact: true }).click(); await expect(page.locator('#modal-root .modal')).toHaveCount(0); await expect(page.locator('#toast-root .toast')).toHaveCount(0, { timeout: 10_000 }); await page.mouse.move(2, 600); await page.waitForTimeout(600);
  const idle = await count(() => page.waitForTimeout(1500)); console.log(`#351 đo: lúc chuyển động ${JSON.stringify(motion)}, 1,5 s sau khi xong ${JSON.stringify(idle)}`);
  expect(motion.paint).toBeGreaterThan(0); expect(idle).toEqual({ paint: 0, frames: 0 }); expect(await page.evaluate(() => document.getAnimations().filter(a => a.playState === 'running').length)).toBe(0);
});
