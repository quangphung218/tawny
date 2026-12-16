import { freezeTime, mem, modalTitle, mountApp, toasts } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ollamaStream, stubChat, sumJSON } from './helpers/llm';
import { chatReal } from '../../src/ai/chat';
import { llmChat } from '../../src/ai/llm';
import { applyConnect, profileOf, testProvider, useFor } from '../../src/ai/providers';
import { resetSecretsForTest } from '../../src/platform/secrets';
import { enhance, enhanceReal } from '../../src/ai/summary';
import { aiCfg, LLM_PROVIDERS } from '../../src/config/ai';
import { defaultAI, isRemoteModel, remoteTagNames } from '../../src/config/defaults';
import { privCfg } from '../../src/config/privacy';
import { rec, replaceState, state, ui } from '../../src/core/state';
import { DATA_VERSION, migrate } from '../../src/data/migrate';
import { fresh } from '../../src/data/store';
import { onClick } from '../../src/events/click';
import { render } from '../../src/router';
import { saveAIForm } from '../../src/screens/ai';
import { redoModal } from '../../src/screens/editor';
import { policyItems } from '../../src/screens/settings';
import { closeModal } from '../../src/overlays/modal';

/* #92: Ollama liệt kê model cloud (gpt-oss:120b-cloud…) cạnh model trên máy và chuyển request của chúng tới ollama.com.
   App ghi rõ "gửi ra ngoài (ollama.com)" ở tên model. #275: bỏ công tắc Chỉ trên máy; model người dùng chọn là đủ:
   model cloud, model Ollama chạy ở ollama.com và nhà cung cấp đám mây luôn chọn được, chạy được, kể cả trên dữ liệu cũ có localOnly. */
const ollama = LLM_PROVIDERS.find(p => p.id === 'ollama')!;
const CLOUD = 'gpt-oss:120b-cloud';
const HIDDEN = 'kimi-k2'; // remote nhưng tên không có hậu tố: chỉ /api/tags (remote_host) cho biết
const TAGS = { models: [{ name: 'qwen2.5:7b', size: 4_700_000_000 }, { name: CLOUD, remote_host: 'https://ollama.com:443', remote_model: 'gpt-oss:120b', size: 384 }, { name: HIDDEN, remote_host: 'https://ollama.com:443', size: 384 }] };
const $ = (s: string) => document.querySelector<HTMLElement>(s);
/** fetch giả: /api/tags trả TAGS, /api/chat trả tóm tắt; ghi lại mọi URL đã gọi */
function stubOllama() { return stubChat(call => call.url.endsWith('/api/tags') ? new Response(JSON.stringify(TAGS), { status: 200 }) : ollamaStream(sumJSON('x'))); }
/** Như bấm Kết nối Ollama ở Model AI */
async function connectOllama() { const prof = profileOf(ollama); const r = await testProvider('llm', ollama, prof); applyConnect(ollama, r, prof.model); return r; }
const chatCalls = (calls: { url: string }[]) => calls.filter(c => c.url.endsWith('/api/chat'));
/** Bản desktop giả: ai.chat của tiến trình chính trả JSON tóm tắt; key ở Keychain */
function mockCloud() {
  const chat = vi.fn(async (_id: number, _req: any, onText: (p: string) => void) => { const text = sumJSON('cloud'); onText(text); return { ok: true, text }; });
  const secrets = { available: () => true, has: () => ({ has: true, hint: '••••1234' }), set: () => true, delete: () => {} };
  (window as any).tawny = { platform: 'darwin', askMicrophone: async () => true, secrets, ai: { connect: vi.fn(), chat, abortChat: vi.fn() } };
  resetSecretsForTest();
  return chat;
}
/** Chọn nhà cung cấp đám mây với model đã Kết nối, như Lưu ở Model AI */
function useCloud(pid: string, model: string) {
  Object.assign(aiCfg().llm, { provider: pid, model, key: '', endpoint: '' });
  aiCfg().profiles[pid] = { model, endpoint: '' };
  aiCfg().pstatus[pid] = { ok: true, models: [model], at: 1 };
}

