import { expect, test, type Locator, type Page } from '@playwright/test';
import { OLLAMA_MODELS, openApp, settingsOf } from './ai/helpers';

// Ô "Chọn model" ở màn Model AI khi chưa có danh sách từ Thử kết nối: input + <datalist> được src/core/select.ts
// đổi thành combobox gõ được, danh sách gợi ý tự vẽ cùng style ô chọn.

// Tắt thẻ Sắp họp để thẻ không che phần dưới màn
const CLOUD = { privacy: { localOnly: false }, ai: { stt: { provider: 'openai-stt' }, llm: { provider: 'openai' } }, detect: { calendar: false } };
const slot = (page: Page, s: 'stt' | 'llm') => page.locator(`section.ai-slot[aria-labelledby="ai-${s}-title"]`);
const input = (page: Page, s: 'stt' | 'llm') => page.locator(`#ai-${s}-model`);
const pop = (page: Page) => page.locator('.sel-pop[role="listbox"]');
const activeText = (inp: Locator) => inp.evaluate(el => document.getElementById(el.getAttribute('aria-activedescendant') || '')?.textContent || '');

/** Tâm dọc của mũi tên lệch bao nhiêu px so với tâm ô nhập. */
async function chevronOffset(inp: Locator) {
  const r = (await inp.boundingBox())!; const c = (await inp.locator('xpath=..').locator('.sel-chev').boundingBox())!;
  return Math.abs((c.y + c.height / 2) - (r.y + r.height / 2));
}
const btnOf = (inp: Locator) => inp.locator('xpath=..').locator('.cmb-btn');
/** Không còn datalist gốc: không ô nào giữ thuộc tính list, nên trình duyệt không gắn popup gợi ý hay mũi tên mặc định. */
async function noNativeDatalist(page: Page) {
  expect(await page.locator('#view input[list]').count()).toBe(0);
  for (const inp of await page.locator('#view .cmb > input').all()) {
    expect(await inp.evaluate(el => (el as HTMLInputElement).list)).toBeNull();
  }
}

test('chuột, cả hai slot nhà cung cấp cloud: nút mũi tên mở danh sách tự vẽ, bấm mục để chọn, Lưu rồi tải lại vẫn đúng', async ({ page }) => {
  await openApp(page, { settings: CLOUD });
  await page.goto('/#/ai');
  await noNativeDatalist(page);

  for (const [s, models, pick] of [['stt', ['gpt-4o-transcribe', 'gpt-4o-mini-transcribe', 'whisper-1'], 'whisper-1'], ['llm', ['gpt-4.1', 'gpt-4o-mini'], 'gpt-4o-mini']] as const) {
    const inp = input(page, s); const btn = btnOf(inp);
    await expect(inp).toHaveAttribute('role', 'combobox');
    await expect(inp).toHaveValue(models[0]);
    await btn.click();
    await expect(inp).toBeFocused();
    await expect(inp).toHaveAttribute('aria-expanded', 'true');
    await expect(btn).toHaveAttribute('aria-expanded', 'true');
    await expect(pop(page).getByRole('option')).toHaveText([...models]);
    await expect(pop(page).getByRole('option', { name: models[0] })).toHaveAttribute('aria-selected', 'true');
    await pop(page).getByRole('option', { name: pick }).click();
    await expect(pop(page)).toHaveCount(0);
    await expect(inp).toHaveValue(pick);
    await expect(inp).toBeFocused();

    // Bấm nút lần nữa thì đóng; bấm ra ngoài cũng đóng
    await btn.click(); await expect(pop(page)).toBeVisible();
    await btn.click(); await expect(pop(page)).toHaveCount(0);
    await btn.click(); await page.locator('#view h1').first().click();
    await expect(pop(page)).toHaveCount(0);
    await expect(inp).toHaveAttribute('aria-expanded', 'false');

    await page.locator(`#ai-${s}-key`).fill('sk-test');
    await slot(page, s).locator('button[type="submit"]').click();
    await expect.poll(async () => (await settingsOf(page)).ai[s].model).toBe(pick);
  }

  await page.reload();
  await expect(input(page, 'stt')).toHaveValue('whisper-1');
  await expect(input(page, 'llm')).toHaveValue('gpt-4o-mini');
});

