import { expect, test, type Page } from '@playwright/test';
import { LMSTUDIO_MODELS, OLLAMA_MODELS, SHORT_ID, chatCalls, enhancedTab, fakeServers, modal, noteOf, openApp, openNote, settingsOf, toastWith } from './helpers';

// 10.9 Màn Model AI, khối Tóm tắt và hỏi đáp (slot llm). Sau onboarding: Ollama, chưa chọn model, Chỉ trên máy bật.
// Không có model mặc định: ô Chọn model chỉ mở sau khi Kết nối được và lấy được danh sách model thật.
// Test không mang mã ca kiểm hành vi ngoài CSV. AI-02, AI-04, AI-07 theo CSV nằm ở tests/e2e/audit/ai-onboarding.spec.ts.

const slot = (page: Page) => page.locator('section.ai-slot[aria-labelledby="ai-llm-title"]');
const card = (page: Page, id: string) => slot(page).locator(`[data-action="ai-provider"][data-value="${id}"]`);
const testBtn = (page: Page) => slot(page).locator('[data-action="ai-test"]');
const modelBox = (page: Page) => page.locator('#ai-llm-model-cb');
const pop = (page: Page) => page.locator('.sel-pop[role="listbox"]');
/** Chọn model qua combobox tự vẽ (core/select.ts), như người dùng bấm */
async function pickModel(page: Page, name: string) {
  await modelBox(page).click();
  await pop(page).getByRole('option', { name, exact: true }).click();
  await expect(page.locator('select#ai-llm-model')).toHaveValue(name);
}
// Model người dùng đã chọn sau khi kết nối Ollama ở lần trước
/** "N model" / "N models" như ICU plural của từ điển en */
const models = (n: number) => `${n} ${n === 1 ? 'model' : 'models'}`;
const OLLAMA_PICKED = { ai: { llm: { model: OLLAMA_MODELS[0] }, profiles: { ollama: { model: OLLAMA_MODELS[0] } } } };

async function summarize(page: Page) {
  await openNote(page, SHORT_ID);
  await page.locator('[data-action="enhance"]').click();
  await expect(enhancedTab(page)).toHaveAttribute('aria-selected', 'true', { timeout: 10_000 });
}

test('AI-01 chọn LM Studio, chưa áp dụng: thẻ ghi "Chưa áp dụng", có Huỷ; tóm tắt vẫn chạy bằng Ollama', async ({ page }) => {
  const srv = await fakeServers(page);
  await openApp(page, { settings: OLLAMA_PICKED });
  await page.goto('/#/settings/ai');
  await card(page, 'oai-local').click();

  await expect(card(page, 'oai-local')).toHaveAttribute('aria-checked', 'true');
  await expect(slot(page).locator('.ai-slot-head')).toContainText('Not applied');
  await expect(slot(page).locator('[data-action="ai-draft-cancel"]')).toHaveText('Cancel');
  await expect(slot(page).locator('button[type="submit"]')).toHaveText('Save and use LM Studio');
  await expect(card(page, 'ollama')).toContainText('In use');
  expect((await settingsOf(page)).ai.llm.provider).toBe('ollama');

  await summarize(page);
  expect(chatCalls(srv).map(c => c.server)).toEqual(['ollama']);
  expect((await noteOf(page, SHORT_ID)).versions[0].provider).toBe('ollama');
});

test('Model AI chưa kết nối:nhãn "Chưa kết nối", ô model khoá kèm lý do, Lưu bị chặn', async ({ page }) => {
  await fakeServers(page);
  await openApp(page);
  await page.goto('/#/settings/ai');

  await expect(slot(page).locator('.ai-slot-head .badge')).toHaveText('Not connected');
  await expect(testBtn(page)).toHaveText('Connect');
  await expect(page.locator('select#ai-llm-model')).toBeDisabled();
  await expect(modelBox(page)).toHaveAttribute('aria-disabled', 'true');
  await expect(modelBox(page)).toHaveAttribute('aria-describedby', 'ai-llm-model-hint');
  await expect(page.locator('#ai-llm-model-hint')).toHaveText('Click Connect to load the model list');

  await slot(page).locator('button[type="submit"]').click();
  await expect(toastWith(page, 'Press Connect to get the model list, then choose a model before saving.')).toBeVisible();
  await expect(testBtn(page)).toBeFocused();
});

