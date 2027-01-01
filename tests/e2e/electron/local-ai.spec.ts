import { readFileSync } from 'node:fs';
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { launchApp, STORE_KEY, todayAt, type Launched } from './launch';
import { openSide } from '../side-tab';

/* Bản desktop gọi server AI trên máy qua tiến trình chính (electron/main.ts, src/ai/http.ts) và cất API key vào Keychain.
   Ollama giả lập là server HTTP thật trên 127.0.0.1, KHÔNG trả header CORS và từ chối request có Origin
   (như Ollama chạy không có OLLAMA_ORIGINS): trình duyệt gọi thẳng sẽ lỗi, gọi qua tiến trình chính thì được.
   Mạng ra ngoài bị chặn: net.fetch của tiến trình chính chỉ cho qua 127.0.0.1, mọi API đám mây coi như mất mạng
   (không gọi API thật, key trong test là chuỗi giả). */

const MODELS = ['qwen2.5:7b', 'llama3.1:8b'];
// Phiên bản dữ liệu có migration v3 (kết nối thật, bỏ model mặc định), xem DATA_VERSION trong src/data/migrate.ts
const MIN_DATA_VERSION = 3;
const pause = (ms: number) => new Promise(r => setTimeout(r, ms));

test.describe.configure({ mode: 'serial' });

let run: Launched;
let page: Page;
let server: Server;
let base: string;
const seen: { path: string; headers: IncomingHttpHeaders; closedEarly?: boolean }[] = [];
/** Host ngoài máy mà tiến trình chính đã định gọi (chỉ ghi host, không ghi key) */
const blocked = async () => run.app.evaluate(() => (globalThis as any).__blockedHosts as string[]);

test.beforeAll(async () => {
  test.setTimeout(180_000);
  server = createServer(async (req, res) => {
    const call = { path: req.url || '', headers: req.headers } as (typeof seen)[number];
    seen.push(call);
    if (req.headers.origin) { res.writeHead(403); res.end(); return; }
    if (req.method === 'GET' && req.url === '/api/tags') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ models: MODELS.map(name => ({ name })) }));
      return;
    }
    if (req.method === 'POST' && req.url === '/api/chat') {
      let body = ''; for await (const c of req) body += c;
      const { slow } = JSON.parse(body);
      res.on('close', () => { if (!res.writableEnded) call.closedEarly = true; });
      res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
      const words = ['Cuộc ', 'họp ', 'chốt ', 'phương án hai.'];
      for (const w of words) {
        if (res.destroyed) return;
        res.write(JSON.stringify({ message: { role: 'assistant', content: w }, done: false }) + '\n');
        await pause(slow ? 400 : 150);
      }
      res.end(JSON.stringify({ message: { role: 'assistant', content: '' }, done: true }) + '\n');
      return;
    }
    res.writeHead(404); res.end();
  });
  await new Promise<void>(r => server.listen(0, '127.0.0.1', () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  // 15:55: dữ liệu mẫu có cuộc họp 16:00 chưa ghi nên thẻ Sắp họp nổi ở góc dưới phải, đúng chỗ khung Hỏi đáp
  run = await launchApp({ now: todayAt(15, 55) });
  page = run.page;
  await run.app.evaluate(({ net }) => {
    const real = net.fetch.bind(net); const hosts: string[] = []; (globalThis as any).__blockedHosts = hosts;
    net.fetch = ((url: string, init?: RequestInit) => {
      // Trang của app cũng tải qua net.fetch (file:), chỉ chặn http(s) ra ngoài máy
      const u = new URL(String(url)); const host = u.hostname;
      if (!/^https?:$/.test(u.protocol) || host === '127.0.0.1' || host === 'localhost') return real(url, init);
      hosts.push(host);
      return Promise.reject(new TypeError('net::ERR_INTERNET_DISCONNECTED'));
    }) as typeof net.fetch;
  });
});

test.afterAll(async () => {
  await run?.close();
  await new Promise(r => server?.close(r));
});

const slot = () => page.locator('section.ai-slot[aria-labelledby="ai-llm-title"]');

