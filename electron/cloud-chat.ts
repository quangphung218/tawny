/* Tóm tắt và hỏi đáp qua nhà cung cấp đám mây, chạy ở tiến trình chính (key không qua renderer).
   Module thuần, không import 'electron': fetch truyền vào để test bằng mock, không gọi mạng thật.
   Kết quả chỉ có văn bản model trả về hoặc loại lỗi + mã HTTP, không bao giờ chứa key hay body thô.
   OpenAI: POST /v1/chat/completions (SSE) · Anthropic: POST /v1/messages (SSE) · Google: models/{model}:streamGenerateContent?alt=sse */

import type { FetchImpl } from './cloud-models.js';

export type ChatMessage = { role: 'system' | 'user' | 'assistant'; content: string };
export interface ChatRequest { provider: string; model: string; messages: ChatMessage[]; json?: boolean; temperature?: number }
/** timeout: máy chủ im lặng quá ngưỡng (không phải lỗi mạng). incomplete: stream đóng mà không có dấu kết thúc.
    length: model dừng vì chạm trần độ dài câu trả lời. filtered: nhà cung cấp dừng câu trả lời vì bộ lọc nội dung.
    received: số ký tự đã nhận trước khi dừng. */
export const CHAT_FAIL_KINDS = ['auth', 'quota', 'net', 'server', 'busy', 'ctx', 'model', 'unsupported', 'timeout', 'incomplete', 'length', 'filtered'] as const;
export type ChatFail = { ok: false; kind: typeof CHAT_FAIL_KINDS[number]; status?: number; received?: number };
export type ChatResult = { ok: true; text: string } | ChatFail;
/** Thử lại khi máy chủ quá tải: tối đa `max` lần, chờ luỹ thừa từ `baseMs` (có jitter) không quá `capMs` mỗi lần, tổng không quá `totalMs`. */
export interface RetryPolicy { max: number; baseMs: number; capMs: number; totalMs: number }
export interface RetryInfo { attempt: number; max: number; status?: number; delayMs: number }
/** timeoutMs: thời gian im lặng tối đa (chờ phần đầu, và giữa hai mẩu stream). maxMs: trần tổng của cả lời gọi, chỉ để chặn stream không bao giờ kết thúc. */
export interface ChatOpts { signal?: AbortSignal; onText?: (piece: string) => void; timeoutMs?: number; maxMs?: number; retry?: Partial<RetryPolicy>; onRetry?: (info: RetryInfo) => void }

/* Hết giờ tính theo lúc im lặng, không theo tổng thời gian (#84): câu trả lời dài (4096 token, model suy luận) có thể stream
   quá 2 phút mà vẫn lành. Model suy luận có thể nghĩ hơn một phút trước mẩu đầu tiên nên ngưỡng im lặng để 120 giây. */
export const IDLE_TIMEOUT_MS = 120_000;
export const MAX_TOTAL_MS = 10 * 60_000;
/* Mã lỗi tạm thời mà tài liệu từng nhà khuyên thử lại với exponential backoff:
   OpenAI 429 (rate limit, không phải insufficient_quota), 500, 503 server_is_overloaded (developers.openai.com/api/docs/guides/error-codes);
   Anthropic 429, 500, 504, 529 overloaded_error (platform.claude.com/docs/en/api/errors);
   Google 429 RESOURCE_EXHAUSTED, 500, 503 UNAVAILABLE, 504 (ai.google.dev/gemini-api/docs/troubleshooting).
   408 (hết giờ phía máy chủ) và 502 (cổng trung gian) cùng loại. Không thử lại 400, 401, 403, 404. */
export const RETRY_DEFAULT: RetryPolicy = { max: 3, baseMs: 1000, capMs: 8000, totalMs: 30_000 };
const RETRY_STATUS = new Set([408, 429, 500, 502, 503, 504, 529]);
// Máy chủ quá tải hoặc gặp sự cố: hết lượt thử lại thì báo 'busy' (câu tiếng Việt gợi ý đợi hoặc đổi model) thay vì 'server'
const BUSY_STATUS = new Set([500, 502, 503, 504, 529]);
// 429 do hết hạn mức chứ không phải gọi quá nhanh: OpenAI insufficient_quota, Google hạn mức theo ngày (quota_exceeded, quotaId …PerDay…),
// Anthropic chạm trần chi tiêu. Thử lại không giúp gì nên báo ngay.
export const QUOTA_RE = /insufficient_quota|quota_exceeded|PerDay|spend[ _](limit|cap)/i;
// Anthropic bắt buộc max_tokens; 4096 là trần đầu ra của mọi model Claude và đủ cho JSON tóm tắt
const ANTHROPIC_MAX_TOKENS = 4096;
const ANTHROPIC_VERSION = '2023-06-01';
// Chỉ giữ một đoạn body lỗi để phân loại, không giữ nguyên
export const ERROR_BODY_MAX = 2000;
// Nội dung vượt ngữ cảnh model: OpenAI context_length_exceeded, Anthropic "prompt is too long", Google "input token count … exceeds"
const CTX_RE = /context_length|context length|prompt is too long|input token count|exceeds the maximum number of tokens|too many tokens/i;
// Tham số model không nhận (400): bỏ tham số đó rồi gửi lại một lần. Model suy luận của OpenAI và Claude mới không nhận temperature.
const OPTIONAL_PARAMS = ['temperature', 'response_format'] as const;

