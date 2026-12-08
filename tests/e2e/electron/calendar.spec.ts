import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { FAKE_MEDIA_ARGS, noteOf } from '../recording/helpers';
import { launchApp, STORE_KEY, todayAt, type Launched } from './launch';

/* Lịch trên máy Mac (src/calendar/sync.ts → electron/calendar.ts → tawny-helper events). Helper giả (fake-helper.mjs) trả 2 lịch:
   hôm nay "Họp nhóm sáng" 09:30–10:00 và một sự kiện cả ngày, ngày mai "Review thiết kế" 14:00. Giờ đóng băng 09:15 (nhắc trước 15 phút).
   Bỏ ghi chú mẫu và lịch mô phỏng để chỉ còn cuộc họp từ lịch giả. */

test.describe.configure({ mode: 'serial' });

const FAKE_HELPER = path.join(import.meta.dirname, 'fake-helper.mjs');
const tmp = mkdtempSync(path.join(tmpdir(), 'tawny-calendar-'));
const STANDUP = 'Họp nhóm sáng';
let run: Launched | null = null;

async function open(mode = '') {
  run = await launchApp({ now: todayAt(9, 15), args: FAKE_MEDIA_ARGS, env: { TAWNY_HELPER: FAKE_HELPER, FAKE_HELPER_MODE: mode, FAKE_HELPER_PIDS: path.join(tmp, 'pids') } });
  const { app, page } = run;
  // Micro giả của Chromium cho hộp Kiểm tra trước khi ghi, không cần hộp xin quyền của macOS
  await app.evaluate(({ session }) => {
    session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === 'media'));
    session.defaultSession.setPermissionCheckHandler((_wc, permission) => permission === 'media');
  });
  await page.evaluate(k => {
    const s = JSON.parse(localStorage.getItem(k) as string);
    // Ghi chú nằm trong userData/notes/ (#160): xoá hết qua cầu nối
    { const nb = (window as any).tawny.notes; const cur = nb.load(); nb.writeSync({ put: [], del: cur.kind === 'ok' ? cur.notes.map((n: any) => n.id) : [], order: [] }); }
    s.settings.calendars = { google: false, outlook: false, macos: false };
    s.settings.detect = { ...(s.settings.detect || {}), apps: false };
    localStorage.setItem(k, JSON.stringify(s));
  }, STORE_KEY);
  await page.reload();
  await expect(page.locator('#view h1').first()).toBeVisible();
  return run;
}

/** Cài đặt › Lịch: bật công tắc Lịch trên máy Mac */
async function turnOnMacCalendar(page: Page) {
  await page.evaluate(() => { location.hash = '#/settings'; });
  const row = page.locator('#cal-macos');
  await expect(row).toContainText('Mac calendar');
  await expect(row.locator('input[data-key="calendars.macos"]')).not.toBeChecked();
  await row.locator('label.switch').click();
  await expect(row.locator('input[data-key="calendars.macos"]')).toBeChecked();
  return row;
}

const calNotes = (page: Page) => page.evaluate(k => (window as any).tawny.notes.load().notes.filter((n: any) => n.calendar), STORE_KEY);

test.afterEach(async () => { await run?.close().catch(() => {}); run = null; });
test.afterAll(() => { rmSync(tmp, { recursive: true, force: true }); });

