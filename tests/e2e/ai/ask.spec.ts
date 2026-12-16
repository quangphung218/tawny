import { expect, test } from '@playwright/test';
import { ASK_ANSWER, LLM_READY, chatCalls, fakeServers, openApp, seedNotes, toastWith } from './helpers';

/* #64 Hỏi nhiều cuộc họp: khung hỏi ở màn Hỏi Tawny (#/ask, mọi ghi chú; #188 chuyển từ Trang chủ, mở bằng ⌘K) và ở màn Ghi chú
   khi lọc thư mục, nhãn (đúng các ghi chú đang hiện). Ollama giả bằng page.route (helpers.ts), trả ASK_ANSWER có trích [1]. */
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';

const askCalls = (srv: Awaited<ReturnType<typeof fakeServers>>) => chatCalls(srv).filter(c => c.kind === 'ask');
const sysOf = (c: { body?: any }) => String(c.body.messages[0].content);
/** Tên các cuộc họp đã gói vào ngữ cảnh (dòng đầu khối "[k] Tên · ngày …") */
const titlesIn = (sys: string) => [...sys.matchAll(/^\[\d+\] (.+?) · /gm)].map(m => m[1]);

test('ASK-01 từ ⌘K (#188): gõ câu hỏi, hàng Hỏi Tawny đứng đầu, Enter mở màn Hỏi và gửi; câu trả lời trích cuộc họp bằng link; lịch sử còn sau khi tải lại', async ({ page }) => {
  const srv = await fakeServers(page, { delay: 150 });
  await openApp(page, { settings: LLM_READY });
  await expect(page.locator('#ask-box')).toHaveCount(0);
  await page.keyboard.press(`${MOD}+k`);
  await page.locator('#palette-input').fill('When is the launch?');
  const first0 = page.locator('#palette-root [role="option"]').first();
  await expect(first0).toContainText('Ask Tawny: When is the launch?');
  await expect(first0).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#\/ask$/);
  const box = page.locator('#ask-box');
  // #236: tiêu đề màn ở .screen-head, trên khung hỏi
  await expect(page.locator('.ask-screen > .screen-head #ask-title')).toHaveText('Ask Tawny');

  await expect(box.locator('.bubble-me')).toHaveText('When is the launch?');
  const answer = box.locator('.bubble-ai').last();
  await expect(answer.locator('.bubble-by')).toHaveText('Ollama · qwen2.5:7b', { timeout: 10_000 });
  await expect(answer).toContainText('The launch moves to March');
  const calls = askCalls(srv);
  expect(calls).toHaveLength(1);
  const first = titlesIn(sysOf(calls[0]))[0];
  const link = answer.locator('a.ask-cite');
  await expect(link).toHaveCount(1);
  await expect(link).toContainText(first);
  // Không ghi vào Hỏi đáp của ghi chú nào
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('tawny-v1') as string).notes.filter((n: any) => (n.chat || []).length).length)).toBe(0);

  await page.reload();
  await expect(page.locator('#ask-box .bubble-ai a.ask-cite')).toContainText(first);
  // Tải lại màn #/ask không gửi lại câu hỏi
  expect(askCalls(srv)).toHaveLength(1);
  await page.locator('#ask-box a.ask-cite').click();
  await expect(page).toHaveURL(/#\/note\//);
  await expect(page.locator('#note-title-input')).toHaveValue(first);
  expect(ASK_ANSWER).toContain('[1]');
});

test('ASK-02 thư mục: khung hỏi chỉ hiện khi lọc, model chỉ nhận ghi chú của thư mục (kể cả khi lọc thêm nhãn)', async ({ page }) => {
  const srv = await fakeServers(page, { delay: 100 });
  await openApp(page, { settings: LLM_READY });
  await page.evaluate(() => { location.hash = '#/notes'; });
  await expect(page.locator('#ask-box')).toHaveCount(0);
  await page.locator('#sidebar [data-action="go-folder"][data-folder="khach-hang"]').click();
  const box = page.locator('#ask-box');
  await expect(box).toBeVisible();
  const shown = await page.locator('#view .note-row').count();
  await expect(box.locator('#ask-scope')).toContainText(`${shown} meeting`);
  await box.locator('#ask-input').fill('What did the customer ask for?');
  await box.locator('#ask-input').press('Enter');
  await expect(box.locator('.bubble-ai .bubble-by')).toHaveText('Ollama · qwen2.5:7b', { timeout: 10_000 });
  const folderTitles = await page.locator('#view .note-row strong').allTextContents();
  const sent = titlesIn(sysOf(askCalls(srv)[0]));
  expect(sent.length).toBeGreaterThan(0);
  for (const title of sent) expect(folderTitles.map(t => t.trim())).toContain(title);

  // Thư mục + nhãn: lịch sử riêng, chỉ các ghi chú đang hiện
  await page.locator('.tag-rail [data-action="notes-tag"][data-value="demo"]').click();
  await expect(box.locator('.bubble-me')).toHaveCount(0);
  await expect(box.locator('#ask-scope')).toContainText('#demo · 1 meeting');
  await box.locator('[data-action="ask-suggest"]').first().click();
  await expect(box.locator('.bubble-ai .bubble-by')).toBeVisible({ timeout: 10_000 });
  expect(titlesIn(sysOf(askCalls(srv)[1]))).toHaveLength(1);
});

