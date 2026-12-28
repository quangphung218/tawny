import { expect, test, type Page } from '@playwright/test';
import { watchExternal } from './offline';
import { LLM_READY, mockOllama } from './recording/helpers';

// Phím tắt sau khi tách src/events (docs/spec/ban-giao-dev.md mục 8).
const STORE_KEY = 'tawny-v1';

test.use({
  permissions: ['microphone'],
  launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] },
});

async function openApp(page: Page, hash = '#/home') {
  await page.clock.setFixedTime(new Date('2026-10-02T13:45:00'));
  // SpeechRecognition.available({ processLocally }) làm renderer Chromium headless crash (xem parity.spec.ts).
  await page.addInitScript(() => {
    const w = window as any;
    for (const C of [w.SpeechRecognition, w.webkitSpeechRecognition]) {
      if (C) Object.defineProperty(C, 'available', { value: undefined, configurable: true });
    }
  });
  await page.goto('/#/home');
  await page.waitForFunction(k => !!localStorage.getItem(k), STORE_KEY);
  await page.evaluate(({ k, ready }) => {
    const s = JSON.parse(localStorage.getItem(k) as string);
    s.settings.onboarded = true;
    s.settings.autoEnhance = false; // dừng ghi thì mở hộp Xem lại, không gọi model
    s.settings.privacy = { ...(s.settings.privacy || {}), cloudSpeech: 'never' };
    // Model tóm tắt là Ollama giả (mockOllama), không gọi mạng.
    const a = s.settings.ai = { ...(s.settings.ai || {}), stt: { provider: 'browser', model: '', key: '', endpoint: '' } };
    for (const key of Object.keys(ready)) a[key] = { ...(a[key] || {}), ...ready[key] };
    localStorage.setItem(k, JSON.stringify(s));
  }, { k: STORE_KEY, ready: LLM_READY.ai as Record<string, any> });
  await page.goto('/' + hash);
  await page.reload();
  await page.locator('#view h1, #view .title-input').first().waitFor();
}
const focusView = (page: Page) => page.locator('#view').focus();

test('G rồi H/N/T/R/A chuyển màn, N tạo ghi chú, ? mở bảng phím tắt, Esc đóng', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await openApp(page);

  for (const [k, hash] of [['n', '#/notes'], ['t', '#/tasks'], ['r', '#/notes'], ['a', '#/settings#ai'], ['h', '#/home']]) {
    await focusView(page);
    await page.keyboard.press('g');
    await page.keyboard.press(k);
    await expect(page).toHaveURL(new RegExp(hash + '$'));
  }

  await focusView(page);
  await page.keyboard.press('Shift+?');
  await expect(page.locator('#modal-root #modal-title')).toHaveText('Keyboard shortcuts');
  // Hộp thoại đang mở: phím tắt của app tạm nghỉ
  await page.keyboard.press('g');
  await page.keyboard.press('n');
  await expect(page).toHaveURL(/#\/home$/);
  await page.keyboard.press('Escape');
  await expect(page.locator('#modal-root')).toBeEmpty();

  await focusView(page);
  await page.keyboard.press('n');
  await expect(page).toHaveURL(/#\/note\/n-/);
  await expect(page.locator('#note-title-input')).toBeFocused();
  // Đang gõ trong ô: phím chữ không chạy phím tắt
  await page.keyboard.press('g');
  await page.keyboard.press('h');
  await expect(page).toHaveURL(/#\/note\/n-/);
  expect(errors).toEqual([]);
});

test('trình soạn: C mở hỏi đáp, Esc đóng, Mod+J nhảy khung, Mod+Z hoàn tác, Mod+Enter tóm tắt', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  const external = watchExternal(page);
  const ollama = await mockOllama(page);
  await openApp(page, '#/note/n-standup-0210');

  await focusView(page);
  await page.keyboard.press('c');
  await expect(page.locator('#chat-input')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('#chat-input')).toHaveCount(0);
  await expect(page.locator('#transcript-list')).toBeVisible();

  await focusView(page);
  await page.keyboard.press('ControlOrMeta+KeyJ');
  await expect(page.locator('#transcript-list .t-line[data-t]').first()).toBeFocused();
  await page.keyboard.press('ControlOrMeta+KeyJ');
  await expect(page.locator('.pane-notes [role="tab"][aria-selected="true"]')).toBeFocused(); // #351: mở ở tab Biên bản

  await page.locator('[data-action="remove-tag"][data-tag="standup"]').click();
  await expect(page.locator('[data-action="remove-tag"][data-tag="standup"]')).toHaveCount(0);
  await focusView(page);
  await page.keyboard.press('ControlOrMeta+KeyZ');
  await expect(page.locator('[data-action="remove-tag"][data-tag="standup"]')).toHaveCount(1);

  await focusView(page);
  await page.keyboard.press('ControlOrMeta+Enter');
  await expect(page.locator('#modal-root #modal-title')).toHaveText('Summarizing the meeting');
  await expect.poll(() => ollama).toContain('/api/chat');
  expect(external).toEqual([]);
  expect(errors).toEqual([]);
});

test('màn hẹp, đang xem khung Ghi chú: C mở hỏi đáp ở khung bên và focus ô hỏi (HD-01)', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openApp(page, '#/note/n-standup-0210');
  await page.locator('[data-action="mt-tab"][data-value="mine"]').click();
  await expect(page.locator('.editor-grid')).toHaveAttribute('data-pane', 'notes');

  await focusView(page);
  await page.keyboard.press('c');
  await expect(page.locator('.editor-grid')).toHaveAttribute('data-pane', 'side');
  await expect(page.locator('#chat-input')).toBeVisible();
  await expect(page.locator('#chat-input')).toBeFocused();
});

test('R bắt đầu ghi, M đánh dấu, R dừng ghi', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await openApp(page);
  await focusView(page);
  await page.keyboard.press('n');
  await expect(page).toHaveURL(/#\/note\/n-/);

  await focusView(page);
  await page.keyboard.press('r');
  await expect(page.locator('.modal #modal-title')).toHaveText('Check before recording');
  await page.locator('#pc-consent').evaluate((el: HTMLInputElement) => { if (!el.checked) el.click(); });
  await page.locator('[data-action="pc-start"]').click();
  // 3-second countdown xong mới bắt đầu ghi
  await expect(page.locator('[data-action="rec-stop"]').first()).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('.countdown')).toHaveCount(0);

  await focusView(page);
  await page.keyboard.press('m');
  await expect(page.locator('#marks-row')).toBeVisible();
  await expect(page.locator('#marks-row .t-seek')).toHaveCount(1);

  await focusView(page);
  await page.keyboard.press('r');
  await expect(page.locator('.modal #modal-title')).toHaveText('Review recording', { timeout: 10_000 });
  expect(errors).toEqual([]);
});