test('Kết nối Ollama không cần OLLAMA_ORIGINS: gọi qua tiến trình chính, không gửi Origin', async () => {
  // Trình duyệt gọi thẳng thì bị chặn (CORS), đúng như bản web
  const direct = await page.evaluate(async u => { try { await fetch(u + '/api/tags'); return 'ok'; } catch { return 'blocked'; } }, base);
  expect(direct).toBe('blocked');

  seen.length = 0;
  await page.evaluate(() => { location.hash = '#/settings/ai'; });
  await slot().locator('#ai-llm-endpoint').fill(base);
  await slot().locator('[data-action="ai-test"]').click();
  await expect(page.locator('#toast-root')).toContainText(`Connected to Ollama, found ${MODELS.length} models. Choose a model to use.`);
  await expect(slot().locator('.ai-slot-head .badge')).toHaveText(`Connected · ${MODELS.length} models`);
  // Không tự chọn model: option đầu "Choose a model…" rỗng và đang được chọn
  await expect(slot().locator('select#ai-llm-model option')).toHaveText(['Choose a model…', ...MODELS]);
  await expect(slot().locator('select#ai-llm-model')).toHaveValue('');
  expect(seen.map(c => c.path)).toEqual(['/api/tags']);
  expect(seen[0].headers.origin).toBeUndefined();
});

test('HD-05 qua tiến trình chính: câu trả lời của Ollama hiện dần từng chữ', async () => {
  // Chưa chọn model thì Lưu bị chặn; chọn model thứ hai (không phải model đầu danh sách) rồi Lưu
  await slot().locator('button[type="submit"]').click();
  await expect(page.locator('#toast-root')).toContainText('Choose a model before saving.');
  await page.locator('#ai-llm-model-cb').click();
  await page.locator('.sel-pop[role="listbox"]').getByRole('option', { name: MODELS[1] }).click();
  await expect(slot().locator('select#ai-llm-model')).toHaveValue(MODELS[1]);
  await slot().locator('button[type="submit"]').click();
  await expect(page.locator('#toast-root')).toContainText('Now using Ollama.');
  await page.evaluate(() => { location.hash = '#/note/n-1on1-minh'; });
  await openSide(page); await page.locator('#side-pane [data-action="toggle-chat"]').click();
  await page.evaluate(() => {
    const texts: string[] = []; (window as any).__answer = texts;
    new MutationObserver(() => { const b = [...document.querySelectorAll('#chat-log .bubble-ai')].pop(); const t = b?.querySelector('.bubble-text, p')?.textContent || b?.textContent || ''; if (texts.at(-1) !== t) texts.push(t); })
      .observe(document.querySelector('#chat-log')!, { childList: true, subtree: true, characterData: true });
  });
  // Bản desktop không vẽ thẻ mời ghi trong trang (#288)
  await expect(page.locator('#detect-root')).toBeEmpty();
  await page.locator('#chat-input').fill('Cuộc họp chốt gì?');
  await page.locator('[data-form="chat"] button[type="submit"]').click();
  const answer = page.locator('#chat-log .bubble-ai').last();
  await expect(answer.locator('.bubble-by')).toHaveText(`Ollama · ${MODELS[1]}`, { timeout: 10_000 });
  await expect(answer).toContainText('Cuộc họp chốt phương án hai.');
  const grew = (await page.evaluate(() => (window as any).__answer as string[])).filter(t => t.includes('Cuộc') && !t.includes('phương án hai.'));
  expect(grew.length).toBeGreaterThanOrEqual(1);
});

test('trò chuyện trả về dạng stream: các mẩu tới dần trước khi xong', async () => {
  const got = await page.evaluate(u => new Promise<{ status: number; type: string | null; parts: { text: string; at: number }[]; doneAt: number }>((resolve, reject) => {
    const parts: { text: string; at: number }[] = []; const t0 = performance.now(); const dec = new TextDecoder();
    const req = { url: u + '/api/chat', method: 'POST', headers: [['content-type', 'application/json']], body: new TextEncoder().encode(JSON.stringify({ model: 'qwen2.5:7b', stream: true })) };
    (window as any).tawny.http.fetch(1001, req, (ev: any) => {
      if (ev.chunk) parts.push({ text: dec.decode(ev.chunk), at: performance.now() - t0 });
      else if (ev.done) resolve({ ...head, parts, doneAt: performance.now() - t0 });
      else reject(new Error(ev.error));
    }).then((h: any) => { head.status = h.status; head.type = new Headers(h.headers).get('content-type'); }, reject);
    const head: any = {};
  }), base);
  expect(got.status).toBe(200);
  expect(got.type).toBe('application/x-ndjson');
  expect(got.parts.length).toBeGreaterThanOrEqual(3);
  expect(got.doneAt - got.parts[0].at).toBeGreaterThan(300);
  const text = got.parts.map(p => p.text).join('').trim().split('\n').map(l => JSON.parse(l).message.content).join('');
  expect(text).toBe('Cuộc họp chốt phương án hai.');
});

