import { expect, test } from '@playwright/test';
import { firstTextGap, MIN_GAP } from '../top-gap';
import { BASE_SETTINGS, FAKE_MEDIA_ARGS, openApp, recordFromHome } from './helpers';

// #215 mục 2: ghi chú đang ghi không gắn lịch hiện "Recording", không hiện "Empty". #214: màn đang ghi giữ khoảng trên.
test.use({ permissions: ['microphone'], launchOptions: { args: FAKE_MEDIA_ARGS } });

test('#215 Ghi âm ngay: thanh ghi có chấm đỏ, dòng ở màn Ghi chú hiện Recording; chữ đầu tiên cách đỉnh ≥ 24px', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 820 });
  await openApp(page, { settings: BASE_SETTINGS });
  const id = await recordFromHome(page);

  // #329: màn đang ghi không có nhãn trạng thái, đồng hồ có chấm đỏ trên thanh ghi nói thay
  await expect(page.locator('#view .rec-timer .rec-dot')).toBeVisible();
  const gap = await firstTextGap(page);
  expect(gap!.gap, `"${gap!.text}"`).toBeGreaterThanOrEqual(MIN_GAP);

  await page.evaluate(() => { location.hash = '#/notes'; });
  const row = page.locator(`#view a.note-row[href="#/note/${id}"]`);
  await expect(row.locator('.badge')).toHaveText('Recording');
});
