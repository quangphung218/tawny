import { expect, test } from '@playwright/test';
import { BASE_SETTINGS, FAKE_MEDIA_ARGS, pendingAudio, meterPeak, noteOf, openApp, passPrecheck, recordFor, recordFromHome, waitRecording } from './helpers';

// 10.3 Đếm ngược và lúc đang ghi
test.use({ permissions: ['microphone'], launchOptions: { args: FAKE_MEDIA_ARGS } });

test('GA-17 đếm ngược hết giờ: bắt đầu ghi, đồng hồ chạy, sóng nhảy theo tiếng', async ({ page }) => {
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
  // #329: màn đang ghi có sóng trên hàng chấm thay cho thanh mức âm; thanh mức âm còn ở thanh nổi của màn khác
  const wave = () => page.evaluate(() => { const c = document.querySelector<HTMLCanvasElement>('.rl-wave')!; const d = c.getContext('2d')!.getImageData(0, 0, c.width, Math.floor(c.height / 4)).data; return d.some(x => x > 0); });
  await expect.poll(wave, { timeout: 15_000, intervals: [50] }).toBe(true);
  await page.evaluate(() => { location.hash = '#/home'; }); await meterPeak(page, '#recbar-root .lvl');
});

test('GA-20 rút micro khi chỉ ghi micro: dừng ghi, hộp "Microphone disconnected" kèm thời lượng, file được lưu', async ({ page }) => {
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
  await expect.poll(async () => (await pendingAudio(page)).secs.length, { timeout: 30_000 }).toBeGreaterThanOrEqual(2);
  const recorded = (await pendingAudio(page)).secs.at(-1)!;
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
  await expect.poll(() => pendingAudio(again)).toEqual({ parts: 0, bytes: 0, secs: [] });
});

test('#211 giấy ghi chú giữ đúng kiểu khi đang ghi: Ghi chú của tôi vẫn là Vở kẻ, cùng nền như lúc không ghi', async ({ page }) => {
  await openApp(page, { settings: { ...BASE_SETTINGS, notePaper: 'ruled' } });
  await recordFromHome(page);
  expect(await page.evaluate(() => document.documentElement.dataset.paper)).toBe('ruled');
  const st = await page.locator('#notes-area').evaluate(el => { const c = getComputedStyle(el); return { bg: c.backgroundImage, lh: c.lineHeight, pt: c.paddingTop }; });
  expect(st.bg).toContain('repeating-linear-gradient');
  expect(st.lh).toBe('28px');
  expect(st.pt).toBe('32px');
  await page.locator('[data-action="rec-stop"]').first().click();
});
