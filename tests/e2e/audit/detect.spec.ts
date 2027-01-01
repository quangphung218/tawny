import { expect, test, type Page } from '@playwright/test';
import { seedNotes } from '../ai/helpers';
import {
  BASE_SETTINGS, CAL_ID, CAL_ON, CAL_TITLE, FAKE_MEDIA_ARGS, gate, LLM_READY, mockOllama, openApp, passPrecheck, recordFromHome, seedCalendarMeeting, settingsOf, waitRecording,
} from '../recording/helpers';
import { expectLayoutSane, watchConsole } from './guard';

// T104 · Tự phát hiện (docs/spec/ca-kiem-thu.csv PH-04…PH-25) còn thiếu E2E. Giờ đóng băng 13:45, cuộc họp của người dùng lúc 14:00.
test.use({ permissions: ['microphone'], launchOptions: { args: FAKE_MEDIA_ARGS } });

/** Đếm ngược đã kiểm ở audit/recording.spec.ts (GA-16, GA-19) */
const NO_COUNT = { recording: { countdown: false } };
const root = (page: Page) => page.locator('#detect-root');
const card = (page: Page) => page.locator('#detect-root .detect-card');
const toastWith = (page: Page, t: string | RegExp) => page.locator('#toast-root .toast', { hasText: t });
const SCREENS = ['#/notes', '#/tasks', '#/settings', '#/home']; // #189: thanh bên không còn Ghi âm

