import { freezeTime, mem, modalTitle, mountApp, toasts } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { connectCloud } from '../../src/ai/cloud';
import { applyConnect, modelLock, profileOf, removeKey, testProvider } from '../../src/ai/providers';
import { enhance } from '../../src/ai/summary';
import { aiCfg, LLM_PROVIDERS, STT_PROVIDERS } from '../../src/config/ai';
import { defaultAI, dropUntestedDefaultModel } from '../../src/config/defaults';
import { replaceState, state } from '../../src/core/state';
import { DATA_VERSION, LEGACY_DEFAULT_MODELS, migrate } from '../../src/data/migrate';
import { fresh } from '../../src/data/store';
import type { AiConnectResult } from '../../src/platform/bridge';
import { resetSecretsForTest } from '../../src/platform/secrets';
import { aiTest, saveAIForm } from '../../src/screens/ai';
import { sendChat } from '../../src/screens/editor';
import { render } from '../../src/router';

/* Kết nối Model AI thật, không có model mặc định. Cầu nối desktop là mock: không gọi mạng, không dùng key thật. */
const anthropic = LLM_PROVIDERS.find(p => p.id === 'anthropic')!;
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));

/** window.tawny giả: Keychain trong bộ nhớ, ai.connect trả `reply` (hoặc ném lỗi IPC). */
function mockDesktop(reply: AiConnectResult | (() => never)) {
  const chain = new Map<string, string>();
  const connect = vi.fn(async (_pid: string, _key?: string) => (typeof reply === 'function' ? reply() : reply));
  const secrets = {
    available: () => true,
    has: (id: string) => ({ has: chain.has(id), hint: chain.has(id) ? '••••' + chain.get(id)!.slice(-4) : '' }),
    set: vi.fn((id: string, v: string) => { chain.set(id, v); return true; }),
    delete: vi.fn((id: string) => { chain.delete(id); }),
  };
  (window as any).tawny = { platform: 'darwin', askMicrophone: async () => true, secrets, ai: { connect } };
  resetSecretsForTest();
  return { chain, connect, secrets };
}
/** Đang dùng Anthropic với model đã chọn, key cũ trong Keychain, lần kết nối trước có danh sách model. */
function usingAnthropic(chain: Map<string, string>) {
  chain.set('anthropic', 'sk-ant-old-1111');
  Object.assign(aiCfg().llm, { provider: 'anthropic', model: 'claude-a', key: '' });
  aiCfg().profiles.anthropic = { model: 'claude-a', endpoint: '' };
  aiCfg().pstatus.anthropic = { ok: true, models: ['claude-a', 'claude-b'], at: 1 };
}
/** Như aiTest ở màn Model AI: thử kết nối rồi áp kết quả. */
async function connect(newKey = '') {
  const prof = { ...profileOf(anthropic), key: newKey };
  const r = await testProvider('llm', anthropic, prof);
  applyConnect(anthropic, r, prof.model);
  return r;
}

beforeEach(() => { freezeTime(); mem.clear(); mountApp(); replaceState(fresh()); state.settings.onboarded = true; });
afterEach(() => { delete (window as any).tawny; resetSecretsForTest(); vi.clearAllTimers(); vi.useRealTimers(); });

