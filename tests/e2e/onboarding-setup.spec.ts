import { expect, test, type Page } from '@playwright/test';
import { FAKE_MEDIA_ARGS } from './recording/helpers';
import { reopen } from './strip/meeting';

/* #190 Màn chào: không còn bước Micro (thử micro ở Kiểm tra trước khi ghi) và bước AI. Bản web không tự dò Ollama ở màn chào;
   chọn model một lần bấm ở hộp "Chưa có AI" khi tóm tắt lần đầu.
   #66 Chưa có AI thì bấm Tóm tắt có hộp chọn AI tại chỗ và Tóm tắt nhanh; việc tìm được vào Việc cần làm. */
test.use({ permissions: ['microphone'], launchOptions: { args: FAKE_MEDIA_ARGS } });

const STORE_KEY = 'tawny-v1';
const OLLAMA_TAGS = { models: [{ name: 'qwen2.5:7b' }, { name: 'llama3.1:8b' }] };

async function fresh(page: Page, init?: () => void) {
  await page.addInitScript(() => {
    const w = window as any;
    for (const C of [w.SpeechRecognition, w.webkitSpeechRecognition]) if (C) Object.defineProperty(C, 'available', { value: undefined, configurable: true });
  });
  if (init) await page.addInitScript(init);
  await page.goto('/#/home');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.locator('#ob-name')).toBeVisible();
}
/** Màn chào: gõ tên, bấm Bắt đầu dùng Tawny */
async function start(page: Page) {
  await page.locator('#ob-name').fill('Lan');
  await page.getByRole('button', { name: 'Start using Tawny' }).click();
  await expect(page.locator('#onboard-root')).toBeEmpty();
}
/** Ghi chú tay có việc cần làm và quyết định, mở nó */
async function openOwnNote(page: Page) {
  await page.evaluate(k => {
    const d = JSON.parse(localStorage.getItem(k)!);
    d.notes.unshift({ id: 'n-mine', title: 'Họp kế hoạch', date: '2026-10-02', start: '09:00', end: '09:30', calendar: false, attendees: ['me'], folder: '', tags: [], template: 'general', enhanced: null, audio: null, duration: 30,
      raw: 'Doanh thu quý 3 tăng nhờ kênh đối tác.\nNhóm thống nhất dồn ngân sách quý 4 sang kênh đối tác.\nLan sẽ gửi báo giá đối tác trước thứ sáu.', transcript: [] });
    localStorage.setItem(k, JSON.stringify(d));
  }, STORE_KEY);
  await reopen(page, '#/note/n-mine');
}
const store = (page: Page) => page.evaluate(k => JSON.parse(localStorage.getItem(k) || '{}'), STORE_KEY);
/** Ollama giả trên localhost:11434 (bước AI chỉ gọi /api/tags); LM Studio không chạy */
async function fakeOllama(page: Page, up = true) {
  const calls: string[] = [];
  await page.route('http://localhost:11434/**', route => { calls.push(new URL(route.request().url()).pathname); return up ? route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(OLLAMA_TAGS) }) : route.abort('connectionrefused'); });
  await page.route('http://localhost:1234/**', route => route.abort('connectionrefused'));
  return calls;
}

test('màn chào bản web: không mở micro, không gọi Ollama; thẻ Tóm tắt báo chọn model sau; firstRun.setup để sau', async ({ page }) => {
  const calls = await fakeOllama(page);
  await page.addInitScript(() => { (window as any).__gum = 0; const g = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices); navigator.mediaDevices.getUserMedia = (c: any) => { (window as any).__gum++; return g(c); }; });
  await fresh(page);
  await expect(page.locator('#ob-llm')).toContainText('Quick summaries work without AI. Pick a model later in Settings › AI models.');
  await expect(page.locator('#ob-stt')).toContainText('Transcript');
  await start(page);
  const s = (await store(page)).settings;
  expect(s.firstRun.setup).toEqual({ mic: 'skipped', ai: 'skipped' });
  expect(calls).toEqual([]);
  expect(await page.evaluate(() => (window as any).__gum)).toBe(0);
  // Trang chủ không còn thẻ Bắt đầu hay mục "Đã để sau lúc thiết lập"
  await expect(page.locator('.start-card, .start-setup')).toHaveCount(0);
});

test('chưa có AI, Ollama đang chạy: bấm Tóm tắt thì hộp Chưa có AI dò Ollama, chọn model một lần bấm rồi tóm tắt', async ({ page }) => {
  const calls = await fakeOllama(page);
  await fresh(page);
  await start(page);
  await openOwnNote(page);
  await page.locator('[data-action="enhance"]').first().click();
  const modal = page.locator('.modal');
  await expect(modal.locator('#modal-title')).toHaveText('No AI set up for summaries');
  await modal.getByRole('button', { name: 'Find Ollama, LM Studio' }).click();
  await expect(modal.locator('[data-action="ai-quick-pick"]')).toHaveText(['qwen2.5:7b', 'llama3.1:8b']);
  await modal.getByRole('button', { name: 'llama3.1:8b' }).click();
  await expect(modal.locator('#ai-quick')).toContainText('Summaries use Ollama · llama3.1:8b.');
  expect((await store(page)).settings.ai.llm).toMatchObject({ provider: 'ollama', model: 'llama3.1:8b' });
  expect(new Set(calls)).toEqual(new Set(['/api/tags']));
});

test('chưa có AI, không có Ollama: bấm Tóm tắt thì hộp Chưa có AI, Tóm tắt nhanh có nhãn và việc vào Việc cần làm', async ({ page }) => {
  await fakeOllama(page, false);
  await fresh(page);
  await start(page);
  await openOwnNote(page);
  await page.locator('[data-action="enhance"]').first().click();
  const modal = page.locator('.modal');
  await expect(modal.locator('#modal-title')).toHaveText('No AI set up for summaries');
  await expect(modal.locator('[data-action="sum-after-pick"]')).toHaveAttribute('aria-disabled', 'true');
  await modal.getByRole('button', { name: 'Make a quick summary' }).click();

  await expect(page.locator('.enh-noai')).toContainText('No AI wrote these minutes');
  await expect(page.locator('.enhanced')).toContainText('Nhóm thống nhất dồn ngân sách quý 4 sang kênh đối tác.');
  await page.goto('/#/tasks');
  await expect(page.locator('#view')).toContainText('Lan sẽ gửi báo giá đối tác trước thứ sáu.');
});
