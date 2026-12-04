import { expect, test, type Page } from '@playwright/test';
import { FAKE_MEDIA_ARGS } from './recording/helpers';

/* #65 Onboarding: bước Micro (thanh mức thật, im lặng, bị từ chối) và bước AI (dò Ollama, chọn model một lần bấm), cả đường "Để sau".
   #66 Chưa có AI thì bấm Tóm tắt có hộp chọn AI tại chỗ và Tóm tắt nhanh; việc tìm được vào Việc cần làm.
   Micro giả của Chromium (--use-fake-device-for-media-stream) phát tiếng bíp liên tục nên thanh mức có tiếng thật. */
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
/** Tên → Quyền riêng tư → tới bước Micro */
async function toMic(page: Page) {
  await page.locator('#ob-name').fill('Lan');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.locator('#ob-agree-field label.check').click();
  await page.getByRole('button', { name: 'Agree and continue' }).click();
  await expect(page.locator('.onboard .eyebrow')).toHaveText('Step 3 of 4');
}
const store = (page: Page) => page.evaluate(k => JSON.parse(localStorage.getItem(k) || '{}'), STORE_KEY);
/** Ollama giả trên localhost:11434 (bước AI chỉ gọi /api/tags); LM Studio không chạy */
async function fakeOllama(page: Page, up = true) {
  const calls: string[] = [];
  await page.route('http://localhost:11434/**', route => { calls.push(new URL(route.request().url()).pathname); return up ? route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(OLLAMA_TAGS) }) : route.abort('connectionrefused'); });
  await page.route('http://localhost:1234/**', route => route.abort('connectionrefused'));
  return calls;
}

