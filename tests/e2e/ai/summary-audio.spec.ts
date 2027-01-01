import { expect, test } from '@playwright/test';
import { BASE_SETTINGS, FAKE_MEDIA_ARGS, LLM_READY, WHISPER_SEGMENTS, mockWhisper, recordFor, recordFromHome } from '../recording/helpers';
import { enhancedTab, fakeServers, noteOf, openApp } from './helpers';
import { openSide } from '../side-tab';

// 10.6 Tóm tắt một model, ghi chú có file ghi âm: ghi bằng micro giả, whisper.cpp (/inference) và Ollama giả lập.
test.use({ permissions: ['microphone'], launchOptions: { args: FAKE_MEDIA_ARGS } });

test('TT-13 bấm ▶ mm:ss cạnh một ý: phát đúng đoạn, dòng lời thoại tô vàng và cuộn tới; ý không có mốc thì không có nút', async ({ page }) => {
  await mockWhisper(page, 300);
  await fakeServers(page);
  await openApp(page, { settings: { ...BASE_SETTINGS, ai: { ...LLM_READY.ai, stt: { provider: 'local-stt', model: '', endpoint: 'http://127.0.0.1:17821' } } } });
  const id = await recordFromHome(page);
  await recordFor(page, 5);
  await page.locator('[data-action="rec-stop"]').first().click();
  await expect(enhancedTab(page)).toHaveAttribute('aria-selected', 'true', { timeout: 20_000 });
  await expect(page.locator('#note-audio')).toHaveAttribute('src', /^blob:/, { timeout: 10_000 });
  expect((await noteOf(page, id)).audio.duration).toBeGreaterThanOrEqual(4);

  const points = page.locator('.enhanced li:has([data-enh="points"])');
  await expect(points).toHaveCount(2);
  await expect(points.nth(1).locator('.t-seek')).toHaveCount(0);
  const seek = points.nth(0).locator('[data-action="seek-line"]');
  await expect(seek).toHaveText('00:02');
  await expect(seek).toHaveAttribute('aria-label', 'Play at 00:02');
  await seek.click();
  // Lời thoại là một tab (#394): bấm mốc giờ thì phát ngay, trang đứng yên; mở tab Lời thoại thì thấy câu đang phát
  await expect(enhancedTab(page)).toHaveAttribute('aria-selected', 'true');
  await openSide(page);

  const line = page.locator('#transcript-list .t-line[data-t="2"]');
  await expect(line).toContainText(WHISPER_SEGMENTS[1].text);
  await expect(line).toBeInViewport();
  await expect(line).toHaveClass(/is-playing/, { timeout: 5_000 });
  await expect(page.locator('#transcript-list .t-line[data-t="0"]')).not.toHaveClass(/is-playing/);
  const au = await page.locator('#note-audio').evaluate((a: HTMLAudioElement) => ({ t: a.currentTime, paused: a.paused }));
  expect(au.paused).toBe(false);
  expect(au.t).toBeGreaterThanOrEqual(2);
  expect(au.t).toBeLessThan(4);
});
