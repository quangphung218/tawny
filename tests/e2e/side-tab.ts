import type { Page } from '@playwright/test';

/** Ghi chú đã có biên bản: Lời thoại (và Hỏi đáp trong đó) là một tab (#394), ở hàng tab đang hiện. Chưa có biên bản, cửa sổ rộng: khung đã ở bên cạnh, không có gì phải bấm */
export async function openSide(page: Page) {
  await page.locator('#side-pane').waitFor({ state: 'attached' });
  const tab = page.locator(':is(.mt-tabs, .pane-switch) [data-value="side"]:visible'); if (await tab.count()) await tab.first().click();
}