/** Kiểm tra dữ liệu từ renderer; sai dạng thì null. */
export function parseChatRequest(raw: unknown): ChatRequest | null {
  const r = raw as Record<string, unknown> | null;
  if (!r || typeof r !== 'object') return null;
  if (typeof r.provider !== 'string' || !r.provider || typeof r.model !== 'string' || !r.model) return null;
  if (!Array.isArray(r.messages) || !r.messages.length) return null;
  const messages: ChatMessage[] = [];
  for (const m of r.messages as Array<Record<string, unknown>>) {
    if (!m || (m.role !== 'system' && m.role !== 'user' && m.role !== 'assistant') || typeof m.content !== 'string') return null;
    messages.push({ role: m.role, content: m.content });
  }
  const temperature = typeof r.temperature === 'number' && Number.isFinite(r.temperature) ? r.temperature : undefined;
  return { provider: r.provider, model: r.model, messages, json: r.json === true, ...(temperature === undefined ? {} : { temperature }) };
}

/* ---------- Dựng request theo từng nhà cung cấp ---------- */
/** end: dấu kết thúc của nhà cung cấp. 'length': chạm trần số token đầu ra; 'filtered': bộ lọc nội dung dừng câu trả lời. */
type End = 'stop' | 'length' | 'filtered';
type Delta = { text?: string; fail?: ChatFail; end?: End };
/** Đổi mã kết thúc của nhà cung cấp ra End; null/rỗng là chưa kết thúc. Mã lạ tính là xong (stop) chỉ khi nằm trong `ok`. */
const endOf = (reason: unknown, ok: string[], length: string, filtered?: string[]): End | undefined => {
  if (typeof reason !== 'string' || !reason) return undefined;
  if (reason === length) return 'length';
  if (ok.includes(reason)) return 'stop';
  return !filtered || filtered.includes(reason) ? 'filtered' : 'stop';
};
// OpenAI: stop, length, content_filter, tool_calls, function_call (developers.openai.com/api/reference/resources/chat)
const openaiEnd = (r: unknown) => endOf(r, ['stop', 'tool_calls', 'function_call'], 'length', ['content_filter']);
// Anthropic: end_turn, max_tokens, stop_sequence, tool_use, pause_turn, refusal (platform.claude.com/docs/en/api/handling-stop-reasons)
const anthropicEnd = (r: unknown) => endOf(r, ['end_turn', 'stop_sequence', 'tool_use', 'pause_turn'], 'max_tokens', ['refusal']);
// Google: STOP, MAX_TOKENS; mọi mã khác (SAFETY, RECITATION, BLOCKLIST, PROHIBITED_CONTENT, SPII, OTHER…) là bị chặn hoặc dừng bất thường
const geminiEnd = (r: unknown) => endOf(r, ['STOP'], 'MAX_TOKENS');
interface Built { url: string; headers: Record<string, string>; body: Record<string, unknown>; delta: (j: any) => Delta }

const systemText = (ms: ChatMessage[]) => ms.filter(m => m.role === 'system').map(m => m.content).join('\n\n');
/** Lượt hội thoại (bỏ system). Anthropic và Google đòi lượt đầu là user: bỏ các lượt assistant đứng đầu. */
function turns(ms: ChatMessage[]) {
  const t = ms.filter(m => m.role !== 'system');
  while (t.length && t[0].role === 'assistant') t.shift();
  return t;
}

/** Lỗi Anthropic báo trong stream SSE (sau khi đã trả 200): loại và mã HTTP tương ứng để quyết định thử lại. */
function anthropicFail(type: unknown): ChatFail {
  if (type === 'authentication_error' || type === 'permission_error') return { ok: false, kind: 'auth' };
  if (type === 'rate_limit_error') return { ok: false, kind: 'quota', status: 429 };
  if (type === 'overloaded_error') return { ok: false, kind: 'busy', status: 529 };
  if (type === 'api_error') return { ok: false, kind: 'busy', status: 500 };
  return { ok: false, kind: 'server' };
}

