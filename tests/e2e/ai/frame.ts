import { expect, type Page } from '@playwright/test';
import { CHAT_ANSWER, CHAT_SYS, LMSTUDIO, LMSTUDIO_MODELS, OLLAMA, OLLAMA_MODELS, summaryOf, toastWith } from './helpers';

/* Dùng chung cho T101 (tests/e2e/ai/save-layout.spec.ts và ảnh trước/sau ở tests/e2e/evidence/t101-save-layout.spec.ts):
   kết nối một nhà cung cấp ở khối Tóm tắt và hỏi đáp của màn Model AI, chọn model rồi Lưu, và đo khung app desktop.
   Nhà cung cấp đám mây: cầu nối desktop giả (window.cuNot), ai.connect gọi đúng API liệt kê model mà electron/cloud-models.ts gọi,
   page.route trả danh sách giả; ai.chat (tóm tắt, hỏi đáp qua tiến trình chính, electron/cloud-chat.ts) trả chữ giả từng mẩu hoặc
   loại lỗi, ghi lại request vào window.__aiChat. Ollama, LM Studio: page.route giả server trên máy. Không gọi mạng thật, không dùng key thật. */

type Cloud = { url: string; list: (ids: string[]) => unknown };
/** API liệt kê model của từng nhà cung cấp đám mây và dạng trả về */
const CLOUD: Record<string, Cloud> = {
  gemini: { url: 'https://generativelanguage.googleapis.com/v1beta/models', list: ids => ({ models: ids.map(id => ({ name: 'models/' + id })) }) },
  openai: { url: 'https://api.openai.com/v1/models', list: ids => ({ object: 'list', data: ids.map(id => ({ id, object: 'model' })) }) },
  anthropic: { url: 'https://api.anthropic.com/v1/models', list: ids => ({ data: ids.map(id => ({ id, type: 'model' })), has_more: false }) },
};
export const isCloud = (id: string) => id in CLOUD;

export type Provider = { id: string; name: string; model: string; models: string[] };
export const GEMINI: Provider = { id: 'gemini', name: 'Google', model: 'gemini-2.5-flash', models: ['gemini-2.5-flash', 'gemini-2.5-pro'] };
export const PROVIDERS: Provider[] = [
  GEMINI,
  { id: 'openai', name: 'OpenAI', model: 'gpt-4o-mini', models: ['gpt-4o', 'gpt-4o-mini'] },
  { id: 'anthropic', name: 'Anthropic', model: 'claude-sonnet-5-5', models: ['claude-haiku-5-5', 'claude-sonnet-5-5'] },
  { id: 'ollama', name: 'Ollama', model: OLLAMA_MODELS[0], models: OLLAMA_MODELS },
  { id: 'oai-local', name: 'LM Studio', model: LMSTUDIO_MODELS[0], models: LMSTUDIO_MODELS },
];
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' };

/** Tóm tắt/hỏi đáp giả của tiến trình chính: `fail` thì mọi lần gọi trả loại lỗi đó; không thì trả JSON tóm tắt của model
    (summaryOf) hay câu trả lời CHAT_ANSWER, gửi từng mẩu cách nhau `delay` ms. */
export type FakeChat = { fail?: { kind: string; status?: number }; delay?: number };
/** Request mà app gửi sang ai.chat (window.__aiChat) */
export type AiChatCall = { id: number; provider: string; model: string; json: boolean; temperature?: number; roles: string[]; last: string; hasKey: boolean };
export const aiChatCalls = (page: Page) => page.evaluate(() => ((window as any).__aiChat || []) as AiChatCall[]);

