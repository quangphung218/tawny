import { expect, test, type Locator, type Page } from '@playwright/test';
import { openApp, settingsOf } from './ai/helpers';

// Ô "Chọn model" ở màn Model AI: <select class="input"> được src/core/select.ts đổi thành combobox tự vẽ.
// Chỉ mở khi đã kết nối và có danh sách model thật (pstatus); option đầu "Chọn model…" rỗng, không tự chọn model nào.
// Bản web không gọi được API đám mây, nên trạng thái "đã kết nối" được nạp sẵn như sau một lần Kết nối ở bản desktop.

const STT_MODELS = ['gpt-4o-transcribe', 'gpt-4o-mini-transcribe', 'whisper-1'];
const LLM_MODELS = ['gpt-4.1', 'gpt-4o-mini'];
// Tắt thẻ Sắp họp để thẻ không che phần dưới màn
const CLOUD = {
  privacy: { localOnly: false }, detect: { calendar: false },
  ai: {
    stt: { provider: 'openai-stt' }, llm: { provider: 'openai' },
    profiles: { 'openai-stt': { key: 'sk-test-stt-1111' }, openai: { key: 'sk-test-llm-2222' } },
    pstatus: { 'openai-stt': { ok: true, models: STT_MODELS }, openai: { ok: true, models: LLM_MODELS } },
  },
};
const slot = (page: Page, s: 'stt' | 'llm') => page.locator(`section.ai-slot[aria-labelledby="ai-${s}-title"]`);
const box = (page: Page, id: string) => page.locator(`#${id}-cb`);
const native = (page: Page, id: string) => page.locator(`select#${id}`);
const pop = (page: Page) => page.locator('.sel-pop[role="listbox"]');
const activeText = (b: Locator) => b.evaluate(el => document.getElementById(el.getAttribute('aria-activedescendant') || '')?.textContent || '');

test('chuột, cả hai slot: mở danh sách tự vẽ, option đầu Chọn model…, bấm mục để chọn, Lưu rồi tải lại vẫn đúng', async ({ page }) => {
  await openApp(page, { settings: CLOUD });
  await page.goto('/#/ai');

  for (const [s, models, pick] of [['stt', STT_MODELS, 'whisper-1'], ['llm', LLM_MODELS, 'gpt-4o-mini']] as const) {
    const id = `ai-${s}-model`; const b = box(page, id);
    await expect(b).toHaveAttribute('role', 'combobox');
    await expect(b).toContainText('Chọn model…');
    await expect(native(page, id)).toHaveValue('');
    await b.click();
    await expect(b).toHaveAttribute('aria-expanded', 'true');
    await expect(pop(page).getByRole('option')).toHaveText(['Chọn model…', ...models]);
    await pop(page).getByRole('option', { name: pick, exact: true }).click();
    await expect(pop(page)).toHaveCount(0);
    await expect(native(page, id)).toHaveValue(pick);
    await expect(b).toContainText(pick);

    // Bấm ra ngoài thì đóng
    await b.click(); await expect(pop(page)).toBeVisible();
    await page.locator('#view h1').first().click();
    await expect(pop(page)).toHaveCount(0);
    await expect(b).toHaveAttribute('aria-expanded', 'false');

    await slot(page, s).locator('button[type="submit"]').click();
    await expect.poll(async () => (await settingsOf(page)).ai[s].model).toBe(pick);
  }

  await page.reload();
  await expect(native(page, 'ai-stt-model')).toHaveValue('whisper-1');
  await expect(native(page, 'ai-llm-model')).toHaveValue('gpt-4o-mini');
});

test('bàn phím: mũi tên xuống mở/đi, Enter chọn, Esc đóng không đổi; chưa chọn model thì Lưu bị chặn và focus về ô', async ({ page }) => {
  await openApp(page, { settings: CLOUD });
  await page.goto('/#/ai');
  const b = box(page, 'ai-llm-model');

  await slot(page, 'llm').locator('button[type="submit"]').click();
  await expect(page.locator('#toast-root .toast', { hasText: 'Chọn model trước khi lưu.' })).toBeVisible();
  await expect(b).toBeFocused();

  await page.keyboard.press('ArrowDown');
  await expect(pop(page)).toBeVisible();
  expect(await activeText(b)).toBe('Chọn model…');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(pop(page)).toHaveCount(0);
  await expect(native(page, 'ai-llm-model')).toHaveValue('gpt-4.1');

  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Escape');
  await expect(pop(page)).toHaveCount(0);
  await expect(native(page, 'ai-llm-model')).toHaveValue('gpt-4.1');

  await slot(page, 'llm').locator('button[type="submit"]').click();
  await expect.poll(async () => (await settingsOf(page)).ai.llm.model).toBe('gpt-4.1');
});

