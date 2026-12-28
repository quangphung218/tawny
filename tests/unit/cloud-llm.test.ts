import { freezeTime, mem, modalTitle, mountApp, toasts } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sumJSON } from './helpers/llm';
import { chatReal } from '../../src/ai/chat';
import { CHAT_FAIL_KINDS } from '../../electron/cloud-chat';
import { chatCloud, cloudError } from '../../src/ai/cloud';
import { llmChat, NUM_CTX_MAX } from '../../src/ai/llm';
import { useFor } from '../../src/ai/providers';
import { enhance, enhancePair, enhanceReal, runSummary } from '../../src/ai/summary';
import { effectivePrompt } from '../../src/ai/prompts';
import { verMeta, versionsOf } from '../../src/ai/versions';
import { aiCfg } from '../../src/config/ai';
import { replaceState, state, ui } from '../../src/core/state';
import { fresh } from '../../src/data/store';
import { closeModal } from '../../src/overlays/modal';
import type { AiChatResult } from '../../src/platform/bridge';
import { resetSecretsForTest } from '../../src/platform/secrets';
import { sendChat } from '../../src/screens/editor';

/* Tóm tắt và hỏi đáp qua OpenAI, Anthropic, Google: renderer gọi tiến trình chính qua cầu nối giả (window.tawny.ai.chat),
   không gọi mạng, không dùng key thật. Lỗi phải thành câu dễ hiểu (theo ngôn ngữ giao diện) ở đúng chỗ, không bao giờ rơi về kết quả mẫu. */

type Reply = AiChatResult | ((req: any) => AiChatResult);
/** window.tawny giả: ai.chat trả `reply`, chữ thành công gửi dần từng mẩu qua onText. */
function mockDesktop(reply: Reply, { keychain = true, chat = true } = {}) {
  const chatFn = vi.fn(async (_id: number, req: any, onText: (p: string) => void, _key?: string) => {
    const r = typeof reply === 'function' ? reply(req) : reply;
    // Như IPC thật: mẩu đầu về sau khi renderer đã vẽ hộp tiến trình
    await Promise.resolve();
    if (r.ok) { for (const piece of r.text.match(/.{1,8}/gs) || []) onText(piece); }
    return r;
  });
  const abortChat = vi.fn();
  const secrets = { available: () => keychain, has: () => ({ has: keychain, hint: keychain ? '••••1234' : '' }), set: () => keychain, delete: () => {} };
  (window as any).tawny = { platform: 'darwin', askMicrophone: async () => true, secrets, ai: { connect: vi.fn(), ...(chat ? { chat: chatFn, abortChat } : {}) } };
  resetSecretsForTest();
  return { chat: chatFn, abortChat };
}
const lastReq = (m: ReturnType<typeof mockDesktop>, i = 0) => m.chat.mock.calls[i][1];
/** Đang dùng nhà cung cấp đám mây `pid` với model đã chọn sau khi Kết nối. */
function using(pid: string, model: string) {
  Object.assign(aiCfg().llm, { provider: pid, model, key: '', endpoint: '' });
  aiCfg().profiles[pid] = { model, endpoint: '' };
  aiCfg().pstatus[pid] = { ok: true, models: [model, 'other'], at: 1 };
  return useFor(pid, model);
}
const note = () => { const n: any = state.notes.find(x => x.id === 'n-retro'); n.enhanced = null; delete n.versions; delete n.vActive; n.chat = []; return n; };
const modalText = () => document.querySelector('#modal-root')!.textContent || '';
const ok = (text: string): AiChatResult => ({ ok: true, text });

beforeEach(() => { freezeTime(); mem.clear(); mountApp(); replaceState(fresh()); state.settings.onboarded = true; ui.noteTab = 'mine'; ui.viewVer = {}; history.replaceState(null, '', '#/note/n-retro'); });
afterEach(() => { delete (window as any).tawny; resetSecretsForTest(); vi.clearAllTimers(); vi.useRealTimers(); });

