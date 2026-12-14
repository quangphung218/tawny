import { freezeTime, mem, modalTitle, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sumJSON } from './helpers/llm';
import { chatErrorHtml } from '../../src/ai/chat';
import { cliError, loadCli, setCliListed } from '../../src/ai/cli';
import { llmChat } from '../../src/ai/llm';
import { llmErrorHtml, llmLabel, provList, provOf, testProvider, useFor } from '../../src/ai/providers';
import { enhancePair, enhanceReal, runSummary } from '../../src/ai/summary';
import { aiCfg, LLM_PROVIDERS } from '../../src/config/ai';
import { isCloud } from '../../src/config/defaults';
import { privCfg } from '../../src/config/privacy';
import { replaceState, state, ui } from '../../src/core/state';
import { fresh } from '../../src/data/store';
import type { CliLlmInfo, CliLlmResult } from '../../src/platform/bridge';
import { resetSecretsForTest } from '../../src/platform/secrets';
import { render } from '../../src/router';
import { redoModal } from '../../src/screens/editor';
import { enforceLocal } from '../../src/screens/settings';

/* CLI agent làm model tóm tắt (#213), phía renderer. Cầu nối desktop là mock (window.tawny.cliLlm): không chạy CLI thật. */

const FOUND: CliLlmInfo = { id: 'claude-cli', found: { path: '/x/claude', version: '2.1.341 (Claude Code)' }, models: ['default', 'sonnet', 'opus', 'haiku'], login: 'claude auth login' };
const CODEX: CliLlmInfo = { id: 'codex-cli', found: { path: '/x/codex', version: 'codex-cli 0.174.0' }, models: ['default'], login: 'codex login' };
type Reply = CliLlmResult | ((req: any) => CliLlmResult | Promise<CliLlmResult>);
function mockDesktop(reply: Reply = { ok: true, text: 'OK' }, list: CliLlmInfo[] = [FOUND]) {
  const run = vi.fn(async (_id: number, req: any, onText: (t: string) => void) => {
    const r = typeof reply === 'function' ? await reply(req) : reply;
    await Promise.resolve();
    if (r.ok) for (const piece of r.text.match(/.{1,8}/gs) || []) onText(piece);
    return r;
  });
  const stop = vi.fn(async () => true);
  const listFn = vi.fn(async () => list);
  const secrets = { available: () => true, has: () => ({ has: false, hint: '' }), set: () => true, delete: () => {} };
  (window as any).tawny = { platform: 'darwin', askMicrophone: async () => true, secrets, ai: { connect: vi.fn(), chat: vi.fn() }, cliLlm: { list: listFn, run, stop } };
  resetSecretsForTest();
  return { run, stop, list: listFn };
}
function usingCli(model = 'default') {
  Object.assign(aiCfg().llm, { provider: 'claude-cli', model, key: '', endpoint: '' });
  aiCfg().profiles['claude-cli'] = { model, endpoint: '' };
  aiCfg().pstatus['claude-cli'] = { ok: true, models: FOUND.models, at: 1 };
  return useFor('claude-cli', model);
}
const note = () => { const n: any = state.notes.find(x => x.id === 'n-retro'); n.enhanced = null; delete n.versions; delete n.vActive; n.chat = []; return n; };
const llmIds = () => provList('llm').map(p => p.id);

beforeEach(() => { freezeTime(); mem.clear(); mountApp(); replaceState(fresh()); state.settings.onboarded = true; privCfg().localOnly = false; ui.noteTab = 'mine'; setCliListed(null); history.replaceState(null, '', '#/note/n-retro'); });
afterEach(() => { delete (window as any).tawny; resetSecretsForTest(); setCliListed(null); vi.clearAllTimers(); vi.useRealTimers(); });

