// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { listModels, type FetchImpl } from '../../electron/cloud-models';

/* Liệt kê model đám mây ở tiến trình chính: fetch luôn là mock, không gọi mạng thật. */

const KEY = 'sk-SECRET-key-1234';
const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
const fail = (status: number, body = '{}') => new Response(body, { status });
const mock = (...responses: Response[]) => {
  const f = vi.fn<FetchImpl>();
  responses.forEach(r => f.mockResolvedValueOnce(r));
  return f;
};
const headersOf = (f: ReturnType<typeof mock>, i = 0) => f.mock.calls[i][1].headers as Record<string, string>;

describe('electron/cloud-models: listModels', () => {
  afterEach(() => { vi.restoreAllMocks(); });

  it('openai: GET /v1/models với Bearer, chỉ giữ model chat, sắp xếp và bỏ trùng', async () => {
    const f = mock(ok({ data: ['gpt-4o', 'o3-mini', 'chatgpt-4o-latest', 'gpt-4.1', 'gpt-4o', 'text-embedding-3-small', 'tts-1', 'whisper-1', 'gpt-4o-transcribe', 'dall-e-3', 'gpt-image-1', 'omni-moderation-latest', 'babbage-002'].map(id => ({ id })) }));
    const r = await listModels('openai', KEY, f);
    expect(f).toHaveBeenCalledTimes(1);
    expect(f.mock.calls[0][0]).toBe('https://api.openai.com/v1/models');
    expect(f.mock.calls[0][1].method).toBe('GET');
    expect(headersOf(f).Authorization).toBe(`Bearer ${KEY}`);
    expect(r).toEqual({ ok: true, models: ['chatgpt-4o-latest', 'gpt-4.1', 'gpt-4o', 'o3-mini'] });
  });

  it('openai-stt: chỉ giữ model transcribe/whisper', async () => {
    const f = mock(ok({ data: ['gpt-4o', 'whisper-1', 'gpt-4o-mini-transcribe', 'gpt-4o-transcribe', 'tts-1'].map(id => ({ id })) }));
    const r = await listModels('openai-stt', KEY, f);
    expect(f.mock.calls[0][0]).toBe('https://api.openai.com/v1/models');
    expect(r).toEqual({ ok: true, models: ['gpt-4o-mini-transcribe', 'gpt-4o-transcribe', 'whisper-1'] });
  });

  it('anthropic: x-api-key, anthropic-version và phân trang has_more/last_id → after_id', async () => {
    const f = mock(
      ok({ data: [{ id: 'claude-opus-5-5' }, { id: 'claude-sonnet-5-5' }], has_more: true, last_id: 'claude-sonnet-5-5' }),
      ok({ data: [{ id: 'claude-haiku-5-5' }], has_more: false, last_id: 'claude-haiku-5-5' }),
    );
    const r = await listModels('anthropic', KEY, f);
    expect(f).toHaveBeenCalledTimes(2);
    expect(f.mock.calls[0][0]).toBe('https://api.anthropic.com/v1/models?limit=1000');
    expect(f.mock.calls[1][0]).toBe('https://api.anthropic.com/v1/models?limit=1000&after_id=claude-sonnet-5-5');
    expect(headersOf(f)['x-api-key']).toBe(KEY);
    expect(headersOf(f)['anthropic-version']).toBe('2023-06-01');
    expect(r).toEqual({ ok: true, models: ['claude-haiku-5-5', 'claude-opus-5-5', 'claude-sonnet-5-5'] });
  });

  it('gemini: key trong header x-goog-api-key, không nằm trong URL; phân trang nextPageToken và lọc generateContent', async () => {
    const f = mock(
      ok({ models: [
        { name: 'models/gemini-2.5-pro', supportedGenerationMethods: ['generateContent', 'countTokens'] },
        { name: 'models/text-embedding-004', supportedGenerationMethods: ['embedContent'] },
      ], nextPageToken: 'tok/2' }),
      ok({ models: [
        { name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] },
        { name: 'models/aqa' },
      ] }),
    );
    const r = await listModels('gemini', KEY, f);
    expect(f).toHaveBeenCalledTimes(2);
    expect(f.mock.calls[0][0]).toBe('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000');
    expect(f.mock.calls[1][0]).toBe('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000&pageToken=tok%2F2');
    for (const [url] of f.mock.calls) expect(url).not.toContain(KEY);
    expect(headersOf(f)['x-goog-api-key']).toBe(KEY);
    expect(r).toEqual({ ok: true, models: ['gemini-2.5-flash', 'gemini-2.5-pro'] });
  });

  it('deepgram: Authorization Token, lấy stt có batch=true theo canonical_name, bỏ trùng', async () => {
    const f = mock(ok({
      stt: [
        { name: 'general', canonical_name: 'nova-3', batch: true },
        { name: 'meeting', canonical_name: 'nova-3', batch: true },
        { name: 'general', canonical_name: 'nova-2', batch: true },
        { name: 'flux', canonical_name: 'flux-general-en', batch: false, streaming: true },
      ],
      tts: [{ name: 'aura', canonical_name: 'aura-asteria-en' }],
    }));
    const r = await listModels('deepgram', KEY, f);
    expect(f.mock.calls[0][0]).toBe('https://api.deepgram.com/v1/models');
    expect(headersOf(f).Authorization).toBe(`Token ${KEY}`);
    expect(r).toEqual({ ok: true, models: ['nova-2', 'nova-3'] });
  });

  it('danh sách rỗng vẫn ok', async () => {
    expect(await listModels('openai', KEY, mock(ok({ data: [] })))).toEqual({ ok: true, models: [] });
  });

  it('nhà cung cấp khác: unsupported, không gọi fetch', async () => {
    const f = mock();
    expect(await listModels('google-stt', KEY, f)).toEqual({ ok: false, kind: 'unsupported' });
    expect(await listModels('ollama', KEY, f)).toEqual({ ok: false, kind: 'unsupported' });
    expect(f).not.toHaveBeenCalled();
  });

  it.each([
    ['401', () => fail(401, `{"error":"invalid key ${KEY}"}`), { ok: false, kind: 'auth', status: 401 }],
    ['403', () => fail(403), { ok: false, kind: 'auth', status: 403 }],
    ['400 API_KEY_INVALID', () => fail(400, `{"error":{"status":"INVALID_ARGUMENT","details":[{"reason":"API_KEY_INVALID"}],"message":"${KEY}"}}`), { ok: false, kind: 'auth', status: 400 }],
    ['400 body khác', () => fail(400, `{"error":{"status":"INVALID_ARGUMENT","message":"Bad request ${KEY}"}}`), { ok: false, kind: 'server', status: 400 }],
    ['200 body không phải JSON', () => new Response(`<html>proxy ${KEY}</html>`, { status: 200 }), { ok: false, kind: 'server', status: 200 }],
    ['429', () => fail(429), { ok: false, kind: 'quota', status: 429 }],
    ['500', () => fail(500, 'Internal error'), { ok: false, kind: 'server', status: 500 }],
    ['503', () => fail(503), { ok: false, kind: 'server', status: 503 }],
  ])('phân loại lỗi %s (retry.max = 1: không thử lại)', async (_name, res, expected) => {
    const f = mock(res());
    const r = await listModels('gemini', KEY, f, { retry: { max: 1 } });
    expect(r).toEqual(expected);
    expect(f).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(r)).not.toContain(KEY);
  });

  it('lỗi giữa chừng khi phân trang trả lỗi, không trả danh sách dở dang', async () => {
    const f = mock(ok({ data: [{ id: 'claude-opus-5-5' }], has_more: true, last_id: 'claude-opus-5-5' }), fail(429));
    expect(await listModels('anthropic', KEY, f, { retry: { max: 1 } })).toEqual({ ok: false, kind: 'quota', status: 429 });
  });

  /* ---------- Thử lại khi 429 (gọi quá nhanh) hoặc 503 (quá tải): tối đa 3 lần gọi mỗi request ---------- */
  const FAST = { retry: { baseMs: 0 } };

  it('503 rồi 200: thành công, gọi 2 lần', async () => {
    const f = mock(fail(503), ok({ data: [{ id: 'gpt-4o' }] }));
    expect(await listModels('openai', KEY, f, FAST)).toEqual({ ok: true, models: ['gpt-4o'] });
    expect(f).toHaveBeenCalledTimes(2);
  });

  it('503, 503 rồi 200: thành công ở lần gọi thứ 3', async () => {
    const f = mock(fail(503), fail(503), ok({ data: [{ id: 'gpt-4o' }, { id: 'gpt-4.1' }] }));
    expect(await listModels('openai', KEY, f, FAST)).toEqual({ ok: true, models: ['gpt-4.1', 'gpt-4o'] });
    expect(f).toHaveBeenCalledTimes(3);
  });

  it('429 (gọi quá nhanh), 429 rồi 200: thành công ở lần gọi thứ 3', async () => {
    const f = mock(fail(429, '{"error":"rate limit"}'), fail(429, '{"error":"rate limit"}'), ok({ data: [{ id: 'gpt-4o' }] }));
    expect(await listModels('openai', KEY, f, FAST)).toEqual({ ok: true, models: ['gpt-4o'] });
    expect(f).toHaveBeenCalledTimes(3);
  });

  it('mặc định (không truyền retry): 503 liên tục thì dừng sau 3 lần gọi, không gọi lần thứ 4', async () => {
    vi.useFakeTimers();
    try {
      const f = mock(fail(503), fail(503), fail(503), fail(503));
      const p = listModels('openai', KEY, f);
      await vi.advanceTimersByTimeAsync(8000);
      expect(await p).toEqual({ ok: false, kind: 'server', status: 503 });
      expect(f).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it('503 rồi 200: body của phản hồi 503 bị huỷ trước khi gọi lại', async () => {
    const first = fail(503, 'Service Unavailable');
    const cancel = vi.spyOn(first.body!, 'cancel');
    const f = vi.fn<FetchImpl>()
      .mockResolvedValueOnce(first)
      .mockImplementationOnce(async () => {
        expect(cancel).toHaveBeenCalledTimes(1);
        return ok({ data: [{ id: 'gpt-4o' }] });
      });
    expect(await listModels('openai', KEY, f, FAST)).toEqual({ ok: true, models: ['gpt-4o'] });
    expect(f).toHaveBeenCalledTimes(2);
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it('429 rồi 200: body đã đọc để dò hạn mức, không huỷ thêm', async () => {
    const first = fail(429, '{"error":"rate limit"}');
    const cancel = vi.spyOn(first.body!, 'cancel');
    const f = mock(first, ok({ data: [{ id: 'gpt-4o' }] }));
    expect(await listModels('openai', KEY, f, FAST)).toEqual({ ok: true, models: ['gpt-4o'] });
    expect(first.bodyUsed).toBe(true);
    expect(cancel).not.toHaveBeenCalled();
  });

  it('429 ba lần: báo quota kèm 429, gọi đúng 3 lần', async () => {
    const f = mock(fail(429, `{"error":"rate limit ${KEY}"}`), fail(429), fail(429), ok({ data: [] }));
    const r = await listModels('openai', KEY, f, FAST);
    expect(r).toEqual({ ok: false, kind: 'quota', status: 429 });
    expect(f).toHaveBeenCalledTimes(3);
    expect(JSON.stringify(r)).not.toContain(KEY);
  });

  it('503 ba lần: báo server kèm 503, gọi đúng 3 lần', async () => {
    const f = mock(fail(503), fail(503), fail(503), ok({ data: [] }));
    expect(await listModels('openai', KEY, f, FAST)).toEqual({ ok: false, kind: 'server', status: 503 });
    expect(f).toHaveBeenCalledTimes(3);
  });

  it.each([
    ['401', () => fail(401, `{"error":"invalid key ${KEY}"}`), { ok: false, kind: 'auth', status: 401 }],
    ['403', () => fail(403), { ok: false, kind: 'auth', status: 403 }],
    ['400', () => fail(400), { ok: false, kind: 'server', status: 400 }],
    ['500', () => fail(500), { ok: false, kind: 'server', status: 500 }],
  ])('%s: không thử lại, gọi 1 lần', async (_name, res, expected) => {
    const f = mock(res(), ok({ data: [] }));
    const r = await listModels('openai', KEY, f, FAST);
    expect(r).toEqual(expected);
    expect(f).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(r)).not.toContain(KEY);
  });

  it('lỗi mạng: không thử lại', async () => {
    const f = vi.fn<FetchImpl>().mockRejectedValueOnce(new TypeError('fetch failed')).mockResolvedValueOnce(ok({ data: [] }));
    expect(await listModels('openai', KEY, f, FAST)).toEqual({ ok: false, kind: 'net' });
    expect(f).toHaveBeenCalledTimes(1);
  });

  it.each([
    'insufficient_quota',
    'quota_exceeded',
    'GenerateRequestsPerDayPerProjectPerModel',
    'spend limit reached',
  ])('429 hết hạn mức (%s): báo ngay, gọi 1 lần, không lộ body', async (marker) => {
    const f = mock(fail(429, `{"error":{"code":"${marker}","message":"${KEY}"}}`), ok({ data: [] }));
    const r = await listModels('openai', KEY, f, FAST);
    expect(r).toEqual({ ok: false, kind: 'quota', status: 429 });
    expect(f).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(r)).not.toContain(KEY);
    expect(JSON.stringify(r)).not.toContain(marker);
  });

  it('tôn trọng Retry-After: chờ đúng thời gian máy chủ yêu cầu thay vì backoff', async () => {
    vi.useFakeTimers();
    try {
      const f = mock(new Response('{}', { status: 503, headers: { 'Retry-After': '2' } }), ok({ data: [{ id: 'gpt-4o' }] }));
      const p = listModels('openai', KEY, f, FAST);
      await vi.advanceTimersByTimeAsync(1999);
      expect(f).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(await p).toEqual({ ok: true, models: ['gpt-4o'] });
      expect(f).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('Retry-After vượt capMs: dừng ngay, trả lỗi', async () => {
    const f = mock(new Response('{}', { status: 429, headers: { 'Retry-After': '30' } }), ok({ data: [] }));
    expect(await listModels('openai', KEY, f, FAST)).toEqual({ ok: false, kind: 'quota', status: 429 });
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('tổng thời gian chờ vượt totalMs: dừng, trả lỗi', async () => {
    const after = () => new Response('{}', { status: 503, headers: { 'retry-after-ms': '30' } });
    const f = mock(after(), after(), ok({ data: [] }));
    expect(await listModels('openai', KEY, f, { retry: { totalMs: 40 } })).toEqual({ ok: false, kind: 'server', status: 503 });
    expect(f).toHaveBeenCalledTimes(2);
  });

  it('phân trang Anthropic: trang 2 gặp 503 rồi 200 → đủ danh sách', async () => {
    const f = mock(
      ok({ data: [{ id: 'claude-opus-5-5' }], has_more: true, last_id: 'claude-opus-5-5' }),
      fail(503),
      ok({ data: [{ id: 'claude-haiku-5-5' }], has_more: false }),
    );
    expect(await listModels('anthropic', KEY, f, FAST)).toEqual({ ok: true, models: ['claude-haiku-5-5', 'claude-opus-5-5'] });
    expect(f).toHaveBeenCalledTimes(3);
    expect(f.mock.calls[1][0]).toBe(f.mock.calls[2][0]);
    expect(f.mock.calls[2][0]).toContain('after_id=claude-opus-5-5');
  });

  it('lỗi mạng: net, không ghi key ra console', async () => {
    const spies = (['log', 'warn', 'error', 'info', 'debug'] as const).map(m => vi.spyOn(console, m).mockImplementation(() => {}));
    const f = vi.fn<FetchImpl>().mockRejectedValue(new TypeError(`fetch failed for ${KEY}`));
    const r = await listModels('deepgram', KEY, f);
    expect(r).toEqual({ ok: false, kind: 'net' });
    expect(JSON.stringify(r)).not.toContain(KEY);
    for (const s of spies) expect(s).not.toHaveBeenCalled();
  });

  it('quá thời gian (opts.timeoutMs): huỷ request và trả net', async () => {
    const f = vi.fn<FetchImpl>((_url, init) => new Promise<Response>((_resolve, reject) => {
      init.signal!.addEventListener('abort', () => reject(init.signal!.reason));
    }));
    const r = await listModels('openai', KEY, f, { timeoutMs: 20 });
    expect(r).toEqual({ ok: false, kind: 'net' });
    expect(f.mock.calls[0][1].signal!.aborted).toBe(true);
  });

  it('mặc định đặt tín hiệu huỷ cho mỗi request', async () => {
    const f = mock(ok({ data: [] }));
    await listModels('openai', KEY, f);
    expect(f.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
  });
});