beforeEach(() => {
  freezeTime(); mem.clear(); mountApp();
  replaceState(fresh()); state.settings.onboarded = true;
  aiCfg().llm.model = 'qwen2.5:7b';
  Object.assign(rec, { active: false, noteId: null });
  ui.noteTab = 'mine'; ui.viewVer = {}; ui.aiDraft = null;
});
afterEach(() => { closeModal(true); delete (window as any).tawny; resetSecretsForTest(); vi.clearAllTimers(); vi.useRealTimers(); });

describe('nhận ra model Ollama chạy ở ollama.com', () => {
  it('theo tên (-cloud, :cloud) hoặc theo remote_host đã lưu khi Kết nối; nhà cung cấp khác không tính', () => {
    const ai = aiCfg();
    expect(isRemoteModel(ai, 'ollama', CLOUD)).toBe(true);
    expect(isRemoteModel(ai, 'ollama', 'glm-4.6:cloud')).toBe(true);
    expect(isRemoteModel(ai, 'ollama', 'qwen2.5:7b')).toBe(false);
    expect(isRemoteModel(ai, 'ollama', 'cloudy-llama:8b')).toBe(false);
    expect(isRemoteModel(ai, 'oai-local', CLOUD)).toBe(true); // LM Studio trỏ vào Ollama /v1
    expect(isRemoteModel(ai, 'oai-local', 'qwen2.5:7b')).toBe(false);
    expect(isRemoteModel(ai, 'ollama', HIDDEN)).toBe(false);
    ai.profiles.ollama = { remote: [HIDDEN] };
    expect(isRemoteModel(ai, 'ollama', HIDDEN)).toBe(true);
    expect(remoteTagNames(TAGS.models)).toEqual([CLOUD, HIDDEN]);
  });

  it('Kết nối Ollama lưu danh sách remote vào hồ sơ; tóm tắt lỗi hay Kết nối lỗi sau đó không làm mất nó', async () => {
    stubOllama();
    const r = await connectOllama();
    expect(r).toMatchObject({ ok: true, models: ['qwen2.5:7b', CLOUD, HIDDEN], remote: [CLOUD, HIDDEN] });
    expect(aiCfg().profiles.ollama.remote).toEqual([CLOUD, HIDDEN]);
    applyConnect(ollama, { ok: false, error: 'Không gọi được' }, '');
    stubChat(() => { throw new TypeError('Failed to fetch'); });
    await enhanceReal(state.notes[0], useFor('ollama', 'qwen2.5:7b'));
    expect(aiCfg().pstatus.ollama.ok).toBe(false);
    expect(aiCfg().profiles.ollama.remote).toEqual([CLOUD, HIDDEN]);
  });
});

describe('llmChat gửi tới model người dùng chọn, không chặn (#275)', () => {
  it('cài đặt mới: không còn privacy.localOnly', () => {
    expect(privCfg()).toEqual({ cloudSpeech: 'ask', persistAsked: false });
  });
  it.each([
    ['model Ollama -cloud', () => ({ ...aiCfg().llm, model: CLOUD })],
    ['model Ollama remote theo remote_host', () => { aiCfg().profiles.ollama = { remote: [HIDDEN] }; return { ...aiCfg().llm, model: HIDDEN }; }],
    ['LM Studio trỏ vào Ollama /v1 với model -cloud', () => ({ ...aiCfg().llm, provider: 'oai-local', endpoint: 'http://localhost:11434/v1', model: CLOUD })],
  ])('%s: gửi một request /api/chat hay /v1/chat', async (_name, use) => {
    const { calls } = stubOllama();
    await llmChat({ messages: [{ role: 'user', content: 'x' }], use: use() }).catch(() => {});
    expect(calls.filter(c => /\/api\/chat$|\/chat\/completions$/.test(c.url))).toHaveLength(1);
  });
  it('nhà cung cấp đám mây (Thử lại trên bản tạo bằng Anthropic): gọi ai.chat của tiến trình chính', async () => {
    const chat = mockCloud();
    await llmChat({ messages: [{ role: 'user', content: 'x' }], use: { provider: 'anthropic', model: 'claude-a' } });
    expect(chat).toHaveBeenCalledTimes(1);
    expect(chat.mock.calls[0][1]).toMatchObject({ provider: 'anthropic', model: 'claude-a' });
  });
});

