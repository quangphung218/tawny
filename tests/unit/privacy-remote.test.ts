import { freezeTime, mem, modalTitle, mountApp, toasts } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ollamaStream, stubChat, sumJSON } from './helpers/llm';
import { chatReal } from '../../src/ai/chat';
import { llmChat } from '../../src/ai/llm';
import { applyConnect, profileOf, testProvider, useFor } from '../../src/ai/providers';
import { enhance, enhanceReal } from '../../src/ai/summary';
import { aiCfg, LLM_PROVIDERS } from '../../src/config/ai';
import { defaultAI, isRemoteModel, remoteTagNames } from '../../src/config/defaults';
import { privCfg } from '../../src/config/privacy';
import { rec, replaceState, state, ui } from '../../src/core/state';
import { DATA_VERSION, migrate } from '../../src/data/migrate';
import { fresh } from '../../src/data/store';
import { onChange } from '../../src/events/forms';
import { render } from '../../src/router';
import { saveAIForm } from '../../src/screens/ai';
import { redoModal, sendChat } from '../../src/screens/editor';
import { enforceLocal, policyItems } from '../../src/screens/settings';
import { closeModal } from '../../src/overlays/modal';

/* #92: Ollama liệt kê model cloud (gpt-oss:120b-cloud…) cạnh model trên máy và chuyển request của chúng tới ollama.com.
   Chỉ trên máy đang bật thì model đó không chọn được, không chạy được; dữ liệu cũ đang chọn nó thì phải chọn lại. */
const ollama = LLM_PROVIDERS.find(p => p.id === 'ollama')!;
const CLOUD = 'gpt-oss:120b-cloud';
const HIDDEN = 'kimi-k2'; // remote nhưng tên không có hậu tố: chỉ /api/tags (remote_host) cho biết
const TAGS = { models: [{ name: 'qwen2.5:7b', size: 4_700_000_000 }, { name: CLOUD, remote_host: 'https://ollama.com:443', remote_model: 'gpt-oss:120b', size: 384 }, { name: HIDDEN, remote_host: 'https://ollama.com:443', size: 384 }] };
const lo = (on: boolean) => { privCfg().localOnly = on; };
const $ = (s: string) => document.querySelector<HTMLElement>(s);
/** fetch giả: /api/tags trả TAGS, /api/chat trả tóm tắt; ghi lại mọi URL đã gọi */
function stubOllama() { return stubChat(call => call.url.endsWith('/api/tags') ? new Response(JSON.stringify(TAGS), { status: 200 }) : ollamaStream(sumJSON('x'))); }
/** Như bấm Kết nối Ollama ở Model AI */
async function connectOllama() { const prof = profileOf(ollama); const r = await testProvider('llm', ollama, prof); applyConnect(ollama, r, prof.model); return r; }
const chatCalls = (calls: { url: string }[]) => calls.filter(c => c.url.endsWith('/api/chat'));

beforeEach(() => {
  freezeTime(); mem.clear(); mountApp();
  replaceState(fresh()); state.settings.onboarded = true; lo(true);
  aiCfg().llm.model = 'qwen2.5:7b';
  Object.assign(rec, { active: false, noteId: null });
  ui.noteTab = 'mine'; ui.viewVer = {}; ui.aiDraft = null;
});
afterEach(() => { closeModal(true); vi.clearAllTimers(); vi.useRealTimers(); });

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
    // Kết nối lỗi: pstatus bị ghi đè bằng lỗi
    applyConnect(ollama, { ok: false, error: 'Không gọi được' }, '');
    // Tóm tắt lỗi (markLLM ghi đè pstatus.ollama)
    lo(false); aiCfg().llm.model = 'qwen2.5:7b';
    stubChat(() => { throw new TypeError('Failed to fetch'); });
    await enhanceReal(state.notes[0], useFor('ollama', 'qwen2.5:7b'));
    expect(aiCfg().pstatus.ollama.ok).toBe(false);
    lo(true);
    const { calls } = stubOllama();
    await expect(llmChat({ messages: [{ role: 'user', content: 'x' }], use: useFor('ollama', HIDDEN) })).rejects.toMatchObject({ kind: 'local-only' });
    expect(calls).toHaveLength(0);
  });
});

