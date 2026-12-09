import { expect, test, type Page } from '@playwright/test';
import { openApp, settingsOf } from './helpers';

// Màn Model AI: lời thoại qua OpenAI (Whisper), Deepgram đã ẩn. Cấu hình cũ chọn chúng chuyển sang whisper.cpp lúc đọc
// (dropHiddenStt trong src/config/defaults.ts). Slot Tóm tắt vẫn giữ OpenAI.

const slot = (page: Page, s: 'stt' | 'llm') => page.locator(`section.ai-slot[aria-labelledby="ai-${s}-title"]`);
const cards = (page: Page, s: 'stt' | 'llm') => page.locator(`[data-action="ai-provider"][data-slot="${s}"]`);
const HIDDEN = ['openai-stt', 'deepgram'];

test('Bước 1 không có thẻ OpenAI Whisper, Deepgram', async ({ page }) => {
  await openApp(page, { settings: { privacy: { localOnly: false } } });
  await page.goto('/#/settings/ai');
  await expect(cards(page, 'stt').first()).toBeVisible();

  const ids = await cards(page, 'stt').evaluateAll(els => els.map(e => e.getAttribute('data-value')));
  expect(ids).toContain('local-stt');
  for (const id of HIDDEN) expect(ids).not.toContain(id);
  await expect(slot(page, 'stt')).toContainText('Speech to text'); // #189 bỏ nhãn "Step 1"
  await expect(slot(page, 'stt')).not.toContainText('Deepgram');
  await expect(slot(page, 'stt')).not.toContainText('Whisper');
});

for (const id of HIDDEN) {
  test(`cấu hình cũ chọn ${id} chuyển về whisper.cpp, tải lại vẫn vậy`, async ({ page }) => {
    await openApp(page, { settings: { privacy: { localOnly: false }, ai: { stt: { provider: id } } } });
    await page.goto('/#/settings/ai');

    const whisper = cards(page, 'stt').and(page.locator('[data-value="local-stt"]'));
    await expect(whisper).toContainText('whisper.cpp');
    await expect(whisper).toContainText('In use');
    for (const h of HIDDEN) await expect(cards(page, 'stt').and(page.locator(`[data-value="${h}"]`))).toHaveCount(0);
    expect((await settingsOf(page)).ai.stt.provider).toBe('local-stt');

    await page.reload();
    await expect(whisper).toContainText('In use');
    expect((await settingsOf(page)).ai.stt.provider).toBe('local-stt');
  });
}

test('Bước 2 vẫn có OpenAI: chỉ ẩn phần lời thoại', async ({ page }) => {
  await openApp(page, { settings: { privacy: { localOnly: false } } });
  await page.goto('/#/settings/ai');

  const openai = cards(page, 'llm').and(page.locator('[data-value="openai"]'));
  await expect(openai).toHaveCount(1);
  await expect(openai).toContainText('OpenAI');
});
