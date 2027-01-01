import { expect, test } from '@playwright/test';
import { aiChatCalls, fakeCloudDesktop } from './frame';
import { CHAT_ANSWER, DONE_ID, LLM_READY, SHORT_ID, SHORT_TITLE, chatCalls, fakeServers, openApp, openNote, watchTexts, watched } from './helpers';
import { openSide } from '../side-tab';

// 10.8 Hỏi đáp.

const log = '#chat-log';

test('HD-01 mở Hỏi đáp (nút hoặc phím C): khung "Hỏi về cuộc họp", focus ô hỏi, lời chào nhắc tên và ghi chưa tóm tắt', async ({ page }) => {
  await openApp(page);
  await openNote(page, SHORT_ID);
  const toggle = page.locator('#side-pane [data-action="toggle-chat"]');
  await toggle.click();

  const side = page.locator('#side-pane');
  await expect(side.locator('.pane-head h2')).toHaveText('Ask about meeting');
  await expect(page.locator('#chat-input')).toBeFocused();
  // #186: nút mở nằm ở đầu khung Lời thoại; khung Hỏi đáp có nút đóng ở cùng chỗ
  await expect(toggle).toHaveAttribute('aria-label', 'Close Q&A');
  const hello = page.locator(`${log} .bubble-ai`);
  await expect(hello).toHaveCount(1);
  await expect(hello).toContainText(SHORT_TITLE);
  await expect(hello).toContainText('(no summary yet, so answers will be shorter)');

  // Đóng rồi mở lại bằng phím C
  await side.locator('[data-action="toggle-chat"]').click();
  await expect(side.locator('.pane-head h2')).toHaveText('Transcript');
  await page.locator('body').click({ position: { x: 1, y: 1 } });
  await page.keyboard.press('c');
  await expect(side.locator('.pane-head h2')).toHaveText('Ask about meeting');
  await expect(page.locator('#chat-input')).toBeFocused();
});

test('HD-02 gợi ý, nhà cung cấp trên mạng (OpenAI): hiện câu hỏi và dấu đang trả lời, câu trả lời thật hiện dần, cuối ghi "OpenAI · tên model"', async ({ page }) => {
  // Tắt thẻ Sắp họp (cuộc họp 14:00) để thẻ không che dãy gợi ý. Tiến trình chính giả (ai.chat) trả câu trả lời từng mẩu.
  await fakeCloudDesktop(page, { delay: 60 });
  await openApp(page, { settings: { ai: { llm: { provider: 'openai', model: 'gpt-4.1', endpoint: '' }, profiles: { openai: { model: 'gpt-4.1' } }, pstatus: { openai: { ok: true, models: ['gpt-4.1'], at: 0 } } }, detect: { calendar: false } } });
  await openNote(page, DONE_ID);
  await openSide(page); await page.locator('#side-pane [data-action="toggle-chat"]').click();
  await watchTexts(page, `${log} .bubble-ai`, '__answer');
  // Dấu đang trả lời chỉ có tới mẩu đầu (60 ms): ghi lại lúc nó được vẽ, không đợi bắt gặp từ tiến trình test
  await page.evaluate(() => new MutationObserver(() => { const e = document.querySelector<HTMLElement>('#chat-typing .t-typing'); if (e?.offsetParent) (window as any).__typing = true; }).observe(document.body, { childList: true, subtree: true }));
  await page.locator('[data-action="chat-suggest"][data-value="Any action items?"]').click();

  await expect(page.locator(`${log} .bubble-me`)).toHaveText('Any action items?');
  await expect.poll(() => page.evaluate(() => (window as any).__typing)).toBe(true);
  const answer = page.locator(`${log} .bubble-ai`).last();
  await expect(answer.locator('.bubble-by')).toHaveText('OpenAI · gpt-4.1', { timeout: 10_000 });
  await expect(answer).toContainText(CHAT_ANSWER);
  await expect(answer).not.toContainText(/sample result/i);
  await expect(page.locator('#chat-typing')).toHaveCount(0);
  // Hiện dần từng mẩu: đầu câu trước, cả câu sau
  const seen = (await watched(page, '__answer')).filter(t => CHAT_ANSWER.startsWith(t));
  expect(seen.length).toBeGreaterThanOrEqual(2);
  expect(seen[0].length).toBeLessThan(CHAT_ANSWER.length);
  const calls = await aiChatCalls(page);
  expect(calls).toHaveLength(1);
  expect(calls[0]).toMatchObject({ provider: 'openai', model: 'gpt-4.1', json: false, last: 'Any action items?' });
  expect(calls[0].roles[0]).toBe('system');
});

test('HD-05 Ollama thật: câu trả lời hiện dần từng chữ, cuối ghi "Ollama · tên model"', async ({ page }) => {
  const srv = await fakeServers(page, { delay: 300 });
  await openApp(page, { settings: LLM_READY });
  await openNote(page, SHORT_ID);
  await openSide(page); await page.locator('#side-pane [data-action="toggle-chat"]').click();
  await watchTexts(page, `${log} .bubble-ai`, '__answer');
  await page.locator('#chat-input').fill('Cuộc họp chốt gì?');
  await page.locator('[data-form="chat"] button[type="submit"]').click();

  await expect(page.locator(`${log} .bubble-me`)).toHaveText('Cuộc họp chốt gì?');
  const answer = page.locator(`${log} .bubble-ai`).last();
  await expect(answer.locator('.bubble-by')).toHaveText('Ollama · qwen2.5:7b', { timeout: 10_000 });
  await expect(answer).toContainText(CHAT_ANSWER);

  // Mỗi mẩu stream hiện thành một đoạn chữ dài dần: đầu câu trước, cả câu sau
  const seen = (await watched(page, '__answer')).filter(t => CHAT_ANSWER.startsWith(t));
  expect(seen.length).toBeGreaterThanOrEqual(3);
  for (let i = 1; i < seen.length; i++) expect(seen[i].length).toBeGreaterThan(seen[i - 1].length);
  expect(seen[0].length).toBeLessThan(CHAT_ANSWER.length);
  expect(seen[seen.length - 1]).toBe(CHAT_ANSWER);

  const calls = chatCalls(srv);
  expect(calls).toHaveLength(1);
  expect(calls[0]).toMatchObject({ server: 'ollama', path: '/api/chat', kind: 'chat', model: 'qwen2.5:7b', stream: true });
  expect(calls[0].body.messages.at(-1)).toEqual({ role: 'user', content: 'Cuộc họp chốt gì?' });
});
