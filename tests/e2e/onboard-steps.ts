import { expect, type Page } from '@playwright/test';

/* #65 Onboarding có thêm hai bước sau Quyền riêng tư: Micro và AI. Spec chỉ cần vào app thì đi qua cả hai bằng "Để sau"
   (micro không mở, không dò gì thêm ngoài lần dò Ollama/LM Studio trên máy khi tới bước AI). */
export async function skipSetupSteps(page: Page) {
  await page.locator('[data-action="ob-agree-next"]').click();
  await page.locator('[data-action="ob-skip"]').click();
  await expect(page.locator('#ai-quick')).toBeVisible();
  await page.locator('[data-action="ob-finish"]').click();
}