/** Cầu nối desktop giả, gọi trước openApp: ai.connect gọi API liệt kê model (page.route bắt), key giữ trong bộ nhớ của trang */
export async function fakeCloudDesktop(page: Page, chat: FakeChat = {}) {
  await page.context().addInitScript(({ urls, chat, summary, answer, chatSys }: { urls: Record<string, string>; chat: FakeChat; summary: string; answer: string; chatSys: string }) => {
    const w = window as any; const keys: Record<string, string> = {};
    const hint = (k: string) => '••••' + k.slice(-4);
    const calls: AiChatCall[] = []; w.__aiChat = calls;
    const pause = (ms: number) => new Promise(r => setTimeout(r, ms));
    w.cuNot = {
      platform: 'darwin', whisper: null, askMicrophone: async () => true,
      ai: {
        async connect(provider: string, key?: string) {
          const k = key || keys[provider]; if (!k) return { ok: false, kind: 'nokey', hint: '' };
          const r = await fetch(urls[provider], { headers: { 'x-test-key': k } });
          if (!r.ok) return { ok: false, kind: 'server', status: r.status, hint: '' };
          const j = await r.json(); const list = j.models || j.data || [];
          if (key) keys[provider] = key;
          return { ok: true, models: list.map((m: any) => String(m.id || m.name).replace(/^models\//, '')).sort(), hint: hint(k), stored: true };
        },
        async chat(id: number, req: any, onText: (p: string) => void, key?: string) {
          const msgs = req.messages || [];
          calls.push({ id, provider: req.provider, model: req.model, json: !!req.json, temperature: req.temperature, roles: msgs.map((m: any) => m.role), last: String(msgs[msgs.length - 1]?.content || ''), hasKey: !!key });
          if (chat.fail) return { ok: false, ...chat.fail };
          const sys = String(msgs[0]?.content || '');
          const text = new RegExp(chatSys).test(sys) ? answer : summary.split('{model}').join(req.model);
          for (let i = 0; i < text.length; i += 6) { await pause(chat.delay ?? 50); onText(text.slice(i, i + 6)); }
          return { ok: true, text };
        },
        abortChat() {},
      },
      secrets: {
        available: () => true,
        has: (id: string) => ({ has: !!keys[id], hint: keys[id] ? hint(keys[id]) : '' }),
        set: (id: string, v: string) => { keys[id] = v; return true; },
        delete: (id: string) => { delete keys[id]; },
      },
    };
  }, { urls: Object.fromEntries(Object.entries(CLOUD).map(([k, v]) => [k, v.url])), chat, summary: JSON.stringify(summaryOf('{model}')), answer: CHAT_ANSWER, chatSys: CHAT_SYS.source });
}

/** Giả API liệt kê model: nhà cung cấp `p` trả p.models, các nhà cung cấp đám mây khác trả danh sách rỗng */
export async function fakeModelEndpoints(page: Page, p: Provider) {
  for (const [id, cl] of Object.entries(CLOUD)) {
    await page.route(cl.url + '**', r => r.fulfill({ status: 200, headers: CORS, json: cl.list(id === p.id ? p.models : []) }));
  }
  await page.route(OLLAMA + '/**', r => r.fulfill({ status: 200, headers: CORS, json: { models: OLLAMA_MODELS.map(name => ({ name, model: name })) } }));
  await page.route(LMSTUDIO + '/**', r => r.fulfill({ status: 200, headers: CORS, json: { object: 'list', data: LMSTUDIO_MODELS.map(id => ({ id, object: 'model' })) } }));
}

export const llmSlot = (page: Page) => page.locator('section.ai-slot[aria-labelledby="ai-llm-title"]');

/** Màn Model AI › Tóm tắt và hỏi đáp: chọn `p`, Kết nối, bấm nhãn "Model", chọn p.model rồi Lưu; chờ thông báo Đang dùng.
    Bấm nhãn là cách người dùng hay làm, trình duyệt focus vào select ẩn phía sau combobox (core/select.ts). */
export async function connectPickSave(page: Page, p: Provider) {
  await page.goto('/#/ai');
  const slot = llmSlot(page);
  await slot.locator(`[data-action="ai-provider"][data-value="${p.id}"]`).click();
  if (isCloud(p.id)) await page.locator('#ai-llm-key').fill(`test-key-${p.id}-0000`);
  await slot.locator('[data-action="ai-test"]').click();
  await expect(page.locator('select#ai-llm-model')).toBeEnabled();

  await page.locator('label[for="ai-llm-model"]').click();
  await expect(page.locator('#ai-llm-model-cb')).toBeFocused();
  await page.locator('#ai-llm-model-cb').click();
  await page.locator('.sel-pop[role="listbox"]').getByRole('option', { name: p.model, exact: true }).click();
  await expect(page.locator('select#ai-llm-model')).toHaveValue(p.model);

  await slot.locator('button[type="submit"]').click();
  await expect(toastWith(page, `Now using ${p.name}.`)).toBeVisible();
}

/** Khung app desktop: trang đã cuộn bao nhiêu, còn bao nhiêu phần thừa để cuộn tới, vị trí trên/dưới của thanh bên và vùng nội dung */
export function appFrame(page: Page) {
  return page.evaluate(() => {
    const se = document.scrollingElement as HTMLElement;
    const box = (s: string) => { const r = document.querySelector(s)!.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom) }; };
    return { scrollTop: se.scrollTop, overflow: se.scrollHeight - se.clientHeight, sidebar: box('.sidebar'), main: box('.main') };
  });
}
/** Thanh bên và vùng nội dung phủ từ đỉnh tới đáy cửa sổ, trang không cuộn và không có phần thừa để cuộn tới */
export async function expectFrameIntact(page: Page) {
  const full = { top: 0, bottom: page.viewportSize()!.height };
  expect(await appFrame(page)).toEqual({ scrollTop: 0, overflow: 0, sidebar: full, main: full });
}
