import { afterEach, describe, expect, it, vi } from 'vitest';
import { CHAT_FAIL_KINDS, cloudChat, IDLE_TIMEOUT_MS, MAX_TOTAL_MS, parseChatRequest, RETRY_DEFAULT, retryAfterMs, type ChatOpts, type ChatRequest, type RetryInfo } from '../../electron/cloud-chat';
import { cloudError } from '../../src/ai/cloud';
import type { FetchImpl } from '../../electron/cloud-models';

/* Tóm tắt và hỏi đáp qua đám mây ở tiến trình chính: fetch luôn là mock, không gọi mạng thật, không dùng key thật. */

const KEY = 'sk-SECRET-key-1234';
// Thử lại gần như không chờ để test chạy nhanh; số lần giữ như mặc định (3)
const FAST: ChatOpts = { retry: { baseMs: 1, capMs: 2, totalMs: 1000 } };
const MESSAGES: ChatRequest['messages'] = [
  { role: 'system', content: 'Bạn là trợ lý ghi chú. Chỉ trả lời bằng JSON.' },
  { role: 'user', content: 'Tóm tắt cuộc họp này.' },
];
const req = (provider: string, extra: Partial<ChatRequest> = {}): ChatRequest => ({ provider, model: 'm-1', messages: MESSAGES, json: true, temperature: 0.3, ...extra });

const sse = (events: unknown[], { crlf = false, done = false } = {}) => {
  const nl = crlf ? '\r\n' : '\n';
  const body = events.map(e => `data: ${JSON.stringify(e)}${nl}${nl}`).join('') + (done ? `data: [DONE]${nl}${nl}` : '');
  return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
};
const fail = (status: number, body = '{}', headers: Record<string, string> = {}) => new Response(body, { status, headers });
const mock = (...responses: Response[]) => {
  const f = vi.fn<FetchImpl>();
  responses.forEach(r => f.mockResolvedValueOnce(r));
  return f;
};
const callOf = (f: ReturnType<typeof mock>, i = 0) => ({ url: f.mock.calls[i][0] as string, init: f.mock.calls[i][1], headers: f.mock.calls[i][1].headers as Record<string, string>, body: JSON.parse(f.mock.calls[i][1].body as string) });

const openaiStream = (parts: string[]) => sse([...parts.map(p => ({ object: 'chat.completion.chunk', choices: [{ index: 0, delta: { content: p }, finish_reason: null }] })), { object: 'chat.completion.chunk', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }], { done: true });
const anthropicStream = (parts: string[]) => sse([
  { type: 'message_start', message: { id: 'msg_1', role: 'assistant' } },
  { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
  ...parts.map(p => ({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: p } })),
  { type: 'ping' },
  { type: 'message_delta', delta: { stop_reason: 'end_turn' } },
  { type: 'message_stop' },
]);
const geminiStream = (parts: string[]) => sse(parts.map((p, i) => ({ candidates: [{ content: { parts: [{ text: p }], role: 'model' }, index: 0, ...(i === parts.length - 1 ? { finishReason: 'STOP' } : {}) }] })), { crlf: true });

