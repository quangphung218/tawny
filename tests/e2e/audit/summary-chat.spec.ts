import { expect, test, type Page, type Route } from '@playwright/test';
import {
  CHAT_ANSWER, DONE_ID, LLM_READY, LMSTUDIO, LONG_ID, LONG_PARTS, OLLAMA, SHORT_ID, chatCalls, enhancedTab, fakeServers, longNote, modal, noteOf, openApp, openNote,
  seedNotes, settingsOf, summaryOf, toastWith, versionMenu, clickSummarize, watchTexts, watched,
} from '../ai/helpers';
import { aiChatCalls, fakeCloudDesktop } from '../ai/frame';
import { NET_ABORT, expectLayoutSane, watchConsole } from './guard';

// T104 · Tóm tắt (TT), Chạy 2 model (SS), Hỏi đáp (HD) còn thiếu E2E. Server trên máy giả bằng page.route (ai/helpers.ts);
// nhà cung cấp trên mạng giả bằng cầu nối desktop (ai/frame.ts), không gọi mạng thật.

const A = 'qwen2.5:7b';
const B = 'llama3.1:8b';
const C = 'gemma2:9b';
const enhanceBtn = (page: Page) => page.locator('.toolbar [data-action="enhance"]');
const runSummary = (page: Page) => clickSummarize(page);
/** Đang dùng OpenAI sau khi Kết nối và chọn model, như LLM_READY cho Ollama */
const CLOUD_MODEL = 'gpt-4.1';
const CLOUD_READY = { privacy: { localOnly: false }, ai: { llm: { provider: 'openai', model: CLOUD_MODEL, endpoint: '' }, profiles: { openai: { model: CLOUD_MODEL } }, pstatus: { openai: { ok: true, models: [CLOUD_MODEL, 'gpt-4o-mini'], at: 0 } } }, detect: { calendar: false } };
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };

/** Ollama giả trả lần lượt các nội dung trong `replies` cho mỗi POST /api/chat (lặp lại nội dung cuối) */
async function ollamaReplies(page: Page, replies: string[]) {
  const calls: any[] = [];
  await page.route(OLLAMA + '/**', async (route: Route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const body = route.request().postDataJSON() || {}; calls.push(body);
    const content = replies[Math.min(calls.length - 1, replies.length - 1)];
    const lines = [JSON.stringify({ model: body.model, message: { role: 'assistant', content }, done: false }), JSON.stringify({ model: body.model, message: { role: 'assistant', content: '' }, done: true })];
    await route.fulfill({ status: 200, headers: CORS, contentType: 'application/x-ndjson', body: lines.join('\n') + '\n' });
  });
  return calls;
}
async function summarize(page: Page) {
  await runSummary(page);
  await expect(enhancedTab(page)).toHaveAttribute('aria-selected', 'true', { timeout: 10_000 });
  await expect(page.locator('#modal-root')).toBeEmpty();
}
async function openRedo(page: Page) {
  await versionMenu(page, 'ver-redo');
  await expect(modal(page).locator('#modal-title')).toHaveText('Try another model');
}
const pick = (page: Page, m: string) => modal(page).locator(`[data-action="redo-pick"][data-model="${m}"]`).click();

/* ---------- Tóm tắt một model ---------- */

test('TT-01 chưa có gì để tóm tắt: không có nút Tóm tắt, Ghi âm là nút chính (#186); ⌘/Ctrl+Enter báo "Chưa có gì để tóm tắt…"', async ({ page }) => {
  await openApp(page, { settings: LLM_READY });
  await seedNotes(page, [{ id: 'n-blank', title: 'Ghi chú trống', date: '2026-10-02', start: '13:40', end: '', calendar: false, attendees: ['me'], folder: 'ca-nhan', tags: [], template: 'general', duration: 0, raw: '', transcript: [], enhanced: null }]);
  await openNote(page, 'n-blank');
  await expect(enhanceBtn(page)).toHaveCount(0);
  await expect(page.locator('.toolbar [data-action="rec-start"]')).toHaveClass(/btn-primary/);
  await page.locator('#view').focus();
  await page.keyboard.press('ControlOrMeta+Enter');
  await expect(toastWith(page, 'Nothing to summarize yet. Type a few lines or record first.')).toBeVisible({ timeout: 2_000 });
});