describe('Model AI: không có model mặc định', () => {
  it('cấu hình mới chưa chọn model, nhà cung cấp không có model viết sẵn, không còn google-stt', () => {
    expect(defaultAI().llm.model).toBe('');
    expect([...STT_PROVIDERS, ...LLM_PROVIDERS].every(p => p.models.length === 0)).toBe(true);
    expect(STT_PROVIDERS.some(p => p.id === 'google-stt')).toBe(false);
    expect(profileOf(anthropic).model).toBe('');
  });
  it('chưa kết nối: ô model khoá, bảo bấm Kết nối; kết nối được 0 model: khoá kèm gợi ý', () => {
    const prof = profileOf(anthropic);
    expect(modelLock('llm', anthropic, prof, undefined)).toEqual({ locked: true, reason: 'Click Connect to load the model list' });
    expect(modelLock('llm', anthropic, prof, { ok: false, error: 'The key is invalid or has been revoked.' })).toEqual({ locked: true, reason: 'The key is invalid or has been revoked.' });
    expect(modelLock('llm', anthropic, prof, { ok: true, models: [] })).toMatchObject({ locked: true });
    const ollama = LLM_PROVIDERS.find(p => p.id === 'ollama')!;
    expect(modelLock('llm', ollama, prof, { ok: true, models: [] }).reason).toContain('ollama pull &lt;model name&gt;');
    expect(modelLock('llm', anthropic, prof, { ok: true, models: ['claude-a'] })).toEqual({ locked: false, reason: '' });
  });
  it('kết nối thành công không tự chọn model đầu', async () => {
    mockDesktop({ ok: true, models: ['claude-a', 'claude-b'], hint: '••••2222', stored: true });
    aiCfg().llm.provider = 'anthropic';
    const r = await connect('sk-ant-new-2222');
    expect(r).toEqual({ ok: true, models: ['claude-a', 'claude-b'] });
    expect(aiCfg().profiles.anthropic.model).toBe('');
    expect(aiCfg().llm.model).toBe('');
    expect(aiCfg().pstatus.anthropic).toMatchObject({ ok: true, models: ['claude-a', 'claude-b'] });
    expect(aiCfg().pstatus.anthropic).not.toHaveProperty('sim');
  });
});