describe('electron/cloud-chat: cloudChat', () => {
  afterEach(() => { vi.restoreAllMocks(); });

  it('openai: POST /v1/chat/completions với Bearer, model, messages, stream, temperature, response_format json; đọc SSE tới [DONE]', async () => {
    const f = mock(openaiStream(['{"tong_quan":', '"A"}']));
    const pieces: string[] = [];
    const r = await cloudChat(req('openai'), KEY, f, { onText: p => pieces.push(p) });
    expect(f).toHaveBeenCalledTimes(1);
    const c = callOf(f);
    expect(c.url).toBe('https://api.openai.com/v1/chat/completions');
    expect(c.init.method).toBe('POST');
    expect(c.headers.Authorization).toBe(`Bearer ${KEY}`);
    expect(c.headers['Content-Type']).toBe('application/json');
    expect(c.body).toEqual({ model: 'm-1', messages: MESSAGES, stream: true, temperature: 0.3, response_format: { type: 'json_object' } });
    expect(r).toEqual({ ok: true, text: '{"tong_quan":"A"}' });
    expect(pieces).toEqual(['{"tong_quan":', '"A"}']);
  });

  it('openai hỏi đáp (json=false): không có response_format', async () => {
    const f = mock(openaiStream(['Chị Lan.']));
    const r = await cloudChat(req('openai', { json: false }), KEY, f);
    expect(callOf(f).body.response_format).toBeUndefined();
    expect(r).toEqual({ ok: true, text: 'Chị Lan.' });
  });

  it('anthropic: POST /v1/messages với x-api-key, anthropic-version, system tách riêng, max_tokens; đọc text_delta', async () => {
    const f = mock(anthropicStream(['Xin ', 'chào']));
    const r = await cloudChat(req('anthropic', { json: false }), KEY, f);
    const c = callOf(f);
    expect(c.url).toBe('https://api.anthropic.com/v1/messages');
    expect(c.headers['x-api-key']).toBe(KEY);
    expect(c.headers['anthropic-version']).toBe('2023-06-01');
    expect(c.body).toEqual({ model: 'm-1', max_tokens: 4096, stream: true, system: MESSAGES[0].content, messages: [{ role: 'user', content: MESSAGES[1].content }], temperature: 0.3 });
    expect(r).toEqual({ ok: true, text: 'Xin chào' });
  });

  it('anthropic: lịch sử hỏi đáp bắt đầu bằng assistant thì bỏ lượt đó, lượt đầu luôn là user', async () => {
    const f = mock(anthropicStream(['ok']));
    const messages: ChatRequest['messages'] = [{ role: 'system', content: 's' }, { role: 'assistant', content: 'trả lời cũ' }, { role: 'user', content: 'hỏi' }, { role: 'assistant', content: 'đáp' }, { role: 'user', content: 'hỏi nữa' }];
    await cloudChat(req('anthropic', { messages }), KEY, f);
    expect(callOf(f).body.messages).toEqual([{ role: 'user', content: 'hỏi' }, { role: 'assistant', content: 'đáp' }, { role: 'user', content: 'hỏi nữa' }]);
  });

  it('gemini: POST models/{model}:streamGenerateContent?alt=sse, key trong header x-goog-api-key không nằm trong URL, systemInstruction, contents user/model, responseMimeType json; đọc dòng CRLF', async () => {
    const f = mock(geminiStream(['{"a":', '1}']));
    const messages: ChatRequest['messages'] = [...MESSAGES, { role: 'assistant', content: 'nháp' }, { role: 'user', content: 'Viết lại JSON' }];
    const r = await cloudChat(req('gemini', { model: 'gemini-2.5-flash', messages }), KEY, f);
    const c = callOf(f);
    expect(c.url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:streamGenerateContent?alt=sse');
    expect(c.url).not.toContain(KEY);
    expect(c.headers['x-goog-api-key']).toBe(KEY);
    expect(c.body).toEqual({
      systemInstruction: { parts: [{ text: MESSAGES[0].content }] },
      contents: [{ role: 'user', parts: [{ text: MESSAGES[1].content }] }, { role: 'model', parts: [{ text: 'nháp' }] }, { role: 'user', parts: [{ text: 'Viết lại JSON' }] }],
      generationConfig: { temperature: 0.3, responseMimeType: 'application/json' },
    });
    expect(r).toEqual({ ok: true, text: '{"a":1}' });
  });

  it('nhà cung cấp khác: unsupported, không gọi fetch', async () => {
    const f = mock();
    expect(await cloudChat(req('ollama'), KEY, f)).toEqual({ ok: false, kind: 'unsupported' });
    expect(await cloudChat(req('deepgram'), KEY, f)).toEqual({ ok: false, kind: 'unsupported' });
    expect(f).not.toHaveBeenCalled();
  });

  it.each([
    ['401', 'openai', () => fail(401, `{"error":{"message":"Incorrect API key provided: ${KEY}","code":"invalid_api_key"}}`), { ok: false, kind: 'auth', status: 401 }],
    ['403', 'anthropic', () => fail(403, '{"type":"error","error":{"type":"permission_error"}}'), { ok: false, kind: 'auth', status: 403 }],
    ['400 API_KEY_INVALID', 'gemini', () => fail(400, `{"error":{"code":400,"status":"INVALID_ARGUMENT","details":[{"reason":"API_KEY_INVALID"}],"message":"${KEY}"}}`), { ok: false, kind: 'auth', status: 400 }],
    ['429 insufficient_quota', 'openai', () => fail(429, '{"error":{"message":"You exceeded your current quota","code":"insufficient_quota"}}'), { ok: false, kind: 'quota', status: 429 }],
    ['429 hạn mức theo ngày', 'gemini', () => fail(429, '{"error":{"code":429,"status":"RESOURCE_EXHAUSTED","details":[{"violations":[{"quotaId":"GenerateRequestsPerDayPerProjectPerModel-FreeTier"}]}]}}'), { ok: false, kind: 'quota', status: 429 }],
    ['404 model', 'openai', () => fail(404, '{"error":{"message":"The model `m-1` does not exist","code":"model_not_found"}}'), { ok: false, kind: 'model', status: 404 }],
    ['400 context openai', 'openai', () => fail(400, '{"error":{"message":"This model\'s maximum context length is 16385 tokens.","code":"context_length_exceeded"}}'), { ok: false, kind: 'ctx', status: 400 }],
    ['400 context anthropic', 'anthropic', () => fail(400, '{"type":"error","error":{"type":"invalid_request_error","message":"prompt is too long: 210000 tokens > 200000 maximum"}}'), { ok: false, kind: 'ctx', status: 400 }],
    ['400 context gemini', 'gemini', () => fail(400, '{"error":{"code":400,"message":"The input token count (1200000) exceeds the maximum number of tokens allowed (1048576)."}}'), { ok: false, kind: 'ctx', status: 400 }],
    ['400 khác', 'openai', () => fail(400, `{"error":{"message":"Bad request ${KEY}"}}`), { ok: false, kind: 'server', status: 400 }],
  ])('lỗi HTTP không thử lại %s (%s): gọi đúng một lần', async (_name, provider, res, expected) => {
    const f = mock(res());
    const r = await cloudChat(req(provider), KEY, f, FAST);
    expect(r).toEqual(expected);
    expect(f).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(r)).not.toContain(KEY);
  });

  /* ---------- Máy chủ quá tải: thử lại có backoff (tài liệu từng nhà, xem đầu electron/cloud-chat.ts) ---------- */
  describe('thử lại khi máy chủ quá tải', () => {
    const many = (mk: () => Response, n: number) => Array.from({ length: n }, mk);
    const withRetries = (opts: ChatOpts = {}) => { const seen: RetryInfo[] = []; return { seen, opts: { ...FAST, ...opts, onRetry: (i: RetryInfo) => seen.push(i) } }; };

    it.each([
      ['503', 'gemini', () => fail(503, '{"error":{"code":503,"status":"UNAVAILABLE"}}'), 'busy'],
      ['529 overloaded', 'anthropic', () => fail(529, '{"type":"error","error":{"type":"overloaded_error"}}'), 'busy'],
      ['500', 'openai', () => fail(500, 'Internal error'), 'busy'],
      ['502', 'openai', () => fail(502, 'Bad gateway'), 'busy'],
      ['504', 'anthropic', () => fail(504, '{"type":"error","error":{"type":"timeout_error"}}'), 'busy'],
      ['429 gọi quá nhanh', 'openai', () => fail(429, '{"error":{"message":"Rate limit reached","code":"rate_limit_exceeded"}}'), 'quota'],
      ['429 RESOURCE_EXHAUSTED theo phút', 'gemini', () => fail(429, '{"error":{"code":429,"status":"RESOURCE_EXHAUSTED","message":"GenerateRequestsPerMinutePerProjectPerModel"}}'), 'quota'],
    ])('%s (%s): thử lại tới hết 3 lượt, lỗi cuối giữ mã HTTP, không có key', async (_name, provider, mk, kind) => {
      const f = mock(...many(mk, RETRY_DEFAULT.max + 1));
      const { seen, opts } = withRetries();
      const r = await cloudChat(req(provider), KEY, f, opts);
      expect(f).toHaveBeenCalledTimes(RETRY_DEFAULT.max + 1);
      expect(r).toMatchObject({ ok: false, kind, status: +(_name.match(/\d+/)![0]) });
      expect(seen.map(s => s.attempt)).toEqual([1, 2, 3]);
      expect(seen.every(s => s.max === RETRY_DEFAULT.max && s.delayMs >= 0)).toBe(true);
      expect(JSON.stringify(r)).not.toContain(KEY);
    });

    it('503 rồi 200: trả kết quả như thường, gửi lại đúng request cũ', async () => {
      const f = mock(fail(503), fail(503), geminiStream(['{"a":', '1}']));
      const { seen, opts } = withRetries();
      const r = await cloudChat(req('gemini', { model: 'gemini-2.5-flash' }), KEY, f, opts);
      expect(r).toEqual({ ok: true, text: '{"a":1}' });
      expect(f).toHaveBeenCalledTimes(3);
      expect(callOf(f, 2).body).toEqual(callOf(f, 0).body);
      expect(seen.map(s => s.status)).toEqual([503, 503]);
    });

    it('429 rồi 200 (openai): thử lại rồi thành công', async () => {
      const f = mock(fail(429, '{"error":{"code":"rate_limit_exceeded"}}'), openaiStream(['ok']));
      expect(await cloudChat(req('openai'), KEY, f, FAST)).toEqual({ ok: true, text: 'ok' });
      expect(f).toHaveBeenCalledTimes(2);
    });

    it('backoff: lần sau chờ lâu hơn lần trước, không quá capMs', async () => {
      const f = mock(...many(() => fail(503), 4));
      const { seen, opts } = withRetries({ retry: { baseMs: 10, capMs: 25, totalMs: 10_000 } });
      await cloudChat(req('openai'), KEY, f, opts);
      const d = seen.map(s => s.delayMs);
      // base·2ⁿ với jitter nửa trên: [5..10], [10..20], [12.5..25]
      expect(d[0]).toBeGreaterThanOrEqual(5); expect(d[0]).toBeLessThanOrEqual(10);
      expect(d[1]).toBeGreaterThanOrEqual(10); expect(d[1]).toBeLessThanOrEqual(20);
      expect(d[2]).toBeGreaterThanOrEqual(12); expect(d[2]).toBeLessThanOrEqual(25);
    });

    it('tôn trọng Retry-After (giây) thay cho backoff', async () => {
      vi.useFakeTimers();
      try {
        const f = mock(fail(503, '', { 'Retry-After': '2' }), openaiStream(['ok']));
        const { seen, opts } = withRetries({ retry: { baseMs: 1, capMs: 2, totalMs: 10_000 } });
        const p = cloudChat(req('openai'), KEY, f, opts);
        await vi.advanceTimersByTimeAsync(1999);
        expect(f).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(1);
        expect(await p).toEqual({ ok: true, text: 'ok' });
        expect(seen).toEqual([{ attempt: 1, max: 3, status: 503, delayMs: 2000 }]);
      } finally { vi.useRealTimers(); }
    });

    it('retryAfterMs: giây, ngày giờ HTTP, retry-after-ms của OpenAI; không có hay sai dạng thì undefined', () => {
      const now = Date.parse('Wed, 21 Oct 2026 07:28:00 GMT');
      expect(retryAfterMs(new Headers({ 'retry-after': '3' }))).toBe(3000);
      expect(retryAfterMs(new Headers({ 'retry-after': '0.5' }))).toBe(500);
      expect(retryAfterMs(new Headers({ 'retry-after': 'Wed, 21 Oct 2026 07:28:05 GMT' }), now)).toBe(5000);
      expect(retryAfterMs(new Headers({ 'retry-after': 'Wed, 21 Oct 2026 07:27:00 GMT' }), now)).toBe(0);
      expect(retryAfterMs(new Headers({ 'retry-after-ms': '250', 'retry-after': '3' }))).toBe(250);
      expect(retryAfterMs(new Headers({ 'retry-after': 'soon' }))).toBeUndefined();
      expect(retryAfterMs(new Headers())).toBeUndefined();
    });

    it('Retry-After vượt trần tổng thời gian: không thử lại, báo lỗi ngay', async () => {
      const f = mock(fail(503, '', { 'Retry-After': '120' }), openaiStream(['không tới đây']));
      const { seen, opts } = withRetries({ retry: { baseMs: 1, capMs: 2, totalMs: 30_000 } });
      expect(await cloudChat(req('openai'), KEY, f, opts)).toEqual({ ok: false, kind: 'busy', status: 503 });
      expect(f).toHaveBeenCalledTimes(1);
      expect(seen).toEqual([]);
    });

    it('lỗi mạng tạm thời (fetch ném lỗi) cũng thử lại; lần sau được thì trả kết quả', async () => {
      const f = vi.fn<FetchImpl>().mockRejectedValueOnce(new TypeError('fetch failed')).mockResolvedValueOnce(anthropicStream(['ok']));
      expect(await cloudChat(req('anthropic'), KEY, f, FAST)).toEqual({ ok: true, text: 'ok' });
      expect(f).toHaveBeenCalledTimes(2);
    });

    it('gemini: 503 báo trong body SSE trước khi có chữ nào thì thử lại; đã nhận chữ rồi mới lỗi thì không', async () => {
      const early = () => sse([{ error: { code: 503, status: 'UNAVAILABLE', message: 'overloaded' } }]);
      const f = mock(early(), geminiStream(['xong']));
      expect(await cloudChat(req('gemini'), KEY, f, FAST)).toEqual({ ok: true, text: 'xong' });
      expect(f).toHaveBeenCalledTimes(2);

      const late = sse([{ candidates: [{ content: { parts: [{ text: 'một nửa' }] } }] }, { error: { code: 503, status: 'UNAVAILABLE' } }]);
      const g = mock(late, geminiStream(['không tới đây']));
      const pieces: string[] = [];
      expect(await cloudChat(req('gemini'), KEY, g, { ...FAST, onText: p => pieces.push(p) })).toEqual({ ok: false, kind: 'busy', status: 503 });
      expect(g).toHaveBeenCalledTimes(1);
      expect(pieces).toEqual(['một nửa']);
    });

    it('stream đứt trước khi có chữ nào: thử lại; đứt sau khi đã có chữ: trả net ngay', async () => {
      const broken = (first?: string) => new Response(new ReadableStream<Uint8Array>({
        pull(c) { if (first !== undefined) { c.enqueue(new TextEncoder().encode(`data: {"choices":[{"delta":{"content":"${first}"}}]}\n\n`)); first = undefined; } else c.error(new TypeError('socket hang up')); },
      }), { status: 200 });
      const f = mock(broken(), openaiStream(['ok']));
      expect(await cloudChat(req('openai'), KEY, f, FAST)).toEqual({ ok: true, text: 'ok' });
      const g = mock(broken('Xin '), openaiStream(['không tới đây']));
      expect(await cloudChat(req('openai'), KEY, g, FAST)).toEqual({ ok: false, kind: 'net', status: 200 });
      expect(g).toHaveBeenCalledTimes(1);
    });

    it('huỷ trong lúc chờ thử lại: dừng ngay, trả net, không gọi thêm', async () => {
      const ctrl = new AbortController();
      const f = mock(fail(503), openaiStream(['không tới đây']));
      const opts: ChatOpts = { signal: ctrl.signal, retry: { baseMs: 5_000, capMs: 5_000, totalMs: 60_000 }, onRetry: () => ctrl.abort() };
      expect(await cloudChat(req('openai'), KEY, f, opts)).toEqual({ ok: false, kind: 'net' });
      expect(f).toHaveBeenCalledTimes(1);
    });

    it('mặc định: 3 lần, bắt đầu 1 giây, mỗi lần không quá 8 giây, tổng không quá 30 giây', () => {
      expect(RETRY_DEFAULT).toEqual({ max: 3, baseMs: 1000, capMs: 8000, totalMs: 30_000 });
    });
  });

  it('model không nhận temperature (400): gửi lại một lần không có temperature', async () => {
    const f = mock(fail(400, '{"error":{"message":"Unsupported value: \'temperature\' does not support 0.3 with this model.","param":"temperature","code":"unsupported_value"}}'), openaiStream(['ok']));
    const r = await cloudChat(req('openai'), KEY, f);
    expect(f).toHaveBeenCalledTimes(2);
    expect(callOf(f, 0).body.temperature).toBe(0.3);
    expect(callOf(f, 1).body.temperature).toBeUndefined();
    expect(callOf(f, 1).body.response_format).toEqual({ type: 'json_object' });
    expect(r).toEqual({ ok: true, text: 'ok' });
  });

  it('anthropic không nhận temperature (400): gửi lại không có temperature, vẫn còn max_tokens', async () => {
    const f = mock(fail(400, '{"type":"error","error":{"type":"invalid_request_error","message":"temperature is not supported for this model"}}'), anthropicStream(['ok']));
    const r = await cloudChat(req('anthropic'), KEY, f);
    expect(f).toHaveBeenCalledTimes(2);
    expect(callOf(f, 1).body.temperature).toBeUndefined();
    expect(callOf(f, 1).body.max_tokens).toBe(4096);
    expect(r).toEqual({ ok: true, text: 'ok' });
  });

  it('400 nhắc temperature lần hai vẫn lỗi: trả server, không lặp vô hạn', async () => {
    const f = mock(fail(400, 'temperature'), fail(400, 'temperature'), fail(400, 'temperature'), fail(400, 'temperature'));
    const r = await cloudChat(req('openai'), KEY, f, FAST);
    expect(r.ok).toBe(false);
    expect(f.mock.calls.length).toBeLessThanOrEqual(3);
  });

  it('lỗi mạng kéo dài: thử lại hết lượt rồi trả net, không ghi key ra console', async () => {
    const spies = (['log', 'warn', 'error', 'info', 'debug'] as const).map(m => vi.spyOn(console, m).mockImplementation(() => {}));
    const f = vi.fn<FetchImpl>().mockRejectedValue(new TypeError(`fetch failed for ${KEY}`));
    const r = await cloudChat(req('gemini'), KEY, f, FAST);
    expect(r).toEqual({ ok: false, kind: 'net' });
    expect(f).toHaveBeenCalledTimes(RETRY_DEFAULT.max + 1);
    for (const s of spies) expect(s).not.toHaveBeenCalled();
  });

  it('máy chủ không trả phần đầu trong opts.timeoutMs: huỷ request, trả timeout (không phải net), không thử lại', async () => {
    const f = vi.fn<FetchImpl>((_url, init) => new Promise<Response>((_resolve, reject) => {
      init.signal!.addEventListener('abort', () => reject(init.signal!.reason));
    }));
    const r = await cloudChat(req('openai'), KEY, f, { ...FAST, timeoutMs: 20 });
    expect(r).toEqual({ ok: false, kind: 'timeout' });
    expect(f).toHaveBeenCalledTimes(1);
    expect(f.mock.calls[0][1].signal!.aborted).toBe(true);
  });

  it('huỷ bằng opts.signal: request bị huỷ, trả net, không thử lại', async () => {
    const ctrl = new AbortController();
    const f = vi.fn<FetchImpl>((_url, init) => new Promise<Response>((_resolve, reject) => {
      init.signal!.addEventListener('abort', () => reject(init.signal!.reason));
      ctrl.abort();
    }));
    expect(await cloudChat(req('anthropic'), KEY, f, { ...FAST, signal: ctrl.signal })).toEqual({ ok: false, kind: 'net' });
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('stream đứt giữa chừng (đã có chữ): net kèm mã 200', async () => {
    let pulls = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(c) { if (pulls++ === 0) c.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"Xin "}}]}\n\n')); else c.error(new TypeError('socket hang up')); },
    });
    const f = mock(new Response(body, { status: 200 }));
    const pieces: string[] = [];
    expect(await cloudChat(req('openai'), KEY, f, { ...FAST, onText: p => pieces.push(p) })).toEqual({ ok: false, kind: 'net', status: 200 });
    expect(pieces).toEqual(['Xin ']);
  });

  it('anthropic báo lỗi trong stream (event error): phân loại theo type, quá tải thì thử lại rồi báo busy', async () => {
    const limited = () => sse([{ type: 'message_start' }, { type: 'error', error: { type: 'rate_limit_error', message: 'slow down' } }]);
    const f = mock(limited(), limited(), limited(), limited());
    expect(await cloudChat(req('anthropic'), KEY, f, FAST)).toEqual({ ok: false, kind: 'quota', status: 429 });
    const g = mock(sse([{ type: 'error', error: { type: 'overloaded_error' } }]), anthropicStream(['ok']));
    expect(await cloudChat(req('anthropic'), KEY, g, FAST)).toEqual({ ok: true, text: 'ok' });
    const h = mock(sse([{ type: 'error', error: { type: 'authentication_error' } }]));
    expect(await cloudChat(req('anthropic'), KEY, h, FAST)).toEqual({ ok: false, kind: 'auth' });
    expect(h).toHaveBeenCalledTimes(1);
  });

  // Trước #85 trả ok với chữ rỗng: hỏi đáp lưu "Model không trả lời gì", tóm tắt nhờ viết lại JSON. Giờ báo đúng là bị bộ lọc chặn.
  it('gemini: mẩu không có text (bị chặn an toàn): filtered, không trả như đã xong', async () => {
    const f = mock(sse([{ candidates: [{ finishReason: 'SAFETY', index: 0 }] }]));
    expect(await cloudChat(req('gemini'), KEY, f)).toEqual({ ok: false, kind: 'filtered', status: 200, received: 0 });
    const g = mock(sse([{ promptFeedback: { blockReason: 'PROHIBITED_CONTENT' } }]));
    expect(await cloudChat(req('gemini'), KEY, g)).toEqual({ ok: false, kind: 'filtered', status: 200, received: 0 });
  });

  it('dòng data cuối không có xuống dòng vẫn được đọc', async () => {
    const f = mock(new Response('data: {"choices":[{"delta":{"content":"Xin "}}]}\n\ndata: {"choices":[{"delta":{"content":"chào"},"finish_reason":"stop"}]}', { status: 200 }));
    expect(await cloudChat(req('openai'), KEY, f)).toEqual({ ok: true, text: 'Xin chào' });
  });
});