describe('llmChat: Chỉ trên máy chặn trước mọi request', () => {
  it('model tóm tắt là model cloud: ném local-only, không gọi /api/chat', async () => {
    const { calls } = stubOllama();
    aiCfg().llm.model = CLOUD;
    await expect(llmChat({ messages: [{ role: 'user', content: 'Lời thoại bí mật' }] })).rejects.toMatchObject({ kind: 'local-only', model: CLOUD });
    expect(calls).toHaveLength(0);
  });
  it('thẻ LM Studio trỏ vào Ollama /v1 với model -cloud: cũng chặn, không gửi request', async () => {
    const { calls } = stubOllama();
    const use = { ...aiCfg().llm, provider: 'oai-local', model: CLOUD };
    await expect(llmChat({ messages: [{ role: 'user', content: 'x' }], use })).rejects.toMatchObject({ kind: 'local-only', provider: 'oai-local' });
    expect(calls).toHaveLength(0);
  });
  it('model Hỏi đáp (use) là model cloud: cũng chặn; Chỉ trên máy tắt thì gửi như cũ', async () => {
    const { calls } = stubOllama();
    const use = { ...aiCfg().llm, model: CLOUD };
    await expect(llmChat({ messages: [{ role: 'user', content: 'x' }], use })).rejects.toMatchObject({ kind: 'local-only' });
    expect(calls).toHaveLength(0);
    lo(false);
    await llmChat({ messages: [{ role: 'user', content: 'x' }], use });
    expect(chatCalls(calls)).toHaveLength(1);
  });
  it('nhà cung cấp đám mây (Thử lại trên bản tạo bằng Anthropic) cũng bị chặn khi Chỉ trên máy bật', async () => {
    const chat = vi.fn();
    (window as any).tawny = { platform: 'darwin', ai: { chat } };
    try {
      await expect(llmChat({ messages: [{ role: 'user', content: 'x' }], use: { provider: 'anthropic', model: 'claude-a' } })).rejects.toMatchObject({ kind: 'local-only', provider: 'anthropic' });
      expect(chat).not.toHaveBeenCalled();
    } finally { delete (window as any).tawny; }
  });
  it('model trên máy vẫn chạy khi Chỉ trên máy bật', async () => {
    const { calls } = stubOllama();
    await llmChat({ messages: [{ role: 'user', content: 'x' }] });
    expect(chatCalls(calls)).toHaveLength(1);
  });
});

describe('Tóm tắt, Hỏi đáp, Thử model khác với model cloud đã lưu', () => {
  it('Tóm tắt: hộp lỗi nói rõ model gửi tới ollama.com, không gửi gì, không ghi lỗi kết nối', async () => {
    const { calls } = stubOllama();
    aiCfg().llm.model = CLOUD; aiCfg().pstatus.ollama = { ok: true, models: ['qwen2.5:7b', CLOUD], at: 1 };
    await enhanceReal(state.notes[0], aiCfg().llm);
    expect(calls).toHaveLength(0);
    expect(modalTitle()).toBe('Couldn\'t summarize');
    expect($('#modal-root .modal')!.textContent).toContain(`Model ${CLOUD} sends the transcript to ollama.com, so it’s locked while Local only is on`);
    expect(aiCfg().pstatus.ollama.ok).toBe(true);
  });
  it('Hỏi đáp: bong bóng trả lời báo bị khoá, không gửi gì', async () => {
    const { calls } = stubOllama();
    aiCfg().llm.chat = { on: true, model: CLOUD };
    const n = state.notes[0]; n.chat = [{ role: 'me', text: 'Ai làm gì?' }];
    const bubble = document.createElement('div');
    await chatReal(n, 'Ai làm gì?', bubble);
    expect(calls).toHaveLength(0);
    expect(bubble.textContent).toContain('sends the transcript to ollama.com, so it’s locked while Local only is on');
  });
  it('Thử model khác: Chỉ trên máy bật thì không liệt kê model cloud; tắt thì ghi rõ gửi ra ngoài', () => {
    aiCfg().pstatus.ollama = { ok: true, models: ['qwen2.5:7b', CLOUD], at: 1 };
    redoModal(state.notes[0]);
    const names = () => [...document.querySelectorAll('#redo-list .redo-item')].map(b => b.textContent || '');
    expect(names().some(t => t.includes(CLOUD))).toBe(false);
    expect(names().some(t => t.includes('qwen2.5:7b'))).toBe(true);
    closeModal(true); lo(false);
    redoModal(state.notes[0]);
    expect(names().find(t => t.includes(CLOUD))).toContain('leaves device (ollama.com)');
  });
});