test('TT-02 nhà cung cấp trên mạng (OpenAI): tóm tắt gọi thật qua tiến trình chính với model đã chọn, phiên bản ghi OpenAI · model, không còn kết quả mẫu', async ({ page }) => {
  const errs = watchConsole(page);
  await fakeCloudDesktop(page, { delay: 30 });
  await openApp(page, { settings: CLOUD_READY });
  await openNote(page, SHORT_ID);
  await runSummary(page);
  await expect(modal(page).locator('#modal-title')).toHaveText('Summarizing the meeting');
  await expect(modal(page).locator('#process-title')).toHaveText(`OpenAI · ${CLOUD_MODEL} is writing…`);
  await expect(modal(page).locator('#llm-progress')).toHaveText('Sending notes and transcript to OpenAI.');
  await expect(modal(page).locator('.process-step')).toHaveCount(0);
  await expect(enhancedTab(page)).toHaveAttribute('aria-selected', 'true', { timeout: 10_000 });
  await expect(page.locator('.enh-hint')).not.toContainText('Sample result');
  await expect(page.locator('.ver-pick')).toContainText(`OpenAI · ${CLOUD_MODEL}`);
  await expect(page.locator('[data-enh="summary"]')).toContainText(`Bản tóm tắt của ${CLOUD_MODEL}`);
  const calls = await aiChatCalls(page);
  expect(calls).toHaveLength(1);
  expect(calls[0]).toMatchObject({ provider: 'openai', model: CLOUD_MODEL, json: true, temperature: 0.3, roles: ['system', 'user'], hasKey: false });
  expect(calls[0].last).toContain('Transcript:');
  await expectLayoutSane(page, errs);
});

test('TT-02 key sai (401) qua nhà cung cấp trên mạng: hộp "Couldn’t summarize" ghi "Key không hợp lệ…", bản cũ giữ nguyên, không rơi về kết quả mẫu', async ({ page }) => {
  const errs = watchConsole(page);
  await fakeCloudDesktop(page, { fail: { kind: 'auth', status: 401 } });
  await openApp(page, { settings: CLOUD_READY });
  await openNote(page, DONE_ID);
  const before = await noteOf(page, DONE_ID);
  await runSummary(page);
  await expect(modal(page).locator('#modal-title')).toHaveText('Couldn\'t summarize', { timeout: 10_000 });
  await expect(modal(page)).toContainText('The key is invalid or has been revoked.');
  await expect(modal(page).locator('.modal-foot > *')).toHaveText(['Open Settings › AI models', 'Make a quick summary', 'Try again']);
  const n = await noteOf(page, DONE_ID);
  expect(n.enhanced).toEqual(before.enhanced);
  expect((n.versions || []).length).toBeLessThanOrEqual(1);
  // Màn Model AI biết model đang lỗi
  expect((await settingsOf(page)).ai.pstatus.openai).toMatchObject({ ok: false, error: 'Summary failed: The key is invalid or has been revoked.' });
  await expectLayoutSane(page, errs);
});

test('TT-02 bản web (không có cầu nối desktop): tóm tắt qua nhà cung cấp trên mạng báo cần bản desktop, không có kết quả mẫu', async ({ page }) => {
  await openApp(page, { settings: CLOUD_READY });
  await openNote(page, SHORT_ID);
  await runSummary(page);
  await expect(modal(page).locator('#modal-title')).toHaveText('Couldn\'t summarize', { timeout: 10_000 });
  await expect(modal(page)).toContainText('Connecting to OpenAI needs the Tawny desktop app.');
  expect((await noteOf(page, SHORT_ID)).enhanced).toBeNull();
});

