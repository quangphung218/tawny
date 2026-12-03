import { expect, test } from '@playwright/test';
import { BASE_SETTINGS, FAKE_MEDIA_ARGS, openApp } from './helpers';

// 10.1 Quyền micro: context không cấp sẵn quyền micro nên trình duyệt ở trạng thái "Hỏi".
test.use({ launchOptions: { args: FAKE_MEDIA_ARGS } });

test('GA-01 chưa hỏi → cho phép: hộp giải thích hiện trước trình duyệt, cho phép xong mở hộp Check before recording', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await openApp(page, { settings: BASE_SETTINGS });
  expect(await page.evaluate(async () => (await navigator.permissions.query({ name: 'microphone' as PermissionName })).state)).toBe('prompt');

  await page.locator('[data-action="new-rec"]').first().click();
  await expect(page.locator('.modal #modal-title')).toHaveText('Allow Tawny to use the microphone');
  // Trình duyệt chưa được hỏi khi hộp giải thích đang mở
  expect(await page.evaluate(() => (window as any).__gum.calls)).toBe(0);

  await page.locator('[data-action="perm-continue"]').click();
  // --use-fake-ui-for-media-stream: hộp của trình duyệt tự chọn Cho phép
  await expect(page.locator('.modal #modal-title')).toHaveText('Check before recording');
  expect(await page.evaluate(() => (window as any).__gum.calls)).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});

test('GA-03 chưa hỏi → từ chối: hộp lỗi micro bị chặn có hướng dẫn cho Chrome, Thử lại và Use sample transcript', async ({ page }) => {
  await openApp(page, { settings: BASE_SETTINGS });
  await page.locator('[data-action="new-rec"]').first().click();
  await expect(page.locator('.modal #modal-title')).toHaveText('Allow Tawny to use the microphone');

  // Người dùng chọn Chặn ở hộp của trình duyệt
  await page.evaluate(() => { (window as any).__gum.deny = true; });
  await page.locator('[data-action="perm-continue"]').click();

  const modal = page.locator('#modal-root .modal');
  await expect(modal.locator('#modal-title')).toHaveText(/is blocked/);
  await expect(modal).toContainText('Chrome: click the icon next to the address bar › Site settings › Microphone › Allow');
  await expect(modal.locator('[data-action="rec-retry"]')).toHaveText(/Try again/);
  await expect(modal.locator('[data-action="rec-sample"]')).toHaveText(/Use sample transcript/);

  // Use sample transcript: chạy luồng ghi không tạo file
  await modal.locator('[data-action="rec-sample"]').click();
  await expect(page.locator('[data-action="rec-stop"]').first()).toBeVisible();
  await expect(page.locator('.badge', { hasText: 'Sample transcript' })).toBeVisible();
});