test('huỷ giữa chừng: tiến trình chính đóng kết nối tới server', async () => {
  seen.length = 0;
  await page.evaluate(u => new Promise<void>(resolve => {
    const http = (window as any).tawny.http;
    const req = { url: u + '/api/chat', method: 'POST', headers: [['content-type', 'application/json']], body: new TextEncoder().encode('{"slow":true}') };
    http.fetch(1002, req, (ev: any) => { if (ev.chunk) { http.abort(1002); resolve(); } });
  }), base);
  await expect.poll(() => seen[0]?.closedEarly).toBe(true);
});

test('chỉ gọi được server trên máy: host khác bị từ chối', async () => {
  const err = await page.evaluate(() => (window as any).tawny.http.fetch(1003, { url: 'http://example.com/api/tags', method: 'GET', headers: [] }, () => {}).then(() => '', (e: Error) => e.message));
  expect(err).toContain('Only servers on this machine can be called');
});

// Key giả, không phải key thật; 4 ký tự cuối khác nhau để biết key nào đang lưu
const OLD = 'sk-old-plain-e2e-1111'; const NEW = 'sk-new-plain-e2e-2222';
const keyState = () => page.evaluate(() => (window as any).tawny.secrets.has('openai') as { has: boolean; hint: string });
/** secrets.json trong TAWNY_USER_DATA chỉ chứa bản đã mã hoá */
function expectSecretsFileEncrypted() {
  const file = readFileSync(path.join(run.userData, 'secrets.json'), 'utf8');
  expect(Object.keys(JSON.parse(file))).toEqual(['openai']);
  expect(file).not.toContain(OLD);
  expect(file).not.toContain(NEW);
}

test('nâng cấp dữ liệu: API key cũ chuyển vào Keychain, localStorage không còn key dạng chữ thường', async () => {
  await page.evaluate(([k, key]) => {
    const s = JSON.parse(localStorage.getItem(k) as string);
    s.schemaVersion = 1;
    s.settings.ai.profiles.openai = { model: 'gpt-4.1', key, endpoint: '' };
    s.settings.ai.llm = { ...s.settings.ai.llm, provider: 'openai', model: 'gpt-4.1', key, endpoint: '' };
    localStorage.setItem(k, JSON.stringify(s));
  }, [STORE_KEY, OLD]);
  await page.reload();
  await page.waitForFunction(([k, v]) => JSON.parse(localStorage.getItem(k as string) as string).schemaVersion >= (v as number), [STORE_KEY, MIN_DATA_VERSION] as const);
  expect(await page.evaluate(k => localStorage.getItem(k), STORE_KEY)).not.toContain(OLD);
  // Renderer không đọc được key, chỉ biết đã có key và 4 ký tự cuối
  expect(await page.evaluate(() => typeof (window as any).tawny.secrets.get)).toBe('undefined');
  expect(await keyState()).toEqual({ has: true, hint: '••••1111' });
  expectSecretsFileEncrypted();

  // Màn Model AI: ô key luôn trống, chỉ báo đã lưu key
  await page.evaluate(() => { location.hash = '#/settings/ai'; });
  const key = slot().locator('#ai-llm-key');
  await expect(key).toHaveValue('');
  await expect(key).toHaveAttribute('placeholder', 'Saved key ••••1111');
  await expect(slot().locator('#ai-llm-key-hint')).toContainText('Saved key ending in 1111');
  expect(await page.evaluate(() => document.documentElement.innerHTML)).not.toContain(OLD);
});