describe('Tóm tắt, Hỏi đáp, Thử model khác với model cloud', () => {
  it('Tóm tắt bằng model Ollama -cloud: gửi tới /api/chat, có bản tóm tắt', async () => {
    const { calls } = stubOllama();
    aiCfg().llm.model = CLOUD; aiCfg().pstatus.ollama = { ok: true, models: ['qwen2.5:7b', CLOUD], at: 1 };
    const n = state.notes[0]; n.enhanced = null;
    await enhanceReal(n, aiCfg().llm);
    expect(chatCalls(calls)).toHaveLength(1);
    expect(n.enhanced).toBeTruthy();
    expect(modalTitle()).not.toBe('Couldn\'t summarize');
  });
  it('Tóm tắt bằng Anthropic trên cài đặt mới: gọi nhà cung cấp, không ném local-only', async () => {
    const chat = mockCloud(); useCloud('anthropic', 'claude-sonnet-5-5');
    const n = state.notes[0]; n.enhanced = null;
    await enhanceReal(n, aiCfg().llm);
    expect(chat).toHaveBeenCalledTimes(1);
    expect(n.enhanced).toMatchObject({ by: { provider: 'anthropic', model: 'claude-sonnet-5-5' } });
  });
  it('Hỏi đáp bằng model cloud: gửi câu hỏi', async () => {
    const { calls } = stubOllama();
    aiCfg().llm.chat = { on: true, model: CLOUD };
    const n = state.notes[0]; n.chat = [{ role: 'me', text: 'Ai làm gì?' }];
    const bubble = document.createElement('div');
    await chatReal(n, 'Ai làm gì?', bubble);
    expect(chatCalls(calls)).toHaveLength(1);
    expect(bubble.textContent).not.toContain('Local only');
  });
  it('Thử model khác: liệt kê model cloud, ghi rõ gửi ra ngoài', () => {
    aiCfg().pstatus.ollama = { ok: true, models: ['qwen2.5:7b', CLOUD], at: 1 };
    redoModal(state.notes[0]);
    const names = [...document.querySelectorAll('#redo-list .redo-item')].map(b => b.textContent || '');
    expect(names.some(t => t.includes('qwen2.5:7b'))).toBe(true);
    expect(names.find(t => t.includes(CLOUD))).toContain('leaves device (ollama.com)');
  });
});

describe('Model AI: không còn công tắc, model cloud chọn được', () => {
  const open = () => { history.replaceState(null, '', '#/settings/ai'); render(); };
  const opt = (v: string) => document.querySelector<HTMLOptionElement>(`#ai-llm-model option[value="${v}"]`)!;
  beforeEach(async () => { stubOllama(); await connectOllama(); });

  it('model cloud không bị khoá, nhãn ghi gửi ra ngoài; số đếm không gọi chúng là trên máy', () => {
    open();
    expect(opt(CLOUD).disabled).toBe(false);
    expect(opt(CLOUD).textContent).toBe(`${CLOUD} · sends data out (ollama.com)`);
    expect(opt(HIDDEN).disabled).toBe(false);
    expect($('[data-slot="llm"] [data-field="model"] label')!.textContent).toContain('1 model on device, 2 models on ollama.com');
  });
  it('trang Model AI và Cài đặt không có công tắc Chỉ trên máy; thẻ nhà cung cấp đám mây không bị khoá', () => {
    open();
    expect($('[data-key="privacy.localOnly"]')).toBeNull();
    expect($('.local-bar')).toBeNull();
    expect(document.querySelectorAll('.option-card.is-locked')).toHaveLength(0);
    expect(document.body.textContent).not.toMatch(/Local only|Locked/);
    history.replaceState(null, '', '#/settings'); render();
    expect($('[data-key="privacy.localOnly"]')).toBeNull();
    expect(document.body.textContent).not.toContain('Local only');
  });
  it('bấm thẻ nhà cung cấp đám mây: mở bản nháp ngay, không hỏi tắt Chỉ trên máy', () => {
    open();
    const card = $('[data-action="ai-provider"][data-slot="llm"][data-value="anthropic"]')!;
    onClick({ target: card, preventDefault() {}, stopPropagation() {} } as any);
    expect(modalTitle()).toBeNull();
    expect(ui.aiDraft).toMatchObject({ llm: 'anthropic' });
  });
  it('Lưu model cloud (cả model Hỏi đáp): lưu như model khác, model tóm tắt chạy bằng nó', async () => {
    open();
    const f = $('[data-form="ai"][data-slot="llm"]') as any;
    // jsdom không đặt form.model, form.chatModel theo name như trình duyệt: gán tay
    for (const k of ['model', 'chatOn', 'chatModel']) Object.defineProperty(f, k, { value: f.elements.namedItem(k), configurable: true });
    f.model.value = CLOUD; f.chatOn.checked = true; f.chatModel.value = HIDDEN;
    expect(saveAIForm(f)).toBe(true);
    expect(aiCfg().llm.model).toBe(CLOUD);
    expect(aiCfg().llm.chat).toEqual({ on: true, model: HIDDEN });
    expect(toasts().join(' ')).not.toContain('sends transcripts to ollama.com');
  });
});