describe('danh sách nhà cung cấp', () => {
  it('Claude Code và Codex là nhà cung cấp gửi ra ngoài (Chỉ trên máy chặn như API), không cần key', () => {
    expect(isCloud('llm', 'claude-cli')).toBe(true);
    expect(isCloud('llm', 'codex-cli')).toBe(true);
    expect(LLM_PROVIDERS.find(p => p.id === 'codex-cli')).toMatchObject({ name: 'Codex', key: false, flow: 'cloud', login: 'codex login', vendor: 'OpenAI' });
    expect(LLM_PROVIDERS.some(p => p.id === 'gemini-cli')).toBe(false);
  });
  it('Codex: bản web không có thẻ; desktop chỉ hiện khi dò thấy codex trên PATH', async () => {
    expect(llmIds()).not.toContain('codex-cli');
    mockDesktop(undefined, [FOUND, { ...CODEX, found: null }]);
    await loadCli();
    expect(llmIds()).toContain('claude-cli'); expect(llmIds()).not.toContain('codex-cli');
    setCliListed([FOUND, CODEX]);
    expect(llmIds()).toContain('codex-cli');
    location.hash = '#/settings/ai'; render();
    const card = document.querySelector('[data-action="ai-provider"][data-value="codex-cli"]')!;
    expect(card.textContent).toContain('Codex'); expect(card.textContent).toContain('Signed-in CLI, no API key');
    privCfg().localOnly = true; render();
    expect(document.querySelector('[data-action="ai-provider"][data-value="codex-cli"]')!.classList.contains('is-locked')).toBe(true);
  });
  it('bản web: không có thẻ CLI, kể cả khi cấu hình (từ file sao lưu) đang dùng claude-cli; không lỗi', () => {
    expect(llmIds()).not.toContain('claude-cli');
    Object.assign(aiCfg().llm, { provider: 'claude-cli', model: 'default' });
    expect(llmIds()).not.toContain('claude-cli');
    expect(() => { provOf('llm'); llmLabel(); }).not.toThrow();
    location.hash = '#/settings/ai'; render();
    expect(document.querySelector('[data-action="ai-provider"][data-value="claude-cli"]')).toBeNull();
  });
  it('desktop: chưa dò thì ẩn; dò thấy thì hiện; dò không thấy thì ẩn; đang dùng mà CLI đã gỡ thì vẫn hiện', async () => {
    mockDesktop(undefined, [FOUND]);
    expect(llmIds()).not.toContain('claude-cli');
    await loadCli();
    expect(llmIds()).toContain('claude-cli');
    setCliListed([{ ...FOUND, found: null }]);
    expect(llmIds()).not.toContain('claude-cli');
    Object.assign(aiCfg().llm, { provider: 'claude-cli', model: 'default' });
    expect(llmIds()).toContain('claude-cli');
  });
  it('desktop Windows (list rỗng): ẩn, không dò lại mãi', async () => {
    const m = mockDesktop(undefined, []);
    location.hash = '#/settings/ai'; render();
    await vi.waitFor(() => expect(m.list).toHaveBeenCalledTimes(1));
    render(); render();
    expect(m.list).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[data-action="ai-provider"][data-value="claude-cli"]')).toBeNull();
  });
  it('mở Model AI: dò một lần rồi vẽ thẻ Claude Code; không có ô API key hay địa chỉ', async () => {
    const m = mockDesktop();
    location.hash = '#/settings/ai'; render();
    await vi.waitFor(() => expect(document.querySelector('[data-action="ai-provider"][data-value="claude-cli"]')).not.toBeNull());
    expect(m.list).toHaveBeenCalledTimes(1);
    Object.assign(aiCfg().llm, { provider: 'claude-cli', model: 'default' }); render();
    const f = document.querySelector('[data-form="ai"][data-slot="llm"]') as HTMLFormElement;
    expect(f.querySelector('[name="key"]')).toBeNull(); expect(f.querySelector('[name="endpoint"]')).toBeNull();
  });
  it('downgrade/dữ liệu bản mới hơn: nhà cung cấp lạ không làm vỡ nhãn, useFor, llmChat', async () => {
    Object.assign(aiCfg().llm, { provider: 'gemini-cli', model: 'x' });
    expect(() => { provOf('llm'); llmLabel(); useFor('gemini-cli', 'x'); }).not.toThrow();
    await expect(llmChat({ messages: [{ role: 'user', content: 'hi' }] })).rejects.toMatchObject({ kind: expect.any(String) });
  });
});