test('Micro: Thử micro hiện thanh mức, nghe tiếng thật thì đạt, Tiếp tục sáng; AI: chọn model Ollama một lần bấm rồi Bắt đầu', async ({ page }) => {
  const calls = await fakeOllama(page);
  await fresh(page);
  await toMic(page);
  await expect(page.locator('[data-action="ob-next"]')).toHaveAttribute('aria-disabled', 'true');
  await page.getByRole('button', { name: 'Test microphone' }).click();
  await expect(page.locator('#ob-meter')).toBeVisible();
  await expect(page.locator('#ob-mic-status')).toHaveText('Tawny can hear you. The microphone works.', { timeout: 10_000 });
  await page.locator('[data-action="ob-next"]').click();

  await expect(page.locator('.onboard .eyebrow')).toHaveText('Step 4 of 4');
  // Bản web chỉ dò khi bấm (bản desktop tự dò qua tiến trình chính)
  await page.getByRole('button', { name: 'Find AI on this computer' }).click();
  // Rời bước micro thì micro tắt
  expect(await page.evaluate(() => document.querySelector('#ob-meter'))).toBeNull();
  const models = page.locator('[data-action="ai-quick-pick"]');
  await expect(models).toHaveText(['qwen2.5:7b', 'llama3.1:8b']);
  await page.getByRole('button', { name: 'llama3.1:8b' }).click();
  await expect(page.locator('#ai-quick')).toContainText('Summaries use Ollama · llama3.1:8b.');
  await expect(page.getByRole('button', { name: 'llama3.1:8b' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Start using Tawny' }).click();

  await expect(page.locator('.hero')).toBeVisible();
  const s = (await store(page)).settings;
  expect(s.ai.llm).toMatchObject({ provider: 'ollama', model: 'llama3.1:8b' });
  expect(s.firstRun.setup).toEqual({ mic: 'ok', ai: 'ok' });
  await expect(page.locator('.start-setup')).toHaveCount(0);
  // Chỉ dò danh sách model, không gửi gì khác
  expect(new Set(calls)).toEqual(new Set(['/api/tags']));
});

test('Micro bị từ chối: câu sửa theo trình duyệt, Thử lại; Để sau vẫn đi tiếp', async ({ page }) => {
  await fakeOllama(page, false);
  await fresh(page, () => { navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('Permission denied', 'NotAllowedError')); });
  await toMic(page);
  await page.getByRole('button', { name: 'Test microphone' }).click();
  const st = page.locator('#ob-mic-status');
  await expect(st).toContainText('Tawny isn’t allowed to use the microphone.');
  await expect(st).toContainText('Chrome');
  await expect(page.getByRole('button', { name: 'Test again' })).toBeVisible();
  await page.getByRole('button', { name: 'Later', exact: true }).click();
  await expect(page.locator('.onboard .eyebrow')).toHaveText('Step 4 of 4');
});

test('Micro im lặng: sau vài giây báo chưa nghe thấy tiếng và cách kiểm tra', async ({ page }) => {
  await fakeOllama(page, false);
  await fresh(page, () => {
    // Micro mở được nhưng không có tiếng: luồng từ AudioContext không nối nguồn nào
    navigator.mediaDevices.getUserMedia = async () => { const ctx = new AudioContext(); return ctx.createMediaStreamDestination().stream; };
  });
  await toMic(page);
  await page.getByRole('button', { name: 'Test microphone' }).click();
  await expect(page.locator('#ob-mic-status')).toHaveText(/^Listening/);
  await expect(page.locator('#ob-mic-status')).toContainText('No sound yet.', { timeout: 15_000 });
  await expect(page.locator('[data-action="ob-next"]')).toHaveAttribute('aria-disabled', 'true');
});

test('Để sau cả hai bước: thẻ Bắt đầu có mục mở; bấm Tóm tắt thì hộp Chưa có AI, Tóm tắt nhanh có nhãn và việc vào Việc cần làm', async ({ page }) => {
  await fakeOllama(page, false);
  await fresh(page);
  await toMic(page);
  await page.getByRole('button', { name: 'Later', exact: true }).click();
  await page.getByRole('button', { name: 'Find AI on this computer' }).click();
  await expect(page.locator('#ai-quick')).toContainText('Ollama and LM Studio aren’t running on this computer.');
  await page.getByRole('button', { name: 'Later, start using Tawny' }).click();

  const setup = page.getByRole('group', { name: 'Skipped during setup' });
  await expect(setup).toContainText('Microphone not tested yet.');
  await expect(setup).toContainText('No AI chosen for summaries.');
  expect((await store(page)).settings.firstRun.setup).toEqual({ mic: 'skipped', ai: 'skipped' });

  // Ghi chú tay có việc cần làm và quyết định, chưa có model nào
  await page.evaluate(k => {
    const d = JSON.parse(localStorage.getItem(k)!);
    d.notes.unshift({ id: 'n-mine', title: 'Họp kế hoạch', date: '2026-10-02', start: '09:00', end: '09:30', calendar: false, attendees: ['me'], folder: '', tags: [], template: 'general', enhanced: null, audio: null, duration: 30,
      raw: 'Doanh thu quý 3 tăng nhờ kênh đối tác.\nNhóm thống nhất dồn ngân sách quý 4 sang kênh đối tác.\nLan sẽ gửi báo giá đối tác trước thứ sáu.', transcript: [] });
    localStorage.setItem(k, JSON.stringify(d));
  }, STORE_KEY);
  await page.goto('/#/note/n-mine'); await page.reload();
  await page.locator('[data-action="enhance"]').first().click();
  const modal = page.locator('.modal');
  await expect(modal.locator('#modal-title')).toHaveText('No AI set up for summaries');
  await expect(modal.locator('[data-action="sum-after-pick"]')).toHaveAttribute('aria-disabled', 'true');
  await modal.getByRole('button', { name: 'Make a quick summary' }).click();

  await expect(page.locator('.enh-local')).toContainText('Quick on-device summary, no AI used.');
  await expect(page.locator('.enhanced')).toContainText('Nhóm thống nhất dồn ngân sách quý 4 sang kênh đối tác.');
  await page.goto('/#/tasks');
  await expect(page.locator('#view')).toContainText('Lan sẽ gửi báo giá đối tác trước thứ sáu.');
});
