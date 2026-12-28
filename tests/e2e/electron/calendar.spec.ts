import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { FAKE_MEDIA_ARGS, noteOf } from '../recording/helpers';
import { launchApp, STORE_KEY, todayAt, type Launched, removeTempDir } from './launch';

/* Lịch trên máy Mac (src/calendar/sync.ts → electron/calendar.ts → tawny-helper events). Helper giả (fake-helper.mjs) trả 2 lịch:
   hôm nay "Họp nhóm sáng" 09:30–10:00 và một sự kiện cả ngày, ngày mai "Review thiết kế" 14:00. Giờ đóng băng 09:15.
   Bỏ ghi chú mẫu và lịch mô phỏng để chỉ còn cuộc họp từ lịch giả. */

test.describe.configure({ mode: 'serial' });

const FAKE_HELPER = path.join(import.meta.dirname, 'fake-helper.mjs');
const tmp = mkdtempSync(path.join(tmpdir(), 'tawny-calendar-'));
const STANDUP = 'Họp nhóm sáng';
let run: Launched | null = null;

async function open(mode = '', now = todayAt(9, 15), env: Record<string, string> = {}) {
  run = await launchApp({ now, args: FAKE_MEDIA_ARGS, env: { TAWNY_HELPER: FAKE_HELPER, FAKE_HELPER_MODE: mode, FAKE_HELPER_PIDS: path.join(tmp, 'pids'), ...env } });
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
    s.settings.detect = { ...(s.settings.detect || {}), on: false };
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
  await expect(row).toContainText('macOS Calendar');
  await expect(row.locator('input[data-key="calendars.macos"]')).not.toBeChecked();
  await row.locator('label.switch').click();
  await expect(row.locator('input[data-key="calendars.macos"]')).toBeChecked();
  return row;
}

const calNotes = (page: Page) => page.evaluate(k => (window as any).tawny.notes.load().notes.filter((n: any) => n.calendar), STORE_KEY);

test.afterEach(async () => { await run?.close().catch(() => {}); run = null; });
test.afterAll(() => { removeTempDir(tmp); });

test('bật Lịch trên máy Mac: Đã kết nối · 2 lịch, Trang chủ có cuộc họp, mở được ghi chú, không có thẻ trong trang', async () => {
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

  // Bản desktop không vẽ thẻ trong trang; thẻ nổi lúc cuộc họp bắt đầu: meeting-detect.spec.ts (#288)
  await expect(page.locator('#detect-root')).toBeEmpty();
  await page.evaluate(id => { location.hash = '#/note/' + id; }, standup.id);
  await expect(page.locator('#note-title-input')).toHaveValue(STANDUP);
});