describe('runSummary qua nhà cung cấp đám mây', () => {
  it.each([['openai', 'gpt-4.1'], ['anthropic', 'claude-sonnet-5-5'], ['gemini', 'gemini-2.5-flash']])('%s: gọi ai.chat với đúng provider, model, prompt tóm tắt, json, temperature; không gửi key; kết quả đi qua cùng bộ phân tích', async (pid, model) => {
    const m = mockDesktop(ok(sumJSON(pid)));
    const n = note();
    const progress: string[] = [];
    const r = await runSummary(n, using(pid, model), { onProgress: t => progress.push(t) });
    expect(m.chat).toHaveBeenCalledTimes(1);
    const req = lastReq(m);
    expect(req).toEqual({ provider: pid, model, messages: expect.any(Array), json: true, temperature: 0.3 });
    expect(req.messages[0].role).toBe('system');
    // Lời thoại mẫu tiếng Anh: prompt mặc định bản English
    expect(req.messages[0].content).toContain(effectivePrompt(aiCfg().llm.prompt, 'en'));
    expect(req.messages[1]).toMatchObject({ role: 'user' });
    expect(req.messages[1].content).toContain('Transcript:');
    // Key ở Keychain: tham số key để trống
    expect(m.chat.mock.calls[0][3]).toBeUndefined();
    // Prompt English có chữ "key points": chỉ cấm trường key và giá trị key
    expect(JSON.stringify(req)).not.toMatch(/sk-|"key"|api.?key/i);
    // #281: dòng tiến độ không đếm ký tự đã nhận
    expect(progress.filter(p => /characters?|ký tự/.test(p))).toEqual([]);
    expect(r.meta).toMatchObject({ provider: pid, model, sample: false });
    expect(r.e).toMatchObject({ summary: `Tổng quan ${pid}.`, generated: true, by: { provider: pid, model } });
    expect(r.e.actions).toEqual([expect.objectContaining({ text: 'Gửi kế hoạch chi tiết' })]);
  });

  it('enhance() với nhà cung cấp đám mây đi thẳng vào tóm tắt thật: không có hộp 3 bước, phiên bản ghi nhà cung cấp · model, không phải Bản mẫu', async () => {
    mockDesktop(ok(sumJSON('A')));
    using('anthropic', 'claude-sonnet-5-5');
    const n = note();
    enhance(n.id);
    expect(modalTitle()).toBe('Summarizing the meeting');
    expect(document.querySelector('.process-step')).toBeNull();
    expect(document.querySelector('#process-title')!.textContent).toBe('Anthropic · claude-sonnet-5-5 is writing…');
    // #281: không có câu "Đang gửi nội dung tới …"; dòng tiến độ trống và ẩn tới câu đầu tiên
    expect(document.querySelector('#llm-progress')!.textContent).toBe('');
    expect(document.querySelector<HTMLElement>('#llm-progress')!.hidden).toBe(true);
    await vi.waitFor(() => expect(modalTitle()).toBeNull());
    expect(n.enhanced.summary).toBe('Tổng quan A.');
    expect(n.enhanced.by).toMatchObject({ provider: 'anthropic', model: 'claude-sonnet-5-5' });
    expect(versionsOf(n)).toHaveLength(1);
    expect(versionsOf(n)[0].sample).toBeFalsy();
    // Tên model nằm trong ⋯ › Phiên bản tóm tắt (#351)
    expect(verMeta(versionsOf(n)[0]).who).toBe('Anthropic · claude-sonnet-5-5');
    // Lời thoại của ghi chú mẫu có sẵn mang nhãn Sample ở dòng nguồn (.t-source), không phải bản tóm tắt: bỏ dòng đó khi kiểm
    const view = document.querySelector('#view')!.cloneNode(true) as HTMLElement; view.querySelectorAll('.t-source').forEach(x => x.remove());
    expect(view.textContent).not.toContain('Sample');
    expect(toasts().some(t => t.includes('Anthropic · claude-sonnet-5-5 finished the summary'))).toBe(true);
  });

  it('máy không mã hoá được (key trong hồ sơ): gửi key kèm request để tiến trình chính dùng', async () => {
    const m = mockDesktop(ok(sumJSON('A')), { keychain: false });
    const use = using('openai', 'gpt-4.1');
    aiCfg().profiles.openai.key = 'sk-web-key-9999';
    await runSummary(note(), use);
    expect(m.chat.mock.calls[0][3]).toBe('sk-web-key-9999');
    expect(JSON.stringify(lastReq(m))).not.toContain('sk-web-key');
  });

  it('Ghi chú tay rất dài: không gọi ai.chat, báo vượt ngữ cảnh', async () => {
    const m = mockDesktop(ok(sumJSON('A')));
    const n = note(); n.raw = 'Ghi chú '.repeat(5000);
    const err: any = await runSummary(n, using('gemini', 'gemini-2.5-pro')).catch(e => e);
    expect(err).toMatchObject({ kind: 'ctx', max: NUM_CTX_MAX });
    expect(m.chat).not.toHaveBeenCalled();
  });
});