test('TT-04 LM Studio, lời thoại ngắn: gọi một lần /v1/chat/completions, nhãn ghi LM Studio', async ({ page }) => {
  const srv = await fakeServers(page, { delay: 600 });
  const lms = { provider: 'oai-local', model: 'qwen2.5-7b-instruct', endpoint: LMSTUDIO + '/v1' };
  await openApp(page, { settings: { ai: { llm: lms, profiles: { 'oai-local': { model: lms.model, endpoint: lms.endpoint } }, pstatus: { 'oai-local': { ok: true, models: [lms.model], at: 0 } } } } });
  await openNote(page, SHORT_ID);
  await runSummary(page);
  await expect(modal(page).locator('#process-title')).toHaveText('LM Studio · qwen2.5-7b-instruct is writing…');
  await expect(modal(page).locator('.chunk-steps')).toHaveCount(0);
  await expect(enhancedTab(page)).toHaveAttribute('aria-selected', 'true', { timeout: 10_000 });
  expect(chatCalls(srv).map(c => [c.server, c.path])).toEqual([['lmstudio', '/v1/chat/completions']]);
  await expect(page.locator('.ver-pick')).toContainText('LM Studio · qwen2.5-7b-instruct');
});

test('TT-07 JSON sai, viết lại được: báo "The result wasn’t in the right format. Asking the model to rewrite it…", rồi lưu phiên bản', async ({ page }) => {
  const calls = await ollamaReplies(page, ['Đây là bản tóm tắt nhưng không phải JSON', JSON.stringify(summaryOf(A))]);
  await openApp(page, { settings: LLM_READY });
  await openNote(page, SHORT_ID);
  await watchTexts(page, '#llm-progress', '__progress');
  await summarize(page);
  expect(await watched(page, '__progress')).toContain('The result wasn’t in the right format. Asking the model to rewrite it…');
  expect(calls).toHaveLength(2);
  const n = await noteOf(page, SHORT_ID);
  expect(n.versions).toHaveLength(1);
  expect(n.enhanced.summary).toBe(summaryOf(A).tong_quan);
});

test('TT-08 JSON sai cả hai lần: hộp lỗi kèm ~300 ký tự đầu, bản cũ giữ nguyên, không thêm phiên bản', async ({ page }) => {
  const bad = 'Không phải JSON. ' + 'x'.repeat(500);
  await ollamaReplies(page, [bad]);
  await openApp(page, { settings: LLM_READY });
  await openNote(page, DONE_ID);
  const before = await noteOf(page, DONE_ID);
  await runSummary(page);
  await expect(modal(page).locator('#modal-title')).toHaveText('Couldn\'t summarize', { timeout: 10_000 });
  await expect(modal(page)).toContainText('in the wrong format');
  await expect(modal(page).locator('pre.w-err')).toHaveText(bad.slice(0, 300));
  const n = await noteOf(page, DONE_ID);
  expect(n.enhanced).toEqual(before.enhanced);
  expect((n.versions || []).length).toBeLessThanOrEqual(1);
});

test('TT-10 phiên bản thứ hai: "Phiên bản 2/2", việc đã tick vẫn tick khi bản mới có việc trùng nội dung', async ({ page }) => {
  const errs = watchConsole(page);
  await fakeServers(page, { delay: 300 });
  await openApp(page, { settings: LLM_READY });
  await openNote(page, SHORT_ID);
  await summarize(page);
  const task = page.locator('.action-row', { hasText: 'Gửi kế hoạch chi tiết' });
  await task.locator('label.check').click();
  await expect(task.locator('input')).toBeChecked();
  await summarize(page);
  await expect(page.locator('.ver-pick')).toContainText('Version 2/2');
  await expect(page.locator('.ver-old')).toHaveCount(0);
  await expect(page.locator('.action-row', { hasText: 'Gửi kế hoạch chi tiết' }).locator('input')).toBeChecked();
  await expectLayoutSane(page, errs);
});

