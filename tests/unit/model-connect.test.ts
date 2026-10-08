import { freezeTime, mem, modalTitle, mountApp } from './helpers/env';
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
import { sendChat } from '../../src/screens/editor';

/* Kết nối Model AI thật, không có model mặc định. Cầu nối desktop là mock: không gọi mạng, không dùng key thật. */
const anthropic = LLM_PROVIDERS.find(p => p.id === 'anthropic')!;
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));

/** window.cuNot giả: Keychain trong bộ nhớ, ai.connect trả `reply` (hoặc ném lỗi IPC). */
function mockDesktop(reply: AiConnectResult | (() => never)) {
  const chain = new Map<string, string>();
  const connect = vi.fn(async (_pid: string, _key?: string) => (typeof reply === 'function' ? reply() : reply));
  const secrets = {
    available: () => true,
    has: (id: string) => ({ has: chain.has(id), hint: chain.has(id) ? '••••' + chain.get(id)!.slice(-4) : '' }),
    set: vi.fn((id: string, v: string) => { chain.set(id, v); return true; }),
    delete: vi.fn((id: string) => { chain.delete(id); }),
  };
  (window as any).cuNot = { platform: 'darwin', askMicrophone: async () => true, secrets, ai: { connect } };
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
afterEach(() => { delete (window as any).cuNot; resetSecretsForTest(); vi.clearAllTimers(); vi.useRealTimers(); });

describe('Model AI: không có model mặc định', () => {
  it('cấu hình mới chưa chọn model, nhà cung cấp không có model viết sẵn, không còn google-stt', () => {
    expect(defaultAI().llm.model).toBe('');
    expect([...STT_PROVIDERS, ...LLM_PROVIDERS].every(p => p.models.length === 0)).toBe(true);
    expect(STT_PROVIDERS.some(p => p.id === 'google-stt')).toBe(false);
    expect(profileOf(anthropic).model).toBe('');
  });
  it('chưa kết nối: ô model khoá, bảo bấm Kết nối; kết nối được 0 model: khoá kèm gợi ý', () => {
    const prof = profileOf(anthropic);
    expect(modelLock('llm', anthropic, prof, undefined)).toEqual({ locked: true, reason: 'Bấm Kết nối để lấy danh sách model' });
    expect(modelLock('llm', anthropic, prof, { ok: false, error: 'Key không hợp lệ hoặc đã bị thu hồi.' })).toEqual({ locked: true, reason: 'Key không hợp lệ hoặc đã bị thu hồi.' });
    expect(modelLock('llm', anthropic, prof, { ok: true, models: [] })).toMatchObject({ locked: true });
    const ollama = LLM_PROVIDERS.find(p => p.id === 'ollama')!;
    expect(modelLock('llm', ollama, prof, { ok: true, models: [] }).reason).toContain('ollama pull &lt;tên model&gt;');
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
    expect(r).toEqual({ ok: false, kind: 'auth', error: 'Key không hợp lệ hoặc đã bị thu hồi.' });
    expect(aiCfg().llm).toMatchObject({ provider: 'anthropic', model: 'claude-a' });
    expect(aiCfg().profiles.anthropic.model).toBe('claude-a');
    expect(chain.get('anthropic')).toBe('sk-ant-old-1111');
    expect(modelLock('llm', anthropic, profileOf(anthropic), aiCfg().pstatus.anthropic)).toEqual({ locked: true, reason: 'Key không hợp lệ hoặc đã bị thu hồi.' });
  });

  it('429: báo hết hạn mức, giữ model đang dùng', async () => {
    const { chain } = mockDesktop({ ok: false, kind: 'quota', status: 429, hint: '••••1111' });
    usingAnthropic(chain);
    const r = await connect();
    expect(r).toMatchObject({ ok: false, error: 'Hết hạn mức hoặc gọi quá nhanh. Thử lại sau.' });
    expect(aiCfg().llm.model).toBe('claude-a');
  });

  it('mất mạng: câu có tên nhà cung cấp, giữ nhà cung cấp và model đang dùng; IPC lỗi cũng tính là mất mạng', async () => {
    const { chain, connect: ipc } = mockDesktop({ ok: false, kind: 'net', hint: '••••1111' });
    usingAnthropic(chain);
    const r = await connect();
    // Không dán key mới: tiến trình chính dùng key đã lưu
    expect(ipc).toHaveBeenCalledWith('anthropic', undefined);
    expect(r).toMatchObject({ ok: false, kind: 'net', error: 'Không tới được Anthropic. Kiểm tra mạng rồi thử lại.' });
    expect(aiCfg().llm).toMatchObject({ provider: 'anthropic', model: 'claude-a' });
    expect(aiCfg().profiles.anthropic.model).toBe('claude-a');

    mockDesktop(() => { throw new Error('ipc'); });
    expect(await connectCloud('gemini')).toEqual({ ok: false, kind: 'net', error: 'Không tới được Google. Kiểm tra mạng rồi thử lại.' });
  });

  it('máy chủ lỗi và thiếu key: câu có mã lỗi và tên nhà cung cấp', async () => {
    mockDesktop({ ok: false, kind: 'server', status: 503, hint: '' });
    expect(await connectCloud('openai')).toMatchObject({ ok: false, error: 'Máy chủ OpenAI đang lỗi (mã 503).' });
    mockDesktop({ ok: false, kind: 'nokey', hint: '' });
    expect(await connectCloud('deepgram')).toMatchObject({ ok: false, error: 'Cần API key của Deepgram.' });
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
});

describe('Model AI: bản web', () => {
  it('kết nối nhà cung cấp đám mây cần bản desktop, không gọi mạng', async () => {
    const f = vi.spyOn(globalThis, 'fetch');
    expect(await connectCloud('gemini')).toEqual({ ok: false, kind: 'web', error: 'Kết nối Google cần bản desktop Cú Nốt.' });
    const r = await testProvider('llm', anthropic, { key: 'sk-web', hasKey: false, model: '', endpoint: '' });
    expect(r).toMatchObject({ ok: false, error: 'Kết nối Anthropic cần bản desktop Cú Nốt.' });
    expect(f).not.toHaveBeenCalled();
    f.mockRestore();
  });
});

describe('Chưa chọn model tóm tắt', () => {
  it('Tóm tắt: mở hộp có nút Mở Model AI, không chạy kết quả mẫu', () => {
    const n: any = state.notes.find(x => x.id === 'n-retro'); n.enhanced = null; delete n.versions;
    aiCfg().llm.model = '';
    enhance(n.id);
    vi.advanceTimersByTime(5000);
    expect(modalTitle()).toBe('Chưa chọn model tóm tắt');
    expect(document.querySelector('.modal-foot a[href="#/ai"]')!.textContent).toContain('Mở Model AI');
    expect(n.enhanced).toBeNull();
  });
  it('Hỏi đáp: mở cùng hộp, không thêm câu hỏi hay câu trả lời mẫu', () => {
    const n: any = state.notes.find(x => x.id === 'n-retro'); n.chat = [];
    aiCfg().llm.model = '';
    sendChat(n.id, 'Ai làm việc gì?');
    vi.advanceTimersByTime(3000);
    expect(modalTitle()).toBe('Chưa chọn model tóm tắt');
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
    expect(DATA_VERSION).toBe(3);
    expect(s.settings.ai.llm.model).toBe('');
    expect(s.settings.ai.profiles.ollama.model).toBe('');
    expect(s.settings.ai.profiles['oai-local'].model).toBe('');
    expect(s.settings.ai.stt).toMatchObject({ provider: 'browser', model: 'Mặc định' });
    expect(s.settings.ai.status.stt).toBeNull();
  });

  it('giữ model đã kết nối được và model người dùng tự chọn', () => {
    const s: any = migrate(v2({
      llm: { ...defaultAI().llm, model: 'llama3.1:8b' },
      profiles: { ollama: { model: 'llama3.1:8b', endpoint: '' }, anthropic: { model: 'claude-a', endpoint: '' } },
      pstatus: { ollama: { ok: true, models: ['llama3.1:8b'] } },
    }));
    expect(s.settings.ai.llm.model).toBe('llama3.1:8b');
    expect(s.settings.ai.profiles.ollama.model).toBe('llama3.1:8b');
    expect(s.settings.ai.profiles.anthropic.model).toBe('claude-a');
  });

  it('dropUntestedDefaultModel là hàm thuần trên cấu hình AI', () => {
    const ai = defaultAI(); ai.llm.model = 'qwen2.5:7b';
    expect(dropUntestedDefaultModel(ai, LEGACY_DEFAULT_MODELS).llm.model).toBe('');
    expect(LEGACY_DEFAULT_MODELS).toEqual(['qwen2.5:7b', 'llama3.1:8b']);
  });
});
