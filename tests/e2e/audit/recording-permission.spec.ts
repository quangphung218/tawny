import { expect, test, type Page } from '@playwright/test';
import { BASE_SETTINGS, FAKE_MEDIA_ARGS, noteOf, openApp } from '../recording/helpers';
import { expectLayoutSane, watchConsole } from './guard';

// T104 · Quyền micro GA-02, GA-04, GA-05. Không cấp sẵn quyền: trình duyệt ở trạng thái "Hỏi".
// Context có permissions: [] thì Chromium từ chối mọi quyền không có trong danh sách, tức micro "Chặn" từ trước.
test.use({ launchOptions: { args: FAKE_MEDIA_ARGS } });

const modal = (page: Page) => page.locator('#modal-root .modal');
const toastWith = (page: Page, t: string | RegExp) => page.locator('#toast-root .toast', { hasText: t });

test('GA-02 chưa hỏi → Để sau: hộp đóng, không ghi, trình duyệt không hỏi quyền', async ({ page }) => {
  const errs = watchConsole(page);
  await openApp(page, { settings: BASE_SETTINGS });
  await page.locator('[data-action="new-rec"]').first().click();
  await expect(modal(page).locator('#modal-title')).toHaveText('Cho phép Cú Nốt dùng micro');
  await modal(page).locator('.modal-foot [data-action="close-modal"]', { hasText: 'Để sau' }).click();
  await expect(page.locator('#modal-root')).toBeEmpty();
  await expect(page.locator('[data-action="rec-stop"]')).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__gum.calls)).toBe(0);
  await expectLayoutSane(page, errs);
});

test.describe('micro đang bị chặn', () => {
  test.use({ permissions: [] });

  test('GA-04 bị chặn từ trước: không hiện hộp giải thích, đi thẳng tới hộp lỗi micro bị chặn', async ({ page }) => {
    await openApp(page, { settings: BASE_SETTINGS });
    expect(await page.evaluate(async () => (await navigator.permissions.query({ name: 'microphone' as PermissionName })).state)).toBe('denied');
    await page.locator('[data-action="new-rec"]').first().click();
    await expect(modal(page).locator('#modal-title')).toHaveText('Mic đang bị chặn');
    await expect(modal(page)).toContainText('Chrome: bấm biểu tượng cạnh thanh địa chỉ');
    await expect(modal(page).locator('[data-action="rec-retry"]')).toBeVisible();
    expect(await page.evaluate(() => (window as any).__gum.calls)).toBe(0);
  });

  test('GA-05 Dùng lời thoại mẫu khi bị chặn: ghi mẫu, nhãn Lời thoại mẫu, không tạo file ghi âm', async ({ page }) => {
    const errs = watchConsole(page);
    await openApp(page, { settings: { ...BASE_SETTINGS, autoEnhance: false } });
    await page.locator('[data-action="new-rec"]').first().click();
    await modal(page).locator('[data-action="rec-sample"]').click();
    await expect(page.locator('.toolbar .badge', { hasText: 'Lời thoại mẫu' })).toBeVisible();
    await expect(toastWith(page, 'Đang chạy lời thoại mẫu, không tạo file ghi âm.')).toBeVisible();
    await expect(page.locator('#transcript-list .t-line').first()).toBeVisible({ timeout: 10_000 });
    const id = await page.evaluate(() => location.hash.replace(/^#\/note\//, '').split('?')[0]);
    await page.locator('[data-action="rec-stop"]').first().click();
    await expect(page.locator('[data-action="rec-stop"]')).toHaveCount(0);
    const n = await noteOf(page, id);
    expect(n.audio).toBeFalsy();
    expect(n.tsource).toBe('sample');
    expect(n.transcript.length).toBeGreaterThan(0);
    expect(await page.evaluate(() => (window as any).__gum.calls)).toBe(0);
    await expectLayoutSane(page, errs);
  });
});