async function walkScreens(page: Page) {
  for (const hash of SCREENS) {
    await page.locator(`#sidebar .nav-item[href="${hash}"]`).click();
    await expect(page).toHaveURL(new RegExp(hash + '$'));
    await expect(root(page)).toBeEmpty();
  }
}
async function openCalendarCard(page: Page, settings: Record<string, any> = {}) {
  await openApp(page, { settings: { ...BASE_SETTINGS, ...CAL_ON, ...settings } });
  await seedCalendarMeeting(page);
}
/** Cài đặt › Tự phát hiện › Chạy thử với app đang chọn (mặc định Zoom) */
async function simApp(page: Page) {
  if (!/#\/settings/.test(page.url())) await page.goto('/#/settings#detect');
  await page.locator('[data-action="detect-sim"]').click();
}

test('PH-04 ngoài khoảng nhắc (Nhắc trước 5 phút, họp còn 15 phút): không có thẻ ở màn nào', async ({ page }) => {
  await openCalendarCard(page, { detect: { lead: 5 } });
  await expect(root(page)).toBeEmpty();
  await walkScreens(page);
});

test('PH-06 thẻ lịch → Mở ghi chú: thẻ đóng, mở ghi chú chưa ghi; sang màn khác thẻ không hiện lại', async ({ page }) => {
  const errs = watchConsole(page);
  await openCalendarCard(page);
  await card(page).locator('[data-action="detect-open"]').click();
  await expect(root(page)).toBeEmpty();
  await expect(page).toHaveURL(new RegExp(`#/note/${CAL_ID}$`));
  await expect(page.locator('#note-title-input')).toHaveValue(CAL_TITLE);
  await expect(page.locator('#modal-root')).toBeEmpty();
  await expect(page.locator('[data-action="rec-stop"]')).toHaveCount(0);
  await expectLayoutSane(page, errs);
  await walkScreens(page);
});

test('PH-08 tải lại sau khi Bỏ qua: thẻ không hiện lại; Cài đặt › Tự phát hiện có hàng "Dismissed today: 1 cuộc họp trong lịch"', async ({ page }) => {
  await openCalendarCard(page);
  await card(page).locator('[data-action="detect-dismiss"]').click();
  await page.reload();
  await expect(page.locator('#view h1').first()).toBeVisible();
  await expect(root(page)).toBeEmpty();
  await page.goto('/#/settings#detect');
  const row = page.locator('#s-detect .settings-row', { hasText: 'Dismissed today' });
  await expect(row).toContainText('1 calendar meeting');
  await expect(row.locator('[data-action="detect-undismiss"]')).toHaveText('Remind again');
});

test('PH-09 Esc trên thẻ: focus ngoài thẻ thì Esc không đóng; focus trong thẻ thì đóng và focus về vùng nội dung', async ({ page }) => {
  await openCalendarCard(page);
  await expect(card(page)).toBeVisible();
  await page.locator('#view h1').first().click();
  await page.keyboard.press('Escape');
  await expect(card(page)).toBeVisible();

  await card(page).locator('[data-action="detect-dismiss"]').focus();
  await page.keyboard.press('Escape');
  await expect(root(page)).toBeEmpty();
  expect(await page.evaluate(() => !!document.activeElement && !!document.activeElement.closest('.main'))).toBe(true);
});

test('PH-10 cuộc họp 14:00 đã có lời thoại: không nhắc', async ({ page }) => {
  await openApp(page, { settings: { ...BASE_SETTINGS, ...CAL_ON } });
  await seedNotes(page, [{ id: CAL_ID, title: CAL_TITLE, date: '2026-10-02', start: '14:00', end: '14:30', calendar: true, attendees: ['me'], folder: 'san-pham', tags: [], template: 'general', duration: 0, raw: '', transcript: [['me', 'Mình bắt đầu sớm nhé.', 0]], enhanced: null }]);
  await expect(root(page)).toBeEmpty();
  await walkScreens(page);
});

test('PH-11 bắt đầu ghi một ghi chú khác: thẻ đang hiện biến mất, đi qua các màn không có thẻ', async ({ page }) => {
  await openCalendarCard(page, NO_COUNT);
  await expect(card(page)).toBeVisible();
  await recordFromHome(page);
  await expect(root(page)).toBeEmpty();
  for (const hash of SCREENS) {
    // Màn đầu tiên còn là màn đang ghi: thanh bên chỉ có dải biểu tượng (#329)
    await page.locator(`#sidebar :is(.nav-item, .rail-btn)[href="${hash}"]`).click();
    await expect(root(page)).toBeEmpty();
  }
});

test('PH-12 đang xử lý sau khi ghi: thẻ tạm ẩn khi thanh xử lý hiện, xử lý xong thì thẻ hiện lại', async ({ page }) => {
  const reply = gate();
  await mockOllama(page, reply.shut);
  // Cuộc họp trong lịch đặt Không ghi: chưa có thẻ lúc ghi (PH-11 xoá thẻ khi bắt đầu ghi); đổi về Hỏi trong lúc đang xử lý
  await openCalendarCard(page, { ...LLM_READY, ...NO_COUNT, detect: { choices: { calendar: 'never' } } });
  await recordFromHome(page);
  await expect(page.locator('.rl.has-said .rl-say')).toBeVisible({ timeout: 10_000 });
  await page.locator('[data-action="rec-stop"]').first().click();
  // Ở màn ghi chú, tiến độ nằm trong tờ biên bản (#351); sang màn khác thì hiện ở thanh dưới
  const bar = page.locator('#recbar-root .recbar.is-proc');
  await expect(page.locator('#sum-state')).toHaveAttribute('data-state', 'busy');
  await page.goto('/#/settings#detect');
  await expect(bar).toBeVisible();
  await page.locator('#meet-ask select[data-app="calendar"]').selectOption('ask');
  await page.locator('#sidebar :is(.nav-item, .rail-btn)[href="#/home"]').click();
  await expect(bar).toBeVisible();
  await expect(root(page)).toBeEmpty();
  reply.open();
  await expect(bar).toHaveCount(0, { timeout: 15_000 });
  await expect(card(page)).toBeVisible();
  await expect(card(page).locator('#detect-title')).toHaveText(`Meeting soon: ${CAL_TITLE}`);
});

test('PH-14 Chạy thử với Zoom: thẻ "Zoom đang dùng micro", nhãn Mô phỏng, Bỏ qua / Không hỏi với Zoom / Ghi âm, không có Mở ghi chú', async ({ page }) => {
  const errs = watchConsole(page);
  await openApp(page, { settings: BASE_SETTINGS });
  await simApp(page);
  await expect(card(page).locator('#detect-title')).toHaveText('Zoom is using the mic');
  await expect(card(page).locator('.badge')).toHaveText('Simulated');
  await expect(card(page).locator('.detect-actions button')).toHaveText(['Dismiss', 'Don’t ask for Zoom', 'Record']);
  await expect(card(page).locator('[data-action="detect-open"]')).toHaveCount(0);
  await expect(page.locator('#sr-live')).toHaveText('Zoom is using the mic. There’s a Record button in the corner of the screen.');
  await expectLayoutSane(page, errs);
});

test('PH-15 thẻ app → Ghi âm: tạo ghi chú mới "Họp Zoom 13:45" và vào luồng ghi âm', async ({ page }) => {
  await openApp(page, { settings: { ...BASE_SETTINGS, ...NO_COUNT } });
  await simApp(page);
  await card(page).locator('[data-action="detect-rec"]').click();
  await expect(root(page)).toBeEmpty();
  await expect(page.locator('#note-title-input')).toHaveValue('Zoom meeting 13:45');
  await passPrecheck(page);
  await waitRecording(page);
});

test('PH-16/PH-17 Không hỏi với Zoom: thông báo có Hoàn tác, chạy thử lại báo đang đặt Không ghi, Cài đặt › Zoom là Không ghi; ⌘/Ctrl+Z hoàn tác', async ({ page }) => {
  await openApp(page, { settings: BASE_SETTINGS });
  await simApp(page);
  await card(page).locator('[data-action="detect-mute"]').click();
  const t = toastWith(page, 'Won’t ask when Zoom uses the mic.');
  await expect(t.locator('[data-toast-undo]')).toBeVisible();
  await expect(page.locator('#meet-ask select[data-app="Zoom"]')).toHaveValue('never');
  await simApp(page);
  await expect(toastWith(page, 'Zoom is set to Never record.')).toBeVisible();
  await expect(root(page)).toBeEmpty();

  // PH-17: hoàn tác bằng phím khi thông báo còn hiện
  await page.locator('#settings-title').click();
  await page.keyboard.press('ControlOrMeta+KeyZ');
  await expect.poll(async () => (await settingsOf(page)).detect.choices).toEqual({});
  await simApp(page);
  await expect(card(page).locator('#detect-title')).toHaveText('Zoom is using the mic');
});

test('PH-18 tắt Hỏi khi có cuộc họp: Chạy thử không có thẻ, báo lỗi bật trong Cài đặt', async ({ page }) => {
  await openApp(page, { settings: { ...BASE_SETTINGS, detect: { on: false } } });
  await simApp(page);
  await expect(toastWith(page, 'Turn on “Ask when a meeting starts” in Settings › Calendar and auto-detect first.')).toBeVisible();
  await expect(root(page)).toBeEmpty();
});

test('PH-19 Chạy thử khi đang ghi (nút trong Cài đặt): không có thẻ, báo "Already recording, so no reminder."', async ({ page }) => {
  await openApp(page, { settings: { ...BASE_SETTINGS, ...NO_COUNT } });
  await recordFromHome(page);
  await page.goto('/#/settings#detect');
  await simApp(page);
  await expect(toastWith(page, 'Already recording, so no reminder.')).toBeVisible();
  await expect(root(page)).toBeEmpty();
});

// Theo CSV (prototype ẩn lệnh này khi đang ghi): bảng ⌘K vẫn có lệnh, chạy thì báo và không có thẻ.
test('PH-19 Chạy thử từ bảng ⌘K khi đang ghi: không có thẻ, báo "Already recording, so no reminder."', async ({ page }) => {
  await openApp(page, { settings: { ...BASE_SETTINGS, ...NO_COUNT } });
  await recordFromHome(page);
  await page.locator('#view').focus();
  await page.keyboard.press('ControlOrMeta+KeyK');
  await page.locator('#palette-input').fill('detection');
  const cmd = page.locator('.palette-item', { hasText: 'Test meeting detection' });
  await expect(cmd).toBeVisible();
  await cmd.click();
  await expect(toastWith(page, 'Already recording, so no reminder.')).toBeVisible();
  await expect(root(page)).toBeEmpty();
});

test('PH-20 lệnh "Chạy thử phát hiện cuộc họp" trong bảng ⌘K chỉ có khi Hỏi khi có cuộc họp đang bật', async ({ page }) => {
  await openApp(page, { settings: BASE_SETTINGS });
  const hasCmd = async () => {
    await page.locator('#view').focus();
    await page.keyboard.press('ControlOrMeta+KeyK');
    await page.locator('#palette-input').fill('detection');
    const n = await page.locator('.palette-item', { hasText: 'Test meeting detection' }).count();
    await page.keyboard.press('Escape');
    return n;
  };
  expect(await hasCmd()).toBe(1);
  await page.goto('/#/settings#detect');
  await page.locator('#s-detect label.switch', { hasText: 'Ask when a meeting starts' }).click();
  expect((await settingsOf(page)).detect.on).toBe(false);
  expect(await hasCmd()).toBe(0);
});

test('PH-22 tắt tự đổi micro: cắm tai nghe thì micro đang chọn giữ nguyên, ô chọn có thêm thiết bị mới', async ({ page }) => {
  await openApp(page, { settings: { ...BASE_SETTINGS, detect: { micSwitch: false } } });
  await page.goto('/#/settings#mic');
  const sel = page.locator('#mic-select');
  await expect(sel).toHaveValue('default');
  await page.evaluate(() => (window as any).__plug({ id: 'usb-1', label: 'Tai nghe USB' }));
  await expect(sel.locator('option[value="usb-1"]')).toHaveText('Tai nghe USB');
  await expect(sel).toHaveValue('default');
  await expect(toastWith(page, 'Switched to the new microphone')).toHaveCount(0);
  expect((await settingsOf(page)).recording.micId).toBe('default');
});

test('PH-24 rút micro đang chọn khi rảnh: báo về micro mặc định, ô chọn về Mặc định', async ({ page }) => {
  await openApp(page, { settings: BASE_SETTINGS, mics: [{ id: 'usb-1', label: 'Tai nghe USB' }] });
  await page.goto('/#/settings#mic');
  await page.locator('#mic-select').selectOption('usb-1');
  expect((await settingsOf(page)).recording.micId).toBe('usb-1');
  await page.evaluate(() => (window as any).__unplug('usb-1'));
  await expect(toastWith(page, 'The microphone in use was unplugged. Switched back to the default microphone.')).toBeVisible();
  await expect(page.locator('#mic-select')).toHaveValue('default');
  expect((await settingsOf(page)).recording.micId).toBe('default');
});

test('PH-25 Nhắc lại cuộc họp đã Bỏ qua: thông báo, hàng Đã bỏ qua biến mất, thẻ Sắp họp hiện lại', async ({ page }) => {
  await openCalendarCard(page);
  await card(page).locator('[data-action="detect-dismiss"]').click();
  await page.reload();
  await page.goto('/#/settings#detect');
  await page.locator('[data-action="detect-undismiss"]').click();
  await expect(toastWith(page, 'Meetings you skipped today will prompt again.')).toBeVisible();
  await expect(page.locator('#s-detect .settings-row', { hasText: 'Dismissed today' })).toHaveCount(0);
  await page.locator('#sidebar :is(.nav-item, .rail-btn)[href="#/home"]').click();
  await expect(card(page).locator('#detect-title')).toHaveText(`Meeting soon: ${CAL_TITLE}`);
});
