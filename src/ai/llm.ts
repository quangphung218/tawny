import { aiCfg, LLM_PROVIDERS } from '../config/ai';
import { CLI_DEFAULT_MODEL, isCli, isCloud, isRemoteModel } from '../config/defaults';
import { privCfg } from '../config/privacy';
import { chatCli } from './cli';
import { chatCloud } from './cloud';
import { chatRequest } from './http';
import { llmBase } from './providers';

/** Lỗi khi gọi model: Error kèm các trường mà chỗ ném gắn thêm bằng Object.assign (llm.ts, cloud.ts, http.ts, summary.ts). */
export type LlmError = Error & { kind?: string; status?: number; body?: string; cloud?: boolean; received?: number; text?: string; kept?: number; chunks?: number };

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
  // CLI agent trên máy (#213): tiến trình chính chạy CLI, prompt qua stdin. "Mặc định của CLI" thì không gửi model.
  if (isCli(c.provider)) return chatCli({ provider: c.provider, model: c.model === CLI_DEFAULT_MODEL ? '' : c.model, messages }, { signal, onToken });
  // Chỉ nhà cung cấp đám mây tự thử lại khi quá tải (ở tiến trình chính); Ollama, LM Studio giữ như cũ
  if (cloud) return chatCloud({ provider: c.provider, model: c.model, messages, json, temperature: c.temperature }, { signal, onToken, onRetry });
  const body = isOllama ? { model: c.model, messages, stream: true, options: { temperature: c.temperature, num_ctx: numCtx }, ...(json ? { format: 'json' } : {}) }
    : { model: c.model, messages, stream: true, temperature: c.temperature };
  let res;
  try { res = await chatRequest(base, isOllama, body, signal); }
  catch (e) { if (signal && signal.aborted) throw e; throw Object.assign(new Error('net'), { kind: 'net' }); }
  if (!res.ok) { const t = (await res.text().catch(() => '')).slice(0, 240); throw Object.assign(new Error('http'), { kind: 'http', status: res.status, body: t }); }
  const reader = res.body.getReader(); const dec = new TextDecoder(); let buf = ''; let out = ''; let end: '' | 'stop' | 'length' | 'filtered' = '';
  /* Server báo lỗi giữa stream đã trả 200 (#85): Ollama gửi dòng {"error":"…"} khi model runner dừng, tràn ngữ cảnh hay bị gỡ;
     API tương thích OpenAI gửi data: {"error":{"message":…}}. Ném lỗi kind 'stream', không trả phần đã nhận như câu trả lời đủ. */
  const streamFail = (err: any) => { const msg = typeof err === 'string' ? err : (err && typeof err.message === 'string' ? err.message : JSON.stringify(err)); throw Object.assign(new Error('stream'), { kind: 'stream', body: String(msg).slice(0, 240), received: out.length }); };
  const finish = (reason: unknown) => { if (!end || end === 'stop') end = reason === 'length' ? 'length' : reason === 'content_filter' ? 'filtered' : 'stop'; };
  const take = (raw: string) => {
    const line = raw.trim(); if (!line) return;
    let j: any = null;
    if (isOllama) { try { j = JSON.parse(line); } catch (e) { /* dòng chưa đủ */ } }
    else if (line.startsWith('data:')) { const d = line.slice(5).trim(); if (d === '[DONE]') return; try { j = JSON.parse(d); } catch (e) { /* bỏ qua */ } }
    if (!j) return;
    if (j.error) streamFail(j.error);
    let piece = '';
    if (isOllama) { piece = (j.message && j.message.content) || ''; if (j.done === true) finish(j.done_reason); }
    else { const ch = j.choices && j.choices[0]; piece = (ch && ch.delta && ch.delta.content) || ''; if (ch && ch.finish_reason) finish(ch.finish_reason); }
    if (piece) { out += piece; if (onToken) onToken(piece, out); }
  };
  for (;;) {
    const { value, done } = await reader.read(); if (done) break;
    buf += dec.decode(value, { stream: true }); const parts = buf.split('\n'); buf = parts.pop() ?? '';
    try { parts.forEach(take); } catch (e) { reader.cancel().catch(() => {}); throw e; }
  }
  // Server không kết thúc bằng xuống dòng: dòng cuối còn trong buf
  take(buf + dec.decode());
  // Stream đóng mà không có done:true (Ollama) hay finish_reason (API tương thích OpenAI): câu trả lời chưa xong, không lưu như đã xong.
  // done_reason/finish_reason 'length': model dừng vì chạm trần độ dài, câu trả lời bị cắt.
  if (!end) throw Object.assign(new Error('incomplete'), { kind: 'incomplete', received: out.length });
  if (end !== 'stop') throw Object.assign(new Error(end), { kind: end, received: out.length });
  return out;
}