test('macOS chặn quyền lịch: hàng Lịch trên máy Mac báo bị chặn kèm cách mở lại quyền, không có ghi chú hay thẻ', async () => {
  test.setTimeout(90_000);
  const { page } = await open('cal-denied');
  const row = await turnOnMacCalendar(page);
  await expect(row).toContainText('macOS is blocking calendar access');
  const help = page.locator('#s-detect .perm-help');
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

test('đồng bộ khi focus: giữ tên đã gõ, ghi chú đang mở theo giờ mới, ghi chú đã xoá không quay lại (#306, #307, #309)', async () => {
  test.setTimeout(90_000);
  const file = path.join(tmp, 'events.json');
  const event = (id: string, title: string, h: number, m = 0) => ({ id, title, start: todayAt(h, m).toISOString(), end: todayAt(h + 1, m).toISOString(), allDay: false, calendar: 'Work', attendees: [] });
  const calendar = (...list: object[]) => writeFileSync(file, JSON.stringify(list));
  calendar(event('w', 'Weekly sync', 18), event('b', 'Budget call', 20), event('d', 'Design review', 21));
  const { page } = await open('', todayAt(9, 15), { FAKE_EVENTS_FILE: file });
  await expect(await turnOnMacCalendar(page)).toContainText('Connected · 2 calendars');
  const id = async (title: string) => (await calNotes(page)).find((n: any) => n.title === title).id;
  const weekly = await id('Weekly sync'), budget = await id('Budget call'), design = await id('Design review');
  const show = (note: string) => page.evaluate(h => { location.hash = h; }, `#/note/${note}`);

  await show(design);
  await page.locator('[data-action="open-note-menu"]').click();
  await page.locator('[data-action="delete-note"]').click(); // vào thùng rác, không hỏi (#316)
  await expect(page.locator('#view h1').first()).toBeVisible();

  await show(weekly);
  await page.locator('#note-title-input').fill('Weekly sync - agree sprint 12 scope');
  await page.keyboard.press('Tab');
  await show(budget);
  await expect(page.locator('.meta-when')).toContainText('20:00');

  // Người tổ chức dời hai cuộc họp; người dùng quay lại cửa sổ Tawny
  calendar(event('w', 'Weekly sync', 18, 30), event('b', 'Budget call', 20, 30), event('d', 'Design review', 21));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.locator('.meta-when')).toContainText('20:30');
  await expect(page.locator('#note-title-input')).toHaveValue('Budget call');
  await expect.poll(async () => (await calNotes(page)).map((n: any) => [n.id, n.title, n.start]).sort()).toEqual([[weekly, 'Weekly sync - agree sprint 12 scope', '18:30'], [budget, 'Budget call', '20:30']].sort());
  await page.reload();
  await page.evaluate(() => { location.hash = '#/home'; });
  await expect(page.locator('#day-list a[title*="Weekly sync - agree sprint 12 scope"]')).toHaveCount(1);
  await expect(page.locator('#day-list a[title*="Design review"]')).toHaveCount(0);
});

test('ghi chú đã có chữ theo sự kiện khi đổi giờ và sang ngày mai: một ghi chú, chữ còn nguyên (#359)', async () => {
  test.setTimeout(90_000);
  const file = path.join(tmp, 'moved.json');
  const calendar = (h: number, day = 0) => {
    const at = (x: number) => { const d = todayAt(x, 50); d.setDate(d.getDate() + day); return d.toISOString(); };
    writeFileSync(file, JSON.stringify([{ id: 'b', title: 'Budget call', start: at(h), end: at(h + 1), allDay: false, calendar: 'Work', attendees: [] }]));
  };
  calendar(14);
  const { page } = await open('', todayAt(9, 15), { FAKE_EVENTS_FILE: file });
  await expect(await turnOnMacCalendar(page)).toContainText('Connected · 2 calendars');
  const [first] = await calNotes(page); const text = 'Agenda: 1. budget 2. hiring';
  await page.evaluate(id => { location.hash = '#/note/' + id; }, first.id);
  await page.locator('#notes-area').fill(text);

  const focusBack = () => page.evaluate(() => window.dispatchEvent(new Event('focus')));
  calendar(15); await focusBack();
  await expect(page.locator('.meta-when')).toContainText('15:50');
  await expect(page.locator('#notes-area')).toHaveValue(text);
  await page.evaluate(() => { location.hash = '#/home'; });
  await expect(page.locator('#view')).toContainText('15:50');
  await expect(page.locator('#view')).not.toContainText('14:50');

  calendar(10, 1); await focusBack();
  await expect.poll(async () => (await calNotes(page)).map((n: any) => [n.id, n.raw, n.start, n.date > first.date])).toEqual([[first.id, text, '10:50', true]]);
});

test('cuộc họp kết thúc lúc 00:00: Trang chủ hiện đang diễn ra, có nút Ghi âm (#304)', async () => {
  test.setTimeout(90_000);
  const file = path.join(tmp, 'midnight.json');
  const end = todayAt(0, 0); end.setDate(end.getDate() + 1);
  writeFileSync(file, JSON.stringify([{ id: 'us', title: 'US client call', start: todayAt(22, 23).toISOString(), end: end.toISOString(), allDay: false, calendar: 'Work', attendees: [] }]));
  const { page } = await open('', todayAt(22, 33), { FAKE_EVENTS_FILE: file });
  await expect(await turnOnMacCalendar(page)).toContainText('Connected · 2 calendars');
  await page.evaluate(() => { location.hash = '#/home'; });
  const strip = page.locator('.home-hero');
  await expect(strip).toHaveAttribute('data-status', 'ongoing');
  await expect(strip).toContainText('US client call');
  await expect(strip.locator('a[href*="?rec=1"]')).toBeVisible();
});
