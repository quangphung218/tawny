import { expect, test } from '@playwright/test';
import { BASE_SETTINGS, CAL_ID, CAL_ON, FAKE_MEDIA_ARGS, meterPeak, seedCalendarMeeting, openApp, recordFor, STORE_KEY, recordFromHome, waitRecording, watchModals } from './helpers';

// 10.2 Check before recording và micro có tiếng: quyền micro đã cấp qua context.
test.use({ permissions: ['microphone'], launchOptions: { args: FAKE_MEDIA_ARGS } });

test('GA-08 lần ghi đầu: hộp Check before recording hiện, thanh mức âm nhảy theo tiếng', async ({ page }) => {
  await openApp(page, { settings: BASE_SETTINGS });
  await page.locator('[data-action="new-rec"]').first().click();
  await expect(page.locator('.modal #modal-title')).toHaveText('Check before recording');
  await expect(page.locator('#pc-mic')).toBeVisible();
  await expect(page.locator('[data-storage]')).not.toHaveText('Calculating…');

  // Micro giả của Chromium phát tiếng bíp: thanh mức âm phải đổi độ cao, không đứng ở mức nền 0,15
  await meterPeak(page, '#pc-meter');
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

// #232: Record now tạo ghi chú trước hộp kiểm tra. Huỷ (Cancel, Esc) thì không còn ghi chú trống; Start thì ghi chú còn.
test('GA-08b Record now rồi Cancel hoặc Esc: số ghi chú không đổi, về lại Home; Start thì có ghi chú mới', async ({ page }) => {
  await openApp(page, { settings: BASE_SETTINGS });
  const count = () => page.evaluate(k => JSON.parse(localStorage.getItem(k) as string).notes.length, STORE_KEY);
  const before = await count();
  for (const cancel of [() => page.locator('.modal-foot [data-action="close-modal"]').click(), () => page.keyboard.press('Escape')]) {
    await page.locator('[data-action="new-rec"]').first().click();
    await expect(page.locator('.modal #modal-title')).toHaveText('Check before recording');
    await cancel();
    await expect(page.locator('.modal')).toHaveCount(0);
    await expect(page).toHaveURL(/#\/home$/);
    await expect.poll(count).toBe(before);
  }
  const id = await recordFromHome(page);
  expect(await count()).toBe(before + 1);
  expect(id).toMatch(/^n-/);
});
