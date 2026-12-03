import { expect, test } from '@playwright/test';
import { BASE_SETTINGS, FAKE_MEDIA_ARGS, PENDING_KEY, meterSample, noteOf, openApp, passPrecheck, recordFor, waitRecording } from './helpers';

// 10.3 Đếm ngược và lúc đang ghi
test.use({ permissions: ['microphone'], launchOptions: { args: FAKE_MEDIA_ARGS } });

test('GA-17 đếm ngược hết giờ: bắt đầu ghi, đồng hồ chạy, thanh mức âm nhảy', async ({ page }) => {
  // Trên runner CI thanh mức âm đọc được 0,17–0,29 < 0,3 (3/5 lần chạy, #103). Vẫn chạy trên máy dev.
  test.fixme(!!process.env.CI, 'Mức âm của micro giả chập chờn trên runner CI (#103)');
  await openApp(page, { settings: BASE_SETTINGS });
  await page.locator('[data-action="new-rec"]').first().click();
  await passPrecheck(page);

  const cd = page.locator('.countdown');
  await expect(cd).toBeVisible();
  await expect(cd).toHaveAttribute('aria-label', 'Recording starts soon');
  await expect(cd.locator('button')).toBeFocused();
  await expect(cd.locator('.cd-num')).toHaveText('3');
  await expect(cd.locator('.cd-num')).toHaveText('1', { timeout: 5_000 });
  await waitRecording(page);

  const timer = page.locator('#view [data-rec-timer]');
  await expect(timer).toHaveText('00:00');
  await recordFor(page, 2);
  const m = await page.evaluate(meterSample, '#view .lvl');
  expect(m.max).toBeGreaterThan(0.3);
  expect(m.distinct).toBeGreaterThan(2);
});

test('GA-20 rút micro khi đang ghi: dừng ghi, hộp "Microphone disconnected" kèm thời lượng, file được lưu', async ({ page }) => {
  const usb = { id: 'usb-1', label: 'Tai nghe USB' };
  await openApp(page, { mics: [usb], settings: { ...BASE_SETTINGS, recording: { micId: usb.id } } });
  await page.locator('[data-action="new-rec"]').first().click();
  await expect(page.locator('#pc-mic')).toHaveValue(usb.id);
  await passPrecheck(page);
  await waitRecording(page);
  const id = await page.evaluate(() => location.hash.replace('#/note/', ''));
  await recordFor(page, 3);

  const shown = await page.locator('#view [data-rec-timer]').textContent();
  await page.evaluate(m => (window as any).__unplug(m), usb.id);

  const modal = page.locator('#modal-root .modal');
  await expect(modal.locator('#modal-title')).toHaveText('Microphone disconnected');
  await expect(modal).toContainText('recording stopped and what was recorded was saved');
  await expect(modal).toContainText(new RegExp(`\\((${shown}|00:0\\d)\\)`));
  await expect(page.locator('[data-action="rec-stop"]')).toHaveCount(0);

  await expect.poll(async () => (await noteOf(page, id)).audio, { timeout: 10_000 }).toBeTruthy();
  const n = await noteOf(page, id);
  expect(n.audio.duration).toBeGreaterThanOrEqual(3);
  expect(n.audio.size).toBeGreaterThan(1000);
  // Không mở hộp Xem lại, không chạy xử lý sau ghi
  await modal.getByRole('button', { name: 'Got it' }).click();
  await expect(page.locator('#modal-root')).toBeEmpty();
});

test('GA-23 trình duyệt bị tắt đột ngột: mở lại app hỏi khôi phục, khôi phục xong có file gần đủ thời lượng', async ({ page, context }) => {
  test.setTimeout(90_000);
  await openApp(page, { clock: 'flow', settings: BASE_SETTINGS });
  await page.locator('[data-action="new-rec"]').first().click();
  await passPrecheck(page);
  await waitRecording(page);
  const id = await page.evaluate(() => location.hash.replace('#/note/', ''));
  const title = await page.locator('#note-title-input').inputValue();

  // Lưu tạm mỗi 5 giây: chờ lần lưu thứ hai rồi "Force Quit" (đóng trang, không chạy beforeunload)
  await expect.poll(() => page.evaluate(k => JSON.parse(localStorage.getItem(k) || '{"seconds":0}').seconds, PENDING_KEY), { timeout: 30_000 }).toBeGreaterThanOrEqual(9);
  const recorded = await page.evaluate(k => JSON.parse(localStorage.getItem(k) as string).seconds, PENDING_KEY);
  await page.close();

  const again = await context.newPage();
  await again.goto('/#/home');
  const modal = again.locator('#modal-root .modal');
  await expect(modal.locator('#modal-title')).toHaveText('Recover the unfinished recording?');
  await expect(modal).toContainText(`while recording “${title}”`);
  await expect(modal).toContainText(`00:${String(recorded).padStart(2, '0')}`);
  await modal.locator('[data-action="recover-save"]').click();

  await expect(again).toHaveURL(new RegExp(`#/note/${id}$`));
  await expect(again.locator('#toast-root .toast', { hasText: 'Recording recovered.' })).toBeVisible();
  const n = await noteOf(again, id);
  expect(n.audio.recovered).toBe(true);
  expect(n.audio.duration).toBe(recorded);

  const audio = again.locator('#note-audio');
  await expect(audio).toHaveAttribute('src', /^blob:/, { timeout: 10_000 });
  const secs = await audio.evaluate(async (el: HTMLAudioElement) => {
    const ctx = new AudioContext(); const buf = await ctx.decodeAudioData(await (await fetch(el.src)).arrayBuffer()); ctx.close(); return buf.duration;
  });
  // Phần mất tối đa là khoảng giữa hai lần lưu tạm (5 giây)
  expect(secs).toBeGreaterThanOrEqual(recorded - 2);
  expect(secs).toBeLessThanOrEqual(recorded + 6);
  expect(await again.evaluate(k => localStorage.getItem(k), PENDING_KEY)).toBeNull();
});