describe('Model AI: các trường hợp biên khi kết nối nhà cung cấp đám mây', () => {
  it('key sai: báo key không hợp lệ, giữ nhà cung cấp, model và key cũ', async () => {
    const { chain, connect: ipc } = mockDesktop({ ok: false, kind: 'auth', status: 401, hint: '••••1111' });
    usingAnthropic(chain);
    const r = await connect('sk-ant-wrong-9999');
    expect(ipc).toHaveBeenCalledWith('anthropic', 'sk-ant-wrong-9999');
    expect(r).toEqual({ ok: false, kind: 'auth', error: 'The key is invalid or has been revoked.' });
    expect(aiCfg().llm).toMatchObject({ provider: 'anthropic', model: 'claude-a' });
    expect(aiCfg().profiles.anthropic.model).toBe('claude-a');
    expect(chain.get('anthropic')).toBe('sk-ant-old-1111');
    expect(modelLock('llm', anthropic, profileOf(anthropic), aiCfg().pstatus.anthropic)).toEqual({ locked: true, reason: 'The key is invalid or has been revoked.' });
  });

  it('429: báo hết hạn mức, giữ model đang dùng', async () => {
    const { chain } = mockDesktop({ ok: false, kind: 'quota', status: 429, hint: '••••1111' });
    usingAnthropic(chain);
    const r = await connect();
    expect(r).toMatchObject({ ok: false, error: 'Quota used up or too many requests. Try again later.' });
    expect(aiCfg().llm.model).toBe('claude-a');
  });

  it('mất mạng (kind net từ tiến trình chính): câu có tên nhà cung cấp, giữ nhà cung cấp và model đang dùng', async () => {
    const { chain, connect: ipc } = mockDesktop({ ok: false, kind: 'net', hint: '••••1111' });
    usingAnthropic(chain);
    const r = await connect();
    // Không dán key mới: tiến trình chính dùng key đã lưu
    expect(ipc).toHaveBeenCalledWith('anthropic', undefined);
    expect(r).toMatchObject({ ok: false, kind: 'net', error: 'Can\'t reach Anthropic. Check your connection and try again.' });
    expect(aiCfg().llm).toMatchObject({ provider: 'anthropic', model: 'claude-a' });
    expect(aiCfg().profiles.anthropic.model).toBe('claude-a');
  });

  it('IPC bị từ chối hoặc handler ném lỗi: không báo lỗi mạng, bảo thoát hẳn app rồi mở lại; giữ model đang dùng', async () => {
    const { chain } = mockDesktop(() => { throw new Error("No handler registered for 'tawny:ai-connect'"); });
    usingAnthropic(chain);
    const r = await connect('sk-ant-new-2222');
    expect(r).toEqual({ ok: false, kind: 'ipc', error: 'Couldn\'t connect to Anthropic. Quit Tawny (⌘Q) and open it again.' });
    expect(aiCfg().llm).toMatchObject({ provider: 'anthropic', model: 'claude-a' });
    expect(chain.get('anthropic')).toBe('sk-ant-old-1111');

    (window as any).tawny.ai.connect = vi.fn(() => Promise.reject(new Error('handler failed')));
    const g = await connectCloud('gemini');
    expect(g).toEqual({ ok: false, kind: 'ipc', error: 'Couldn\'t connect to Google. Quit Tawny (⌘Q) and open it again.' });
    expect(g.ok === false && g.error).not.toMatch(/mạng|network|connection/i);
  });

  it('máy chủ lỗi và thiếu key: câu có mã lỗi và tên nhà cung cấp', async () => {
    mockDesktop({ ok: false, kind: 'server', status: 503, hint: '' });
    expect(await connectCloud('openai')).toMatchObject({ ok: false, error: 'OpenAI is having server problems (code 503).' });
    mockDesktop({ ok: false, kind: 'nokey', hint: '' });
    expect(await connectCloud('deepgram')).toMatchObject({ ok: false, error: 'Deepgram needs an API key.' });
  });

  it('đổi key khi đã chọn model: model còn trong danh sách thì giữ; key không nằm trong cấu hình hay pstatus', async () => {
    const { chain, connect: ipc } = mockDesktop({ ok: true, models: ['claude-a', 'claude-c'], hint: '••••2222', stored: true });
    usingAnthropic(chain);
    await connect('sk-ant-new-2222');
    expect(ipc).toHaveBeenCalledWith('anthropic', 'sk-ant-new-2222');
    expect(aiCfg().profiles.anthropic.model).toBe('claude-a');
    expect(aiCfg().llm.model).toBe('claude-a');
    expect(aiCfg().pstatus.anthropic).toMatchObject({ ok: true, models: ['claude-a', 'claude-c'] });
    expect(aiCfg().pstatus.anthropic).not.toHaveProperty('missing');
    expect(JSON.stringify(state.settings)).not.toContain('sk-ant-new-2222');
  });

  it('kết nối được nhưng main không lưu được key (stored=false): giữ key trong hồ sơ như bản web', async () => {
    const { secrets } = mockDesktop({ ok: true, models: ['claude-a'], hint: '••••3333', stored: false });
    secrets.set.mockImplementation(() => false);
    await connect('sk-ant-plain-3333');
    expect(aiCfg().profiles.anthropic.key).toBe('sk-ant-plain-3333');
  });

  it('model đã chọn không còn trong danh sách: bỏ chọn, ghi model cũ, ô model mở kèm lý do', async () => {
    const { chain } = mockDesktop({ ok: true, models: ['claude-b', 'claude-c'], hint: '••••1111', stored: true });
    usingAnthropic(chain);
    const model = applyConnect(anthropic, await testProvider('llm', anthropic, profileOf(anthropic)), 'claude-a');
    expect(model).toBe('');
    expect(aiCfg().profiles.anthropic.model).toBe('');
    expect(aiCfg().llm).toMatchObject({ provider: 'anthropic', model: '' });
    expect(aiCfg().pstatus.anthropic.missing).toBe('claude-a');
    const lock = modelLock('llm', anthropic, profileOf(anthropic), aiCfg().pstatus.anthropic);
    expect(lock.locked).toBe(false);
    expect(lock.reason).toContain('claude-a');
  });

  it('xoá key: xoá khỏi Keychain, xoá trạng thái kết nối và model; đang dùng thì model của slot thành rỗng', () => {
    const { chain, secrets } = mockDesktop({ ok: true, models: [], hint: '', stored: true });
    usingAnthropic(chain);
    removeKey('anthropic');
    expect(secrets.delete).toHaveBeenCalledWith('anthropic');
    expect(chain.has('anthropic')).toBe(false);
    expect(aiCfg().pstatus.anthropic).toBeUndefined();
    expect(aiCfg().profiles.anthropic.model).toBeUndefined();
    expect(aiCfg().llm).toMatchObject({ provider: 'anthropic', model: '' });
    expect(profileOf(anthropic)).toMatchObject({ hasKey: false, hint: '', model: '' });
    expect(modelLock('llm', anthropic, profileOf(anthropic), aiCfg().pstatus.anthropic).locked).toBe(true);
  });
  it('key vẫn còn trên đĩa: removeKey trả false, trạng thái kết nối và model giữ nguyên', () => {
    const { chain, secrets } = mockDesktop({ ok: true, models: [], hint: '', stored: true }); usingAnthropic(chain); const before = JSON.stringify(aiCfg());
    (secrets as any).delete = vi.fn(() => false); (window as any).tawny.secrets = secrets; expect(removeKey('anthropic')).toBe(false); expect(JSON.stringify(aiCfg())).toBe(before);
  });
});