describe('Model AI: danh sách model', () => {
  const open = () => { history.replaceState(null, '', '#/settings/ai'); render(); };
  const opt = (v: string) => document.querySelector<HTMLOptionElement>(`#ai-llm-model option[value="${v}"]`)!;
  beforeEach(async () => { stubOllama(); await connectOllama(); });

  it('Chỉ trên máy bật: model cloud có nhãn gửi ra ngoài, bị khoá; số đếm không gọi chúng là trên máy', () => {
    open();
    expect(opt(CLOUD).disabled).toBe(true);
    expect(opt(CLOUD).textContent).toBe(`${CLOUD} · sends data out (ollama.com) · locked`);
    expect(opt(HIDDEN).disabled).toBe(true);
    expect(opt('qwen2.5:7b').disabled).toBe(false);
    expect($('[data-slot="llm"] [data-field="model"] label')!.textContent).toContain('1 model on device, 2 models on ollama.com');
  });
  it('Chỉ trên máy tắt: chọn được, vẫn ghi gửi ra ngoài; thanh luồng dữ liệu không ghi "chạy thật" cho model cloud', () => {
    lo(false); aiCfg().llm.model = CLOUD; open();
    expect(opt(CLOUD).disabled).toBe(false);
    expect(opt(CLOUD).textContent).toBe(`${CLOUD} · sends data out (ollama.com)`);
    const flow = $('[data-ai-note]')!.textContent!;
    expect(flow).toContain('sends transcripts to ollama.com');
    expect(flow).not.toContain('live');
  });
  it('Lưu model cloud khi Chỉ trên máy bật: từ chối, không đổi cấu hình (cả model Hỏi đáp)', () => {
    open();
    const f = $('[data-form="ai"][data-slot="llm"]') as any;
    // jsdom không đặt form.model, form.chatModel theo name như trình duyệt: gán tay
    for (const k of ['model', 'chatOn', 'chatModel']) Object.defineProperty(f, k, { value: f.elements.namedItem(k), configurable: true });
    opt(CLOUD).disabled = false; f.model.value = CLOUD;
    expect(saveAIForm(f)).toBe(false);
    expect(aiCfg().llm.model).toBe('qwen2.5:7b');
    expect(toasts().join(' ')).toContain(`${CLOUD} sends transcripts to ollama.com`);
    f.model.value = 'qwen2.5:7b'; f.chatOn.checked = true;
    const co = document.querySelector<HTMLOptionElement>(`#ai-chat-model option[value="${CLOUD}"]`)!; co.disabled = false; f.chatModel.value = CLOUD;
    expect(saveAIForm(f)).toBe(false);
    expect(aiCfg().llm.chat?.model || '').not.toBe(CLOUD);
  });
});

