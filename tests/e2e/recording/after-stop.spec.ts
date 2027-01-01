import { expect, test, type Page } from '@playwright/test';
import { BASE_SETTINGS, FAKE_MEDIA_ARGS, LLM_READY, WHISPER_SEGMENTS, mockOllama, mockWhisper, noteOf, openApp, recordFor, recordFromHome, watchModals, watchProcBar } from './helpers';

// 10.4 Sau khi dừng ghi. whisper.cpp (/inference) và Ollama (/api/chat) được giả lập bằng page.route;
// ca tự tóm tắt chọn sẵn model Ollama giả (LLM_READY) vì app không có model mặc định.
test.use({ permissions: ['microphone'], launchOptions: { args: FAKE_MEDIA_ARGS } });

const enhancedTab = (page: Page) => page.locator('[data-action="note-tab"][data-value="enhanced"]');
const transcriptLines = (page: Page) => page.locator('#transcript-list .t-line');

test('GA-26 tự xử lý, có whisper.cpp: không hiện hộp nào, thanh dưới hiện tạo lời thoại, tờ biên bản hiện đang viết, mở tab Bản tóm tắt', async ({ page }) => {
  const whisper = await mockWhisper(page);
  const ollama = await mockOllama(page);
  await openApp(page, { settings: { ...BASE_SETTINGS, ai: { ...LLM_READY.ai, stt: { provider: 'local-stt', model: '', endpoint: 'http://127.0.0.1:17821' } } } });
  const id = await recordFromHome(page);
  await recordFor(page, 3);
  await watchModals(page);
  await watchProcBar(page);
  await page.locator('[data-action="rec-stop"]').first().click();

  const bar = page.locator('#recbar-root .recbar.is-proc');
  await expect(bar).toContainText('Creating transcript');
  await expect(page.locator('#sum-state h2')).toHaveText('Writing the minutes…', { timeout: 15_000 });
  await expect(enhancedTab(page)).toHaveAttribute('aria-selected', 'true', { timeout: 15_000 });
  await expect(bar).toHaveCount(0);

  expect(await page.evaluate(() => (window as any).__stages)).toEqual(['Creating transcript', 'Writing the minutes…']);
  expect(await page.evaluate(() => (window as any).__modals)).toEqual([]);
  expect(whisper).toEqual(['/inference']);
  expect(ollama).toEqual(['/api/chat']);
  await expect(transcriptLines(page).first()).toContainText(WHISPER_SEGMENTS[0].text);
  const n = await noteOf(page, id);
  expect(n.tsource).toBe('whisper-local');
  expect(n.enhanced.summary).toBe('Nhóm chốt phương án hai.');
});

test('GA-27 tự xử lý, không có whisper.cpp: lời thoại mẫu, đi thẳng tới bước viết biên bản', async ({ page }) => {
  const whisper = await mockWhisper(page);
  const ollama = await mockOllama(page);
  await openApp(page, { settings: { ...BASE_SETTINGS, ...LLM_READY } });
  const id = await recordFromHome(page);
  await expect(page.locator('.rl.has-said .rl-say')).toBeVisible({ timeout: 10_000 });
  await watchModals(page);
  await watchProcBar(page);
  await page.locator('[data-action="rec-stop"]').first().click();

  await expect(page.locator('#sum-state h2')).toHaveText('Writing the minutes…');
  await expect(enhancedTab(page)).toHaveAttribute('aria-selected', 'true', { timeout: 15_000 });
  expect(await page.evaluate(() => (window as any).__stages)).toEqual(['Writing the minutes…']);
  expect(await page.evaluate(() => (window as any).__modals)).toEqual([]);
  expect(whisper).toEqual([]);
  expect(ollama).toEqual(['/api/chat']);
  expect((await noteOf(page, id)).tsource).toBe('model-sample');
});

