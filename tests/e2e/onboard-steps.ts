import { expect, type Page } from '@playwright/test';

/* #190 Onboarding là một màn chào: tên (không bắt buộc), hai thẻ tự dò, nút "Bắt đầu dùng Tawny" (bấm là đồng ý chính sách).
   Spec chỉ cần vào app thì gõ tên (nếu muốn) rồi bấm nút đó. Bấm bằng chuột, không Enter: tên phải được lưu cả khi không submit form. */
export async function finishWelcome(page: Page, name?: string) {
  await expect(page.locator('#ob-name')).toBeVisible();
  if (name !== undefined) await page.locator('#ob-name').fill(name);
  await page.locator('[data-action="ob-finish"]').click();
  await expect(page.locator('#onboard-root')).toBeEmpty();
}