test('chưa kết nối: ô model và Model cho Hỏi đáp khoá, combobox báo lý do qua aria-describedby', async ({ page }) => {
  await openApp(page, { settings: { detect: { calendar: false } } });
  await page.goto('/#/ai');
  const b = box(page, 'ai-llm-model');
  await expect(b).toHaveAttribute('aria-disabled', 'true');
  await expect(b).toHaveAttribute('aria-describedby', 'ai-llm-model-hint');
  await b.click({ force: true });
  await expect(pop(page)).toHaveCount(0);

  const adv = slot(page, 'llm').locator('details[data-adv="llm"]');
  if (!(await adv.evaluate(d => (d as HTMLDetailsElement).open))) await adv.locator('summary').click();
  await slot(page, 'llm').locator('label.switch:has([data-action="chat-on"])').click();
  await expect(box(page, 'ai-chat-model')).toHaveAttribute('aria-disabled', 'true');
  await expect(page.locator('#ai-chat-model-hint')).toHaveText('Bấm Kết nối để lấy danh sách model');
});

test('Model cho Hỏi đáp cùng quy tắc; mũi tên căn giữa (≤ 1px), sáng và tối', async ({ page }) => {
  await openApp(page, { settings: CLOUD });
  await page.goto('/#/ai');
  const adv = slot(page, 'llm').locator('details[data-adv="llm"]');
  if (!(await adv.evaluate(d => (d as HTMLDetailsElement).open))) await adv.locator('summary').click();
  await slot(page, 'llm').locator('label.switch:has([data-action="chat-on"])').click();
  const chat = box(page, 'ai-chat-model');
  await chat.click();
  await expect(pop(page).getByRole('option')).toHaveText(['Chọn model…', ...LLM_MODELS]);
  await pop(page).getByRole('option', { name: 'gpt-4o-mini', exact: true }).click();
  await expect(native(page, 'ai-chat-model')).toHaveValue('gpt-4o-mini');
  await box(page, 'ai-llm-model').click();
  await pop(page).getByRole('option', { name: 'gpt-4.1', exact: true }).click();
  await slot(page, 'llm').locator('button[type="submit"]').click();
  await expect.poll(async () => (await settingsOf(page)).ai.llm.chat).toEqual({ on: true, model: 'gpt-4o-mini' });

  for (const theme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: theme });
    await page.goto('/#/ai');
    for (const id of ['ai-stt-model', 'ai-llm-model']) {
      const b = box(page, id);
      const off = await b.evaluate(el => {
        const r = el.getBoundingClientRect(); const c = el.querySelector('.sel-chev')!.getBoundingClientRect();
        return Math.abs((c.top + c.height / 2) - (r.top + r.height / 2));
      });
      expect(off, `${id} (${theme})`).toBeLessThanOrEqual(1);
    }
  }
});

test('ảnh sáng/tối của ô Chọn model (OpenAI, slot Tóm tắt) khi đóng và khi mở danh sách', async ({ page }, testInfo) => {
  await openApp(page, { settings: CLOUD });
  for (const theme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: theme });
    await page.goto('/#/ai');
    const field = box(page, 'ai-llm-model').locator('xpath=ancestor::div[contains(@class,"field")][1]');
    await field.scrollIntoViewIfNeeded();
    const closed = testInfo.outputPath(`model-combobox-${theme}-closed.png`); const open = testInfo.outputPath(`model-combobox-${theme}-open.png`);
    await field.screenshot({ path: closed, animations: 'disabled' });
    await testInfo.attach(`model-combobox-${theme}-closed`, { path: closed, contentType: 'image/png' });
    await box(page, 'ai-llm-model').click();
    await expect(pop(page)).toBeVisible();
    await page.screenshot({ path: open, animations: 'disabled' });
    await testInfo.attach(`model-combobox-${theme}-open`, { path: open, contentType: 'image/png' });
    await page.keyboard.press('Escape');
  }
});