test('AI-03 Kết nối thành công: thông báo tìm thấy N model, nhãn "Đã kết nối · N model", ô Model mở, không tự chọn model', async ({ page }) => {
  const srv = await fakeServers(page);
  await openApp(page);
  await page.goto('/#/settings/ai');
  await testBtn(page).click();

  await expect(toastWith(page, `Connected to Ollama, found ${models(OLLAMA_MODELS.length)}. Choose a model to use.`)).toBeVisible();
  await expect(slot(page).locator('.ai-slot-head .badge')).toHaveText(`Connected · ${models(OLLAMA_MODELS.length)}`);
  await expect(testBtn(page)).toHaveText('Reconnect');
  const sel = slot(page).locator('select#ai-llm-model');
  await expect(sel).toBeEnabled();
  await expect(sel.locator('option')).toHaveText(['Choose a model…', ...OLLAMA_MODELS]);
  await expect(sel).toHaveValue('');
  expect(srv.calls.map(c => c.path)).toEqual(['/api/tags']);

  // Chưa chọn model: Lưu bị chặn, focus về ô model
  await slot(page).locator('button[type="submit"]').click();
  await expect(toastWith(page, 'Choose a model before saving.')).toBeVisible();
  await expect(modelBox(page)).toBeFocused();
  expect((await settingsOf(page)).ai.llm.model).toBe('');
});

test('Model AI, model đã chọn không còn trên máy: Kết nối lại thì bỏ chọn, cảnh báo trong ô', async ({ page }) => {
  await fakeServers(page, { missing: [OLLAMA_MODELS[0]] });
  await openApp(page, { settings: OLLAMA_PICKED });
  await page.goto('/#/settings/ai');
  await testBtn(page).click();

  await expect(toastWith(page, `Connected to Ollama, found ${models(OLLAMA_MODELS.length - 1)}. Choose a model to use.`)).toBeVisible();
  await expect(page.locator('select#ai-llm-model')).toHaveValue('');
  await expect(page.locator('#ai-llm-model-hint')).toHaveText(`Model ${OLLAMA_MODELS[0]} is no longer in the list. Choose another model.`);
  await pickModel(page, OLLAMA_MODELS[1]);
  await slot(page).locator('button[type="submit"]').click();
  await expect(toastWith(page, 'Now using Ollama.')).toBeVisible();
  expect((await settingsOf(page)).ai.llm.model).toBe(OLLAMA_MODELS[1]);
});

test('AI-05 Kết nối lỗi: thông báo xem hướng dẫn, nhãn Lỗi, lý do và cách sửa trong khối, ô model khoá', async ({ page }) => {
  const srv = await fakeServers(page, { down: true });
  await openApp(page);
  await page.goto('/#/settings/ai');
  await testBtn(page).click();

  await expect(toastWith(page, 'Couldn’t connect. See the help below the address field.')).toBeVisible();
  await expect(slot(page).locator('.ai-slot-head .badge')).toHaveText('Error');
  const err = slot(page).locator('.ai-err[role="alert"]');
  await expect(err).toContainText("Couldn't reach http://localhost:11434.");
  await expect(err).toContainText('OLLAMA_ORIGINS="*" ollama serve');
  await expect(testBtn(page)).toHaveText('Reconnect');
  await expect(page.locator('select#ai-llm-model')).toBeDisabled();
  await expect(page.locator('#ai-llm-model-hint')).toHaveText('Couldn’t connect, see the error above. Fix it, then press Reconnect.');
  expect(srv.calls.map(c => c.path)).toEqual(['/api/tags']);
});

