import { expect, test, type Locator, type Page } from '@playwright/test';
import { fakeServers, pickFakeModel } from './ai/helpers';
import { openSide } from './side-tab';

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
  await openSide(page); await page.locator('#side-pane [data-action="toggle-chat"]').click();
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

/* #255: --detect-h (chừa đáy .main, scroll-padding-bottom) phải theo chiều cao thật của thẻ sau khi vẽ. Thẻ đổi cao khi font web
   tải xong (Chromium 160 trên Linux đo 259px bằng font dự phòng, thẻ thật 215px), khi cửa sổ đổi cỡ hay đổi ngôn ngữ.
   Ở đây làm thẻ cao lên rồi thấp lại bằng một luật CSS chèn vào, không vẽ lại thẻ. */
test('#255 --detect-h theo chiều cao thẻ Sắp họp khi thẻ đổi cao sau lúc vẽ', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openNoteWithChat(page);
  const card = page.locator('#detect-root .detect-card');
  const sync = () => page.evaluate(() => ({
    v: getComputedStyle(document.documentElement).getPropertyValue('--detect-h').trim(),
    h: (document.querySelector('#detect-root .detect-card') as HTMLElement).offsetHeight + 'px',
  }));
  const s0 = await sync();
  expect(s0.v).toBe(s0.h);
  const tag = await page.addStyleTag({ content: '#detect-root .detect-card { padding-bottom: 80px; }' });
  await expect.poll(async () => { const s = await sync(); return s.v === s.h && s.h !== s0.h; }).toBe(true);
  await tag.evaluate(el => (el as Element).remove());
  await expect.poll(async () => (await sync()).v).toBe(s0.h);
  await expect(card).toBeVisible();
});
