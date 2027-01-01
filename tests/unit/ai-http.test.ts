// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { chatRequest, httpFetch, ollamaTags, openaiModels, whisperInference, whisperRoot } from '../../src/ai/http';

const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });

describe('ai/http: mọi lời gọi tới server trên máy', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('httpFetch chuyển nguyên url và tuỳ chọn cho fetch', async () => {
    const f = vi.fn(async () => ok({}));
    vi.stubGlobal('fetch', f);
    const init = { method: 'GET' };
    await httpFetch('http://localhost:1/x', init);
    expect(f).toHaveBeenCalledWith('http://localhost:1/x', init);
  });

  it('lấy danh sách model: Ollama /api/tags, API tương thích OpenAI /v1/models', async () => {
    const f = vi.fn(async () => ok({ models: [{ name: 'qwen2.5:7b' }] }));
    vi.stubGlobal('fetch', f);
    expect(await ollamaTags('http://localhost:11434')).toEqual({ models: [{ name: 'qwen2.5:7b' }] });
    await openaiModels('http://localhost:1234/v1');
    expect(f.mock.calls.map(c => (c as any[])[0])).toEqual(['http://localhost:11434/api/tags', 'http://localhost:1234/v1/models']);
    expect((f.mock.calls[0] as any[])[1].signal).toBeInstanceOf(AbortSignal);
  });

  it('danh sách model báo lỗi kèm mã HTTP khi server trả lỗi', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 404 })));
    await expect(ollamaTags('http://localhost:11434')).rejects.toMatchObject({ status: 404 });
  });

  it('trò chuyện: Ollama /api/chat, API tương thích OpenAI /v1/chat/completions, gửi JSON', async () => {
    const f = vi.fn(async () => ok({}));
    vi.stubGlobal('fetch', f);
    const ctrl = new AbortController();
    await chatRequest('http://localhost:11434', true, { model: 'm' }, ctrl.signal);
    await chatRequest('http://localhost:1234/v1', false, { model: 'm' });
    const [[u1, i1], [u2]] = f.mock.calls as any[];
    expect(u1).toBe('http://localhost:11434/api/chat');
    expect(u2).toBe('http://localhost:1234/v1/chat/completions');
    expect(i1).toMatchObject({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"model":"m"}', signal: ctrl.signal });
  });

  it('whisper.cpp: GET / để kiểm tra, POST /inference với form', async () => {
    const f = vi.fn(async () => ok({}));
    vi.stubGlobal('fetch', f);
    const fd = new FormData();
    await whisperRoot('http://127.0.0.1:17821');
    await whisperInference('http://127.0.0.1:17821', fd);
    expect(f.mock.calls.map(c => [(c as any[])[0], (c as any[])[1].method])).toEqual([['http://127.0.0.1:17821/', 'GET'], ['http://127.0.0.1:17821/inference', 'POST']]);
    expect((f.mock.calls[1] as any[])[1].body).toBe(fd);
  });

  it('ngoài src/ai/http.ts không còn chỗ nào gọi fetch trực tiếp', () => {
    const files: string[] = [];
    const walk = (dir: string) => readdirSync(dir).forEach(name => { const p = join(dir, name); if (statSync(p).isDirectory()) walk(p); else if (/\.(ts|js)$/.test(p)) files.push(p); });
    walk('src');
    const callers = files.filter(p => /(^|[^\w.$])fetch\(/.test(readFileSync(p, 'utf8'))).map(p => p.split(/[\\/]/).join('/'));
    expect(callers).toEqual(['src/ai/http.ts']);
  });
});
