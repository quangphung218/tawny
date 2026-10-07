import { readFileSync } from 'node:fs';
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { launchApp, STORE_KEY, todayAt, type Launched } from './launch';

/* Bản desktop gọi server AI trên máy qua tiến trình chính (electron/main.ts, src/ai/http.ts) và cất API key vào Keychain.
   Ollama giả lập là server HTTP thật trên 127.0.0.1, KHÔNG trả header CORS và từ chối request có Origin
   (như Ollama chạy không có OLLAMA_ORIGINS): trình duyệt gọi thẳng sẽ lỗi, gọi qua tiến trình chính thì được. */

const MODELS = ['qwen2.5:7b', 'llama3.1:8b'];
const pause = (ms: number) => new Promise(r => setTimeout(r, ms));

test.describe.configure({ mode: 'serial' });

let run: Launched;
let page: Page;
let server: Server;
let base: string;
const seen: { path: string; headers: IncomingHttpHeaders; closedEarly?: boolean }[] = [];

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
});

test.afterAll(async () => {
  await run?.close();
  await new Promise(r => server?.close(r));
});

const slot = () => page.locator('section.ai-slot[aria-labelledby="ai-llm-title"]');

test('Thử kết nối Ollama không cần OLLAMA_ORIGINS: gọi qua tiến trình chính, không gửi Origin', async () => {
  // Trình duyệt gọi thẳng thì bị chặn (CORS), đúng như bản web
  const direct = await page.evaluate(async u => { try { await fetch(u + '/api/tags'); return 'ok'; } catch { return 'blocked'; } }, base);
  expect(direct).toBe('blocked');

  seen.length = 0;
  await page.evaluate(() => { location.hash = '#/ai'; });
  await slot().locator('#ai-llm-endpoint').fill(base);
  await slot().locator('[data-action="ai-test"]').click();
  await expect(page.locator('#toast-root')).toContainText(`Đã kết nối Ollama, tìm thấy ${MODELS.length} model.`);
  await expect(slot().locator('.ai-slot-head .badge')).toHaveText(`Đã kết nối · ${MODELS.length} model`);
  await expect(slot().locator('select#ai-llm-model option')).toHaveText(MODELS);
  expect(seen.map(c => c.path)).toEqual(['/api/tags']);
  expect(seen[0].headers.origin).toBeUndefined();
});

test('HD-05 qua tiến trình chính: câu trả lời của Ollama hiện dần từng chữ', async () => {
  await slot().locator('button[type="submit"]').click();
  await expect(page.locator('#toast-root')).toContainText('Đang dùng Ollama');
  await page.evaluate(() => { location.hash = '#/note/n-1on1-minh'; });
  await page.locator('.toolbar [data-action="toggle-chat"]').click();
  await page.evaluate(() => {
    const texts: string[] = []; (window as any).__answer = texts;
    new MutationObserver(() => { const b = [...document.querySelectorAll('#chat-log .bubble-ai')].pop(); const t = b?.querySelector('.bubble-text, p')?.textContent || b?.textContent || ''; if (texts.at(-1) !== t) texts.push(t); })
      .observe(document.querySelector('#chat-log')!, { childList: true, subtree: true, characterData: true });
  });
  await expect(page.locator('#detect-root #detect-title')).toHaveText('Sắp họp: Gọi bán hàng – Công ty Bình Minh');
  await page.locator('#chat-input').fill('Cuộc họp chốt gì?');
  await page.locator('[data-form="chat"] button[type="submit"]').click();
  const answer = page.locator('#chat-log .bubble-ai').last();
  await expect(answer.locator('.bubble-by')).toHaveText('Ollama · qwen2.5:7b', { timeout: 10_000 });
  await expect(answer).toContainText('Cuộc họp chốt phương án hai.');
  const grew = (await page.evaluate(() => (window as any).__answer as string[])).filter(t => t.includes('Cuộc') && !t.includes('phương án hai.'));
  expect(grew.length).toBeGreaterThanOrEqual(1);
});

test('trò chuyện trả về dạng stream: các mẩu tới dần trước khi xong', async () => {
  const got = await page.evaluate(u => new Promise<{ status: number; type: string | null; parts: { text: string; at: number }[]; doneAt: number }>((resolve, reject) => {
    const parts: { text: string; at: number }[] = []; const t0 = performance.now(); const dec = new TextDecoder();
    const req = { url: u + '/api/chat', method: 'POST', headers: [['content-type', 'application/json']], body: new TextEncoder().encode(JSON.stringify({ model: 'qwen2.5:7b', stream: true })) };
    (window as any).cuNot.http.fetch(1001, req, (ev: any) => {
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
    const http = (window as any).cuNot.http;
    const req = { url: u + '/api/chat', method: 'POST', headers: [['content-type', 'application/json']], body: new TextEncoder().encode('{"slow":true}') };
    http.fetch(1002, req, (ev: any) => { if (ev.chunk) { http.abort(1002); resolve(); } });
  }), base);
  await expect.poll(() => seen[0]?.closedEarly).toBe(true);
});

test('chỉ gọi được server trên máy: host khác bị từ chối', async () => {
  const err = await page.evaluate(() => (window as any).cuNot.http.fetch(1003, { url: 'http://example.com/api/tags', method: 'GET', headers: [] }, () => {}).then(() => '', (e: Error) => e.message));
  expect(err).toContain('Chỉ gọi được server chạy trên máy');
});

test('nâng cấp dữ liệu: API key cũ chuyển vào Keychain, localStorage không còn key dạng chữ thường', async () => {
  const OLD = 'sk-old-plain-e2e'; const NEW = 'sk-new-plain-e2e';
  await page.evaluate(([k, key]) => {
    const s = JSON.parse(localStorage.getItem(k) as string);
    s.schemaVersion = 1;
    s.settings.privacy.localOnly = false;
    s.settings.ai.profiles.openai = { model: 'gpt-4.1', key, endpoint: '' };
    s.settings.ai.llm = { ...s.settings.ai.llm, provider: 'openai', model: 'gpt-4.1', key, endpoint: '' };
    localStorage.setItem(k, JSON.stringify(s));
  }, [STORE_KEY, OLD]);
  await page.reload();
  await page.waitForFunction(k => JSON.parse(localStorage.getItem(k) as string).schemaVersion === 2, STORE_KEY);
  expect(await page.evaluate(k => localStorage.getItem(k), STORE_KEY)).not.toContain(OLD);
  expect(await page.evaluate(() => (window as any).cuNot.secrets.get('openai'))).toBe(OLD);

  // Màn Model AI vẫn hiện key đã lưu; lưu key mới thì cũng chỉ nằm trong Keychain
  await page.evaluate(() => { location.hash = '#/ai'; });
  await expect(slot().locator('#ai-llm-key')).toHaveValue(OLD);
  await slot().locator('#ai-llm-key').fill(NEW);
  await slot().locator('button[type="submit"]').click();
  await expect(page.locator('#toast-root')).toContainText('Đang dùng OpenAI');
  const stored = await page.evaluate(k => localStorage.getItem(k) as string, STORE_KEY);
  expect(stored).not.toContain(NEW);
  expect(stored).not.toContain(OLD);
  expect(await page.evaluate(() => (window as any).cuNot.secrets.get('openai'))).toBe(NEW);
  // File trong userData chỉ chứa bản đã mã hoá
  const file = readFileSync(path.join(run.userData, 'secrets.json'), 'utf8');
  expect(Object.keys(JSON.parse(file))).toEqual(['openai']);
  expect(file).not.toContain(NEW);
});
