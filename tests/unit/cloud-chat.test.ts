import { afterEach, describe, expect, it, vi } from 'vitest';
import { cloudChat, parseChatRequest, type ChatRequest } from '../../electron/cloud-chat';
import type { FetchImpl } from '../../electron/cloud-models';

/* Tóm tắt và hỏi đáp qua đám mây ở tiến trình chính: fetch luôn là mock, không gọi mạng thật, không dùng key thật. */

const KEY = 'sk-SECRET-key-1234';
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
const fail = (status: number, body = '{}') => new Response(body, { status });
const mock = (...responses: Response[]) => {
  const f = vi.fn<FetchImpl>();
  responses.forEach(r => f.mockResolvedValueOnce(r));
  return f;
};
const callOf = (f: ReturnType<typeof mock>, i = 0) => ({ url: f.mock.calls[i][0] as string, init: f.mock.calls[i][1], headers: f.mock.calls[i][1].headers as Record<string, string>, body: JSON.parse(f.mock.calls[i][1].body as string) });

const openaiStream = (parts: string[]) => sse(parts.map(p => ({ object: 'chat.completion.chunk', choices: [{ index: 0, delta: { content: p } }] })), { done: true });
const anthropicStream = (parts: string[]) => sse([
  { type: 'message_start', message: { id: 'msg_1', role: 'assistant' } },
  { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
  ...parts.map(p => ({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: p } })),
  { type: 'ping' },
  { type: 'message_delta', delta: { stop_reason: 'end_turn' } },
  { type: 'message_stop' },
]);
const geminiStream = (parts: string[]) => sse(parts.map(p => ({ candidates: [{ content: { parts: [{ text: p }], role: 'model' }, index: 0 }] })), { crlf: true });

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
    ['429', 'openai', () => fail(429, '{"error":{"message":"You exceeded your current quota","code":"insufficient_quota"}}'), { ok: false, kind: 'quota', status: 429 }],
    ['429', 'gemini', () => fail(429, '{"error":{"code":429,"status":"RESOURCE_EXHAUSTED"}}'), { ok: false, kind: 'quota', status: 429 }],
    ['404 model', 'openai', () => fail(404, '{"error":{"message":"The model `m-1` does not exist","code":"model_not_found"}}'), { ok: false, kind: 'model', status: 404 }],
    ['400 context openai', 'openai', () => fail(400, '{"error":{"message":"This model\'s maximum context length is 16385 tokens.","code":"context_length_exceeded"}}'), { ok: false, kind: 'ctx', status: 400 }],
    ['400 context anthropic', 'anthropic', () => fail(400, '{"type":"error","error":{"type":"invalid_request_error","message":"prompt is too long: 210000 tokens > 200000 maximum"}}'), { ok: false, kind: 'ctx', status: 400 }],
    ['400 context gemini', 'gemini', () => fail(400, '{"error":{"code":400,"message":"The input token count (1200000) exceeds the maximum number of tokens allowed (1048576)."}}'), { ok: false, kind: 'ctx', status: 400 }],
    ['400 khác', 'openai', () => fail(400, `{"error":{"message":"Bad request ${KEY}"}}`), { ok: false, kind: 'server', status: 400 }],
    ['500', 'anthropic', () => fail(500, 'Internal error'), { ok: false, kind: 'server', status: 500 }],
    ['529 overloaded', 'anthropic', () => fail(529, '{"type":"error","error":{"type":"overloaded_error"}}'), { ok: false, kind: 'server', status: 529 }],
    ['503', 'gemini', () => fail(503), { ok: false, kind: 'server', status: 503 }],
  ])('phân loại lỗi HTTP %s (%s)', async (_name, provider, res, expected) => {
    const r = await cloudChat(req(provider), KEY, mock(res()));
    expect(r).toEqual(expected);
    expect(JSON.stringify(r)).not.toContain(KEY);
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
    const r = await cloudChat(req('openai'), KEY, f);
    expect(r.ok).toBe(false);
    expect(f.mock.calls.length).toBeLessThanOrEqual(3);
  });

  it('lỗi mạng: net, không ghi key ra console', async () => {
    const spies = (['log', 'warn', 'error', 'info', 'debug'] as const).map(m => vi.spyOn(console, m).mockImplementation(() => {}));
    const f = vi.fn<FetchImpl>().mockRejectedValue(new TypeError(`fetch failed for ${KEY}`));
    const r = await cloudChat(req('gemini'), KEY, f);
    expect(r).toEqual({ ok: false, kind: 'net' });
    for (const s of spies) expect(s).not.toHaveBeenCalled();
  });

  it('quá thời gian (opts.timeoutMs): huỷ request và trả net', async () => {
    const f = vi.fn<FetchImpl>((_url, init) => new Promise<Response>((_resolve, reject) => {
      init.signal!.addEventListener('abort', () => reject(init.signal!.reason));
    }));
    const r = await cloudChat(req('openai'), KEY, f, { timeoutMs: 20 });
    expect(r).toEqual({ ok: false, kind: 'net' });
    expect(f.mock.calls[0][1].signal!.aborted).toBe(true);
  });

  it('huỷ bằng opts.signal: request bị huỷ, trả net', async () => {
    const ctrl = new AbortController();
    const f = vi.fn<FetchImpl>((_url, init) => new Promise<Response>((_resolve, reject) => {
      init.signal!.addEventListener('abort', () => reject(init.signal!.reason));
      ctrl.abort();
    }));
    expect(await cloudChat(req('anthropic'), KEY, f, { signal: ctrl.signal })).toEqual({ ok: false, kind: 'net' });
  });

  it('stream đứt giữa chừng: net kèm mã 200', async () => {
    let pulls = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(c) { if (pulls++ === 0) c.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"Xin "}}]}\n\n')); else c.error(new TypeError('socket hang up')); },
    });
    const f = mock(new Response(body, { status: 200 }));
    const pieces: string[] = [];
    expect(await cloudChat(req('openai'), KEY, f, { onText: p => pieces.push(p) })).toEqual({ ok: false, kind: 'net', status: 200 });
    expect(pieces).toEqual(['Xin ']);
  });

  it('anthropic báo lỗi trong stream (event error): phân loại theo type', async () => {
    const f = mock(sse([{ type: 'message_start' }, { type: 'error', error: { type: 'rate_limit_error', message: 'slow down' } }]));
    expect(await cloudChat(req('anthropic'), KEY, f)).toEqual({ ok: false, kind: 'quota' });
    const g = mock(sse([{ type: 'error', error: { type: 'overloaded_error' } }]));
    expect(await cloudChat(req('anthropic'), KEY, g)).toEqual({ ok: false, kind: 'server' });
  });

  it('gemini: mẩu không có text (bị chặn an toàn) bỏ qua, trả chữ rỗng', async () => {
    const f = mock(sse([{ candidates: [{ finishReason: 'SAFETY', index: 0 }] }]));
    expect(await cloudChat(req('gemini'), KEY, f)).toEqual({ ok: true, text: '' });
  });

  it('dòng data cuối không có xuống dòng vẫn được đọc', async () => {
    const f = mock(new Response('data: {"choices":[{"delta":{"content":"Xin "}}]}\n\ndata: {"choices":[{"delta":{"content":"chào"}}]}', { status: 200 }));
    expect(await cloudChat(req('openai'), KEY, f)).toEqual({ ok: true, text: 'Xin chào' });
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