describe('lỗi khi tóm tắt qua đám mây: câu tiếng Việt rõ ràng, không rơi về kết quả mẫu', () => {
  const cases: [string, AiChatResult, string][] = [
    ['401 key sai', { ok: false, kind: 'auth', status: 401 }, 'The key is invalid or has been revoked.'],
    ['429 hết hạn mức', { ok: false, kind: 'quota', status: 429 }, 'Quota used up or too many requests. Try again later.'],
    ['mất mạng', { ok: false, kind: 'net' }, 'Can\'t reach OpenAI. Check your connection and try again.'],
    ['503 còn quá tải sau khi tiến trình chính đã thử lại', { ok: false, kind: 'busy', status: 503 }, 'OpenAI is overloaded (code 503). Tawny retried automatically without success. Wait a few minutes and try again, or switch to another model (for example, mini).'],
    ['501 lỗi khác của máy chủ', { ok: false, kind: 'server', status: 501 }, 'OpenAI is having server problems (code 501).'],
    ['404 model', { ok: false, kind: 'model', status: 404 }, 'OpenAI doesn\'t have model gpt-4.1. Click Reconnect, then pick another model in AI models.'],
    ['quá dài theo máy chủ', { ok: false, kind: 'ctx', status: 400 }, 'The content sent to OpenAI is longer than the model allows. Shorten the meeting\'s notes and try again.'],
    ['chưa có key', { ok: false, kind: 'nokey' }, 'OpenAI needs an API key.'],
  ];
  it.each(cases)('%s: hộp "Chưa tóm tắt được" ghi lỗi, bản tóm tắt cũ giữ nguyên, có nút Thử lại', async (_name, reply, msg) => {
    mockDesktop(reply);
    using('openai', 'gpt-4.1');
    const n = note(); n.enhanced = { summary: 'Bản cũ', points: [], decisions: [], actions: [], questions: [] };
    await enhanceReal(n, null);
    expect(modalTitle()).toBe('Couldn\'t summarize');
    expect(modalText()).toContain(msg);
    expect(modalText()).not.toContain('Couldn\'t reach');
    expect(n.enhanced.summary).toBe('Bản cũ');
    expect(versionsOf(n)).toHaveLength(1);
    const redo = document.querySelector('[data-action="ver-redo-run"]') as HTMLElement;
    expect(redo.textContent).toBe('Try again');
    expect(redo.dataset).toMatchObject({ provider: 'openai', model: 'gpt-4.1' });
  });

  it('máy chủ quá tải, tiến trình chính đang thử lại: dòng trạng thái của hộp tiến trình ghi "Đang thử lại…", xong thì vẫn lưu phiên bản', async () => {
    const m = mockDesktop(ok(sumJSON('gemini')));
    m.chat.mockImplementation(async (_id: number, _req: any, onText: (p: string) => void, _key?: string, onRetry?: (a: number, max: number) => void) => {
      onRetry?.(1, 3); onRetry?.(2, 3);
      await Promise.resolve();
      onText(sumJSON('gemini'));
      return ok(sumJSON('gemini'));
    });
    const n = note();
    const progress: string[] = [];
    const r = await runSummary(n, using('gemini', 'gemini-2.5-flash'), { onProgress: t => progress.push(t) });
    expect(progress).toContain('Google is busy. Retrying (1/3)…');
    expect(progress).toContain('Google is busy. Retrying (2/3)…');
    expect(progress.at(-1)).toBe('Google is busy. Retrying (2/3)…');
    expect(r.e.summary).toBeTruthy();
  });

  it('key sai: ghi pstatus lỗi để màn Model AI biết; vượt ngữ cảnh thì không', async () => {
    mockDesktop({ ok: false, kind: 'auth', status: 401 });
    using('openai', 'gpt-4.1');
    await enhanceReal(note(), null);
    expect(aiCfg().pstatus.openai).toMatchObject({ ok: false, error: 'Summary failed: The key is invalid or has been revoked.' });

    mockDesktop({ ok: false, kind: 'ctx', status: 400 });
    using('openai', 'gpt-4.1');
    await enhanceReal(note(), null);
    expect(aiCfg().pstatus.openai.ok).toBe(true);
  });

  it('bản web (không có cầu nối desktop): báo cần bản desktop, không gọi fetch, không chạy kết quả mẫu', async () => {
    const f = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => { throw new TypeError('không được gọi'); });
    using('gemini', 'gemini-2.5-flash');
    const n = note();
    enhance(n.id);
    await vi.waitFor(() => expect(modalTitle()).toBe('Couldn\'t summarize'));
    expect(modalText()).toContain('Connecting to Google needs the Tawny desktop app.');
    expect(n.enhanced).toBeNull();
    expect(f).not.toHaveBeenCalled();
    f.mockRestore();
  });

  it('tiến trình chính cũ chưa có ai.chat, hoặc IPC ném lỗi: bảo thoát hẳn app rồi mở lại', async () => {
    mockDesktop(ok('x'), { chat: false });
    const use = using('anthropic', 'claude-a');
    let err: any = await runSummary(note(), use).catch(e => e);
    expect(err).toMatchObject({ kind: 'ipc', cloud: true, message: 'Couldn\'t connect to Anthropic. Quit Tawny (⌘Q) and open it again.' });

    const m = mockDesktop(ok('x'));
    m.chat.mockRejectedValue(new Error('Error invoking remote method'));
    err = await runSummary(note(), use).catch(e => e);
    expect(err).toMatchObject({ kind: 'ipc', cloud: true });
  });

  it('Huỷ giữa chừng: báo tiến trình chính huỷ, toast đã huỷ, không có phiên bản', async () => {
    let release!: () => void; const gate = new Promise<AiChatResult>(r => { release = () => r({ ok: false, kind: 'net' }); });
    const m = mockDesktop(ok('x'));
    m.chat.mockImplementation(() => gate);
    using('openai', 'gpt-4.1');
    const n = note();
    const p = enhanceReal(n, null);
    await vi.waitFor(() => expect(m.chat).toHaveBeenCalledTimes(1));
    // Như bấm Huỷ ở chân hộp: đóng hộp thì onClose huỷ request
    closeModal();
    release(); await p;
    expect(m.abortChat).toHaveBeenCalledWith(m.chat.mock.calls[0][0]);
    expect(toasts().some(t => t.includes('Summary canceled.'))).toBe(true);
    expect(n.enhanced).toBeNull();
  });

  it('Chạy 2 model, bên đám mây lỗi: cột ghi câu tiếng Việt của lỗi', async () => {
    mockDesktop({ ok: false, kind: 'quota', status: 429 });
    using('openai', 'gpt-4.1');
    const n = note();
    const f = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => { throw new TypeError('Failed to fetch'); });
    await enhancePair(n, [useFor('openai', 'gpt-4.1'), useFor('ollama', 'qwen2.5:7b')]);
    f.mockRestore();
    expect(document.querySelector('#process-title')!.textContent).toBe('Neither model could run');
    expect(document.querySelector('#pair-0 .pair-err')!.textContent).toContain('Quota used up or too many requests. Try again later.');
    expect(document.querySelector('#pair-1 .pair-err')!.textContent).toContain('Couldn\'t reach the server.');
  });
});