describe('Chỉ trên máy', () => {
  it('llmChat chặn trước khi gọi CLI', async () => {
    const m = mockDesktop(); usingCli(); privCfg().localOnly = true;
    await expect(llmChat({ messages: [{ role: 'user', content: 'hi' }] })).rejects.toMatchObject({ kind: 'local-only', provider: 'claude-cli' });
    expect(m.run).not.toHaveBeenCalled();
  });
  it('bật Chỉ trên máy khi đang dùng Claude Code: chuyển về Ollama', () => {
    mockDesktop(); usingCli(); privCfg().localOnly = true;
    enforceLocal();
    expect(aiCfg().llm.provider).toBe('ollama');
  });
  it('Model AI: thẻ Claude Code bị khoá khi Chỉ trên máy bật', async () => {
    mockDesktop(); await loadCli(); privCfg().localOnly = true;
    location.hash = '#/settings/ai'; render();
    expect(document.querySelector('[data-action="ai-provider"][data-value="claude-cli"]')!.classList.contains('is-locked')).toBe(true);
  });
  it('hộp Thử model khác: có model CLI đã kết nối; Chỉ trên máy thì không', () => {
    mockDesktop(); usingCli('sonnet');
    redoModal(state.notes[0]);
    const items = [...document.querySelectorAll('#redo-list .redo-item')].filter(b => (b as HTMLElement).dataset.provider === 'claude-cli');
    expect(items.map(b => (b as HTMLElement).dataset.model)).toEqual(FOUND.models);
    expect(items[0].querySelector('strong')!.textContent).toBe('CLI default');
    privCfg().localOnly = true;
    redoModal(state.notes[0]);
    expect(document.querySelector('#redo-list [data-provider="claude-cli"]')).toBeNull();
  });
  it('hộp Thử model khác sau một lần tóm tắt lỗi (pstatus không còn danh sách model): vẫn có model CLI để thử lại', async () => {
    mockDesktop(); usingCli('sonnet');
    aiCfg().pstatus['claude-cli'] = { ok: false, error: 'not signed in', at: 2 };
    const listed = () => [...document.querySelectorAll('#redo-list [data-provider="claude-cli"]')].map(b => (b as HTMLElement).dataset.model);
    redoModal(state.notes[0]);
    expect(listed()).toEqual(['sonnet']);
    await loadCli();
    redoModal(state.notes[0]);
    expect(listed()).toEqual(FOUND.models);
  });
});

