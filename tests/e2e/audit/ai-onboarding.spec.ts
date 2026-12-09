import { skipSetupSteps } from '../onboard-steps';
import { expect, test, type Page } from '@playwright/test';
import { PROVIDERS, aiChatCalls, connectPickSave, fakeCloudDesktop, fakeModelEndpoints, isCloud, llmSlot } from '../ai/frame';
import { LLM_READY, LMSTUDIO, LMSTUDIO_MODELS, OLLAMA, SHORT_ID, chatCalls, enhancedTab, fakeServers, freshStart, openApp, openNote, settingsOf, toastWith } from '../ai/helpers';
import { expectLayoutSane, watchConsole } from './guard';

// T104 · Model AI (AI-02, AI-04, AI-07, AI-10…AI-14 theo CSV), mỗi nhà cung cấp chạy hết luồng Lưu → Tóm tắt → Hỏi đáp, Onboarding OB-03, OB-06.

const sttSlot = (page: Page) => page.locator('section.ai-slot[aria-labelledby="ai-stt-title"]');
const card = (page: Page, id: string) => llmSlot(page).locator(`[data-action="ai-provider"][data-value="${id}"]`);
const pickModel = async (page: Page, name: string) => {
  await page.locator('#ai-llm-model-cb').click();
  await page.locator('.sel-pop[role="listbox"]').getByRole('option', { name, exact: true }).click();
};

test('AI-02 Huỷ lựa chọn: về lại Ollama, các ô của Ollama giữ nguyên', async ({ page }) => {
  await fakeServers(page);
  await openApp(page, { settings: { ai: { ...LLM_READY.ai, llm: { ...LLM_READY.ai.llm, endpoint: 'http://localhost:11500' }, profiles: { ollama: { model: 'qwen2.5:7b', endpoint: 'http://localhost:11500' } } } } });
  await page.goto('/#/settings/ai');
  await expect(page.locator('#ai-llm-endpoint')).toHaveValue('http://localhost:11500');
  await card(page, 'oai-local').click();
  await expect(llmSlot(page).locator('.ai-slot-head')).toContainText('Not applied');
  await llmSlot(page).locator('[data-action="ai-draft-cancel"]').click();
  await expect(card(page, 'ollama')).toHaveAttribute('aria-checked', 'true');
  await expect(llmSlot(page).locator('.ai-slot-head')).not.toContainText('Not applied'); // #189: đang dùng thì không có chữ "Applied"
  await expect(page.locator('#ai-llm-endpoint')).toHaveValue('http://localhost:11500');
  await expect(page.locator('select#ai-llm-model')).toHaveValue('qwen2.5:7b');
  await expectLayoutSane(page);
});

