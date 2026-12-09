import { expect, test, type Locator, type Page } from '@playwright/test';
import { fakeServers, pickFakeModel } from './ai/helpers';

// Thẻ Sắp họp nổi ở góc dưới phải không được che ô chat, nút Gửi hay control khác của màn ghi chú.
// 15:55: cuộc họp mẫu 16:00 (Sales call – Dawnlight Co.) chưa ghi nên thẻ hiện.
const STORE_KEY = 'tawny-v1';
const NOW = new Date('2026-10-02T15:55:00');

/** Model tóm tắt chọn sẵn là Ollama giả (page.route) để gửi câu hỏi được mà không gọi mạng thật. */
async function openNoteWithChat(page: Page) {
  await page.clock.setFixedTime(NOW);
  await fakeServers(page);
  await page.goto('/#/home');
  await page.waitForFunction(k => !!localStorage.getItem(k), STORE_KEY);
  await page.evaluate(k => {
    const s = JSON.parse(localStorage.getItem(k) as string);
    s.settings.onboarded = true;
    localStorage.setItem(k, JSON.stringify(s));
  }, STORE_KEY);
  await pickFakeModel(page);
  await page.goto('/#/note/n-1on1-minh');
  await page.reload();
  await expect(page.locator('#detect-root #detect-title')).toHaveText('Meeting soon: Sales call – Dawnlight Co.');
  // #186: Hỏi về cuộc họp nằm ở đầu khung Lời thoại; màn hẹp mở khung đó trước
  const sw = page.locator('.pane-switch [data-value="side"]');
  if (await sw.isVisible()) await sw.click();
  await page.locator('#side-pane [data-action="toggle-chat"]').click();
  await expect(page.locator('#chat-input')).toBeFocused();
}

/** Cuộn tới control rồi kiểm tra nó không nằm dưới thẻ và nhận được cú bấm (trial: đủ các bước kiểm tra của click, không bấm thật). */
async function expectClear(page: Page, control: Locator) {
  await control.scrollIntoViewIfNeeded();
  const box = (await control.boundingBox())!;
  const card = (await page.locator('#detect-root .detect-card').boundingBox())!;
  const overlaps = box.x < card.x + card.width && card.x < box.x + box.width && box.y < card.y + card.height && card.y < box.y + box.height;
  expect(overlaps, 'control nằm dưới thẻ Sắp họp').toBe(false);
  await control.click({ trial: true, timeout: 2_000 });
}

for (const scheme of ['light', 'dark'] as const) {
  for (const vp of [{ width: 1280, height: 800 }, { width: 1100, height: 800 }, { width: 390, height: 844 }]) {
    test(`15:55 có thẻ Sắp họp: ô chat và nút Gửi vẫn bấm được (${vp.width}px, ${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize(vp);
      await openNoteWithChat(page);

      const send = page.locator('[data-form="chat"] button[type="submit"]');
      await expectClear(page, page.locator('#chat-input'));
      await expectClear(page, send);
      await expectClear(page, page.locator('#side-pane [data-action="toggle-chat"]'));
      await expect(page.locator('#detect-root .detect-card')).toBeVisible();

      await page.locator('#chat-input').fill('Cuộc họp chốt gì?');
      await send.click({ timeout: 2_000 });
      await expect(page.locator('#chat-log .bubble-me').last()).toHaveText('Cuộc họp chốt gì?');
    });
  }
}