describe('dữ liệu cũ đang chọn model cloud', () => {
  const v7 = (localOnly: boolean, model = CLOUD) => {
    const s: any = JSON.parse(JSON.stringify(fresh())); s.schemaVersion = 7; s.settings.ai = defaultAI();
    s.settings.privacy = { localOnly, cloudSpeech: 'ask', persistAsked: false };
    s.settings.ai.llm = { ...s.settings.ai.llm, provider: 'ollama', model, chat: { on: true, model } };
    s.settings.ai.profiles = { ollama: { model, endpoint: '' } };
    return s;
  };
  it('migration v8: Chỉ trên máy bật thì bỏ chọn ở Tóm tắt, Hỏi đáp, hồ sơ và ghi blockedModel', () => {
    const s = migrate(v7(true));
    expect(s.schemaVersion).toBe(DATA_VERSION);
    expect(s.settings.ai!.llm.model).toBe('');
    expect(s.settings.ai!.llm.chat).toEqual({ on: false, model: '' });
    expect(s.settings.ai!.profiles.ollama.model).toBe('');
    expect(s.settings.privacy!.blockedModel).toBe(CLOUD);
  });
  it('migration v8: Chỉ trên máy tắt, hay model trên máy, thì giữ nguyên', () => {
    expect(migrate(v7(false)).settings.ai!.llm.model).toBe(CLOUD);
    const s = migrate(v7(true, 'qwen2.5:7b'));
    expect(s.settings.ai!.llm.model).toBe('qwen2.5:7b');
    expect(s.settings.privacy!.blockedModel).toBeUndefined();
  });
  it('mở Tóm tắt sau migration: hộp chọn model nói lý do, không gửi gì', () => {
    const { calls } = stubOllama();
    replaceState(migrate(v7(true)));
    enhance(state.notes[0].id);
    // Hộp "Chưa có AI" (#65) chỉ dò danh sách model của Ollama/LM Studio trên máy, không gửi nội dung cuộc họp
    expect(chatCalls(calls)).toHaveLength(0);
    expect(calls.every(c => /\/api\/tags$|\/v1\/models$/.test(c.url))).toBe(true);
    expect(modalTitle()).toBe('No AI set up for summaries');
    expect($('#modal-root .modal')!.textContent).toContain(`Model ${CLOUD} runs on the ollama.com server, so it was deselected when Local only was turned on`);
    closeModal(true);
    sendChat(state.notes[0].id, 'Ai làm gì?');
    expect(modalTitle()).toBe('No summary model selected');
    expect(chatCalls(calls)).toHaveLength(0);
  });
  it('bật Chỉ trên máy (enforceLocal) bỏ chọn model cloud, báo một câu; ô model ở Model AI nói lý do; tắt lại thì hết báo', async () => {
    stubOllama(); await connectOllama();
    lo(false); Object.assign(aiCfg().llm, { provider: 'ollama', model: CLOUD });
    lo(true); enforceLocal();
    expect(aiCfg().llm.model).toBe('');
    expect(state.settings.privacy!.blockedModel).toBe(CLOUD);
    expect(toasts().join(' ')).toContain(`Deselected ${CLOUD} because it runs on ollama.com`);
    history.replaceState(null, '', '#/settings/ai'); render();
    expect($('#ai-llm-model-hint')!.textContent).toContain('was deselected when Local only was turned on');
    const t = $('[data-key="privacy.localOnly"]') as HTMLInputElement; t.checked = false;
    onChange({ target: t } as any);
    expect(state.settings.privacy!.blockedModel).toBeUndefined();
  });
});

describe('chữ ở Cài đặt › Chính sách quyền riêng tư đúng với model đang dùng', () => {
  const text = () => policyItems().find(([t]) => t === 'Online AI models')![1];
  it.each([[true, CLOUD], [true, 'qwen2.5:7b'], [false, CLOUD], [false, 'qwen2.5:7b']])('Chỉ trên máy %s, model %s', async (on, model) => {
    lo(on as boolean); aiCfg().llm.model = model as string;
    const { calls } = stubOllama();
    const sent = await llmChat({ messages: [{ role: 'user', content: 'x' }] }).then(() => true, () => false);
    if (text().includes('No transcripts, notes or screenshot text are sent anywhere')) {
      // Câu hứa không gửi gì: không request nào tới model chạy ở máy khác
      expect(on).toBe(true);
      if (isRemoteModel(aiCfg(), 'ollama', model as string)) { expect(sent).toBe(false); expect(calls).toHaveLength(0); }
    } else expect(text()).toContain('transcripts, notes and text in screenshots are sent to the provider you choose');
  });
});