test('TT-11 quá 10 bản: vẫn 10 bản, bản cũ nhất không phải bản đang dùng bị xoá, bản 1 (đang dùng) còn', async ({ page }) => {
  await fakeServers(page, { delay: 200 });
  const e = (i: number) => ({ summary: `Bản ${i}`, points: [], decisions: [], actions: [], questions: [] });
  const versions = Array.from({ length: 10 }, (_, i) => ({ id: `v-${i + 1}`, at: Date.UTC(2026, 9, 1, 8, i), provider: 'ollama', model: A, seconds: 1, sample: false, edited: false, data: i === 0 ? null : e(i + 1) }));
  const note = { id: 'n-ten', title: 'Họp có 10 bản', date: '2026-10-01', start: '09:00', end: '09:30', calendar: false, attendees: ['me'], folder: 'san-pham', tags: [], template: 'general', duration: 30, raw: '', transcript: [['me', 'Mình chốt phương án hai nhé.', 0]], enhanced: e(1), versions, vActive: 'v-1' };
  await openApp(page, { settings: LLM_READY });
  await seedNotes(page, [note]);
  await openNote(page, 'n-ten');
  await summarize(page);
  const n = await noteOf(page, 'n-ten');
  expect(n.versions).toHaveLength(10);
  const ids = n.versions.map((v: any) => v.id);
  expect(ids).toContain('v-1');
  expect(ids).not.toContain('v-2');
});

test('TT-12 + SS-03 Try another model với 1 model rồi dùng lại bản cũ: bản cũ chỉ xem; Dùng bản này thì Việc cần làm theo bản đó', async ({ page }) => {
  const errs = watchConsole(page);
  const srv = await fakeServers(page, { delay: 300 });
  await openApp(page, { settings: LLM_READY });
  await openNote(page, SHORT_ID);
  await summarize(page);

  // SS-03: chọn 1 model, nút "Run with this model", chạy như tóm tắt một model, thêm 1 phiên bản
  await openRedo(page);
  await pick(page, B);
  await expect(modal(page).locator('#redo-go')).toHaveText('Run with this model');
  srv.calls.length = 0;
  await modal(page).locator('#redo-go').click();
  await expect(page.locator('.ver-pick')).toContainText('Version 2/2', { timeout: 10_000 });
  await expect(page.locator('.ver-old')).toHaveCount(0);
  await expect(page.locator('.ver-pick')).toContainText(`Ollama · ${B}`);
  expect(chatCalls(srv).map(c => c.model)).toEqual([B]);

  // TT-12: xem bản trước, chỉ xem
  await versionMenu(page, 'ver-view'); // bản đầu trong menu là bản 1/2
  await expect(page.locator('.enhanced')).toHaveClass(/is-old/);
  await expect(page.locator('.enh-hint')).toContainText('Older version, view only.');
  await expect(page.locator('[data-enh="summary"]')).toHaveAttribute('contenteditable', 'false');
  await expect(page.locator('.action-row input').first()).toBeDisabled();
  await page.locator('[data-action="ver-use"]').click();
  await expect(toastWith(page, 'Set as the main version.')).toBeVisible();
  await expect(page.locator('.ver-pick')).toContainText('Version 1/2');
  await expect(page.locator('.ver-old')).toHaveCount(0);
  await page.locator('#sidebar .nav-item[href="#/tasks"]').click();
  await expect(page.locator('.task-row', { hasText: `Việc riêng của ${A}` })).toHaveCount(1);
  await expect(page.locator('.task-row', { hasText: `Việc riêng của ${B}` })).toHaveCount(0);
  await expectLayoutSane(page, errs);
});