describe('hỏi đáp qua đám mây', () => {
  it('Google: câu trả lời hiện dần, cuối ghi Google · model; request không có response_format, có lịch sử hỏi đáp', async () => {
    const m = mockDesktop(ok('Nhóm chốt phương án hai.'));
    using('gemini', 'gemini-2.5-flash');
    const n = note(); n.chat = [{ role: 'me', text: 'Câu trước?' }, { role: 'ai', html: 'Đáp trước.', text: 'Đáp trước.' }, { role: 'me', text: 'Cuộc họp chốt gì?' }];
    const bubble = document.createElement('div'); bubble.id = 'chat-typing'; document.body.appendChild(bubble);
    const seen: string[] = [];
    m.chat.mockImplementation(async (_id, _req, onText) => { for (const piece of ['Nhóm chốt ', 'phương án hai.']) { onText(piece); seen.push(bubble.textContent || ''); } return ok('Nhóm chốt phương án hai.'); });
    await chatReal(n, 'Cuộc họp chốt gì?', bubble);
    // Hiện dần: mẩu đầu trước, cả câu sau
    expect(seen).toEqual(['Nhóm chốt ', 'Nhóm chốt phương án hai.']);
    const req = lastReq(m);
    expect(req).toMatchObject({ provider: 'gemini', model: 'gemini-2.5-flash', json: false });
    expect(req.messages.map((x: any) => x.role)).toEqual(['system', 'user', 'assistant', 'user']);
    expect(req.messages.at(-1)).toEqual({ role: 'user', content: 'Cuộc họp chốt gì?' });
    expect(bubble.textContent).toContain('Nhóm chốt phương án hai.');
    expect(bubble.querySelector('.bubble-by')!.textContent).toBe('Google · gemini-2.5-flash');
    expect(bubble.textContent).not.toContain('kết quả mẫu');
    expect(n.chat.at(-1)).toMatchObject({ role: 'ai', text: 'Nhóm chốt phương án hai.' });
  });

  it('sendChat với nhà cung cấp đám mây: hỏi thật, không có câu trả lời mẫu', async () => {
    const m = mockDesktop(ok('Có 1 việc.'));
    using('openai', 'gpt-4.1');
    const n = note();
    document.body.insertAdjacentHTML('beforeend', '<div id="chat-log"></div>');
    sendChat(n.id, 'Any action items?');
    vi.advanceTimersByTime(3000);
    await vi.waitFor(() => expect(n.chat).toHaveLength(2));
    expect(m.chat).toHaveBeenCalledTimes(1);
    expect(n.chat[1].text).toBe('Có 1 việc.');
    expect(n.chat[1].html).not.toContain('kết quả mẫu');
    expect(document.querySelector('#chat-log .bubble-by')!.textContent).toBe('OpenAI · gpt-4.1');
  });

  it.each([
    ['429', { ok: false, kind: 'quota', status: 429 } as AiChatResult, 'Quota used up or too many requests. Try again later.'],
    ['401', { ok: false, kind: 'auth', status: 401 } as AiChatResult, 'The key is invalid or has been revoked.'],
    ['mất mạng', { ok: false, kind: 'net' } as AiChatResult, 'Can\'t reach Anthropic. Check your connection and try again.'],
    // #84: máy chủ im lặng quá ngưỡng không phải lỗi mạng
    ['máy chủ im lặng', { ok: false, kind: 'timeout', status: 200, received: 42 } as AiChatResult, 'Anthropic stopped responding after sending 42 characters, so the incomplete answer wasn\'t saved. Try again, or pick another model in AI models.'],
    ['stream thiếu dấu kết thúc', { ok: false, kind: 'incomplete', status: 200, received: 9 } as AiChatResult, 'Anthropic stopped partway, so the incomplete answer wasn\'t saved. Try again.'],
    ['chạm trần độ dài', { ok: false, kind: 'length', status: 200, received: 9 } as AiChatResult, 'The answer hit the model\'s length limit and was cut off, so it wasn\'t saved. Choose another model in AI models and try again.'],
  ])('lỗi %s: bong bóng "Chưa hỏi được model." kèm câu lỗi và link Mở Cài đặt › Model AI, không lưu câu trả lời', async (_n, reply, msg) => {
    mockDesktop(reply);
    using('anthropic', 'claude-a');
    const n = note(); n.chat = [{ role: 'me', text: 'Hỏi?' }];
    const bubble = document.createElement('div');
    await chatReal(n, 'Hỏi?', bubble);
    expect(bubble.textContent).toContain('Couldn\'t ask the model. ' + msg);
    expect(bubble.querySelector('a[href="#/settings/ai"]')!.textContent).toBe('Open Settings › AI models');
    // Lỗi đã phân loại (hạn mức, key, mạng…) không có phần Chi tiết: chỉ lỗi không gọi được server mới có
    expect(bubble.querySelector('details')).toBeNull();
    expect(n.chat).toHaveLength(1);
  });

  it('bản web: hỏi đáp báo cần bản desktop', async () => {
    using('openai', 'gpt-4.1');
    const n = note(); n.chat = [{ role: 'me', text: 'Hỏi?' }];
    const bubble = document.createElement('div');
    await chatReal(n, 'Hỏi?', bubble);
    expect(bubble.textContent).toContain('Connecting to OpenAI needs the Tawny desktop app.');
  });
});

