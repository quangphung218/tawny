import { expect, test } from '@playwright/test';
import { launchApp, readStore, writeStore } from './launch';

/* #194: bản desktop giữ ghi chú thành file trong userData/notes/ (#160). Cài đặt › Dữ liệu không còn đồng hồ "5,2 triệu ký tự"
   của localStorage (nó chỉ đếm cài đặt, mẫu, thư mục nên luôn gần 0%); hàng Bộ nhớ ghi chú nói không có hạn mức chung và đếm ghi chú. */
test('Cài đặt › Dữ liệu trên desktop: không có đồng hồ 5,2 triệu ký tự; có số ghi chú đọc từ kho file', async () => {
  test.setTimeout(120_000);
  const run = await launchApp();
  try {
    const { page } = run;
    const s = await readStore(page);
    const base = s.notes[0];
    // Ba cuộc họp dài (khoảng 1,1 triệu ký tự lời thoại): trước đây đồng hồ vẫn đọc 0%
    s.notes = Array.from({ length: 3 }, (_, i) => ({ ...base, id: `n-meter-${i}`, title: `Họp ${i + 1}`, calendar: false, audio: undefined,
      transcript: Array.from({ length: 3000 }, (_, j) => ['me', `Câu thứ ${j} của cuộc họp ${i}, nói về kế hoạch quý bốn và ngân sách`, j * 4, j * 4 + 3]) }));
    await writeStore(page, s);
    await page.reload();
    await expect(page.locator('#view h1').first()).toBeVisible();
    await page.evaluate(() => { location.hash = '#/settings'; });
    const data = page.locator('#s-data');
    await expect(data.locator('[data-store-files]')).toHaveText('3 notes');
    await expect(data).toContainText('Each note is saved as its own file on this computer. There’s no shared size limit');
    await expect(data.locator('[data-store-meter], meter')).toHaveCount(0);
    await expect(data).not.toContainText('million characters');
  } finally {
    await run.close();
  }
});
