import { aiCfg, LLM_PROVIDERS } from '../config/ai';
import { isCloud, isRemoteModel } from '../config/defaults';
import { privCfg } from '../config/privacy';
import { chatCloud } from './cloud';
import { chatRequest } from './http';
import { llmBase } from './providers';

/* ---------- Ngữ cảnh của Ollama ----------
   Ollama mặc định 4096 token ngữ cảnh và tự cắt phần đầu prompt khi vượt, không báo lỗi (docs.ollama.com/faq).
   Mỗi request đặt options.num_ctx theo độ dài prompt. Làm tròn lên luỹ thừa 2 vì đổi num_ctx thì Ollama nạp lại model.
   Trần 16K: KV cache của model 7–8B cỡ 1–2 GB, vừa máy 16 GB. Vượt trần thì không gửi mà báo lỗi kind 'ctx'.
   Nhà cung cấp đám mây dùng cùng trần: lời thoại dài đã được chia phần và gộp trong summary.ts, phần còn lại
   (Ghi chú tay rất dài) chặn trước khi gửi để không tốn phí cho một request mà model có thể từ chối. */
// Không có tokenizer của model: ước lượng thận trọng, tiếng Việt có dấu thường 2–3 ký tự một token
export const CHARS_PER_TOKEN = 2;
// Chừa cho câu trả lời (JSON tóm tắt, câu trả lời hỏi đáp)
export const REPLY_TOKENS = 2048;
export const NUM_CTX_MIN = 4096;
export const NUM_CTX_MAX = 16384;
/** Số ký tự prompt tối đa để vừa NUM_CTX_MAX, cho phần chia đoạn trong summary.ts. */
export const PROMPT_CHARS_MAX = (NUM_CTX_MAX - REPLY_TOKENS) * CHARS_PER_TOKEN;

/** Token ước lượng của prompt; mỗi tin nhắn cộng thêm vài token cho khuôn chat. */
export function promptTokens(messages: any[]) { return Math.ceil(messages.reduce((s, m) => s + String(m.content || '').length, 0) / CHARS_PER_TOKEN) + messages.length * 8; }
/** num_ctx cho Ollama: 4096, 8192 hoặc 16384; 0 nếu prompt cộng phần trả lời vượt trần. */
export function numCtxFor(messages: any[]) {
  const need = promptTokens(messages) + REPLY_TOKENS;
  if (need > NUM_CTX_MAX) return 0;
  let n = NUM_CTX_MIN; while (n < need) n *= 2;
  return n;
}

/* ---------- Gọi model: Ollama, API tương thích OpenAI trên máy, hoặc nhà cung cấp đám mây qua tiến trình chính ---------- */
export async function llmChat({ messages, json = false, onToken, onRetry, signal, use }: { messages: any[]; json?: boolean; onToken?: (piece: string, all: string) => void; onRetry?: (attempt: number, max: number) => void; signal?: AbortSignal; use?: any }) {
  const c = use || aiCfg().llm; const base = use ? String(use.endpoint || (LLM_PROVIDERS.find(x => x.id === use.provider) || {} as any).endpoint || '').trim().replace(/\/+$/, '') : llmBase(); const isOllama = c.provider === 'ollama';
  const cloud = isCloud('llm', c.provider);
  // Chỉ trên máy (#92): model Ollama chạy ở ollama.com không được nhận lời thoại. Chặn trước mọi request, kể cả khi model
  // đến từ hộp Thử model khác hay model Hỏi đáp (use). Nhà cung cấp đám mây đã bị chặn khi chọn (events/click.ts).
  if (privCfg().localOnly && (cloud || isRemoteModel(aiCfg(), c.provider, c.model))) throw Object.assign(new Error('local-only'), { kind: 'local-only', model: c.model, provider: c.provider });
  // API tương thích OpenAI không có tham số ngữ cảnh theo request: độ dài ngữ cảnh đặt lúc nạp model ở server
  const numCtx = isOllama || cloud ? numCtxFor(messages) : 0;
  if ((isOllama || cloud) && !numCtx) throw Object.assign(new Error('ctx'), { kind: 'ctx', tokens: promptTokens(messages) + REPLY_TOKENS, max: NUM_CTX_MAX });
  // Chỉ nhà cung cấp đám mây tự thử lại khi quá tải (ở tiến trình chính); Ollama, LM Studio giữ như cũ
  if (cloud) return chatCloud({ provider: c.provider, model: c.model, messages, json, temperature: c.temperature }, { signal, onToken, onRetry });
  const body = isOllama ? { model: c.model, messages, stream: true, options: { temperature: c.temperature, num_ctx: numCtx }, ...(json ? { format: 'json' } : {}) }
    : { model: c.model, messages, stream: true, temperature: c.temperature };
  let res;
  try { res = await chatRequest(base, isOllama, body, signal); }
  catch (e) { if (signal && signal.aborted) throw e; throw Object.assign(new Error('net'), { kind: 'net' }); }
  if (!res.ok) { const t = (await res.text().catch(() => '')).slice(0, 240); throw Object.assign(new Error('http'), { kind: 'http', status: res.status, body: t }); }
  const reader = res.body.getReader(); const dec = new TextDecoder(); let buf = ''; let out = '';
  const take = (raw: string) => {
    const line = raw.trim(); if (!line) return;
    let piece = '';
    if (isOllama) { try { const j = JSON.parse(line); piece = (j.message && j.message.content) || ''; } catch (e) { /* dòng chưa đủ */ } }
    else if (line.startsWith('data:')) { const d = line.slice(5).trim(); if (d === '[DONE]') return; try { const j = JSON.parse(d); piece = (j.choices && j.choices[0] && j.choices[0].delta && j.choices[0].delta.content) || ''; } catch (e) { /* bỏ qua */ } }
    if (piece) { out += piece; if (onToken) onToken(piece, out); }
  };
  for (;;) {
    const { value, done } = await reader.read(); if (done) break;
    buf += dec.decode(value, { stream: true }); const parts = buf.split('\n'); buf = parts.pop();
    parts.forEach(take);
  }
  // Server không kết thúc bằng xuống dòng: dòng cuối còn trong buf
  take(buf + dec.decode());
  return out;
}
