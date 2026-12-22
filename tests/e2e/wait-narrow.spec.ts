import { expect, test } from '@playwright/test';
import { fakeModels, WAIT_NOTE, waitPrep } from './model-stub';
import { openScreen } from './sweep';

/* #337: ghi chú vào hàng chờ lúc model đang tải thì khung báo tiến độ phải nằm trong màn hình, kể cả khi nó ở tab đang ẩn hay dưới ô ghi chú. */
for (const [width, height] of [[360, 740], [1000, 700], [1280, 800]] as const) {
  test(`queued note shows its download progress at ${width}px`, async ({ page }) => {
    await fakeModels(page);
    await openScreen(page, '#/note/' + WAIT_NOTE, { size: { width, height }, prep: waitPrep() });
    // Bản ghi giả không có file âm thanh, nên gọi thẳng thao tác chép lời: chưa có model thì ghi chú vào hàng chờ, như lúc dừng ghi
    await page.evaluate(id => { const b = document.createElement('button'); b.dataset.action = 'whisper-run'; b.dataset.note = id; document.querySelector('.note-crumb')!.append(b); b.click(); b.remove(); }, WAIT_NOTE);
    await expect(page.locator('[data-wait] [data-w="title"]')).toBeInViewport();
    await expect(page.locator('[data-wait] [data-w="count"]')).toBeInViewport();
    await expect(page.locator('#modal-root > *')).toHaveCount(0);
  });
}
