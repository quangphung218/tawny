import { expect, test } from '@playwright/test';
import { BASE_SETTINGS, FAKE_MEDIA_ARGS, openApp, recordFor, recordFromHome, watchSilence } from './helpers';

/* #67: micro gửi im lặng trong lúc ghi. Micro giả của Chromium (tiếng bíp), rồi tắt track: Chromium gửi toàn số 0. */
// AudioContext đo trong test (watchSilence) tạo bằng page.evaluate, không có thao tác người dùng: cho chạy không cần cử chỉ
test.use({ permissions: ['microphone'], launchOptions: { args: [...FAKE_MEDIA_ARGS, '--autoplay-policy=no-user-gesture-required'] } });

test('micro gửi toàn số 0 khi đang ghi: cảnh báo trong 3 giây, có tiếng lại thì ẩn; phòng có tiếng không báo', async ({ page }) => {
  // Đồng hồ chạy (không đứng yên ở NOW): bộ đếm im lặng đo bằng Date.now
  await openApp(page, { settings: BASE_SETTINGS, clock: 'flow' });
  await recordFromHome(page);
  await recordFor(page, 4);
  // Micro giả của Chromium (tiếng bíp) đang có tiếng: không báo
  await expect(page.locator('[data-mic-warn]')).toHaveCount(0);
  // Tắt track: Chromium gửi toàn số 0 như micro bị chặn quyền hay tắt tiếng
  await watchSilence(page);
  await page.evaluate(() => { (window as any).__streams.flatMap((s: MediaStream) => s.getAudioTracks()).forEach((t: MediaStreamTrack) => { t.enabled = false; }); });
  const warn = page.locator('#side-pane [data-mic-warn="zero"]');
  await expect(warn).toBeVisible({ timeout: 4_000 });
  // Từ mẫu khác 0 cuối cùng micro gửi tới lúc banner vào DOM (không tính độ trễ Chromium áp track.enabled = false)
  const at = await page.evaluate(() => ({ warn: (window as any).__warnAt, sound: (window as any).__lastSound }));
  expect(at.sound).toBeGreaterThan(0);
  expect(at.warn - at.sound).toBeLessThanOrEqual(3_000);
  await expect(warn).toContainText('The microphone is sending pure silence');
  await expect(warn.locator('a[href="#/settings#mic"]')).toHaveText(/Change mic/);
  await expect(warn).toHaveAttribute('role', 'status');

  // Rời màn ghi chú: cảnh báo nổi trên thanh ghi
  await page.evaluate(() => { location.hash = '#/home'; });
  await expect(page.locator('#recbar-root [data-mic-warn="zero"]')).toBeVisible();

  await page.evaluate(() => { (window as any).__streams.flatMap((s: MediaStream) => s.getAudioTracks()).forEach((t: MediaStreamTrack) => { t.enabled = true; }); });
  await expect(page.locator('[data-mic-warn]')).toHaveCount(0, { timeout: 3_000 });
});
