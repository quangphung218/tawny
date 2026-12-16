import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test, type Page } from '@playwright/test';
import { launchApp, STORE_KEY, type Launched } from './launch';

/* #92: Ollama liệt kê model cloud (gpt-oss:120b-cloud) trong /api/tags cạnh model trên máy, kèm remote_host,
   và chuyển request của chúng tới ollama.com. App ghi rõ "gửi ra ngoài" ở tên model. #275: không còn công tắc Chỉ trên máy,
   model đó chọn được, chạy được, kể cả trên dữ liệu cũ có privacy.localOnly. Ollama giả trên 127.0.0.1 ghi lại mọi /api/chat nhận được. */
const LOCAL = 'qwen2.5:7b';
const CLOUD = 'gpt-oss:120b-cloud';
const HIDDEN = 'kimi-k2'; // remote, tên không có hậu tố: chỉ remote_host cho biết

test.describe.configure({ mode: 'serial' });
let run: Launched; let page: Page; let server: Server; let base: string;
const chats: string[] = [];

test.beforeAll(async () => {
  test.setTimeout(180_000);
  server = createServer(async (req, res) => {
    if (req.method === 'GET' && req.url === '/api/tags') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ models: [{ name: LOCAL, size: 4_700_000_000 }, { name: CLOUD, remote_host: 'https://ollama.com:443', remote_model: 'gpt-oss:120b', size: 384 }, { name: HIDDEN, remote_host: 'https://ollama.com:443', size: 384 }] }));
      return;
    }
    if (req.method === 'POST' && req.url === '/api/chat') {
      let body = ''; for await (const c of req) body += c;
      chats.push(JSON.parse(body).model);
      res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
      res.end(JSON.stringify({ message: { role: 'assistant', content: 'ok' }, done: true }) + '\n');
      return;
    }
    res.writeHead(404); res.end();
  });
  await new Promise<void>(r => server.listen(0, '127.0.0.1', () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  run = await launchApp(); page = run.page;
});
test.afterAll(async () => { await run?.close(); await new Promise(r => server?.close(r)); });

const slot = () => page.locator('section.ai-slot[aria-labelledby="ai-llm-title"]');
const store = () => page.evaluate(k => JSON.parse(localStorage.getItem(k) as string), STORE_KEY);

test('Kết nối Ollama có model cloud: model cloud ghi rõ gửi ra ngoài, chọn được, lưu được', async () => {
  expect((await store()).settings.privacy || {}).not.toHaveProperty('localOnly');
  await page.evaluate(() => { location.hash = '#/settings/ai'; });
  await expect(page.locator('[data-key="privacy.localOnly"]')).toHaveCount(0);
  await slot().locator('#ai-llm-endpoint').fill(base);
  await slot().locator('[data-action="ai-test"]').click();
  await expect(page.locator('#toast-root')).toContainText('Connected to Ollama, found 3 models.');
  const opts = slot().locator('select#ai-llm-model option');
  await expect(opts).toHaveText(['Choose a model…', LOCAL, `${CLOUD} · sends data out (ollama.com)`, `${HIDDEN} · sends data out (ollama.com)`]);
  await expect(slot().locator(`select#ai-llm-model option[value="${CLOUD}"]`)).toBeEnabled();
  await expect(slot().locator('[data-field="model"] label')).toContainText('1 model on device, 2 models on ollama.com');
  await page.locator('#ai-llm-model-cb').click();
  await page.locator('.sel-pop[role="listbox"]').getByRole('option', { name: new RegExp(CLOUD) }).click();
  await slot().locator('button[type="submit"]').click();
  await expect.poll(async () => (await store()).settings.ai.llm.model).toBe(CLOUD);
  await expect(page.locator('[data-ai-note]')).toContainText('sends transcripts to ollama.com');
});

test('dữ liệu cũ (v7, privacy.localOnly: true) đã lưu model cloud: mở app giữ model, Tóm tắt gửi /api/chat tới model đó', async () => {
  await page.evaluate(([k, model, b]) => {
    const s = JSON.parse(localStorage.getItem(k) as string);
    s.schemaVersion = 7; s.settings.privacy = { ...(s.settings.privacy || {}), localOnly: true };
    Object.assign(s.settings.ai.llm, { provider: 'ollama', model, endpoint: b, chat: { on: true, model } });
    s.settings.ai.profiles.ollama = { ...(s.settings.ai.profiles.ollama || {}), model, endpoint: b };
    localStorage.setItem(k, JSON.stringify(s));
  }, [STORE_KEY, CLOUD, base]);
  await page.reload();
  const s = await store();
  expect(s.settings.ai.llm.model).toBe(CLOUD);
  expect(s.settings.privacy).not.toHaveProperty('localOnly');
  expect(s.settings.privacy).not.toHaveProperty('blockedModel');
  chats.length = 0;
  await page.evaluate(() => { location.hash = '#/note/n-1on1-minh'; });
  await page.locator('[data-action="enhance"]').first().click();
  await expect.poll(() => chats.length).toBeGreaterThan(0);
  expect(chats.every(m => m === CLOUD)).toBe(true);
  await expect(page.locator('#modal-root')).not.toContainText('Local only');
});
