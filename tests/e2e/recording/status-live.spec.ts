import { expect, test } from '@playwright/test';
import { firstTextGap, MIN_GAP } from '../top-gap';
import { BASE_SETTINGS, FAKE_MEDIA_ARGS, openApp, recordFromHome } from './helpers';

// #215 mục 2: ghi chú đang ghi không gắn lịch hiện "Recording", không hiện "Empty". #214: màn đang ghi giữ khoảng trên.
test.use({ permissions: ['microphone'], launchOptions: { args: FAKE_MEDIA_ARGS } });

test('#215 Ghi âm ngay: header ghi chú và dòng ở màn Ghi chú hiện Recording; chữ đầu tiên cách đỉnh ≥ 24px', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 820 });
  await openApp(page, { settings: BASE_SETTINGS });
  const id = await recordFromHome(page);

  const badge = page.locator('#view .note-crumb .badge');
  await expect(badge).toHaveText('Recording');
  await expect(badge).toHaveClass(/badge-live/);
  const gap = await firstTextGap(page);
  expect(gap!.gap, `"${gap!.text}"`).toBeGreaterThanOrEqual(MIN_GAP);

  await page.evaluate(() => { location.hash = '#/notes'; });
  const row = page.locator(`#view a.note-row[href="#/note/${id}"]`);
  await expect(row.locator('.badge')).toHaveText('Recording');
});