test('đổi key: phải Kết nối trước khi Lưu; kết nối thất bại (mất mạng) thì giữ key cũ và Lưu vẫn bị chặn', async () => {
  const key = slot().locator('#ai-llm-key');
  await key.fill(NEW);
  // Key mới chưa qua Kết nối: Lưu bị chặn, không lưu ngầm
  await slot().locator('button[type="submit"]').click();
  await expect(slot().locator('#ai-llm-key-err')).toContainText('Press Connect to check and use the new key.');
  expect(await keyState()).toEqual({ has: true, hint: '••••1111' });

  await slot().locator('[data-action="ai-test"]').click();
  await expect(slot().locator('.ai-slot-head .badge')).toHaveText('Error');
  await expect(slot().locator('.ai-err[role="alert"]')).toBeVisible();
  // Đã thử gọi API OpenAI và bị chặn ở tiến trình chính, không ra mạng thật
  expect(await blocked()).toContain('api.openai.com');
  // Thất bại: Keychain vẫn giữ key cũ
  expect(await keyState()).toEqual({ has: true, hint: '••••1111' });
  await expect(key).toHaveAttribute('placeholder', 'Saved key ••••1111');

  // Lưu vẫn bị chặn: chưa kết nối được thì không có model để dùng
  await slot().locator('button[type="submit"]').click();
  await expect(page.locator('#toast-root')).toContainText('Press Connect to get the model list, then choose a model before saving.');
  const stored = await page.evaluate(k => localStorage.getItem(k) as string, STORE_KEY);
  expect(JSON.parse(stored).settings.ai.llm.model).toBe('');
  expect(stored).not.toContain(NEW);
  expect(stored).not.toContain(OLD);
  expectSecretsFileEncrypted();
});

test('tawny:ai-chat với OpenAI (key đã lưu): tiến trình chính gọi api.openai.com bằng net.fetch, mất mạng thì tự gọi lại 3 lần (báo onRetry) rồi trả kind net, không có key trong kết quả', async () => {
  const before = (await blocked()).length;
  const r = await page.evaluate(async () => {
    const w = window as any; const retries: [number, number][] = [];
    const res = await w.tawny.ai.chat(2001, { provider: 'openai', model: 'gpt-4.1', messages: [{ role: 'system', content: 'Tóm tắt.' }, { role: 'user', content: 'Xin chào' }], json: true, temperature: 0.3 }, () => {}, undefined, (a: number, m: number) => retries.push([a, m]));
    return { res, retries };
  });
  expect(r.res).toEqual({ ok: false, kind: 'net' });
  // Lỗi mạng được coi là tạm thời: 1 lần gọi + 3 lần gọi lại (electron/cloud-chat.ts RETRY_DEFAULT), mỗi lần gọi lại báo về renderer
  expect(r.retries).toEqual([[1, 3], [2, 3], [3, 3]]);
  const text = JSON.stringify(r);
  expect(text).not.toContain(OLD);
  expect(text).not.toContain(NEW);
  expect((await blocked()).slice(before)).toEqual(['api.openai.com', 'api.openai.com', 'api.openai.com', 'api.openai.com']);
});

test('tawny:ai-chat với Google khi chưa có key: trả kind nokey, không gọi API; request sai dạng trả unsupported', async () => {
  const before = (await blocked()).length;
  expect(await page.evaluate(() => (window as any).tawny.ai.chat(2002, { provider: 'gemini', model: 'gemini-2.5-flash', messages: [{ role: 'user', content: 'hi' }] }, () => {}))).toEqual({ ok: false, kind: 'nokey' });
  expect(await page.evaluate(() => (window as any).tawny.ai.chat(2003, { provider: 'openai' }, () => {}))).toEqual({ ok: false, kind: 'unsupported' });
  expect((await blocked()).length).toBe(before);
});

test('tawny:ai-connect với Google khi chưa có key: trả kind nokey, không gọi API, không có key trong kết quả', async () => {
  const before = (await blocked()).length;
  const r = await page.evaluate(() => (window as any).tawny.ai.connect('gemini'));
  expect(r).toEqual({ ok: false, kind: 'nokey', hint: '' });
  const text = JSON.stringify(r);
  expect(text).not.toContain(OLD);
  expect(text).not.toContain(NEW);
  expect((await blocked()).length).toBe(before);
});
