/* Tóm tắt và hỏi đáp qua nhà cung cấp đám mây, chạy ở tiến trình chính (key không qua renderer).
   Module thuần, không import 'electron': fetch truyền vào để test bằng mock, không gọi mạng thật.
   Kết quả chỉ có văn bản model trả về hoặc loại lỗi + mã HTTP, không bao giờ chứa key hay body thô.
   OpenAI: POST /v1/chat/completions (SSE) · Anthropic: POST /v1/messages (SSE) · Google: models/{model}:streamGenerateContent?alt=sse */

import type { FetchImpl } from './cloud-models.js';

export type ChatMessage = { role: 'system' | 'user' | 'assistant'; content: string };
export interface ChatRequest { provider: string; model: string; messages: ChatMessage[]; json?: boolean; temperature?: number }
export type ChatFail = { ok: false; kind: 'auth' | 'quota' | 'net' | 'server' | 'ctx' | 'model' | 'unsupported'; status?: number };
export type ChatResult = { ok: true; text: string } | ChatFail;
export interface ChatOpts { signal?: AbortSignal; onText?: (piece: string) => void; timeoutMs?: number }

// Tóm tắt cuộc họp dài có thể mất hơn một phút
const DEFAULT_TIMEOUT_MS = 120_000;
// Anthropic bắt buộc max_tokens; 4096 là trần đầu ra của mọi model Claude và đủ cho JSON tóm tắt
const ANTHROPIC_MAX_TOKENS = 4096;
const ANTHROPIC_VERSION = '2023-06-01';
// Chỉ giữ một đoạn body lỗi để phân loại, không giữ nguyên
const ERROR_BODY_MAX = 2000;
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
type Delta = { text?: string; fail?: ChatFail };
interface Built { url: string; headers: Record<string, string>; body: Record<string, unknown>; delta: (j: any) => Delta }

const systemText = (ms: ChatMessage[]) => ms.filter(m => m.role === 'system').map(m => m.content).join('\n\n');
/** Lượt hội thoại (bỏ system). Anthropic và Google đòi lượt đầu là user: bỏ các lượt assistant đứng đầu. */
function turns(ms: ChatMessage[]) {
  const t = ms.filter(m => m.role !== 'system');
  while (t.length && t[0].role === 'assistant') t.shift();
  return t;
}

function anthropicKind(type: unknown): ChatFail['kind'] {
  if (type === 'authentication_error' || type === 'permission_error') return 'auth';
  if (type === 'rate_limit_error') return 'quota';
  return 'server';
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
        delta: j => j?.error ? { fail: { ok: false, kind: 'server' } } : { text: j?.choices?.[0]?.delta?.content },
      };
    case 'anthropic':
      return {
        url: 'https://api.anthropic.com/v1/messages',
        headers: { 'x-api-key': key, 'anthropic-version': ANTHROPIC_VERSION },
        body: { model: req.model, max_tokens: ANTHROPIC_MAX_TOKENS, stream: true, ...(system ? { system } : {}), messages: turns(req.messages).map(m => ({ role: m.role, content: m.content })), ...temp },
        delta: j => {
          if (j?.type === 'error') return { fail: { ok: false, kind: anthropicKind(j.error?.type) } };
          if (j?.type === 'content_block_delta' && j.delta?.type === 'text_delta') return { text: j.delta.text };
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
          if (j?.error) return { fail: { ok: false, kind: j.error.code === 429 ? 'quota' : 'server', status: typeof j.error.code === 'number' ? j.error.code : undefined } };
          const parts = j?.candidates?.[0]?.content?.parts;
          return { text: Array.isArray(parts) ? parts.map((p: any) => (typeof p?.text === 'string' ? p.text : '')).join('') : undefined };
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
  return 'server';
}
/** Tham số tuỳ chọn mà máy chủ từ chối (400), để gửi lại không có nó. */
const rejectedParams = (status: number, body: string, sent: Set<string>) => (status === 400 ? OPTIONAL_PARAMS.filter(p => sent.has(p) && body.includes(p)) : []);

/* ---------- Đọc stream SSE: mỗi dòng "data: {json}" là một mẩu ---------- */
async function readSSE(res: Response, delta: Built['delta'], onText?: (piece: string) => void): Promise<ChatResult> {
  const reader = res.body!.getReader(); const dec = new TextDecoder(); let buf = ''; let out = '';
  const take = (raw: string): ChatFail | null => {
    const line = raw.trim();
    if (!line.startsWith('data:')) return null;
    const d = line.slice(5).trim();
    if (!d || d === '[DONE]') return null;
    let j: unknown;
    try { j = JSON.parse(d); } catch { return null; }
    const r = delta(j);
    if (r.fail) return r.fail;
    if (r.text) { out += r.text; onText?.(r.text); }
    return null;
  };
  try {
    for (;;) {
      const { value, done } = await reader.read(); if (done) break;
      buf += dec.decode(value, { stream: true });
      const lines = buf.split(/\r?\n/); buf = lines.pop()!;
      for (const l of lines) { const f = take(l); if (f) return f; }
    }
    const f = take(buf + dec.decode()); if (f) return f;
  } catch {
    // Mất kết nối hoặc hết giờ giữa chừng
    return { ok: false, kind: 'net', status: res.status };
  }
  return { ok: true, text: out };
}

/** Gọi API trò chuyện của nhà cung cấp, trả văn bản đầy đủ; mỗi mẩu nhận được báo qua opts.onText. */
export async function cloudChat(req: ChatRequest, key: string, fetchImpl: FetchImpl, opts: ChatOpts = {}): Promise<ChatResult> {
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const omit = new Set<string>();
  for (let attempt = 0; attempt <= OPTIONAL_PARAMS.length; attempt++) {
    const b = build(req, key, omit);
    if (!b) return { ok: false, kind: 'unsupported' };
    const signals = [AbortSignal.timeout(timeoutMs), ...(opts.signal ? [opts.signal] : [])];
    let res: Response;
    try {
      res = await fetchImpl(b.url, { method: 'POST', headers: { ...b.headers, 'Content-Type': 'application/json' }, body: JSON.stringify(b.body), signal: AbortSignal.any(signals) });
    } catch {
      return { ok: false, kind: 'net' };
    }
    if (res.ok) {
      if (!res.body) return { ok: false, kind: 'server', status: res.status };
      return readSSE(res, b.delta, opts.onText);
    }
    let body = '';
    try { body = (await res.text()).slice(0, ERROR_BODY_MAX); } catch { /* bỏ qua */ }
    const sent = new Set(Object.keys(b.body).concat(Object.keys((b.body.generationConfig as object) || {})));
    const rejected = rejectedParams(res.status, body, sent);
    if (rejected.length) { rejected.forEach(p => omit.add(p)); continue; }
    return { ok: false, kind: classify(res.status, body), status: res.status };
  }
  return { ok: false, kind: 'server', status: 400 };
}