describe('Model AI: key mới, key không mã hoá được, model Hỏi đáp, trạng thái Đang kiểm tra', () => {
  // jsdom chưa có truy cập ô theo tên trên form (f.key, f.model) như trình duyệt: gắn tạm
  const form = (): any => {
    const f = document.querySelector('[data-form="ai"][data-slot="llm"]') as HTMLFormElement;
    for (const el of [...f.elements] as HTMLInputElement[]) if (el.name) Object.defineProperty(f, el.name, { value: el, configurable: true });
    return f;
  };
  const connectBtn = () => form().querySelector('[data-action="ai-test"]') as HTMLButtonElement;
  const flush = () => new Promise(r => queueMicrotask(() => r(null)));
  beforeEach(() => { location.hash = '#/settings/ai'; });

  it('dán key mới rồi Lưu: chặn, báo tại ô key, không toast; Kết nối thành công thì ô key trống và Lưu được', async () => {
    const { chain, connect: ipc } = mockDesktop({ ok: true, models: ['claude-a', 'claude-b'], hint: '••••2222', stored: true });
    usingAnthropic(chain);
    render();
    form().key.value = 'sk-ant-new-2222';
    expect(saveAIForm(form())).toBe(false);
    const field = form().querySelector('[data-field="key"]')!;
    expect(field.classList.contains('has-error')).toBe(true);
    expect(field.querySelector('.error')!.textContent).toBe('Press Connect to check and use the new key.');
    expect(document.activeElement).toBe(form().key);
    expect(toasts()).toEqual([]);

    await aiTest(connectBtn());
    expect(ipc).toHaveBeenCalledWith('anthropic', 'sk-ant-new-2222');
    expect(form().key.value).toBe('');
    expect(saveAIForm(form())).toBe(true);
    expect(aiCfg().llm).toMatchObject({ provider: 'anthropic', model: 'claude-a' });
  });

  it('desktop không mã hoá được: ô key trống thì gửi key đang nằm trong hồ sơ sang tiến trình chính', async () => {
    const { connect: ipc, secrets } = mockDesktop({ ok: true, models: ['claude-a'], hint: '••••4444', stored: false });
    secrets.available = () => false; resetSecretsForTest();
    aiCfg().profiles.anthropic = { model: 'claude-a', endpoint: '', key: 'sk-ant-plain-4444' };
    const r = await testProvider('llm', anthropic, { ...profileOf(anthropic), key: '' });
    expect(ipc).toHaveBeenCalledWith('anthropic', 'sk-ant-plain-4444');
    expect(r).toEqual({ ok: true, models: ['claude-a'] });
    expect(aiCfg().profiles.anthropic.key).toBe('sk-ant-plain-4444');
  });

  it('model Hỏi đáp không còn trong danh sách: bỏ chọn và cảnh báo trong ô', async () => {
    const { chain } = mockDesktop({ ok: true, models: ['claude-a', 'claude-c'], hint: '••••1111', stored: true });
    usingAnthropic(chain);
    aiCfg().llm.chat = { on: true, model: 'claude-b' };
    await connect();
    expect(aiCfg().llm.chat).toEqual({ on: true, model: '' });
    expect(aiCfg().llm.model).toBe('claude-a');
    expect(aiCfg().pstatus.anthropic.chatMissing).toBe('claude-b');
    render();
    expect((document.querySelector('select#ai-chat-model') as HTMLSelectElement).value).toBe('');
    expect(document.querySelector('#ai-chat-model-hint')!.textContent).toBe('Model claude-b is no longer in the list. Choose another model.');
  });

  it('đang kiểm tra: nút aria-busy ghi Đang kiểm tra…, ô model khoá, nhãn trong vùng aria-live; key đã lưu ghi trong hint', async () => {
    const { chain, connect: ipc } = mockDesktop({ ok: true, models: ['claude-a'], hint: '••••1111', stored: true });
    usingAnthropic(chain);
    let done: (v: AiConnectResult) => void = () => {};
    ipc.mockImplementationOnce(() => new Promise<AiConnectResult>(res => { done = res; }));
    render();
    const key = form().key;
    expect(document.querySelector('#ai-llm-key-hint')!.textContent).toContain('Saved key ending in 1111');
    expect(key.getAttribute('aria-describedby')!.split(' ')).toContain('ai-llm-key-hint');
    expect(key.placeholder).toBe('Saved key ••••1111');
    // Đã có key: không bắt buộc nhập lại
    expect(key.hasAttribute('aria-required')).toBe(false);
    expect(form().querySelector('label[for="ai-llm-key"] .req')).toBeNull();

    const pending = aiTest(connectBtn());
    await flush();
    expect(connectBtn().getAttribute('aria-busy')).toBe('true');
    expect(connectBtn().textContent).toBe('Checking…');
    expect((document.querySelector('select#ai-llm-model') as HTMLSelectElement).disabled).toBe(true);
    const live = document.querySelector('section[aria-labelledby="ai-llm-title"] .ai-slot-head [aria-live="polite"]')!;
    expect(live.textContent).toBe('Checking');

    done({ ok: true, models: ['claude-a'], hint: '••••1111', stored: true });
    await pending;
    expect(connectBtn().hasAttribute('aria-busy')).toBe(false);
    expect(connectBtn().textContent).toBe('Reconnect');
    expect(live.textContent).toBe('Connected · 1 model');
    expect((document.querySelector('select#ai-llm-model') as HTMLSelectElement).disabled).toBe(false);
  });
});

