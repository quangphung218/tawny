import { expect, test } from '@playwright/test';
import { BASE_SETTINGS, CAL_ID, CAL_ON, FAKE_MEDIA_ARGS, meterSample, seedCalendarMeeting, openApp, recordFor, recordFromHome, waitRecording, watchModals } from './helpers';

// 10.2 Check before recording và micro có tiếng: quyền micro đã cấp qua context.
test.use({ permissions: ['microphone'], launchOptions: { args: FAKE_MEDIA_ARGS } });

test('GA-08 lần ghi đầu: hộp Check before recording hiện, thanh mức âm nhảy theo tiếng', async ({ page }) => {
  // Trên runner CI thanh mức âm đọc được 0,17–0,29 < 0,3 (3/5 lần chạy, #103). Vẫn chạy trên máy dev.
  test.fixme(!!process.env.CI, 'Mức âm của micro giả chập chờn trên runner CI (#103)');
  await openApp(page, { settings: BASE_SETTINGS });
  await page.locator('[data-action="new-rec"]').first().click();
  await expect(page.locator('.modal #modal-title')).toHaveText('Check before recording');
  await expect(page.locator('#pc-mic')).toBeVisible();
  await expect(page.locator('[data-storage]')).not.toHaveText('Calculating…');

  // Micro giả của Chromium phát tiếng bíp: thanh mức âm phải đổi độ cao, không đứng ở mức nền 0,15
  const m = await page.evaluate(meterSample, '#pc-meter');
  expect(m.max).toBeGreaterThan(0.3);
  expect(m.distinct).toBeGreaterThan(2);
});

test('GA-09 chưa tích "đã báo mọi người": không ghi, ô tích báo lỗi, focus về ô tích, trình đọc màn hình đọc câu lỗi', async ({ page }) => {
  await openApp(page, { settings: BASE_SETTINGS });
  await page.locator('[data-action="new-rec"]').first().click();
  await expect(page.locator('.modal #modal-title')).toHaveText('Check before recording');

  await page.locator('[data-action="pc-start"]').click();
  await expect(page.locator('#pc-consent-field')).toHaveClass(/has-error/);
  await expect(page.locator('#pc-consent')).toBeFocused();
  await expect(page.locator('#pc-consent')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#pc-consent-field .error')).toBeVisible();
  await expect(page.locator('#sr-live')).toHaveText('Tell everyone, then tick this box to start.');
  // Không bắt đầu ghi: hộp vẫn mở, không đếm ngược, không có nút Dừng ghi
  await page.waitForTimeout(1500);
  await expect(page.locator('.modal #modal-title')).toHaveText('Check before recording');
  await expect(page.locator('.countdown')).toHaveCount(0);
  await expect(page.locator('[data-action="rec-stop"]')).toHaveCount(0);
});

test('GA-10 lần ghi sau, không đổi gì: không hiện hộp kiểm tra, thông báo bắt đầu ghi có câu nhắc báo mọi người', async ({ page }) => {
  await openApp(page, { clock: 'flow', settings: { ...BASE_SETTINGS, autoEnhance: false } });
  await recordFromHome(page);
  await recordFor(page, 1);
  await page.locator('[data-action="rec-stop"]').first().click();
  await expect(page.locator('.modal #modal-title')).toHaveText('Review recording');
  await page.locator('[data-action="review-save"][data-then="none"]').click();

  await page.goto('/#/home');
  await watchModals(page);
  await page.locator('[data-action="new-rec"]').first().click();
  await waitRecording(page);
  await expect(page.locator('#toast-root .toast', { hasText: 'Recording started' })).toContainText('Remember to tell everyone you’re recording.');
  expect(await page.evaluate(() => (window as any).__modals)).not.toContain('Check before recording');
});

test('GA-15 ghi từ thẻ phát hiện: mở đúng ghi chú, bắt đầu ghi, thông báo không lặp câu nhắc báo mọi người', async ({ page }) => {
  // Đã ghi qua hộp kiểm tra trước đó với micro mặc định
  await openApp(page, { clock: 'flow', settings: { ...BASE_SETTINGS, ...CAL_ON, recording: { lastOk: { micId: 'default', source: 'mic', at: 1 } } } });
  await seedCalendarMeeting(page);
  const card = page.locator('#detect-root .detect-card');
  await expect(card).toContainText('Remember to tell everyone before recording.');
  await watchModals(page);
  await card.locator('[data-action="detect-rec"]').click();

  await expect(page).toHaveURL(new RegExp(`#/note/${CAL_ID}$`));
  await waitRecording(page);
  const started = page.locator('#toast-root .toast', { hasText: 'Recording started' });
  await expect(started).toHaveText('Recording started.');
  expect(await page.evaluate(() => (window as any).__modals)).not.toContain('Check before recording');
});
