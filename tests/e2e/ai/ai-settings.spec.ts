import { expect, test, type Page } from '@playwright/test';
import { LMSTUDIO_MODELS, OLLAMA_MODELS, SHORT_ID, chatCalls, enhancedTab, fakeServers, modal, noteOf, openApp, openNote, settingsOf, toastWith } from './helpers';

// 10.9 Màn Model AI, khối Tóm tắt và hỏi đáp (slot llm). Mặc định sau onboarding: Ollama · qwen2.5:7b, Chỉ trên máy bật.

const slot = (page: Page) => page.locator('section.ai-slot[aria-labelledby="ai-llm-title"]');
const card = (page: Page, id: string) => slot(page).locator(`[data-action="ai-provider"][data-value="${id}"]`);
const testBtn = (page: Page) => slot(page).locator('[data-action="ai-test"]');

async function summarize(page: Page) {
  await openNote(page, SHORT_ID);
  await page.locator('[data-action="enhance"]').click();
  await expect(enhancedTab(page)).toHaveAttribute('aria-selected', 'true', { timeout: 10_000 });
}

test('AI-01 chọn LM Studio, chưa áp dụng: thẻ ghi "Chưa áp dụng", có Huỷ; tóm tắt vẫn chạy bằng Ollama', async ({ page }) => {
  const srv = await fakeServers(page);
  await openApp(page);
  await page.goto('/#/ai');
  await card(page, 'oai-local').click();

  await expect(card(page, 'oai-local')).toHaveAttribute('aria-checked', 'true');
  await expect(slot(page).locator('.ai-slot-head')).toContainText('Chưa áp dụng');
  await expect(slot(page).locator('[data-action="ai-draft-cancel"]')).toHaveText('Huỷ');
  await expect(slot(page).locator('button[type="submit"]')).toHaveText('Lưu và dùng LM Studio');
  await expect(card(page, 'ollama')).toContainText('· đang dùng');
  expect((await settingsOf(page)).ai.llm.provider).toBe('ollama');

  await summarize(page);
  expect(chatCalls(srv).map(c => c.server)).toEqual(['ollama']);
  expect((await noteOf(page, SHORT_ID)).versions[0].provider).toBe('ollama');
});

test('AI-03 Thử kết nối thành công: thông báo tìm thấy N model, nhãn "Đã kết nối · N model", ô Model thành danh sách model thật', async ({ page }) => {
  const srv = await fakeServers(page);
  await openApp(page);
  await page.goto('/#/ai');
  await expect(slot(page).locator('input#ai-llm-model')).toBeVisible();
  await testBtn(page).click();

  await expect(toastWith(page, `Đã kết nối Ollama, tìm thấy ${OLLAMA_MODELS.length} model.`)).toBeVisible();
  await expect(slot(page).locator('.ai-slot-head .badge')).toHaveText(`Đã kết nối · ${OLLAMA_MODELS.length} model`);
  const sel = slot(page).locator('select#ai-llm-model');
  await expect(sel.locator('option')).toHaveText(OLLAMA_MODELS);
  await expect(sel).toHaveValue('qwen2.5:7b');
  expect(srv.calls.map(c => c.path)).toEqual(['/api/tags']);
});

test('AI-05 Thử kết nối lỗi: thông báo xem hướng dẫn, nhãn Lỗi, lý do và cách sửa trong khối', async ({ page }) => {
  const srv = await fakeServers(page, { down: true });
  await openApp(page);
  await page.goto('/#/ai');
  await testBtn(page).click();

  await expect(toastWith(page, 'Chưa kết nối được. Xem hướng dẫn ngay dưới ô địa chỉ.')).toBeVisible();
  await expect(slot(page).locator('.ai-slot-head .badge')).toHaveText('Lỗi');
  const err = slot(page).locator('.ai-err[role="alert"]');
  await expect(err).toContainText('Không gọi được http://localhost:11434.');
  await expect(err).toContainText('OLLAMA_ORIGINS="*" ollama serve');
  await expect(testBtn(page)).toHaveText('Thử lại');
  expect(srv.calls.map(c => c.path)).toEqual(['/api/tags']);
});

test('AI-06 Lưu và dùng LM Studio: thông báo "Đang dùng LM Studio.", tóm tắt lần sau ghi LM Studio', async ({ page }) => {
  const srv = await fakeServers(page);
  await openApp(page);
  await page.goto('/#/ai');
  await card(page, 'oai-local').click();
  await testBtn(page).click();
  await expect(toastWith(page, `Đã kết nối LM Studio, tìm thấy ${LMSTUDIO_MODELS.length} model.`)).toBeVisible();
  await expect(slot(page).locator('select#ai-llm-model')).toHaveValue(LMSTUDIO_MODELS[0]);
  await slot(page).locator('button[type="submit"]').click();

  await expect(toastWith(page, 'Đang dùng LM Studio.')).toBeVisible();
  await expect(card(page, 'oai-local')).toContainText('· đang dùng');
  await expect(slot(page).locator('.ai-slot-head')).toContainText('Đang dùng');
  expect((await settingsOf(page)).ai.llm).toMatchObject({ provider: 'oai-local', model: LMSTUDIO_MODELS[0], endpoint: 'http://localhost:1234/v1' });

  await summarize(page);
  const calls = chatCalls(srv);
  expect(calls.map(c => [c.server, c.path, c.model])).toEqual([['lmstudio', '/v1/chat/completions', LMSTUDIO_MODELS[0]]]);
  await expect(page.locator('.ver-info')).toContainText(`LM Studio · ${LMSTUDIO_MODELS[0]}`);
});

test('AI-08 OpenAI khi Chỉ trên máy bật: Huỷ thì không đổi gì; "Tắt và chọn" thì tắt Chỉ trên máy và chọn OpenAI', async ({ page }) => {
  await openApp(page);
  await page.goto('/#/ai');
  const localOnly = page.locator('[data-key="privacy.localOnly"]');
  await expect(localOnly).toBeChecked();
  await expect(card(page, 'openai')).toHaveClass(/is-locked/);
  await expect(card(page, 'openai')).toContainText('Đang khoá');

  // Lần 1: Huỷ
  await card(page, 'openai').click();
  await expect(modal(page).locator('#modal-title')).toHaveText('Tắt chế độ Chỉ trên máy?');
  await modal(page).locator('.modal-foot button', { hasText: 'Huỷ' }).click();
  await expect(page.locator('#modal-root')).toBeEmpty();
  await expect(localOnly).toBeChecked();
  await expect(card(page, 'openai')).toHaveClass(/is-locked/);
  await expect(card(page, 'openai')).toHaveAttribute('aria-checked', 'false');
  await expect(card(page, 'ollama')).toHaveAttribute('aria-checked', 'true');
  expect((await settingsOf(page)).privacy.localOnly).toBe(true);

  // Lần 2: Tắt và chọn
  await card(page, 'openai').click();
  await modal(page).locator('[data-action="confirm-ok"]').click();
  await expect(page.locator('#modal-root')).toBeEmpty();
  await expect(localOnly).not.toBeChecked();
  await expect(card(page, 'openai')).toHaveAttribute('aria-checked', 'true');
  await expect(card(page, 'openai')).not.toHaveClass(/is-locked/);
  expect((await settingsOf(page)).privacy.localOnly).toBe(false);
});