test('ASK-03 nhiều cuộc họp dài: ngữ cảnh không vượt trần, câu trả lời ghi đã tìm bao nhiêu cuộc họp', async ({ page }) => {
  const srv = await fakeServers(page, { delay: 50 });
  await openApp(page, { settings: LLM_READY });
  const line = 'We reviewed the launch plan, the marketing budget and the hiring plan for the backend team before the release.';
  const notes = Array.from({ length: 30 }, (_, i) => ({ id: `n-long-${i}`, title: `Planning ${i}`, date: `2026-09-${String(i % 28 + 1).padStart(2, '0')}`, start: '09:00', end: '10:00', calendar: false, attendees: ['me'], folder: '', tags: [], template: 'general', duration: 60, raw: '', enhanced: null, transcript: Array.from({ length: 120 }, (_, k) => ['me', `${line} (${k})`, k * 20]) }));
  await seedNotes(page, notes);
  await page.evaluate(() => { location.hash = '#/ask'; });
  const box = page.locator('#ask-box');
  await box.locator('#ask-input').fill('What did we decide about the launch plan?');
  await box.locator('#ask-input').press('Enter');
  const answer = box.locator('.bubble-ai').last();
  await expect(answer.locator('.bubble-by')).toBeVisible({ timeout: 10_000 });
  await expect(answer).toContainText(/Searched the \d+ most relevant of \d+ meetings\./);
  const call = askCalls(srv)[0];
  // Cùng ước lượng với src/ai/llm.ts: 2 ký tự một token, 8 token mỗi tin, chừa 2048 token trả lời, trần 16K
  const tokens = Math.ceil(call.body.messages.reduce((s: number, m: any) => s + String(m.content).length, 0) / 2) + call.body.messages.length * 8;
  expect(tokens + 2048).toBeLessThanOrEqual(16384);
  expect(call.body.options.num_ctx).toBeLessThanOrEqual(16384);
});

test('ASK-04 đang chờ câu trả lời: gõ câu thứ hai rồi Enter thì chữ còn nguyên trong ô, có thông báo; trả lời xong gửi được', async ({ page }) => {
  const srv = await fakeServers(page, { delay: 2500 });
  await openApp(page, { settings: LLM_READY });
  await page.evaluate(() => { location.hash = '#/ask'; });
  const box = page.locator('#ask-box');
  await box.locator('#ask-input').fill('When is the launch?');
  await box.locator('#ask-input').press('Enter');
  await expect(box.locator('#ask-typing')).toBeVisible();
  await box.locator('#ask-input').fill('Who owns the budget?');
  await box.locator('#ask-input').press('Enter');
  await expect(toastWith(page, 'Still answering your last question.')).toBeVisible();
  await expect(box.locator('#ask-input')).toHaveValue('Who owns the budget?');
  await expect(box.locator('.bubble-me')).toHaveCount(1);
  // Câu trả lời về, khung vẽ lại: câu đang gõ vẫn còn, gửi lại được
  await expect(box.locator('.bubble-ai .bubble-by')).toHaveCount(1, { timeout: 10_000 });
  await expect(box.locator('#ask-input')).toHaveValue('Who owns the budget?');
  await box.locator('#ask-input').press('Enter');
  await expect(box.locator('.bubble-me')).toHaveCount(2);
  await expect(box.locator('.bubble-me').last()).toHaveText('Who owns the budget?');
  await expect(box.locator('#ask-input')).toHaveValue('');
  await expect.poll(() => askCalls(srv).length, { timeout: 10_000 }).toBe(2);
});