describe('gọi CLI', () => {
  it('tóm tắt: gửi tin nhắn tới cliLlm.run, "Mặc định của CLI" thành model rỗng; phiên bản ghi by.provider claude-cli', async () => {
    const m = mockDesktop({ ok: true, text: sumJSON('CLI') });
    const progress: string[] = [];
    const r = await runSummary(note(), usingCli('default'), { onProgress: t => progress.push(t) });
    const req = m.run.mock.calls[0][1];
    expect(req).toEqual({ provider: 'claude-cli', model: '', messages: expect.any(Array) });
    expect(req.messages[0].role).toBe('system'); expect(req.messages[1].content).toContain('Transcript:');
    expect(progress.some(p => /^Received \d+ characters?…$/.test(p))).toBe(true);
    expect(r.e).toMatchObject({ summary: 'Tổng quan CLI.', by: { provider: 'claude-cli', model: 'default' } });
  });
  it('model đã chọn đi nguyên tên; JSON hỏng thì lượt viết lại có tin assistant', async () => {
    let i = 0;
    const m = mockDesktop(() => ({ ok: true, text: i++ ? sumJSON('B') : 'not json' }));
    const r = await runSummary(note(), usingCli('opus'));
    expect(m.run.mock.calls.map(c => c[1].model)).toEqual(['opus', 'opus']);
    expect(m.run.mock.calls[1][1].messages.map((x: any) => x.role)).toEqual(['system', 'user', 'assistant', 'user']);
    expect(r.e.summary).toBe('Tổng quan B.');
  });
  it('so sánh 2 model cùng CLI: mỗi lần gọi một id riêng (không busy)', async () => {
    const m = mockDesktop({ ok: true, text: sumJSON('P') });
    usingCli('sonnet');
    await enhancePair(note(), [useFor('claude-cli', 'sonnet'), useFor('claude-cli', 'haiku')]);
    const ids = m.run.mock.calls.map(c => c[0]);
    expect(new Set(ids).size).toBe(ids.length);
    expect(m.run.mock.calls.map(c => c[1].model).sort()).toEqual(['haiku', 'sonnet']);
  });
  it('Huỷ: gọi cliLlm.stop đúng id, ném AbortError', async () => {
    let release: (r: CliLlmResult) => void = () => {};
    const m = mockDesktop(() => new Promise<CliLlmResult>(res => { release = res; }));
    usingCli();
    const ctrl = new AbortController();
    const p = llmChat({ messages: [{ role: 'user', content: 'hi' }], signal: ctrl.signal });
    await vi.waitFor(() => expect(m.run).toHaveBeenCalled());
    ctrl.abort();
    expect(m.stop).toHaveBeenCalledWith(m.run.mock.calls[0][0]);
    release({ ok: false, kind: 'stopped' });
    await expect(p).rejects.toMatchObject({ name: 'AbortError' });
  });
  it.each([
    ['auth', /not signed in.*claude auth login/],
    ['timeout', /didn't respond for too long/],
    ['empty', /returned no text/],
    ['missing', /isn't installed/],
    ['version', /Update the CLI/],
    ['busy', /already running/],
    ['error', /reported an error/],
  ] as const)('lỗi %s: câu dễ hiểu', async (kind, re) => {
    mockDesktop({ ok: false, kind, detail: 'raw cli stderr' }); usingCli();
    const e: any = await llmChat({ messages: [{ role: 'user', content: 'hi' }] }).catch(x => x);
    expect(e).toMatchObject({ kind, cli: true, cloud: true, provider: 'claude-cli', detail: 'raw cli stderr' });
    expect(e.message).toMatch(re);
  });
  it('hộp lỗi tóm tắt (chưa đăng nhập): câu cho người dùng, lệnh đăng nhập, chữ lỗi CLI trong Chi tiết thu gọn, nút Thử lại', async () => {
    mockDesktop({ ok: false, kind: 'auth', detail: 'Not logged in · Please run /login' });
    const n = note();
    await enhanceReal(n, usingCli());
    expect(modalTitle()).toBe("Couldn't summarize");
    const body = document.querySelector('#modal-root')!;
    expect(body.textContent).toContain('Claude Code is not signed in');
    expect(body.querySelector('code.w-cmd')!.textContent).toBe('claude auth login');
    const det = body.querySelector('details.err-details')!;
    expect(det.hasAttribute('open')).toBe(false);
    expect(det.textContent).toContain('Not logged in · Please run /login');
    expect(body.querySelector('[data-action="ver-redo-run"][data-provider="claude-cli"]')).not.toBeNull();
  });
  it('Codex chưa đăng nhập: câu hướng dẫn codex login, chữ 401 thô chỉ trong Chi tiết', async () => {
    mockDesktop({ ok: false, kind: 'auth', detail: 'ERROR: unexpected status 401 Unauthorized' }, [FOUND, CODEX]);
    Object.assign(aiCfg().llm, { provider: 'codex-cli', model: 'default', key: '', endpoint: '' });
    aiCfg().pstatus['codex-cli'] = { ok: true, models: CODEX.models, at: 1 };
    await enhanceReal(note(), useFor('codex-cli', 'default'));
    const body = document.querySelector('#modal-root')!;
    expect(body.textContent).toContain('Codex is not signed in. Open Terminal, run codex login, then select Try again.');
    expect(body.querySelector('code.w-cmd')!.textContent).toBe('codex login');
    expect(body.querySelector('details.err-details')!.textContent).toContain('401 Unauthorized');
    expect(body.querySelector('.modal-body > p, .modal-body p')!.textContent).not.toContain('401');
  });
  it('Codex: tóm tắt gửi provider codex-cli, model rỗng; hộp Thử model khác ghi Codex · mặc định', async () => {
    const m = mockDesktop({ ok: true, text: sumJSON('Codex') }, [FOUND, CODEX]);
    Object.assign(aiCfg().llm, { provider: 'codex-cli', model: 'default', key: '', endpoint: '' });
    aiCfg().pstatus['codex-cli'] = { ok: true, models: CODEX.models, at: 1 };
    const r = await runSummary(note(), useFor('codex-cli', 'default'));
    expect(m.run.mock.calls[0][1]).toMatchObject({ provider: 'codex-cli', model: '' });
    expect(r.e).toMatchObject({ summary: 'Tổng quan Codex.', by: { provider: 'codex-cli', model: 'default' } });
    redoModal(state.notes[0]);
    const item = document.querySelector('#redo-list [data-provider="codex-cli"][data-model="default"]')!;
    expect(item.querySelector('strong')!.textContent).toBe('CLI default');
    expect(item.querySelector('span')!.textContent).toBe('Codex · default');
  });
  it('bong bóng Hỏi đáp lỗi: lý do, lệnh đăng nhập, Chi tiết', () => {
    const err = Object.assign(new Error(cliError('claude-cli', 'auth')), { kind: 'auth', cloud: true, cli: true, provider: 'claude-cli', detail: '<b>x</b>' });
    const html = chatErrorHtml(err);
    expect(html).toContain('claude auth login'); expect(html).toContain('&lt;b&gt;x&lt;/b&gt;'); expect(html).not.toContain('<b>x</b>');
    expect(llmErrorHtml(err)).toContain('err-details');
  });
});

describe('Kết nối', () => {
  const p = () => LLM_PROVIDERS.find(x => x.id === 'claude-cli')!;
  it('đã đăng nhập: chạy prompt nhỏ, trả gợi ý model và phiên bản', async () => {
    const m = mockDesktop({ ok: true, text: 'OK' });
    const r: any = await testProvider('llm', p(), { model: '', key: '', hasKey: false, endpoint: '' });
    expect(r).toEqual({ ok: true, models: FOUND.models, info: 'Claude Code 2.1.341 is signed in and answering.' });
    expect(m.list).toHaveBeenCalledWith(true);
    expect(m.run.mock.calls[0][1]).toMatchObject({ provider: 'claude-cli', model: '' });
  });
  it('chưa đăng nhập: lỗi có lệnh đăng nhập; không tìm thấy CLI: không chạy prompt', async () => {
    mockDesktop({ ok: false, kind: 'auth', detail: 'Not logged in' });
    const r: any = await testProvider('llm', p(), { model: '', key: '', hasKey: false, endpoint: '' });
    expect(r.ok).toBe(false); expect(r.error).toContain('claude auth login'); expect(r.error).toContain('err-details');
    const m2 = mockDesktop(undefined, [{ ...FOUND, found: null }]);
    const r2: any = await testProvider('llm', p(), { model: '', key: '', hasKey: false, endpoint: '' });
    expect(r2).toMatchObject({ ok: false, kind: 'missing' }); expect(m2.run).not.toHaveBeenCalled();
  });
});