describe('Model AI: bản web', () => {
  it('kết nối nhà cung cấp đám mây cần bản desktop, không gọi mạng', async () => {
    const f = vi.spyOn(globalThis, 'fetch');
    expect(await connectCloud('gemini')).toEqual({ ok: false, kind: 'web', error: 'Connecting to Google needs the Tawny desktop app.' });
    const r = await testProvider('llm', anthropic, { key: 'sk-web', hasKey: false, model: '', endpoint: '' });
    expect(r).toMatchObject({ ok: false, error: 'Connecting to Anthropic needs the Tawny desktop app.' });
    expect(f).not.toHaveBeenCalled();
    f.mockRestore();
  });
});

describe('Chưa chọn model tóm tắt', () => {
  it('Tóm tắt: mở hộp "Chưa có AI" có link Mở Model AI và nút Tóm tắt nhanh, không tự chạy kết quả nào (#65, #66)', () => {
    const n: any = state.notes.find(x => x.id === 'n-retro'); n.enhanced = null; delete n.versions;
    aiCfg().llm.model = '';
    enhance(n.id);
    vi.advanceTimersByTime(5000);
    expect(modalTitle()).toBe('No AI set up for summaries');
    expect(document.querySelector('.modal a[href="#/settings/ai"]')!.textContent).toContain('Open Settings › AI models');
    expect(document.querySelector('.modal-foot [data-action="sum-local"]')!.textContent).toContain('Make a quick summary');
    expect(n.enhanced).toBeNull();
  });
  it('Hỏi đáp: mở cùng hộp, không thêm câu hỏi hay câu trả lời mẫu', () => {
    const n: any = state.notes.find(x => x.id === 'n-retro'); n.chat = [];
    aiCfg().llm.model = '';
    sendChat(n.id, 'Ai làm việc gì?');
    vi.advanceTimersByTime(3000);
    expect(modalTitle()).toBe('No summary model selected');
    expect(n.chat).toEqual([]);
  });
});