/** Bản tóm tắt có một ý gắn mốc `mm:ss` */
const summaryAt = (mmss: string) => JSON.stringify({ ...summaryOf(A), diem_chinh: [`[${mmss}] Chốt phương án hai`] });

test('TT-14 mốc thời gian, không có file: khung Lời thoại cuộn tới dòng và nháy sáng; đang mở Hỏi đáp thì tự chuyển sang Lời thoại', async ({ page }) => {
  // Lời thoại mẫu của "1:1 with Ben" có các dòng ở 00:06, 00:30, 00:54, 01:18…
  await ollamaReplies(page, [summaryAt('01:18')]);
  await openApp(page, { settings: LLM_READY });
  await openNote(page, SHORT_ID);
  await summarize(page);
  const seek = page.locator('[data-action="seek-line"]').first();
  await expect(seek).toHaveAttribute('data-t', '78');
  // Khung Lời thoại đang mở
  await seek.click();
  await expect(page.locator('#transcript-list .t-line.is-flash')).toHaveCount(1);
  await expect(page.locator('#transcript-list .t-line.is-flash')).toHaveCount(0, { timeout: 5_000 });
  // Đang mở Hỏi đáp
  await page.locator('#side-pane [data-action="toggle-chat"]').click();
  await expect(page.locator('#side-pane .pane-head h2')).toHaveText('Ask about meeting');
  await seek.click();
  await expect(page.locator('#side-pane .pane-head h2')).toHaveText('Transcript');
  const line = page.locator('#transcript-list .t-line.is-flash');
  await expect(line).toHaveCount(1);
  await expect(line).toHaveAttribute('data-t', '78');
  await expect(line).toBeInViewport();
});

// TT-14-B: mốc sớm hơn dòng lời thoại đầu tiên (model ghi [00:02], dòng đầu ở 00:06) thì nhảy tới dòng đầu.
test('TT-14 mốc sớm hơn dòng lời thoại đầu tiên: cuộn tới và nháy dòng đầu tiên', async ({ page }) => {
  await ollamaReplies(page, [summaryAt('00:02')]);
  await openApp(page, { settings: LLM_READY });
  await openNote(page, SHORT_ID);
  await summarize(page);
  await page.locator('[data-action="seek-line"]').first().click();
  const line = page.locator('#transcript-list .t-line.is-flash');
  await expect(line).toHaveCount(1);
  await expect(line).toHaveAttribute('data-t', '6');
  await expect(line).toBeInViewport();
});

/* ---------- Chạy 2 model ---------- */

