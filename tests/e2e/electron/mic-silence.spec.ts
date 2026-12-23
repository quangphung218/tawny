import { expect, test } from '@playwright/test';
import { FAKE_MEDIA_ARGS, recordFor, waitRecording, watchSilence } from '../recording/helpers';
import { launchApp, STORE_KEY, type Launched } from './launch';

/* #67 trên desktop: micro giả của Chromium (tiếng bíp) rồi tắt track (toàn số 0, như micro bị chặn quyền hay tắt tiếng).
   Cảnh báo hiện trong 3 giây, nút Quyền micro và Cài đặt âm thanh mở đúng mục của hệ điều hành (shell.openExternal được thay
   bằng hàm ghi lại địa chỉ, không mở System Settings thật). Linux không có hai nút này. */

const URLS: Partial<Record<NodeJS.Platform, [string, string]>> = {
  darwin: ['x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone', 'x-apple.systempreferences:com.apple.Sound-Settings.extension'],
  win32: ['ms-settings:privacy-microphone', 'ms-settings:sound'],
};

let run: Launched | null = null;
test.afterEach(async () => { await run?.close(); run = null; });

test('micro gửi im lặng khi đang ghi: cảnh báo trong 3 giây, nút mở đúng mục cài đặt, có tiếng lại thì ẩn', async () => {
  test.skip(!URLS[process.platform], 'Linux không có mục cài đặt micro/âm thanh chung');
  run = await launchApp({ args: FAKE_MEDIA_ARGS });
  const { app, page } = run;
  await app.evaluate(({ dialog, session, shell }) => {
    session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === 'media'));
    session.defaultSession.setPermissionCheckHandler((_wc, permission) => permission === 'media');
    dialog.showMessageBoxSync = () => 1;
    (globalThis as any).__opened = [];
    shell.openExternal = async (url: string) => { (globalThis as any).__opened.push(url); };
  });
  await page.evaluate(k => {
    const s = JSON.parse(localStorage.getItem(k) as string);
    s.settings.autoEnhance = false;
    s.settings.recording = { ...(s.settings.recording || {}), source: 'mic', countdown: false, precheck: false };
    localStorage.setItem(k, JSON.stringify(s));
  }, STORE_KEY);
  await page.reload();
  await expect(page.locator('#view h1').first()).toBeVisible();
  // Giữ các luồng micro để tắt track sau
  await page.evaluate(() => {
    const md = navigator.mediaDevices; const orig = md.getUserMedia.bind(md); (window as any).__streams = [];
    md.getUserMedia = async c => { const s = await orig(c); (window as any).__streams.push(s); return s; };
  });

  await page.locator('[data-action="new-rec"]').first().click();
  await waitRecording(page);
  await recordFor(page, 3);
  await expect(page.locator('[data-mic-warn]')).toHaveCount(0);

  await watchSilence(page);
  await page.evaluate(() => { (window as any).__streams.flatMap((s: MediaStream) => s.getAudioTracks()).forEach((t: MediaStreamTrack) => { t.enabled = false; }); });
  const warn = page.locator('#view [data-mic-warn="zero"]');
  await expect(warn).toBeVisible({ timeout: 4_000 });
  // Từ mẫu khác 0 cuối cùng micro gửi tới lúc banner vào DOM (không tính độ trễ Chromium áp track.enabled = false)
  const at = await page.evaluate(() => ({ warn: (window as any).__warnAt, sound: (window as any).__lastSound }));
  expect(at.sound).toBeGreaterThan(0);
  expect(at.warn - at.sound).toBeLessThanOrEqual(3_000);

  // #329: ba nút xử lý thấy đủ, không phải cuộn, ở cửa sổ nhỏ; có và không có câu đang nói; cả hai tab khi cửa sổ hẹp
  for (const [w, h] of [[1280, 820], [1280, 560], [900, 700], [768, 560], [360, 560]] as const) {
    await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(150);
    for (let tab = 0; tab < (w < 768 ? 2 : 1); tab++) {
      if (w < 768) await page.locator('.rl-tabs button').nth(tab).click();
      const got = await page.evaluate(() => {
        const box = document.querySelector('.rl-warn')!.getBoundingClientRect(); const bs = [...document.querySelectorAll('.rl-warn .btn')].map(b => b.getBoundingClientRect());
        const text = document.querySelector('.rl-warn')!; const over = ['.rl-now', '.rl-owl'].filter(s => { const e = document.querySelector(s); if (!e || getComputedStyle(e).visibility === 'hidden') return false; const u = e.getBoundingClientRect(); return u.height > 0 && u.top < box.bottom - 1 && u.bottom > box.top + 1 && u.left < box.right && u.right > box.left; });
        return { n: bs.length, cut: bs.filter(b => b.top < box.top - .5 || b.bottom > box.bottom + .5 || b.left < 0 || b.right > innerWidth || !b.height).length, wide: text.scrollWidth > text.clientWidth + 1, over };
      });
      expect({ size: `${w}x${h}/${tab}`, ...got }).toEqual({ size: `${w}x${h}/${tab}`, n: 3, cut: 0, wide: false, over: [] });
      if (process.env.WARN_SHOTS) await page.screenshot({ path: `${process.env.WARN_SHOTS}/warn-${w}x${h}-${tab}.png` });
    }
  }
  await page.setViewportSize({ width: 1280, height: 820 });

  await warn.locator('[data-action="mic-open-privacy"]').click();
  await warn.locator('[data-action="mic-open-sound"]').click();
  await expect.poll(() => app.evaluate(() => (globalThis as any).__opened)).toEqual(URLS[process.platform]);

  await page.evaluate(() => { (window as any).__streams.flatMap((s: MediaStream) => s.getAudioTracks()).forEach((t: MediaStreamTrack) => { t.enabled = true; }); });
  await expect(page.locator('[data-mic-warn]')).toHaveCount(0, { timeout: 3_000 });
  await page.locator('[data-action="rec-stop"]').first().click();
});