test('bật Lịch trên máy Mac: Đã kết nối · 2 lịch, Trang chủ có cuộc họp, thẻ Sắp họp trước 15 phút, Ghi âm mở đúng ghi chú', async () => {
  test.setTimeout(90_000);
  const { page } = await open();
  const row = await turnOnMacCalendar(page);
  await expect(row).toContainText('Connected · 2 calendars');

  // Sự kiện có giờ thành ghi chú; sự kiện cả ngày bỏ qua
  const notes = await calNotes(page);
  expect(notes.map((n: any) => [n.title, n.start, n.end]).sort()).toEqual([[STANDUP, '09:30', '10:00'], ['Review thiết kế', '14:00', '15:00']]);
  expect(notes.every((n: any) => n.id.startsWith('cal-'))).toBe(true);
  const standup = notes.find((n: any) => n.title === STANDUP);

  await page.evaluate(() => { location.hash = '#/home'; });
  await expect(page.locator('#view')).toContainText(STANDUP);
  await expect(page.locator('#view')).not.toContainText('Nghỉ lễ');

  // Giống PH-01: thẻ Sắp họp kèm giờ và 3 nút
  const card = page.locator('#detect-root .detect-card');
  await expect(card.locator('#detect-title')).toHaveText(`Meeting soon: ${STANDUP}`);
  await expect(card).toContainText('Starts at 09:30 · in 15 minutes');
  await expect(card.locator('.detect-actions button')).toHaveText(['Dismiss', `Open note for ${STANDUP}`, 'Record']);

  // Giống PH-05: Ghi âm đóng thẻ, mở đúng ghi chú của cuộc họp và vào luồng ghi âm
  await card.locator('[data-action="detect-rec"]').click();
  await expect(page.locator('#detect-root')).toBeEmpty();
  await expect(page).toHaveURL(new RegExp(`#/note/${standup.id}$`));
  await expect(page.locator('#note-title-input')).toHaveValue(STANDUP);
  await expect(page.locator('.modal #modal-title')).toHaveText('Check before recording');
});

test('macOS chặn quyền lịch: hàng Lịch trên máy Mac báo bị chặn kèm cách mở lại quyền, không có ghi chú hay thẻ', async () => {
  test.setTimeout(90_000);
  const { page } = await open('cal-denied');
  const row = await turnOnMacCalendar(page);
  await expect(row).toContainText('macOS is blocking calendar access');
  const help = page.locator('#s-calendar .perm-help');
  await expect(help).toContainText('How to turn access back on.');
  await expect(help).toContainText('System Settings › Privacy & Security › Calendars');
  await expect(row).not.toContainText('Connected');

  await page.evaluate(() => { location.hash = '#/home'; });
  await expect(page.locator('#view h1').first()).toBeVisible();
  await expect(page.locator('#view')).not.toContainText(STANDUP);
  await expect(page.locator('#detect-root')).toBeEmpty();
  expect(await calNotes(page)).toEqual([]);
});

test('đồng bộ lại: không tạo trùng, không ghi đè ghi chú đã có nội dung', async () => {
  test.setTimeout(90_000);
  const { page } = await open();
  const row = await turnOnMacCalendar(page);
  await expect(row).toContainText('Connected · 2 calendars');
  const first = await calNotes(page);
  expect(first).toHaveLength(2);
  const standup = first.find((n: any) => n.title === STANDUP);

  // Ghi chú của cuộc họp đã có nội dung: người dùng đổi tên và viết ghi chú. Ghi thẳng vào dữ liệu đã lưu rồi mở lại app (đồng bộ khi mở)
  await page.evaluate(id => {
    // Ghi chú nằm trong userData/notes/ (#160): ghi qua cầu nối
    const nb = (window as any).tawny.notes; const all = nb.load().notes;
    const n = all.find((x: any) => x.id === id);
    n.title = 'Họp nhóm sáng – chốt sprint'; n.raw = 'Chốt phạm vi sprint 12';
    const { transcript: _t, ...meta } = n;
    nb.writeSync({ put: [{ id, meta }], del: [], order: all.map((x: any) => x.id) });
  }, standup.id);
  await page.reload();
  await expect(page.locator('#view h1').first()).toBeVisible();

  // Đồng bộ thêm khi focus cửa sổ
  await page.evaluate(() => { location.hash = '#/settings'; });
  await expect(page.locator('#cal-macos')).toContainText('Connected · 2 calendars');
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.locator('#cal-macos')).toContainText('Connected · 2 calendars');
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));

  await expect.poll(async () => (await calNotes(page)).length).toBe(2);
  const after = await noteOf(page, standup.id);
  expect(after.title).toBe('Họp nhóm sáng – chốt sprint');
  expect(after.raw).toBe('Chốt phạm vi sprint 12');
  expect(after.start).toBe('09:30');
  expect((await calNotes(page)).map((n: any) => n.id).sort()).toEqual(first.map((n: any) => n.id).sort());
});