// Theo CSV (prototype luôn hiện nút): chưa Kết nối lần nào thì không có "Try another model"; kết nối rồi thì có.
test('SS-01 chưa thử kết nối: thanh phiên bản không có nút Try another model', async ({ page }) => {
  await openApp(page);
  await openNote(page, DONE_ID);
  await enhancedTab(page).click();
  await expect(page.locator('.ver-pick')).toContainText('Sample');
  await page.locator('.ver-pick').click();
  await expect(page.locator('[role="menu"] [data-action="ver-view"]')).toHaveCount(1);
  await expect(page.locator('[data-action="ver-redo"]')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expectLayoutSane(page);
});

test('SS-01 đã thử kết nối: thanh phiên bản có nút Try another model', async ({ page }) => {
  await openApp(page, { settings: LLM_READY });
  await openNote(page, DONE_ID);
  await enhancedTab(page).click();
  await page.locator('.ver-pick').click();
  await expect(page.locator('[role="menu"] [data-action="ver-redo"]')).toHaveText('Try another model');
});

test('SS-02 + SS-05 chưa tích gì: nút "Choose a model" bị vô hiệu; tích model thứ 3 thì không được và có thông báo', async ({ page }) => {
  await openApp(page, { settings: LLM_READY });
  await openNote(page, DONE_ID);
  await enhancedTab(page).click();
  await openRedo(page);
  const go = modal(page).locator('#redo-go');
  await expect(go).toHaveText('Choose a model');
  await expect(go).toHaveAttribute('aria-disabled', 'true');
  await pick(page, A); await pick(page, B); await pick(page, C);
  await expect(toastWith(page, 'Up to 2 models at a time. Deselect one first.')).toBeVisible();
  await expect(modal(page).locator(`[data-model="${C}"]`)).toHaveAttribute('aria-pressed', 'false');
  await expect(modal(page).locator('.redo-item.is-selected')).toHaveCount(2);
});

test('SS-07 lời thoại dài: mỗi cột có dãy Phần riêng, chạy độc lập; xong mở So sánh', async ({ page }) => {
  const srv = await fakeServers(page, { delay: 400 });
  await openApp(page, { settings: LLM_READY });
  await seedNotes(page, [longNote()]);
  await openNote(page, LONG_ID);
  await summarize(page);
  srv.calls.length = 0;
  await openRedo(page);
  await pick(page, A); await pick(page, B);
  await modal(page).locator('#redo-go').click();
  for (const k of [0, 1]) await expect(modal(page).locator(`#pair-${k} .chunk-steps li`)).toHaveCount(LONG_PARTS + 1);
  await expect(modal(page).locator('#modal-title')).toHaveText('Compare two summaries', { timeout: 20_000 });
  for (const m of [A, B]) expect(chatCalls(srv).filter(c => c.model === m).map(c => c.kind)).toEqual([...Array(LONG_PARTS).fill('chunk'), 'summary']);
});

test('SS-08 Huỷ khi đang chạy 2 model: cả hai dừng, báo bản đang dùng giữ nguyên, không thêm phiên bản', async ({ page }) => {
  await fakeServers(page, { delay: 4000 });
  await openApp(page, { settings: LLM_READY });
  await openNote(page, DONE_ID);
  await enhancedTab(page).click();
  await openRedo(page);
  await pick(page, A); await pick(page, B);
  await modal(page).locator('#redo-go').click();
  await expect(modal(page).locator('#modal-title')).toHaveText('Running 2 models');
  await modal(page).locator('.modal-foot button', { hasText: 'Cancel' }).click();
  await expect(toastWith(page, 'Canceled. The summary in use is unchanged.')).toBeVisible();
  await page.waitForTimeout(4500);
  const n = await noteOf(page, DONE_ID);
  expect((n.versions || []).length).toBeLessThanOrEqual(1);
  await expect(page.locator('#modal-root')).toBeEmpty();
});

test('SS-10 cả hai lỗi: "Neither model could run", mỗi cột "Couldn’t reach the server.", chân hộp có Mở Model AI và Đóng', async ({ page }) => {
  const errs = watchConsole(page, [NET_ABORT]);
  const srv = await fakeServers(page, { delay: 200 });
  await openApp(page, { settings: LLM_READY });
  await openNote(page, DONE_ID);
  await enhancedTab(page).click();
  await openRedo(page);
  await pick(page, A); await pick(page, B);
  srv.down = true;
  await modal(page).locator('#redo-go').click();
  await expect(modal(page).locator('#process-title')).toHaveText('Neither model could run', { timeout: 10_000 });
  for (const k of [0, 1]) await expect(modal(page).locator(`#pair-${k} .pair-err`)).toHaveText('Couldn\'t reach the server.');
  await expect(modal(page).locator('.modal-foot > *')).toHaveText(['Open Settings › AI models', 'Close']);
  await expectLayoutSane(page, errs);
});

test('SS-11 Chạy lại bên lỗi sau khi cài lại model: chạy một model, thêm 1 phiên bản', async ({ page }) => {
  const srv = await fakeServers(page, { delay: 300, missing: [B] });
  await openApp(page, { settings: LLM_READY });
  await openNote(page, DONE_ID);
  await enhancedTab(page).click();
  await openRedo(page);
  await pick(page, A); await pick(page, B);
  await modal(page).locator('#redo-go').click();
  await expect(modal(page).locator('#process-title')).toHaveText('1 of 2 models finished', { timeout: 10_000 });
  expect((await noteOf(page, DONE_ID)).versions).toHaveLength(2);
  srv.missing = []; srv.calls.length = 0;
  await modal(page).locator('#pair-1 [data-action="ver-redo-run"]').click();
  await expect(toastWith(page, `Ollama · ${B} finished the summary`)).toBeVisible({ timeout: 10_000 });
  expect(chatCalls(srv).map(c => c.model)).toEqual([B]);
  expect((await noteOf(page, DONE_ID)).versions).toHaveLength(3);
});

/* ---------- Hỏi đáp ---------- */

async function openChat(page: Page) {
  await page.locator('#side-pane [data-action="toggle-chat"]').click();
  await expect(page.locator('#chat-input')).toBeFocused();
}
async function ask(page: Page, q: string) {
  const n = await page.locator('#chat-log .bubble-ai .bubble-by').count();
  await page.locator('#chat-input').fill(q);
  await page.locator('[data-form="chat"] button[type="submit"]').click();
  await expect(page.locator('#chat-log .bubble-ai .bubble-by')).toHaveCount(n + 1, { timeout: 10_000 });
}

test('HD-03 hỏi đáp qua nhà cung cấp trên mạng lỗi hết hạn mức (429): bong bóng "Chưa hỏi được model. Hết hạn mức…" kèm link, không có câu trả lời mẫu', async ({ page }) => {
  const errs = watchConsole(page);
  await fakeCloudDesktop(page, { fail: { kind: 'quota', status: 429 } });
  await openApp(page, { settings: CLOUD_READY });
  await openNote(page, DONE_ID);
  await openChat(page);
  await page.locator('#chat-input').fill('Paris Tokyo Berlin');
  await page.locator('[data-form="chat"] button[type="submit"]').click();
  const b = page.locator('#chat-log .bubble-ai').last();
  await expect(b).toContainText("Couldn't ask the model. Quota used up or too many requests. Try again later.", { timeout: 10_000 });
  await expect(b.locator('a[href="#/settings/ai"]')).toHaveText('Open Settings › AI models');
  await expect(b).not.toContainText('Không tìm thấy nội dung này');
  await expect(page.locator('#chat-typing')).toHaveCount(0);
  expect((await aiChatCalls(page)).map(c => [c.provider, c.model, c.json, c.last])).toEqual([['openai', CLOUD_MODEL, false, 'Paris Tokyo Berlin']]);
  expect((await noteOf(page, DONE_ID)).chat.filter((m: any) => m.role === 'ai')).toHaveLength(0);
  await expectLayoutSane(page, errs);
});

test('HD-04 câu hỏi trống: bấm Gửi không gửi gì, không thêm bong bóng', async ({ page }) => {
  const srv = await fakeServers(page);
  await openApp(page, { settings: LLM_READY });
  await openNote(page, SHORT_ID);
  await openChat(page);
  await page.locator('#chat-input').fill('   ');
  await page.locator('[data-form="chat"] button[type="submit"]').click();
  await page.waitForTimeout(500);
  await expect(page.locator('#chat-log .bubble')).toHaveCount(1);
  expect(chatCalls(srv)).toHaveLength(0);
});

test('HD-06 model riêng cho Hỏi đáp: câu trả lời ghi model nhỏ, tóm tắt lại vẫn ghi model tóm tắt', async ({ page }) => {
  const srv = await fakeServers(page, { delay: 200 });
  await openApp(page, { settings: { ai: { ...LLM_READY.ai, llm: { ...LLM_READY.ai.llm, chat: { on: true, model: C } } } } });
  await openNote(page, SHORT_ID);
  await openChat(page);
  await ask(page, 'Cuộc họp chốt gì?');
  await expect(page.locator('#chat-log .bubble-ai .bubble-by').last()).toHaveText(`Ollama · ${C}`);
  await summarize(page);
  await expect(page.locator('.ver-pick')).toContainText(`Ollama · ${A}`);
  expect(chatCalls(srv).map(c => [c.kind, c.model])).toEqual([['chat', C], ['summary', A]]);
});

test('HD-07 không gọi được model (#191): bong bóng nói Ollama chưa chạy, link Mở Cài đặt › Model AI, địa chỉ trong Chi tiết thu gọn', async ({ page }) => {
  const errs = watchConsole(page, [NET_ABORT]);
  await fakeServers(page, { down: true });
  await openApp(page, { settings: LLM_READY });
  await openNote(page, SHORT_ID);
  await openChat(page);
  await page.locator('#chat-input').fill('Cuộc họp chốt gì?');
  await page.locator('[data-form="chat"] button[type="submit"]').click();
  const b = page.locator('#chat-log .bubble-ai').last();
  await expect(b).toContainText("Couldn't ask the model. Ollama isn't running on this computer. Open Settings › AI models", { timeout: 10_000 });
  await expect(b.locator('a[href="#/settings/ai"]')).toHaveText('Open Settings › AI models');
  // Địa chỉ chỉ hiện khi mở Chi tiết
  const det = b.locator('details.err-details');
  await expect(det.locator('code')).toBeHidden();
  await det.locator('summary').click();
  await expect(det.locator('code')).toHaveText('http://localhost:11434');
  await expect(page.locator('#chat-typing')).toHaveCount(0);
  await expectLayoutSane(page, errs);
});

test('HD-08 giữ lịch sử hỏi đáp: sang Trang chủ rồi mở lại, và tải lại trang, vẫn đủ 2 câu hỏi và 2 câu trả lời', async ({ page }) => {
  await fakeServers(page, { delay: 100 });
  await openApp(page, { settings: LLM_READY });
  await openNote(page, SHORT_ID);
  await openChat(page);
  await ask(page, 'Câu hỏi một?');
  await ask(page, 'Câu hỏi hai?');
  const check = async () => {
    await expect(page.locator('#chat-log .bubble-me')).toHaveText(['Câu hỏi một?', 'Câu hỏi hai?']);
    await expect(page.locator('#chat-log .bubble-ai')).toHaveCount(2);
    await expect(page.locator('#chat-log .bubble-ai').last()).toContainText(CHAT_ANSWER);
  };
  await page.locator('#sidebar .nav-item[href="#/home"]').click();
  await openNote(page, SHORT_ID);
  if (!(await page.locator('#chat-log').count())) await openChat(page);
  await check();
  await page.reload();
  await expect(page.locator('#note-title-input')).toBeVisible();
  if (!(await page.locator('#chat-log').count())) await openChat(page);
  await check();
});

test('HD-09 + HD-10 Đóng hỏi đáp bằng nút và Esc; ⌘/Ctrl+J nhảy giữa ô ghi chú và ô hỏi', async ({ page }) => {
  await openApp(page, { settings: LLM_READY });
  await openNote(page, SHORT_ID);
  const head = page.locator('#side-pane .pane-head h2');
  await openChat(page);
  await page.locator('#side-pane [data-action="toggle-chat"][aria-label="Close Q&A"]').click();
  await expect(head).toHaveText('Transcript');
  await openChat(page);
  await page.keyboard.press('Escape');
  await expect(head).toHaveText('Transcript');

  await openChat(page);
  await page.locator('#notes-area').focus();
  await page.keyboard.press('ControlOrMeta+KeyJ');
  await expect(page.locator('#chat-input')).toBeFocused();
  await page.keyboard.press('ControlOrMeta+KeyJ');
  await expect(page.locator('#notes-area')).toBeFocused();
});