describe('dữ liệu cũ có privacy.localOnly', () => {
  const old = (version: number, localOnly: boolean, model = CLOUD) => {
    const s: any = JSON.parse(JSON.stringify(fresh())); s.schemaVersion = version; s.settings.ai = defaultAI();
    s.settings.privacy = { localOnly, cloudSpeech: 'always', persistAsked: true, ...(version >= 8 && localOnly ? { blockedModel: 'old:cloud' } : {}) };
    s.settings.ai.llm = { ...s.settings.ai.llm, provider: 'ollama', model, chat: { on: true, model } };
    s.settings.ai.profiles = { ollama: { model, endpoint: '' } };
    return s;
  };
  it.each([[7, true], [7, false], [11, true], [11, false]])('v%s, localOnly %s: lên phiên bản mới, giữ model đã chọn, bỏ localOnly và blockedModel, giữ cloudSpeech', (version, on) => {
    const s = migrate(old(version as number, on as boolean));
    expect(s.schemaVersion).toBe(DATA_VERSION);
    expect(s.settings.ai!.llm.model).toBe(CLOUD);
    expect(s.settings.ai!.llm.chat).toEqual({ on: true, model: CLOUD });
    expect(s.settings.ai!.profiles.ollama.model).toBe(CLOUD);
    expect(s.settings.privacy).toEqual({ cloudSpeech: 'always', persistAsked: true });
  });
  it('localOnly: true với model Ollama -cloud: mở app rồi Tóm tắt thì gửi tới /api/chat', async () => {
    const { calls } = stubOllama();
    replaceState(migrate(old(11, true)));
    aiCfg().pstatus.ollama = { ok: true, models: [CLOUD], at: 1 };
    const n = state.notes[0]; n.enhanced = null;
    expect(enhance(n.id)).toBe(true);
    await vi.waitFor(() => expect(chatCalls(calls)).toHaveLength(1));
  });
  it('localOnly: true với Anthropic: Tóm tắt gọi nhà cung cấp, không ném local-only', async () => {
    const chat = mockCloud();
    replaceState(migrate(old(11, true)));
    useCloud('anthropic', 'claude-sonnet-5-5');
    const n = state.notes[0]; n.enhanced = null;
    await enhanceReal(n, aiCfg().llm);
    expect(chat).toHaveBeenCalledTimes(1);
    expect(n.enhanced).toMatchObject({ by: { provider: 'anthropic' } });
  });
  it('dữ liệu chưa migrate vẫn có localOnly: true trong kho: llmChat vẫn gửi (không còn đọc cờ này)', async () => {
    const { calls } = stubOllama();
    (privCfg() as any).localOnly = true;
    await llmChat({ messages: [{ role: 'user', content: 'x' }], use: { ...aiCfg().llm, model: CLOUD } });
    expect(chatCalls(calls)).toHaveLength(1);
  });
});

describe('Cài đặt › Chính sách quyền riêng tư', () => {
  it('mục Model AI trên mạng nói một sự thật, không nhắc công tắc', () => {
    const text = policyItems().find(([t]) => t === 'Online AI models')![1];
    expect(text).toBe('When you use an online model, transcripts, notes and text in screenshots are sent to the provider you choose.');
  });
});
