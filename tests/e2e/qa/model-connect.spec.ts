import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { FakeOllama, OLLAMA_MODELS, QaApp, goOffline, knownBug } from './harness';

/* Kết nối model tóm tắt ở màn Model AI (test-plan FR-06 đến FR-10). Ollama giả là server HTTP thật trên 127.0.0.1. */

let q: QaApp;
let ollama: FakeOllama | undefined;
test.afterEach(async () => { await q?.close(); await ollama?.stop(); ollama = undefined; });

const slot = (p: Page) => p.locator('section.ai-slot[aria-labelledby="ai-llm-title"]');
async function connect(p: Page, endpoint: string) {
  await p.evaluate(() => { location.hash = '#/settings/ai'; });
  await slot(p).locator('#ai-llm-endpoint').fill(endpoint);
  await slot(p).locator('[data-action="ai-test"]').click();
}

test('FR-06 kết nối Ollama đang chạy, chọn model, Lưu: mở lại app vẫn dùng model đó', async () => {
  ollama = await FakeOllama.start('ok');
  q = await QaApp.open();
  const p = q.page;
  await connect(p, ollama.base);
  await expect(slot(p).locator('.ai-slot-head .badge')).toHaveText(`Đã kết nối · ${OLLAMA_MODELS.length} model`);
  await p.locator('#ai-llm-model-cb').click();
  await p.locator('.sel-pop[role="listbox"]').getByRole('option', { name: OLLAMA_MODELS[1] }).click();
  await slot(p).locator('button[type="submit"]').click();
  await expect(p.locator('#toast-root')).toContainText('Đang dùng Ollama');
  await q.quitAndReopen();
  const llm = (await q.store()).settings.ai.llm;
  expect(llm).toMatchObject({ provider: 'ollama', model: OLLAMA_MODELS[1], endpoint: ollama.base });
});

test('FR-07 bấm Kết nối khi Ollama chưa mở: báo lỗi có hướng dẫn, không treo ở Đang kiểm tra', async () => {
  ollama = await FakeOllama.start('down');
  q = await QaApp.open();
  const p = q.page;
  await connect(p, ollama.base);
  await expect(p.locator('#toast-root')).toContainText('Chưa kết nối được');
  await expect(slot(p)).toContainText(`Không gọi được ${ollama.base}`);
  await expect(slot(p).locator('[data-action="ai-test"]')).not.toHaveAttribute('aria-busy', 'true');
  // Lưu khi chưa kết nối được thì bị chặn
  await slot(p).locator('button[type="submit"]').click();
  await expect(p.locator('#toast-root')).toContainText(/Bấm Kết nối|Chọn model/);
  expect((await q.store()).settings.ai.llm.model).toBe('');
});

test('FR-08 Ollama mở nhưng chưa tải model nào: báo chưa có model, không Lưu được', async () => {
  ollama = await FakeOllama.start('no-models');
  q = await QaApp.open();
  const p = q.page;
  await connect(p, ollama.base);
  await expect(p.locator('#toast-root')).toContainText('tìm thấy 0 model');
  await expect(slot(p)).toContainText('Chưa có model nào');
  await slot(p).locator('button[type="submit"]').click();
  expect((await q.store()).settings.ai.llm.model).toBe('');
});

test('FR-09 gõ địa chỉ thiếu "http://" và thừa khoảng trắng: vẫn kết nối được, hoặc báo rõ địa chỉ sai', async () => {
  knownBug('QA-003');
  ollama = await FakeOllama.start('ok');
  q = await QaApp.open();
  const p = q.page;
  await connect(p, `  ${ollama.base.replace('http://', '')}  `);
  // Ollama đang chạy đúng cổng đó: app không được bảo người dùng đi cài Ollama
  await expect(p.locator('#toast-root')).not.toContainText('Chưa kết nối được', { timeout: 5_000 });
  await expect(slot(p).locator('.ai-slot-head .badge')).toHaveText(`Đã kết nối · ${OLLAMA_MODELS.length} model`);
});

test('FR-10 Google khi mất mạng: báo không tới được máy chủ, key không nằm trong localStorage hay file', async () => {
  q = await QaApp.open();
  const p = q.page;
  const blocked = await goOffline(q);
  const KEY = 'AIza-qa-fake-key-9876';
  await p.evaluate(() => { location.hash = '#/settings/ai'; });
  // Tắt Chỉ trên máy rồi chọn Google
  const localOnly = p.locator('.local-bar input[data-key="privacy.localOnly"]');
  await expect(localOnly).toBeChecked();
  await p.locator('.local-bar label.switch').click();
  await expect(localOnly).not.toBeChecked();
  await slot(p).locator('[data-action="ai-provider"][data-value="gemini"]').click();
  await slot(p).locator('#ai-llm-key').fill(KEY);
  await slot(p).locator('[data-action="ai-test"]').click();
  await expect(p.locator('#toast-root')).toContainText(/Không tới được|mạng|kết nối/i, { timeout: 15_000 });
  expect(await blocked()).not.toHaveLength(0);
  expect(await p.evaluate(() => JSON.stringify(localStorage))).not.toContain(KEY);
  let secrets = ''; try { secrets = readFileSync(path.join(q.userData, 'secrets.json'), 'utf8'); } catch { /* chưa lưu key nào */ }
  expect(secrets).not.toContain(KEY);
});