function build(req: ChatRequest, key: string, omit: Set<string>): Built | null {
  const temp = req.temperature !== undefined && !omit.has('temperature') ? { temperature: req.temperature } : {};
  const system = systemText(req.messages);
  switch (req.provider) {
    case 'openai':
      return {
        url: 'https://api.openai.com/v1/chat/completions',
        headers: { Authorization: `Bearer ${key}` },
        body: { model: req.model, messages: req.messages, stream: true, ...temp, ...(req.json && !omit.has('response_format') ? { response_format: { type: 'json_object' } } : {}) },
        delta: j => j?.error ? { fail: { ok: false, kind: 'server' } } : { text: j?.choices?.[0]?.delta?.content, end: openaiEnd(j?.choices?.[0]?.finish_reason) },
      };
    case 'anthropic':
      return {
        url: 'https://api.anthropic.com/v1/messages',
        headers: { 'x-api-key': key, 'anthropic-version': ANTHROPIC_VERSION },
        body: { model: req.model, max_tokens: ANTHROPIC_MAX_TOKENS, stream: true, ...(system ? { system } : {}), messages: turns(req.messages).map(m => ({ role: m.role, content: m.content })), ...temp },
        delta: j => {
          if (j?.type === 'error') return { fail: anthropicFail(j.error?.type) };
          if (j?.type === 'content_block_delta' && j.delta?.type === 'text_delta') return { text: j.delta.text };
          // stop_reason nằm ở message_delta, message_stop là sự kiện cuối của một câu trả lời đủ
          if (j?.type === 'message_delta') return { end: anthropicEnd(j.delta?.stop_reason) };
          if (j?.type === 'message_stop') return { end: 'stop' };
          return {};
        },
      };
    case 'gemini':
      return {
        // Key chỉ đặt trong header, không để trong URL (URL dễ lọt vào log)
        url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(req.model)}:streamGenerateContent?alt=sse`,
        headers: { 'x-goog-api-key': key },
        body: {
          ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
          contents: turns(req.messages).map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
          generationConfig: { ...temp, ...(req.json ? { responseMimeType: 'application/json' } : {}) },
        },
        delta: j => {
          if (j?.error) { const code = typeof j.error.code === 'number' ? j.error.code : undefined; return { fail: { ok: false, kind: code === 429 ? 'quota' : code && BUSY_STATUS.has(code) ? 'busy' : 'server', status: code } }; }
          const parts = j?.candidates?.[0]?.content?.parts;
          // Prompt bị chặn: không có candidates, chỉ có promptFeedback.blockReason
          const end = j?.promptFeedback?.blockReason ? 'filtered' : geminiEnd(j?.candidates?.[0]?.finishReason);
          return { text: Array.isArray(parts) ? parts.map((p: any) => (typeof p?.text === 'string' ? p.text : '')).join('') : undefined, end };
        },
      };
    default:
      return null;
  }
}

/* ---------- Phân loại lỗi HTTP ---------- */
function classify(status: number, body: string): ChatFail['kind'] {
  if (status === 401 || status === 403) return 'auth';
  if (status === 429) return 'quota';
  if (status === 404) return 'model';
  if (status === 400 || status === 413 || status === 422) {
    // Google trả 400 kèm reason API_KEY_INVALID khi key sai
    if (body.includes('API_KEY_INVALID')) return 'auth';
    if (CTX_RE.test(body)) return 'ctx';
  }
  if (BUSY_STATUS.has(status)) return 'busy';
  return 'server';
}
/** Tham số tuỳ chọn mà máy chủ từ chối (400), để gửi lại không có nó. */
const rejectedParams = (status: number, body: string, sent: Set<string>) => (status === 400 ? OPTIONAL_PARAMS.filter(p => sent.has(p) && body.includes(p)) : []);
/** Lỗi HTTP tạm thời, thử lại được. 429 vì hết hạn mức thì không. */
const transientHttp = (status: number, body: string) => RETRY_STATUS.has(status) && !(status === 429 && QUOTA_RE.test(body));
/** Lỗi gặp trong stream khi chưa nhận chữ nào: đứt kết nối (net) hay máy chủ báo mã tạm thời trong body SSE. */
const transientStream = (f: ChatFail) => f.kind === 'net' || (f.status !== undefined && RETRY_STATUS.has(f.status));

/* ---------- Thử lại: Retry-After của máy chủ nếu có, không thì luỹ thừa có jitter ---------- */
/** Retry-After (giây hoặc ngày giờ HTTP) hoặc retry-after-ms của OpenAI, đổi ra ms; không có thì undefined. */
export function retryAfterMs(headers: Headers, now = Date.now()): number | undefined {
  const ms = headers.get('retry-after-ms');
  if (ms && /^\d+$/.test(ms.trim())) return +ms.trim();
  const h = headers.get('retry-after');
  if (!h) return undefined;
  if (/^\d+(\.\d+)?$/.test(h.trim())) return Math.round(+h.trim() * 1000);
  const t = Date.parse(h);
  return Number.isNaN(t) ? undefined : Math.max(0, t - now);
}
/** Lần thử lại thứ n (từ 0): base·2ⁿ không quá cap, lấy ngẫu nhiên trong nửa trên để các máy không cùng gọi lại một lúc. */
export function backoffMs(n: number, p: Pick<RetryPolicy, 'baseMs' | 'capMs'>) { const d = Math.min(p.capMs, p.baseMs * 2 ** n); return Math.round(d / 2 + Math.random() * (d / 2)); }
/** Chờ ms; trả false nếu bị huỷ trong lúc chờ. */
export function wait(ms: number, signal?: AbortSignal) {
  return new Promise<boolean>(resolve => {
    if (signal?.aborted) return resolve(false);
    const onAbort = () => { clearTimeout(t); resolve(false); };
    const t = setTimeout(() => { signal?.removeEventListener('abort', onAbort); resolve(true); }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/* ---------- Đọc stream SSE: mỗi dòng "data: {json}" là một mẩu ---------- */
/** stop: tín hiệu dừng (người dùng huỷ hoặc hết giờ); không phải mọi body đều tự huỷ theo signal của fetch nên đọc chạy đua với nó.
    onBytes: gọi mỗi khi nhận được byte, để đặt lại đồng hồ im lặng. stalled: dừng vì hết giờ chứ không vì đứt kết nối. */
async function readSSE(res: Response, delta: Built['delta'], io: { stop: AbortSignal; onBytes: () => void; stalled: () => boolean; onText?: (piece: string) => void }): Promise<ChatResult> {
  const reader = res.body!.getReader(); const dec = new TextDecoder(); let buf = ''; let out = ''; let end: End | undefined;
  const take = (raw: string): ChatFail | null => {
    const line = raw.trim();
    if (!line.startsWith('data:')) return null;
    const d = line.slice(5).trim();
    if (!d || d === '[DONE]') return null;
    let j: unknown;
    try { j = JSON.parse(d); } catch { return null; }
    const r = delta(j);
    if (r.fail) return r.fail;
    if (r.text) { out += r.text; io.onText?.(r.text); }
    // Dấu dừng bất thường (length, filtered) không bị message_stop theo sau ghi đè thành stop
    if (r.end && (!end || end === 'stop')) end = r.end;
    return null;
  };
  let onStop = () => {};
  const stopped = new Promise<never>((_, reject) => { onStop = () => reject(io.stop.reason); if (io.stop.aborted) onStop(); else io.stop.addEventListener('abort', onStop, { once: true }); });
  stopped.catch(() => {});
  try {
    for (;;) {
      const { value, done } = await Promise.race([reader.read(), stopped]); if (done) break;
      io.onBytes();
      buf += dec.decode(value, { stream: true });
      const lines = buf.split(/\r?\n/); buf = lines.pop()!;
      for (const l of lines) { const f = take(l); if (f) return f; }
    }
    const f = take(buf + dec.decode()); if (f) return f;
  } catch {
    reader.cancel().catch(() => {});
    // Máy chủ im lặng quá ngưỡng: báo hết giờ kèm số ký tự đã nhận, không báo lỗi mạng. Còn lại là đứt kết nối giữa chừng.
    return io.stalled() ? { ok: false, kind: 'timeout', status: res.status, received: out.length } : { ok: false, kind: 'net', status: res.status };
  } finally { io.stop.removeEventListener('abort', onStop); }
  // Stream đóng mà không có dấu kết thúc (#85): câu trả lời chưa xong, không trả như đã xong
  if (!end) return { ok: false, kind: 'incomplete', status: res.status, received: out.length };
  if (end !== 'stop') return { ok: false, kind: end, status: res.status, received: out.length };
  return { ok: true, text: out };
}

/** Gọi API trò chuyện của nhà cung cấp, trả văn bản đầy đủ; mỗi mẩu nhận được báo qua opts.onText.
    Máy chủ quá tải (503, 529, 429 gọi quá nhanh, 500, 502, 504) hay đứt mạng trước khi nhận chữ nào thì tự thử lại theo opts.retry
    (mặc định RETRY_DEFAULT), mỗi lần báo qua opts.onRetry. Đã nhận chữ rồi mà lỗi thì không thử lại (tránh gửi hai bản). */
export async function cloudChat(req: ChatRequest, key: string, fetchImpl: FetchImpl, opts: ChatOpts = {}): Promise<ChatResult> {
  const idleMs = opts.timeoutMs ?? IDLE_TIMEOUT_MS;
  const policy: RetryPolicy = { ...RETRY_DEFAULT, ...opts.retry };
  const omit = new Set<string>();
  const t0 = Date.now(); let retries = 0; let paramFixes = 0;
  // Đồng hồ im lặng: đặt lại mỗi khi nhận byte; trần tổng chỉ chặn stream không bao giờ kết thúc. Hết giờ thì huỷ request.
  const stall = new AbortController();
  let idle: ReturnType<typeof setTimeout> | undefined;
  const poke = () => { clearTimeout(idle); idle = setTimeout(() => stall.abort(), idleMs); };
  const cap = setTimeout(() => stall.abort(), opts.maxMs ?? MAX_TOTAL_MS);
  const stalled = () => stall.signal.aborted && !opts.signal?.aborted;
  const stop = AbortSignal.any([stall.signal, ...(opts.signal ? [opts.signal] : [])]);
  /** Còn lượt và còn thời gian thì chờ rồi trả true; hết lượt, quá trần tổng hay bị huỷ thì false. */
  const again = async (status: number | undefined, after?: number) => {
    if (retries >= policy.max || opts.signal?.aborted) return false;
    const delayMs = after ?? backoffMs(retries, policy);
    if (Date.now() - t0 + delayMs > policy.totalMs) return false;
    retries++;
    // Đang chờ gọi lại thì không tính im lặng; lần fetch sau đặt lại đồng hồ
    clearTimeout(idle);
    opts.onRetry?.({ attempt: retries, max: policy.max, status, delayMs });
    return wait(delayMs, opts.signal);
  };
  try {
    for (;;) {
      const b = build(req, key, omit);
      if (!b) return { ok: false, kind: 'unsupported' };
      if (stalled()) return { ok: false, kind: 'timeout' };
      let res: Response;
      poke();
      try {
        res = await fetchImpl(b.url, { method: 'POST', headers: { ...b.headers, 'Content-Type': 'application/json' }, body: JSON.stringify(b.body), signal: stop });
      } catch (e) {
        // Hết giờ chờ phần đầu: máy chủ không trả lời, không phải lỗi mạng. Người dùng huỷ: không thử lại.
        // Lỗi mạng khác (đứt kết nối, DNS) thường là tạm thời.
        const name = (e as { name?: unknown } | null)?.name;
        if (stalled()) return { ok: false, kind: 'timeout' };
        if (opts.signal?.aborted || name === 'AbortError' || name === 'TimeoutError') return { ok: false, kind: 'net' };
        if (await again(undefined)) continue;
        return { ok: false, kind: 'net' };
      }
      if (res.ok) {
        if (!res.body) return { ok: false, kind: 'server', status: res.status };
        let got = false;
        const r = await readSSE(res, b.delta, { stop, onBytes: poke, stalled, onText: piece => { got = true; opts.onText?.(piece); } });
        // Thu hẹp bằng 'kind' in r: tsconfig gốc không bật strict nên không thu hẹp theo ok
        if ('kind' in r && !got && transientStream(r)) {
          if (await again(r.status)) continue;
          if (opts.signal?.aborted) return { ok: false, kind: 'net' };
        }
        return r;
      }
      let body = '';
      try { body = (await res.text()).slice(0, ERROR_BODY_MAX); } catch { /* bỏ qua */ }
      const sent = new Set(Object.keys(b.body).concat(Object.keys((b.body.generationConfig as object) || {})));
      const rejected = rejectedParams(res.status, body, sent);
      if (rejected.length && paramFixes < OPTIONAL_PARAMS.length) { paramFixes++; rejected.forEach(p => omit.add(p)); continue; }
      if (transientHttp(res.status, body)) {
        if (await again(res.status, retryAfterMs(res.headers))) continue;
        // Người dùng huỷ trong lúc chờ: báo như huỷ request, không phải lỗi máy chủ
        if (opts.signal?.aborted) return { ok: false, kind: 'net' };
      }
      return { ok: false, kind: classify(res.status, body), status: res.status };
    }
  } finally { clearTimeout(idle); clearTimeout(cap); }
}
