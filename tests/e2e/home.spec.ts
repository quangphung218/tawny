import { expect, test } from '@playwright/test';
import { openApp } from './recording/helpers';

/* #188 Trang chủ: hôm nay và cuộc họp tiếp theo nằm trong màn đầu, một nút chính, hỏi qua ⌘K.
   openApp: giờ cố định 2026-10-02 13:45, dữ liệu mẫu, đã qua onboarding. Bảng trạng thái dải Cuộc họp tiếp theo do
   tests/unit/home-today.test.ts kiểm (8 trường hợp). */

for (const theme of ['light', 'dark'] as const) {
  test(`1280×820 (${theme}): mọi cuộc họp hôm nay và ít nhất 4 việc nằm trong màn đầu; đúng một nút chính`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await page.setViewportSize({ width: 1280, height: 820 });
    await openApp(page);
    await expect(page.locator('#home-title')).toBeVisible();
    const rows = page.locator('#view .today-row');
    expect(await rows.count()).toBeGreaterThan(0);
    for (const r of await rows.all()) await expect(r).toBeInViewport({ ratio: 1 });
    const tasks = page.locator('#view .action-list li');
    expect(await tasks.count()).toBeGreaterThanOrEqual(4);
    for (const t of (await tasks.all()).slice(0, 4)) await expect(t).toBeInViewport({ ratio: 1 });
    await expect(page.locator('#view .btn-primary')).toHaveCount(1);
    await expect(page.locator('#view .home-head .btn-primary')).toHaveText(/Record now/);
    // Đã bỏ: thẻ số liệu, Mẹo nhanh, khung Hỏi
    await expect(page.locator('#view .stats, #view .tip-card, #view #ask-box')).toHaveCount(0);
  });
}

test('360px: không cuộn ngang; dải Cuộc họp tiếp theo ngay dưới đầu màn', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 760 });
  await openApp(page);
  await expect(page.locator('#home-title')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  const strip = page.locator('#view .next-strip');
  if (await strip.count()) {
    const [head, s] = await Promise.all([page.locator('.home-head').boundingBox(), strip.boundingBox()]);
    expect(s!.y).toBeGreaterThan(head!.y);
    expect(s!.x + s!.width).toBeLessThanOrEqual(360);
  }
});

test('⌘K: gõ "Tuần này đã chốt gì?" thì hàng đầu là Hỏi Tawny; Esc đóng và trả focus về chỗ cũ', async ({ page }) => {
  await openApp(page);
  const rec = page.locator('.home-head [data-action="new-rec"]');
  await rec.focus();
  await page.keyboard.press('ControlOrMeta+KeyK');
  await expect(page.locator('#palette-input')).toBeFocused();
  await expect(page.locator('#palette-input')).toHaveAttribute('placeholder', 'Search or ask about your meetings…');
  await page.locator('#palette-input').fill('Tuần này đã chốt gì?');
  const first = page.locator('#palette-list [role="option"]').first();
  await expect(first).toContainText('Ask Tawny: Tuần này đã chốt gì?');
  await expect(first).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Escape');
  await expect(page.locator('#palette-root')).toBeEmpty();
  await expect(rec).toBeFocused();
  // Gõ tên ghi chú: ghi chú khớp lên đầu, Hỏi Tawny xuống cuối
  await page.keyboard.press('ControlOrMeta+KeyK');
  await page.locator('#palette-input').fill('standup');
  await expect(page.locator('#palette-list [role="option"]').first()).not.toContainText('Ask Tawny');
  await expect(page.locator('#palette-list [role="option"]').last()).toContainText('Ask Tawny: standup');
});
