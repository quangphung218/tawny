import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test, type Page } from '@playwright/test';
import { launchApp, STORE_KEY, type Launched } from './launch';

/* #92: Ollama liệt kê model cloud (gpt-oss:120b-cloud) trong /api/tags cạnh the model on this computer, kèm remote_host,
   và chuyển request của chúng tới ollama.com. Chỉ trên máy bật: model đó không chọn được, không chạy được,
   kể cả khi đã lưu từ trước. Ollama giả trên 127.0.0.1 ghi lại mọi /api/chat nhận được. */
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

test('Kết nối Ollama có model cloud: Chỉ trên máy bật thì model cloud ghi rõ gửi ra ngoài, bị khoá, không lưu được', async () => {
  expect((await store()).settings.privacy.localOnly).toBe(true);
  await page.evaluate(() => { location.hash = '#/ai'; });
  await slot().locator('#ai-llm-endpoint').fill(base);
  await slot().locator('[data-action="ai-test"]').click();
  await expect(page.locator('#toast-root')).toContainText('Đã kết nối Ollama, tìm thấy 3 model.');
  const opts = slot().locator('select#ai-llm-model option');
  await expect(opts).toHaveText(['Choose a model…', LOCAL, `${CLOUD} · gửi ra ngoài (ollama.com) · đang khoá`, `${HIDDEN} · gửi ra ngoài (ollama.com) · đang khoá`]);
  await expect(slot().locator(`select#ai-llm-model option[value="${CLOUD}"]`)).toBeDisabled();
  await expect(slot().locator('[data-field="model"] label')).toContainText('1 the model on this computer, 2 model trên ollama.com');
  // Danh sách thả xuống của combobox: model cloud không bấm chọn được
  await page.locator('#ai-llm-model-cb').click();
  await expect(page.locator('.sel-pop[role="listbox"]').getByRole('option', { name: new RegExp(CLOUD) })).toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.press('Escape');
  expect((await store()).settings.ai.llm.model).not.toBe(CLOUD);
});

test('dữ liệu cũ đã lưu model cloud: mở app thì phải chọn lại, Summary and Q&A báo lý do, không /api/chat nào được gửi', async () => {
  await page.evaluate(([k, model, b]) => {
    const s = JSON.parse(localStorage.getItem(k) as string);
    s.schemaVersion = 7; s.settings.privacy.localOnly = true;
    Object.assign(s.settings.ai.llm, { provider: 'ollama', model, endpoint: b, chat: { on: true, model } });
    s.settings.ai.profiles.ollama = { ...(s.settings.ai.profiles.ollama || {}), model, endpoint: b };
    localStorage.setItem(k, JSON.stringify(s));
  }, [STORE_KEY, CLOUD, base]);
  await page.reload();
  const s = await store();
  expect(s.settings.ai.llm.model).toBe('');
  expect(s.settings.privacy.blockedModel).toBe(CLOUD);
  chats.length = 0;
  await page.evaluate(() => { location.hash = '#/note/n-1on1-minh'; });
  await page.locator('[data-action="enhance"]').first().click();
  await expect(page.locator('#modal-title')).toHaveText('No summary model selected');
  await expect(page.locator('#modal-root .modal')).toContainText(`Model ${CLOUD} chạy trên máy chủ ollama.com nên đã được bỏ chọn khi bật Chỉ trên máy`);
  await page.keyboard.press('Escape');
  expect(chats).toEqual([]);
});

test('đang dùng model cloud khi Chỉ trên máy tắt, rồi bật lại: model bị bỏ chọn, Tóm tắt không gửi gì; the model on this computer vẫn chạy', async () => {
  await page.evaluate(([k, model, b]) => {
    const s = JSON.parse(localStorage.getItem(k) as string);
    s.settings.privacy.localOnly = false; delete s.settings.privacy.blockedModel;
    Object.assign(s.settings.ai.llm, { provider: 'ollama', model, endpoint: b, chat: { on: false, model: '' } });
    localStorage.setItem(k, JSON.stringify(s));
  }, [STORE_KEY, CLOUD, base]);
  await page.reload();
  await page.evaluate(() => { location.hash = '#/ai'; });
  await expect(page.locator('.ai-flow li').nth(1)).toContainText('gửi lời thoại lên ollama.com');
  await page.locator('.local-bar .switch').click();
  await expect(page.locator('#toast-root')).toContainText(`Đã bỏ chọn ${CLOUD} vì model này chạy trên ollama.com`);
  expect((await store()).settings.ai.llm.model).toBe('');
  chats.length = 0;
  await page.evaluate(() => { location.hash = '#/note/n-1on1-minh'; });
  await page.locator('[data-action="enhance"]').first().click();
  await expect(page.locator('#modal-title')).toHaveText('No summary model selected');
  await page.keyboard.press('Escape');
  expect(chats).toEqual([]);
  // Chọn the model on this computer: chạy được, gửi đúng model đó
  await page.evaluate(() => { location.hash = '#/ai'; });
  await page.locator('#ai-llm-model-cb').click();
  await page.locator('.sel-pop[role="listbox"]').getByRole('option', { name: LOCAL, exact: true }).click();
  await slot().locator('button[type="submit"]').click();
  expect((await store()).settings.privacy.blockedModel).toBeUndefined();
  await page.evaluate(() => { location.hash = '#/note/n-1on1-minh'; });
  await page.locator('[data-action="enhance"]').first().click();
  await expect.poll(() => chats.length).toBeGreaterThan(0);
  expect(chats.every(m => m === LOCAL)).toBe(true);
});