describe('chatCloud và cloudError', () => {
  it('llmChat với nhà cung cấp đám mây không gọi fetch của renderer', async () => {
    const f = vi.spyOn(globalThis, 'fetch');
    mockDesktop(ok('x'));
    expect(await llmChat({ messages: [{ role: 'user', content: 'hi' }], use: useFor('openai', 'm') })).toBe('x');
    expect(f).not.toHaveBeenCalled();
    f.mockRestore();
  });
  it('chatCloud huỷ bằng signal trước khi gọi: AbortError, không gọi ai.chat', async () => {
    const m = mockDesktop(ok('x'));
    const ctrl = new AbortController(); ctrl.abort();
    await expect(chatCloud({ provider: 'openai', model: 'm', messages: [] }, { signal: ctrl.signal })).rejects.toMatchObject({ name: 'AbortError' });
    expect(m.chat).not.toHaveBeenCalled();
  });
  it('cloudError: mọi kind tiến trình chính có thể trả (CHAT_FAIL_KINDS) có câu riêng, không rơi vào câu mặc định; chỉ net nói tới mạng', () => {
    const fallback = cloudError('openai', 'kind-lạ');
    for (const k of CHAT_FAIL_KINDS) {
      const msg = cloudError('openai', k, 503, 'm', 10);
      // unsupported: nhà cung cấp chưa có trong bản này, đúng nghĩa câu mặc định
      if (k !== 'unsupported') expect(msg, k).not.toBe(fallback);
      if (k !== 'net') expect(msg, k).not.toMatch(/mạng|network|connection/i);
    }
  });
  it('cloudError: mọi loại lỗi có câu tiếng Việt, loại lạ có câu mặc định', () => {
    for (const k of ['auth', 'quota', 'net', 'server', 'busy', 'nokey', 'ipc', 'web', 'ctx', 'model', 'unsupported', 'timeout', 'incomplete', 'length']) expect(cloudError('gemini', k, 500, 'g')).toMatch(/\S/);
    // #84: hết giờ vì máy chủ im lặng không bảo người dùng kiểm tra mạng
    for (const k of ['timeout', 'incomplete', 'length']) expect(cloudError('openai', k, 200, 'g', 120)).not.toMatch(/mạng|network|connection/i);
    expect(cloudError('openai', 'timeout')).toBe('OpenAI stopped responding, so the incomplete answer wasn\'t saved. Try again, or pick another model in AI models.');
    expect(cloudError('gemini', 'model', undefined, '')).toBe('Google doesn\'t have the selected model. Click Reconnect, then pick another model in AI models.');
    expect(cloudError('gemini', 'busy', 503)).toBe('Google is overloaded (code 503). Tawny retried automatically without success. Wait a few minutes and try again, or switch to another model (for example, Flash).');
    expect(cloudError('anthropic', 'busy', 529)).toContain('(for example, Haiku)');
    expect(cloudError('gemini', 'unsupported')).toBe('This version can\'t connect to Google yet.');
  });
});