/* #84: hết giờ tính theo lúc im lặng, không theo tổng thời gian. fetch giả giống fetch thật: signal huỷ thì body lỗi theo.
   AbortSignal.timeout chạy bằng đồng hồ nội bộ của Node mà fake timer không chạm tới: thay bằng bản dùng setTimeout
   để test thấy đúng đồng hồ của code (trên main, đồng hồ tổng 120 giây cắt stream đang chạy). */
const enc = new TextEncoder();
const chunk = (text: string) => enc.encode(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: text }, finish_reason: null }] })}\n\n`);
const finishChunk = enc.encode(`data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`);
/** Mỗi `everyMs` gửi một mẩu `tok{i} `, đủ `count` mẩu thì gửi dấu kết thúc (count = Infinity: không bao giờ hết).
    stallAfter: gửi chừng ấy mẩu rồi im lặng, không đóng kết nối. */
function timedFetch({ everyMs, count, stallAfter = Infinity }: { everyMs: number; count: number; stallAfter?: number }) {
  return vi.fn<FetchImpl>(async (_url, init) => {
    let i = 0; let timer: ReturnType<typeof setTimeout> | undefined;
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        const onAbort = () => { clearTimeout(timer); try { c.error(init.signal!.reason); } catch { /* đã đóng */ } };
        init.signal!.addEventListener('abort', onAbort, { once: true });
        const tick = () => {
          if (i >= stallAfter) return;
          if (i >= count) { c.enqueue(finishChunk); c.close(); return; }
          c.enqueue(chunk(`tok${i++} `)); timer = setTimeout(tick, everyMs);
        };
        timer = setTimeout(tick, everyMs);
      },
    });
    return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
  });
}
const tokens = (n: number) => Array.from({ length: n }, (_, i) => `tok${i} `).join('');

describe('electron/cloud-chat: hết giờ theo lúc im lặng (#84)', () => {
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });
  const fakeClock = () => {
    vi.useFakeTimers();
    vi.spyOn(AbortSignal, 'timeout').mockImplementation(ms => { const c = new AbortController(); setTimeout(() => c.abort(new DOMException('The operation timed out.', 'TimeoutError')), ms); return c.signal; });
  };

  it('mặc định: ngưỡng im lặng 120 giây, trần tổng 10 phút', () => {
    expect(IDLE_TIMEOUT_MS).toBe(120_000);
    expect(MAX_TOTAL_MS).toBe(600_000);
  });

  it('stream trả token đều mỗi giây trong 150 giây: nhận đủ, không huỷ', async () => {
    fakeClock();
    const f = timedFetch({ everyMs: 1000, count: 150 });
    const pieces: string[] = [];
    const p = cloudChat(req('openai'), KEY, f, { onText: x => pieces.push(x) });
    await vi.advanceTimersByTimeAsync(152_000);
    expect(await p).toEqual({ ok: true, text: tokens(150) });
    expect(pieces).toHaveLength(150);
    expect(f.mock.calls[0][1].signal!.aborted).toBe(false);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('đồng hồ thật, ngưỡng ngắn: token mỗi 20 ms trong 300 ms với timeoutMs 100 vẫn nhận đủ', async () => {
    const f = timedFetch({ everyMs: 20, count: 15 });
    expect(await cloudChat(req('openai'), KEY, f, { timeoutMs: 100 })).toEqual({ ok: true, text: tokens(15) });
  });

  it('nhận vài mẩu rồi im lặng quá ngưỡng: kind timeout kèm số ký tự đã nhận, không thử lại; câu báo không nói tới mạng', async () => {
    fakeClock();
    const f = timedFetch({ everyMs: 1000, count: 100, stallAfter: 3 });
    const p = cloudChat(req('openai'), KEY, f, FAST);
    await vi.advanceTimersByTimeAsync(3000 + IDLE_TIMEOUT_MS - 1000);
    let settled = false; p.then(() => { settled = true; });
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(2000);
    const r = await p;
    expect(r).toEqual({ ok: false, kind: 'timeout', status: 200, received: tokens(3).length });
    expect(f).toHaveBeenCalledTimes(1);
    const msg = cloudError('openai', 'timeout', 200, 'm', tokens(3).length);
    expect(msg).toContain('stopped responding');
    expect(msg).not.toMatch(/mạng|network|connection/i);
  });

  it('stream không bao giờ kết thúc: dừng ở trần tổng (opts.maxMs), kind timeout', async () => {
    fakeClock();
    const f = timedFetch({ everyMs: 1000, count: Infinity });
    const p = cloudChat(req('openai'), KEY, f, { maxMs: 30_000 });
    await vi.advanceTimersByTimeAsync(31_000);
    expect(await p).toMatchObject({ ok: false, kind: 'timeout', status: 200 });
  });

  it('đã có header nhưng chưa gửi byte nào, im lặng quá ngưỡng: timeout, received 0, không thử lại', async () => {
    fakeClock();
    const f = timedFetch({ everyMs: 1000, count: 100, stallAfter: 0 });
    const p = cloudChat(req('openai'), KEY, f, FAST);
    await vi.advanceTimersByTimeAsync(IDLE_TIMEOUT_MS + 1);
    expect(await p).toEqual({ ok: false, kind: 'timeout', status: 200, received: 0 });
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('đang chờ thử lại (503) không tính là im lặng: backoff dài hơn ngưỡng vẫn gọi lại được', async () => {
    fakeClock();
    const f = mock(fail(503, '{}', { 'retry-after': '3' }), openaiStream(['ok']));
    const p = cloudChat(req('openai'), KEY, f, { timeoutMs: 2000 });
    await vi.advanceTimersByTimeAsync(3500);
    expect(await p).toEqual({ ok: true, text: 'ok' });
    expect(f).toHaveBeenCalledTimes(2);
  });

  it('người dùng huỷ giữa stream: net như trước, không báo hết giờ', async () => {
    fakeClock();
    const ctrl = new AbortController();
    const f = timedFetch({ everyMs: 1000, count: 100 });
    const p = cloudChat(req('openai'), KEY, f, { signal: ctrl.signal });
    await vi.advanceTimersByTimeAsync(3500);
    ctrl.abort();
    await vi.advanceTimersByTimeAsync(0);
    expect(await p).toEqual({ ok: false, kind: 'net', status: 200 });
  });

  it('body không tự huỷ theo signal (mock, proxy lạ): vẫn dừng đúng ngưỡng im lặng', async () => {
    fakeClock();
    const f = mock(new Response(new ReadableStream<Uint8Array>({ start(c) { c.enqueue(chunk('Xin ')); } }), { status: 200 }));
    const p = cloudChat(req('openai'), KEY, f, { timeoutMs: 5000 });
    await vi.advanceTimersByTimeAsync(5001);
    expect(await p).toEqual({ ok: false, kind: 'timeout', status: 200, received: 4 });
  });
});

/* #85 cùng lớp ở đám mây: stream đóng mà thiếu dấu kết thúc thì câu trả lời chưa xong; dừng vì trần token thì bị cắt. */
describe('electron/cloud-chat: dấu kết thúc của stream', () => {
  it.each([
    ['openai', sse([{ choices: [{ delta: { content: 'Một phần' } }] }], { done: true })],
    ['anthropic', sse([{ type: 'message_start' }, { type: 'content_block_delta', delta: { type: 'text_delta', text: 'Một phần' } }])],
    ['gemini', sse([{ candidates: [{ content: { parts: [{ text: 'Một phần' }] } }] }])],
  ])('%s: thiếu dấu kết thúc → incomplete kèm số ký tự, không thử lại', async (pid, res) => {
    const f = mock(res as Response, openaiStream(['không tới đây']));
    expect(await cloudChat(req(pid as string), KEY, f, FAST)).toEqual({ ok: false, kind: 'incomplete', status: 200, received: 8 });
    expect(f).toHaveBeenCalledTimes(1);
  });
  it.each([
    ['openai', sse([{ choices: [{ delta: { content: 'Một phần' }, finish_reason: 'length' }] }], { done: true })],
    ['anthropic', sse([{ type: 'content_block_delta', delta: { type: 'text_delta', text: 'Một phần' } }, { type: 'message_delta', delta: { stop_reason: 'max_tokens' } }, { type: 'message_stop' }])],
    ['gemini', sse([{ candidates: [{ content: { parts: [{ text: 'Một phần' }] }, finishReason: 'MAX_TOKENS' }] }])],
  ])('%s: dừng vì trần token → length, không trả như đã xong', async (pid, res) => {
    expect(await cloudChat(req(pid as string), KEY, mock(res as Response), FAST)).toEqual({ ok: false, kind: 'length', status: 200, received: 8 });
  });
  it.each([
    ['openai', sse([{ choices: [{ delta: { content: 'Một phần' }, finish_reason: 'content_filter' }] }], { done: true })],
    ['anthropic', sse([{ type: 'content_block_delta', delta: { type: 'text_delta', text: 'Một phần' } }, { type: 'message_delta', delta: { stop_reason: 'refusal' } }, { type: 'message_stop' }])],
    ['gemini', sse([{ candidates: [{ content: { parts: [{ text: 'Một phần' }] }, finishReason: 'RECITATION' }] }])],
  ])('%s: dừng vì bộ lọc nội dung → filtered, message_stop theo sau không ghi đè', async (pid, res) => {
    expect(await cloudChat(req(pid as string), KEY, mock(res as Response), FAST)).toEqual({ ok: false, kind: 'filtered', status: 200, received: 8 });
  });
  it.each([['openai', 'tool_calls'], ['anthropic', 'stop_sequence'], ['anthropic', 'end_turn']])('%s: mã kết thúc bình thường %s → xong', async (pid, reason) => {
    const res = pid === 'openai' ? sse([{ choices: [{ delta: { content: 'ok' }, finish_reason: reason }] }])
      : sse([{ type: 'content_block_delta', delta: { type: 'text_delta', text: 'ok' } }, { type: 'message_delta', delta: { stop_reason: reason } }, { type: 'message_stop' }]);
    expect(await cloudChat(req(pid), KEY, mock(res))).toEqual({ ok: true, text: 'ok' });
  });

  /* Bảng tổ hợp (plan-review): cách stream kết thúc × đã có chữ hay chưa. Mỗi ô một kỳ vọng. */
  const ev = (content?: string, finish: string | null = null) => ({ choices: [{ delta: content === undefined ? {} : { content }, finish_reason: finish }] });
  it.each([
    ['stop, có chữ', [ev('ab'), ev(undefined, 'stop')], { ok: true, text: 'ab' }],
    ['stop, chưa có chữ', [ev(undefined, 'stop')], { ok: true, text: '' }],
    ['length, có chữ', [ev('ab', 'length')], { ok: false, kind: 'length', status: 200, received: 2 }],
    ['length, chưa có chữ', [ev(undefined, 'length')], { ok: false, kind: 'length', status: 200, received: 0 }],
    ['lọc nội dung, có chữ', [ev('ab', 'content_filter')], { ok: false, kind: 'filtered', status: 200, received: 2 }],
    ['lọc nội dung, chưa có chữ', [ev(undefined, 'content_filter')], { ok: false, kind: 'filtered', status: 200, received: 0 }],
    ['thiếu dấu kết thúc, có chữ', [ev('ab')], { ok: false, kind: 'incomplete', status: 200, received: 2 }],
    ['thiếu dấu kết thúc, chưa có chữ', [], { ok: false, kind: 'incomplete', status: 200, received: 0 }],
    ['error giữa stream, có chữ', [ev('ab'), { error: { message: 'boom' } }], { ok: false, kind: 'server' }],
    ['error giữa stream, chưa có chữ', [{ error: { message: 'boom' } }], { ok: false, kind: 'server' }],
  ])('openai, %s', async (_name, events, want) => {
    const f = mock(sse(events as unknown[], { done: true }), openaiStream(['không tới đây']));
    expect(await cloudChat(req('openai'), KEY, f, FAST)).toEqual(want);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('anthropic: stop_reason end_turn rồi message_stop → xong', async () => {
    expect(await cloudChat(req('anthropic'), KEY, mock(anthropicStream(['ok'])))).toEqual({ ok: true, text: 'ok' });
  });
});

describe('electron/cloud-chat: parseChatRequest', () => {
  it('đúng dạng: giữ provider, model, messages, json, temperature', () => {
    expect(parseChatRequest({ provider: 'openai', model: 'm', messages: MESSAGES, json: true, temperature: 0.5 })).toEqual({ provider: 'openai', model: 'm', messages: MESSAGES, json: true, temperature: 0.5 });
    expect(parseChatRequest({ provider: 'openai', model: 'm', messages: MESSAGES })).toEqual({ provider: 'openai', model: 'm', messages: MESSAGES, json: false });
  });
  it('sai dạng: null', () => {
    for (const bad of [null, 'x', {}, { provider: 'openai' }, { provider: 'openai', model: 'm', messages: [] }, { provider: 'openai', model: 'm', messages: [{ role: 'tool', content: 'x' }] }, { provider: 'openai', model: 'm', messages: [{ role: 'user', content: 1 }] }, { provider: 7, model: 'm', messages: MESSAGES }]) {
      expect(parseChatRequest(bad), JSON.stringify(bad)).toBeNull();
    }
  });
  it('không giữ trường lạ (key, url) từ renderer', () => {
    const r = parseChatRequest({ provider: 'openai', model: 'm', messages: MESSAGES, key: KEY, url: 'http://evil' }) as any;
    expect(r.key).toBeUndefined(); expect(r.url).toBeUndefined();
  });
});
