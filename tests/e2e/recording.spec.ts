import { expect, test } from '@playwright/test';
import { passPrecheck } from './recording/helpers';

// Ghi âm thật sau khi tách src/recording: micro giả của Chromium (tiếng bíp) → MediaRecorder → IndexedDB → nghe lại.
const STORE_KEY = 'hat-ghi-chu-proto-v1';

test.use({
  permissions: ['microphone'],
  launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] },
});

test('ghi âm bằng micro ra file webm, lưu vào trình duyệt và nghe lại được', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  // SpeechRecognition.available({ processLocally }) làm renderer Chromium headless crash (xem parity.spec.ts).
  await page.addInitScript(() => {
    const w = window as any;
    for (const C of [w.SpeechRecognition, w.webkitSpeechRecognition]) {
      if (C) Object.defineProperty(C, 'available', { value: undefined, configurable: true });
    }
  });
  await page.goto('/#/home');
  await page.waitForFunction(k => !!localStorage.getItem(k), STORE_KEY);
  await page.evaluate(k => {
    const s = JSON.parse(localStorage.getItem(k) as string);
    s.settings.onboarded = true;
    s.settings.autoEnhance = false; // dừng ghi thì mở hộp Xem lại, không gọi model
    s.settings.privacy = { ...(s.settings.privacy || {}), cloudSpeech: 'never' }; // không hỏi gửi âm thanh lên Google
    localStorage.setItem(k, JSON.stringify(s));
  }, STORE_KEY);
  await page.reload();
  await page.locator('#view h1').first().waitFor();

  await page.locator('[data-action="new-rec"]').first().click();
  // Bước kiểm tra trước khi ghi. Ô đồng ý nằm dưới phần cuộn của hộp; check({ force }) trên input ẩn 1px bỏ qua bước chờ
  // hộp đứng yên, nên khi hiệu ứng mở (phóng to, trượt lên) còn chạy thì ô bị đẩy ra ngoài vùng nhìn sau khi đã cuộn tới.
  await passPrecheck(page);
  // 3-second countdown rồi bắt đầu ghi
  await expect(page.locator('[data-action="rec-stop"]').first()).toBeVisible({ timeout: 10_000 });
  await page.waitForTimeout(3000);
  await page.locator('[data-action="rec-stop"]').first().click();

  await expect(page.locator('.modal #modal-title')).toHaveText('Review recording', { timeout: 10_000 });
  await page.locator('[data-action="review-save"][data-then="none"]').click();

  const audio = page.locator('#note-audio');
  await expect(audio).toHaveAttribute('src', /^blob:/, { timeout: 10_000 });
  const info = await audio.evaluate(async (el: HTMLAudioElement) => {
    const blob = await (await fetch(el.src)).blob();
    el.muted = true; await el.play(); await new Promise(r => setTimeout(r, 600)); el.pause();
    return { size: blob.size, type: blob.type, played: el.currentTime };
  });
  expect(info.type).toMatch(/^audio\/webm/);
  expect(info.size).toBeGreaterThan(1000);
  expect(info.played).toBeGreaterThan(0);

  const note = await page.evaluate(k => JSON.parse(localStorage.getItem(k) as string).notes[0], STORE_KEY);
  expect(note.audio.duration).toBeGreaterThanOrEqual(2);
  expect(errors).toEqual([]);
});