test('bàn phím: gõ để lọc, mũi tên xuống mở/đi, Enter chọn, Esc đóng, gõ tên tự do rồi Tab không mất chữ; lưu được', async ({ page }) => {
  await openApp(page, { settings: CLOUD });
  await page.goto('/#/ai');
  for (const s of ['stt', 'llm'] as const) {
    const inp = input(page, s);
    await inp.focus();
    await page.keyboard.press('ArrowDown');
    await expect(pop(page)).toBeVisible();
    expect(await activeText(inp)).toBe(s === 'stt' ? 'gpt-4o-transcribe' : 'gpt-4.1'); // mở ở mục đang dùng
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(pop(page)).toHaveCount(0);
    await expect(inp).toHaveValue(s === 'stt' ? 'gpt-4o-mini-transcribe' : 'gpt-4o-mini');

    // Gõ thì lọc theo chữ (không phân biệt hoa thường), không tự chọn mục nào
    await inp.fill('');
    await page.keyboard.type('MINI');
    await expect(pop(page).getByRole('option')).toHaveText([s === 'stt' ? 'gpt-4o-mini-transcribe' : 'gpt-4o-mini']);
    await expect(inp).not.toHaveAttribute('aria-activedescendant');
    await page.keyboard.press('Escape');
    await expect(pop(page)).toHaveCount(0);
    await expect(inp).toHaveValue('MINI');

    // Tên tự do không có trong danh sách: danh sách đóng, Tab rời ô giữ nguyên chữ
    const free = s === 'stt' ? 'whisper-large-v3' : 'gpt-5-preview';
    await inp.fill('');
    await page.keyboard.type(free);
    await expect(pop(page)).toHaveCount(0);
    await page.keyboard.press('ArrowDown'); // vẫn mở được cả danh sách
    await expect(pop(page)).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(pop(page)).toHaveCount(0);
    await expect(inp).not.toBeFocused();
    await expect(inp).toHaveValue(free);

    await page.locator(`#ai-${s}-key`).fill('sk-test');
    await slot(page, s).locator('button[type="submit"]').click();
    await expect.poll(async () => (await settingsOf(page)).ai[s].model).toBe(free);
  }
  await page.reload();
  await expect(input(page, 'stt')).toHaveValue('whisper-large-v3');
  await expect(input(page, 'llm')).toHaveValue('gpt-5-preview');
});

test('local chưa thử kết nối và Model cho Hỏi đáp cũng là combobox; mũi tên căn giữa (≤ 1px), chữ dài không đè, sáng và tối', async ({ page }) => {
  await openApp(page, { settings: { detect: { calendar: false } } });
  await page.goto('/#/ai');
  // Ollama mặc định, chưa Thử kết nối: gợi ý là danh sách mẫu của nhà cung cấp
  await btnOf(input(page, 'llm')).click();
  await expect(pop(page).getByRole('option')).toHaveText(OLLAMA_MODELS);
  await page.keyboard.press('Escape');

  const adv = slot(page, 'llm').locator('details[data-adv="llm"]');
  if (!(await adv.evaluate(d => (d as HTMLDetailsElement).open))) await adv.locator('summary').click();
  await slot(page, 'llm').locator('label.switch:has([data-action="chat-on"])').click();
  const chat = page.locator('#ai-chat-model');
  await expect(chat).toHaveAttribute('role', 'combobox');
  await btnOf(chat).click();
  await expect(pop(page).getByRole('option')).toHaveText(OLLAMA_MODELS);
  await pop(page).getByRole('option', { name: 'gemma2:9b' }).click();
  await expect(chat).toHaveValue('gemma2:9b');
  await slot(page, 'llm').locator('button[type="submit"]').click();
  await expect.poll(async () => (await settingsOf(page)).ai.llm.chat).toEqual({ on: true, model: 'gemma2:9b' });

  for (const theme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: theme });
    await page.goto('/#/ai');
    await noNativeDatalist(page);
    const inputs = page.locator('#view .cmb > input');
    expect(await inputs.count()).toBeGreaterThanOrEqual(2);
    for (const inp of await inputs.all()) {
      if (!(await inp.isVisible())) continue;
      const id = await inp.getAttribute('id');
      expect(await chevronOffset(inp), `${id} (${theme})`).toBeLessThanOrEqual(1);
      // Vùng chữ của ô dừng trước mũi tên ít nhất 8px
      const gap = await inp.evaluate(el => {
        const r = el.getBoundingClientRect(); const pr = parseFloat(getComputedStyle(el).paddingRight) + parseFloat(getComputedStyle(el).borderRightWidth);
        return el.parentElement!.querySelector('.sel-chev')!.getBoundingClientRect().left - (r.right - pr);
      });
      expect(gap, `${id}: chữ không chạm mũi tên`).toBeGreaterThanOrEqual(8);
    }
  }
});

test('ảnh sáng/tối của ô Chọn model (OpenAI, slot Tóm tắt) khi đóng và khi mở danh sách', async ({ page }, testInfo) => {
  await openApp(page, { settings: CLOUD });
  for (const theme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: theme });
    await page.goto('/#/ai');
    const field = input(page, 'llm').locator('xpath=ancestor::div[contains(@class,"field")][1]');
    await field.scrollIntoViewIfNeeded();
    const closed = testInfo.outputPath(`model-combobox-${theme}-closed.png`); const open = testInfo.outputPath(`model-combobox-${theme}-open.png`);
    await field.screenshot({ path: closed, animations: 'disabled' });
    await testInfo.attach(`model-combobox-${theme}-closed`, { path: closed, contentType: 'image/png' });
    await btnOf(input(page, 'llm')).click();
    await expect(pop(page)).toBeVisible();
    await page.screenshot({ path: open, animations: 'disabled' });
    await testInfo.attach(`model-combobox-${theme}-open`, { path: open, contentType: 'image/png' });
    await page.keyboard.press('Escape');
  }
});