// #394: ghi xong thì khung đã chọn là Lời thoại, hai khung vẫn đứng cạnh nhau. Gõ chậm qua lúc biên bản xong: chữ rơi ra ngoài ô sẽ thành phím tắt (c, n, r)
test('GA-27b ghi xong, gõ ghi chú trong lúc app viết biên bản: đủ chữ, con trỏ ở nguyên', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 820 }); await mockWhisper(page); await mockOllama(page, 4000);
  await openApp(page, { settings: { ...BASE_SETTINGS, ...LLM_READY } });
  const id = await recordFromHome(page);
  await expect(page.locator('.rl.has-said .rl-say')).toBeVisible({ timeout: 10_000 });
  await page.locator('[data-action="rec-stop"]').first().click();
  await expect(page.locator('#sum-state h2')).toHaveText('Writing the minutes…');
  const area = page.locator('#notes-area'); await area.click(); const was = await area.inputValue();
  const said = 'mot hai ba bon nam sau bay tam chin muoi ron ren'; await page.keyboard.type(said, { delay: 150 });
  expect((await noteOf(page, id)).enhanced).toBeTruthy();
  await expect(area).toBeFocused(); await expect(area).toHaveValue(was + said); await expect.poll(async () => (await noteOf(page, id)).raw).toBe(was + said);
  expect(new URL(page.url()).hash).toBe('#/note/' + id); await expect(page.locator('#recbar-root .recbar:not(.is-proc)')).toHaveCount(0);
});

test('GA-32 tắt tự xử lý → Lưu: tên người nói mới hiện trong lời thoại, file còn, chưa tóm tắt', async ({ page }) => {
  const ollama = await mockOllama(page);
  await openApp(page, { settings: { ...BASE_SETTINGS, autoEnhance: false } });
  const id = await recordFromHome(page);
  await expect(page.locator('.rl.has-said .rl-say')).toBeVisible({ timeout: 10_000 });
  await page.locator('[data-action="rec-stop"]').first().click();

  const modal = page.locator('#modal-root .modal');
  await expect(modal.locator('#modal-title')).toHaveText('Review recording');
  await modal.locator('#spk-me').fill('Chị Hoa');
  await modal.locator('.src-card', { hasText: 'Keep file' }).click();
  await expect(modal.locator('input[name="rv-keep"][value="keep"]')).toBeChecked();
  await modal.locator('[data-action="review-save"][data-then="none"]').click();

  await expect(page.locator('#modal-root')).toBeEmpty();
  await expect(page.locator('#toast-root .toast', { hasText: 'Recording saved.' })).toBeVisible();
  await expect(transcriptLines(page).first().locator('.t-who')).toContainText('Chị Hoa');
  await expect(page.locator('#note-audio')).toHaveAttribute('src', /^blob:/, { timeout: 10_000 });
  const n = await noteOf(page, id);
  expect(n.speakers).toEqual({ me: 'Chị Hoa' });
  expect(n.audio.size).toBeGreaterThan(1000);
  expect(n.enhanced).toBeNull();
  await expect(enhancedTab(page)).toHaveAttribute('aria-disabled', 'true');
  expect(ollama).toEqual([]);
});

test('GA-26b tự xử lý, chưa chọn model tóm tắt (#66): tạo lời thoại rồi tóm tắt nhanh trên máy, có nhãn, không hộp nào', async ({ page }) => {
  const whisper = await mockWhisper(page);
  await openApp(page, { settings: { ...BASE_SETTINGS, ai: { stt: { provider: 'local-stt', model: '', endpoint: 'http://127.0.0.1:17821' } } } });
  const id = await recordFromHome(page);
  await recordFor(page, 3);
  await watchModals(page);
  await page.locator('[data-action="rec-stop"]').first().click();

  await expect(enhancedTab(page)).toHaveAttribute('aria-selected', 'true', { timeout: 15_000 });
  await expect(page.locator('.enh-noai')).toContainText('No AI wrote these minutes');
  expect(await page.evaluate(() => (window as any).__modals)).toEqual([]);
  expect(whisper).toEqual(['/inference']);
  const n = await noteOf(page, id);
  expect(n.enhanced.by.provider).toBe('local');
  expect(n.enhanced.decisions).toEqual([WHISPER_SEGMENTS[1].text]);
});