// CSV ví dụ "ollama pull qwen2.5:7b"; app không gợi ý sẵn model nào (bỏ model mặc định từ P5) nên ghi "ollama pull <tên model>".
test('AI-04 máy chưa có model: Ollama chạy nhưng chưa pull model nào, Kết nối thì có hướng dẫn ollama pull', async ({ page }) => {
  await page.route(OLLAMA + '/**', r => r.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*' }, json: { models: [] } }));
  await openApp(page);
  await page.goto('/#/settings/ai');
  await llmSlot(page).locator('[data-action="ai-test"]').click();
  await expect(toastWith(page, 'Connected to Ollama, found 0 models.')).toBeVisible();
  await expect(page.locator('select#ai-llm-model')).toBeDisabled();
  await expect(page.locator('#ai-llm-model-hint')).toContainText('No models yet. Install one with ollama pull <model name>, then click Try again.');
  await expect(page.locator('#ai-llm-model-hint code')).toHaveText('ollama pull <model name>');
  await expectLayoutSane(page);
});

test('AI-07 nhớ cấu hình theo nhà cung cấp: LM Studio đổi cổng, chuyển sang Ollama rồi chọn lại LM Studio thì vẫn là cổng đã đổi', async ({ page }) => {
  await fakeServers(page);
  // LM Studio chạy ở cổng 1235
  await page.route('http://localhost:1235/**', r => r.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*' }, json: { object: 'list', data: LMSTUDIO_MODELS.map(id => ({ id, object: 'model' })) } }));
  await openApp(page, { settings: LLM_READY });
  await page.goto('/#/settings/ai');
  await card(page, 'oai-local').click();
  await page.locator('#ai-llm-endpoint').fill('http://localhost:1235/v1');
  await llmSlot(page).locator('[data-action="ai-test"]').click();
  await expect(page.locator('select#ai-llm-model')).toBeEnabled();
  await pickModel(page, LMSTUDIO_MODELS[0]);
  await llmSlot(page).locator('button[type="submit"]').click();
  await expect(toastWith(page, 'Now using LM Studio.')).toBeVisible();

  await card(page, 'ollama').click();
  await expect(page.locator('#ai-llm-endpoint')).toHaveValue(OLLAMA);
  await llmSlot(page).locator('button[type="submit"]').click();
  await expect(toastWith(page, 'Now using Ollama.')).toBeVisible();
  await card(page, 'oai-local').click();
  await expect(page.locator('#ai-llm-endpoint')).toHaveValue('http://localhost:1235/v1');
  expect((await settingsOf(page)).ai.profiles['oai-local'].endpoint).toBe('http://localhost:1235/v1');
  expect((await settingsOf(page)).ai.profiles.ollama.endpoint).toBe(OLLAMA);
});

test('AI-10 thiếu API key: ô key báo lỗi, nhận focus, không gọi kết nối; nút Hiện key đổi thành Ẩn key khi bấm', async ({ page }) => {
  await fakeCloudDesktop(page);
  const calls: string[] = [];
  await page.route('https://api.openai.com/**', r => { calls.push(r.request().url()); return r.fulfill({ status: 200, json: { data: [] } }); });
  await openApp(page, { settings: { privacy: { localOnly: false } } });
  await page.goto('/#/settings/ai');
  await card(page, 'openai').click();
  await llmSlot(page).locator('[data-action="ai-test"]').click();
  await expect(llmSlot(page).locator('[data-field="key"]')).toHaveClass(/has-error/);
  await expect(page.locator('#ai-llm-key')).toBeFocused();
  await expect(page.locator('#ai-llm-key-err')).toContainText('OpenAI needs an API key.');
  expect(calls).toEqual([]);

  const toggle = llmSlot(page).locator('[data-action="ai-key-toggle"]');
  await expect(toggle).toHaveAttribute('aria-label', 'Show key');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-label', 'Hide key');
  await expect(page.locator('#ai-llm-key')).toHaveAttribute('type', 'text');
});

test('AI-11 whisper.cpp: không có ô sửa model mà có dòng giải thích tham số -m; Kết nối gọi server ở cổng 17821', async ({ page }) => {
  const calls: string[] = [];
  await page.route('http://127.0.0.1:17821/**', r => { calls.push(new URL(r.request().url()).pathname); return r.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*' }, body: '<html>whisper.cpp</html>' }); });
  await openApp(page);
  await page.goto('/#/settings/ai');
  await sttSlot(page).locator('[data-action="ai-provider"][data-value="local-stt"]').click();
  await expect(sttSlot(page).locator('select')).toHaveCount(0);
  await expect(sttSlot(page).locator('.ai-static')).toContainText('-m');
  await expect(page.locator('#ai-stt-endpoint')).toHaveValue('http://127.0.0.1:17821');
  await sttSlot(page).locator('[data-action="ai-test"]').click();
  await expect(toastWith(page, 'Connected to whisper.cpp')).toBeVisible();
  expect(calls.length).toBeGreaterThan(0);
});

test('AI-12 ngôn ngữ chỉ ở một chỗ: Model AI không có ô chọn ngôn ngữ, Đổi mở Cài đặt › Model AI (#189 gộp Lời thoại vào)', async ({ page }) => {
  await openApp(page);
  await page.goto('/#/settings/ai');
  await expect(page.locator('#view select#lang-select, #view [id*="lang"]')).toHaveCount(0);
  await sttSlot(page).locator('a[href="#/settings#ai"]', { hasText: 'Change' }).click();
  await expect(page).toHaveURL(/#\/settings#ai$/);
  await expect(page.locator('#lang-select')).toBeVisible();
  await expect(page.locator('#s-ai')).toBeInViewport();
});

test('AI-13 Nâng cao tự mở khi đã chỉnh: sửa câu lệnh, Lưu, tải lại thì mở và ghi "đã chỉnh"; Restore the original prompt báo bấm Lưu để áp dụng, Lưu thì về câu lệnh gốc', async ({ page }) => {
  await openApp(page, { settings: LLM_READY });
  await page.goto('/#/settings/ai');
  const adv = page.locator('details[data-adv="llm"]');
  await expect(adv).not.toHaveAttribute('open', '');
  await adv.locator('summary').click();
  await page.locator('#ai-llm-prompt').fill('Tóm tắt thật ngắn.');
  await llmSlot(page).locator('button[type="submit"]').click();
  await expect(toastWith(page, 'Now using Ollama.')).toBeVisible();
  await page.reload();
  await expect(adv).toHaveAttribute('open', '');
  await expect(adv.locator('summary')).toContainText('· changed');
  const reset = adv.locator('[data-action="ai-prompt-reset"]');
  await expect(reset).toHaveText('Restore the original prompt');
  await reset.click();
  await expect(toastWith(page, 'Original prompt restored. Click Save to apply.')).toBeVisible();
  expect((await settingsOf(page)).ai.llm.prompt).toBe('Tóm tắt thật ngắn.');
  await llmSlot(page).locator('button[type="submit"]').click();
  await expect.poll(async () => (await settingsOf(page)).ai.llm.prompt).not.toBe('Tóm tắt thật ngắn.');
  await page.reload();
  await expect(adv.locator('summary')).not.toContainText('· changed');
});

for (const width of [1100, 700, 390]) {
  // AI-14 (đã sửa): ở 1100px nhãn "On device or Google" từng tràn ra ngoài thẻ "Browser" (khối Chuyển giọng nói).
  test(`AI-14 cửa sổ hẹp ${width}px: hai khối xếp dọc, không cuộn ngang, chữ trong thẻ nhà cung cấp không tràn`, async ({ page }) => {
    const errs = watchConsole(page);
    await page.setViewportSize({ width, height: 900 });
    await openApp(page, { settings: LLM_READY });
    await page.goto('/#/settings/ai');
    const r = await page.evaluate(() => {
      const a = document.querySelector('section.ai-slot[aria-labelledby="ai-stt-title"]')!.getBoundingClientRect();
      const b = document.querySelector('section.ai-slot[aria-labelledby="ai-llm-title"]')!.getBoundingClientRect();
      // Nhãn .sr-only cố ý bị cắt (chỉ cho trình đọc màn hình)
      const spill = [...document.querySelectorAll('.option-card, .ai-slot .badge, .ai-slot label:not(.sr-only)')].filter(el => (el as HTMLElement).scrollWidth > (el as HTMLElement).clientWidth + 1).map(el => (el.textContent || '').trim().slice(0, 40));
      return { stacked: b.top >= a.bottom, spill };
    });
    expect(r).toEqual({ stacked: true, spill: [] });
    await expectLayoutSane(page, errs);
  });
}

/* Mỗi nhà cung cấp: kết nối, chọn model, Lưu (T101 đã kiểm khung app), rồi tóm tắt và hỏi một câu.
   Ollama, LM Studio chạy thật qua server giả; nhà cung cấp đám mây gọi thật qua cầu nối desktop giả (ai.chat), không còn kết quả mẫu. */
for (const p of PROVIDERS) {
  test(`Model AI · ${p.name}: Lưu rồi Summary and Q&A ghi đúng nhà cung cấp, khung app nguyên vẹn`, async ({ page }) => {
    const errs = watchConsole(page);
    if (isCloud(p.id)) await fakeCloudDesktop(page);
    await openApp(page, { settings: { privacy: { localOnly: false }, detect: { calendar: false } } });
    await fakeModelEndpoints(page, p);
    const srv = await fakeServers(page, { delay: 100 });
    await connectPickSave(page, p);
    await expectLayoutSane(page);

    await openNote(page, SHORT_ID);
    await page.locator('.toolbar [data-action="enhance"]').click();
    await expect(enhancedTab(page)).toHaveAttribute('aria-selected', 'true', { timeout: 10_000 });
    await expect(page.locator('.ver-pick')).toContainText(`${p.name} · ${p.model}`);
    await expect(page.locator('.ver-pick')).not.toContainText('Sample');
    await expectLayoutSane(page);

    await page.locator('#side-pane [data-action="toggle-chat"]').click();
    await page.locator('#chat-input').fill('Cuộc họp chốt gì?');
    await page.locator('[data-form="chat"] button[type="submit"]').click();
    await expect(page.locator('#chat-log .bubble-ai .bubble-by').last()).toHaveText(`${p.name} · ${p.model}`, { timeout: 10_000 });
    expect(chatCalls(srv).length).toBe(isCloud(p.id) ? 0 : 2);
    if (isCloud(p.id)) expect((await aiChatCalls(page)).map(c => [c.provider, c.model, c.json])).toEqual([[p.id, p.model, true], [p.id, p.model, false]]);
    await expectLayoutSane(page, errs);
  });
}

/* ---------- Onboarding ---------- */

test('OB-03 bỏ trống tên: không báo lỗi, sang bước 2; vào app thì gọi "you"', async ({ page }) => {
  const errs = watchConsole(page);
  await freshStart(page);
  await page.locator('[data-form="ob-name"] button[type="submit"]').click();
  await expect(page.locator('.onboard .eyebrow')).toHaveText('Step 2 of 4');
  await page.locator('#ob-agree-field label.check').click();
  await skipSetupSteps(page);
  await expect(page.locator('#home-title')).toHaveText(/, you$/);
  await expect(toastWith(page, 'Welcome, you.')).toBeVisible();
  await expectLayoutSane(page, errs);
});

test('OB-06 Quay lại bước 1: tên đã nhập vẫn còn', async ({ page }) => {
  await freshStart(page);
  await page.locator('#ob-name').fill('Alex Morgan');
  await page.keyboard.press('Enter');
  await expect(page.locator('.onboard .eyebrow')).toHaveText('Step 2 of 4');
  await page.locator('[data-action="ob-back"]').click();
  await expect(page.locator('.onboard .eyebrow')).toHaveText('Step 1 of 4');
  await expect(page.locator('#ob-name')).toHaveValue('Alex Morgan');
});
