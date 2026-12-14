import { expect, test } from '@playwright/test';
import { BASE_SETTINGS, FAKE_MEDIA_ARGS, openApp, recordFromHome } from './helpers';

/* #233 cùng lớp: đồng hồ ghi đổi chữ mỗi giây. Gán textContent gỡ node chữ cũ, và trong Chromium gỡ bất kỳ node nào lúc đang gõ
   cắt nhóm hoàn tác của ô ghi chú: ⌘Z chỉ bỏ phần gõ sau lần nhảy giây gần nhất. core/dom.ts setText đổi Text.data, không gỡ node. */
test.use({ permissions: ['microphone'], launchOptions: { args: FAKE_MEDIA_ARGS } });

test('UNDO-REC gõ ghi chú lúc đang ghi, qua vài lần đồng hồ nhảy giây: ⌘Z bỏ cả cụm vừa gõ', async ({ page }) => {
  await openApp(page, { settings: BASE_SETTINGS });
  await recordFromHome(page);
  const area = page.locator('#notes-area');
  await area.click();
  await page.keyboard.press('ControlOrMeta+End');
  const before = await area.inputValue();
  const timer = page.locator('#view [data-rec-timer]');
  await page.keyboard.type('hello');
  const t0 = await timer.textContent();
  await expect(timer).not.toHaveText(t0!, { timeout: 5_000 }); // đồng hồ nhảy ít nhất một giây giữa hai lần gõ
  await page.keyboard.type(' world');
  await expect(area).toHaveValue(before + 'hello world');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(area).toHaveValue(before);
});