test('AI-06 Lưu và dùng LM Studio: chọn model rồi lưu, thông báo "Đang dùng LM Studio.", tóm tắt lần sau ghi LM Studio', async ({ page }) => {
  const srv = await fakeServers(page);
  await openApp(page);
  await page.goto('/#/settings/ai');
  await card(page, 'oai-local').click();
  await testBtn(page).click();
  await expect(toastWith(page, `Connected to LM Studio, found ${models(LMSTUDIO_MODELS.length)}. Choose a model to use.`)).toBeVisible();
  await expect(slot(page).locator('select#ai-llm-model')).toHaveValue('');
  await pickModel(page, LMSTUDIO_MODELS[0]);
  await slot(page).locator('button[type="submit"]').click();

  await expect(toastWith(page, 'Now using LM Studio.')).toBeVisible();
  await expect(card(page, 'oai-local')).toContainText('In use');
  // #189: mỗi khối một trạng thái; nhà cung cấp đang dùng không có thêm chữ "Applied", chỉ khối chưa áp dụng mới có dòng "Not applied"
  await expect(slot(page).locator('.ai-slot-head')).not.toContainText('Not applied');
  expect((await settingsOf(page)).ai.llm).toMatchObject({ provider: 'oai-local', model: LMSTUDIO_MODELS[0], endpoint: 'http://localhost:1234/v1' });

  await summarize(page);
  const calls = chatCalls(srv);
  expect(calls.map(c => [c.server, c.path, c.model])).toEqual([['lmstudio', '/v1/chat/completions', LMSTUDIO_MODELS[0]]]);
  await expect(page.locator('.ver-info')).toContainText(`LM Studio · ${LMSTUDIO_MODELS[0]}`);
});

test('Model AI bản web,nhà cung cấp đám mây: Kết nối tắt kèm lý do Cần bản desktop; ô key che, Xoá key qua hộp xác nhận', async ({ page }) => {
  await openApp(page, { settings: { privacy: { localOnly: false }, ai: { profiles: { openai: { key: 'sk-test-abcd1234' } } } } });
  await page.goto('/#/settings/ai');
  await card(page, 'openai').click();

  await expect(page.locator('#view')).not.toContainText(/simulated/i);
  await expect(testBtn(page)).toBeDisabled();
  await expect(testBtn(page)).toHaveAttribute('aria-describedby', 'ai-llm-connect-why');
  await expect(page.locator('#ai-llm-connect-why')).toHaveText('Requires the desktop app');
  await expect(page.locator('#ai-llm-model-hint')).toHaveText('Connecting OpenAI requires the Tawny desktop app.');

  const key = page.locator('#ai-llm-key');
  await expect(key).toHaveValue('');
  await expect(key).toHaveAttribute('placeholder', 'Saved key ••••1234');
  await slot(page).locator('[data-action="ai-key-remove"]').click();
  await expect(modal(page).locator('#modal-title')).toHaveText('Remove the OpenAI key?');
  await modal(page).locator('[data-action="confirm-ok"]').click();

  await expect(toastWith(page, 'Removed the OpenAI key.')).toBeVisible();
  await expect(key).toHaveAttribute('placeholder', 'Paste your OpenAI API key');
  await expect(slot(page).locator('[data-action="ai-key-remove"]')).toHaveCount(0);
  expect((await settingsOf(page)).ai.profiles.openai.key).toBeUndefined();
});

test('AI-08 OpenAI khi Chỉ trên máy bật: Huỷ thì không đổi gì; "Tắt và chọn" thì tắt Chỉ trên máy và chọn OpenAI', async ({ page }) => {
  await openApp(page);
  await page.goto('/#/settings/ai');
  const localOnly = page.locator('[data-key="privacy.localOnly"]');
  await expect(localOnly).toBeChecked();
  await expect(card(page, 'openai')).toHaveClass(/is-locked/);
  await expect(card(page, 'openai')).toContainText('Locked');

  // Lần 1: Huỷ
  await card(page, 'openai').click();
  await expect(modal(page).locator('#modal-title')).toHaveText('Turn off Local only?');
  await expect(modal(page)).not.toContainText(/simulated/i);
  await modal(page).locator('.modal-foot button', { hasText: 'Cancel' }).click();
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