describe('data/migrate v2 → v3: bỏ model mặc định chưa từng kết nối', () => {
  function v2(ai: any) { const s: any = migrate(clone(fresh())); s.schemaVersion = 2; s.settings.ai = { ...s.settings.ai, ...ai }; return s; }

  it('bỏ qwen2.5:7b / llama3.1:8b khi Ollama chưa từng kết nối được, chuyển nhận dạng khỏi google-stt', () => {
    const s: any = migrate(v2({
      stt: { provider: 'google-stt', model: 'chirp_2', key: '', endpoint: '' },
      llm: { ...defaultAI().llm, model: 'qwen2.5:7b' },
      profiles: { ollama: { model: 'qwen2.5:7b', endpoint: 'http://localhost:11434' }, 'oai-local': { model: 'llama3.1:8b', endpoint: '' } },
      pstatus: { ollama: { ok: false, error: 'x' } },
      status: { stt: { ok: true }, llm: null },
    }));
    expect(s.schemaVersion).toBe(DATA_VERSION);
    expect(DATA_VERSION).toBeGreaterThanOrEqual(3); // v4 (thư mục) nâng tiếp, không đụng cấu hình AI
    expect(s.settings.ai.llm.model).toBe('');
    expect(s.settings.ai.profiles.ollama.model).toBe('');
    expect(s.settings.ai.profiles['oai-local'].model).toBe('');
    // Giá trị lưu trong dữ liệu (src/config/defaults.ts), không phải chữ giao diện
    expect(s.settings.ai.stt).toMatchObject({ provider: 'browser', model: 'Mặc định' });
    expect(s.settings.ai.status.stt).toBeNull();
  });

  it('giữ model đã kết nối thật, model tự gõ của nhà cung cấp chạy trên máy; bỏ model tự gõ của đám mây chưa kết nối', () => {
    const s: any = migrate(v2({
      llm: { ...defaultAI().llm, model: 'llama3.1:8b' },
      profiles: { ollama: { model: 'llama3.1:8b', endpoint: '' }, 'oai-local': { model: 'my-gguf', endpoint: '' }, anthropic: { model: 'claude-a', endpoint: '' }, openai: { model: 'gpt-x', endpoint: '' } },
      pstatus: { ollama: { ok: true, models: ['llama3.1:8b'] }, openai: { ok: true, models: ['gpt-x'], at: 1 } },
    }));
    expect(s.settings.ai.llm.model).toBe('llama3.1:8b');
    expect(s.settings.ai.profiles.ollama.model).toBe('llama3.1:8b');
    expect(s.settings.ai.profiles['oai-local'].model).toBe('my-gguf');
    expect(s.settings.ai.profiles.anthropic.model).toBe('');
    expect(s.settings.ai.profiles.openai.model).toBe('gpt-x');
  });

  it('Google "đã kết nối" kiểu mô phỏng (sim:true, gemini-2.5-pro): màn Model AI ghi Chưa kết nối, ô model trống và khoá', () => {
    const sim = { ok: true, sim: true, models: ['gemini-2.5-pro'], at: 1 };
    const s: any = migrate(v2({
      llm: { ...defaultAI().llm, provider: 'gemini', model: 'gemini-2.5-pro' },
      profiles: { gemini: { model: 'gemini-2.5-pro', endpoint: '' } },
      pstatus: { gemini: sim },
      status: { stt: null, llm: sim },
    }));
    s.settings.onboarded = true;
    replaceState(s); location.hash = '#/settings/ai'; render();
    const head = document.querySelector('section[aria-labelledby="ai-llm-title"] .ai-slot-head [aria-live="polite"]')!;
    expect(head.textContent).toBe('Not connected');
    const sel = document.querySelector('select#ai-llm-model') as HTMLSelectElement;
    expect(sel.value).toBe('');
    expect(sel.disabled).toBe(true);
    // Cài đặt › Model AI (#189, trước là dải luồng dữ liệu ai-flow): không ghi model chưa từng kết nối
    location.hash = '#/settings'; render();
    expect(document.querySelector('[data-ai-row="llm"]')!.textContent).not.toContain('gemini-2.5-pro');
  });

  it('dropUntestedDefaultModel là hàm thuần trên cấu hình AI', () => {
    const ai = defaultAI(); ai.llm.model = 'qwen2.5:7b';
    expect(dropUntestedDefaultModel(ai, LEGACY_DEFAULT_MODELS).llm.model).toBe('');
    expect(LEGACY_DEFAULT_MODELS).toEqual(expect.arrayContaining(['gemini-2.5-pro', 'nova-3', 'chirp_2', 'claude-sonnet-5-5', 'qwen2.5:7b', 'llama3.1:8b']));
    expect(LEGACY_DEFAULT_MODELS).toHaveLength(16);
  });
});
