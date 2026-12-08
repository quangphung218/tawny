import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { FAKE_MEDIA_ARGS, currentNoteId, noteOf, recordFromHome, settingsOf } from '../recording/helpers';
import { launchApp, STORE_KEY, todayAt, type Launched } from './launch';

/* Phát hiện app họp thật trên desktop (src/detect/index.ts → electron/meeting-detect.ts → tawny-helper mic-users --watch).
   Helper giả ở chế độ mic-users đọc danh sách app đang dùng micro từ FAKE_MIC_FILE: test ghi Zoom vào file là Zoom vừa bật micro.
   Giờ đóng băng 09:15. Bỏ ghi chú mẫu và lịch để không có thẻ Sắp họp chen vào. */

test.describe.configure({ mode: 'serial' });

const FAKE_HELPER = path.join(import.meta.dirname, 'fake-helper.mjs');
const tmp = mkdtempSync(path.join(tmpdir(), 'tawny-meet-'));
const ZOOM = [{ pid: 4242, bundleId: 'us.zoom.xos', name: 'zoom.us' }];
let run: Launched | null = null;
let micFile = '';
let launches = 0;

/** Danh sách app đang dùng micro mà helper giả báo */
const micUsers = (apps: object[]) => writeFileSync(micFile, JSON.stringify(apps));
/** Zoom tắt rồi bật lại micro: mỗi lần bật là một phiên mới, app nhắc lại nếu được phép */
async function zoomRestarts() { micUsers([]); await new Promise(r => setTimeout(r, 500)); micUsers(ZOOM); }
const card = (page: Page) => page.locator('#detect-root .detect-card');

async function open() {
  micFile = path.join(tmp, `mic-${++launches}.json`);
  micUsers([]);
  run = await launchApp({ now: todayAt(9, 15), args: FAKE_MEDIA_ARGS, env: { TAWNY_HELPER: FAKE_HELPER, FAKE_HELPER_MODE: 'mic-users', FAKE_MIC_FILE: micFile } });
  const { app, page } = run;
  await app.evaluate(({ dialog, session }) => {
    session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === 'media'));
    session.defaultSession.setPermissionCheckHandler((_wc, permission) => permission === 'media');
    dialog.showMessageBoxSync = () => 1;
  });
  await page.evaluate(k => {
    const s = JSON.parse(localStorage.getItem(k) as string);
    // Ghi chú nằm trong userData/notes/ (#160): xoá hết qua cầu nối
    { const nb = (window as any).tawny.notes; const cur = nb.load(); nb.writeSync({ put: [], del: cur.kind === 'ok' ? cur.notes.map((n: any) => n.id) : [], order: [] }); }
    s.settings.calendars = { google: false, outlook: false, macos: false };
    s.settings.autoEnhance = false;
    s.settings.recording = { ...(s.settings.recording || {}), source: 'mic', countdown: false };
    localStorage.setItem(k, JSON.stringify(s));
  }, STORE_KEY);
  await page.reload();
  await expect(page.locator('#view h1').first()).toBeVisible();
  // Cài đặt › Tự phát hiện: App họp dùng micro đang theo dõi bằng helper
  expect((await settingsOf(page)).detect.apps).toBe(true);
  return run;
}

test.afterEach(async () => {
  await run?.close().catch(() => {});
  run = null;
});
test.afterAll(() => { rmSync(tmp, { recursive: true, force: true }); });

test('Zoom bật micro: thẻ Zoom đang dùng micro không có nhãn Mô phỏng; Ghi âm tạo ghi chú Họp Zoom hh:mm', async () => {
  test.setTimeout(90_000);
  const { page } = await open();
  await expect(page.locator('#detect-root')).toBeEmpty();
  micUsers(ZOOM);

  const c = card(page);
  await expect(c.locator('#detect-title')).toHaveText('Zoom is using the mic');
  await expect(c).toContainText('Looks like you’re joining a meeting');
  await expect(c).not.toContainText('Simulated');
  await expect(c.locator('.badge-later')).toHaveCount(0);
  await expect(c.locator('.detect-actions button')).toHaveText(['Dismiss', 'Don’t ask for Zoom', 'Record']);

  await c.locator('[data-action="detect-rec"]').click();
  await expect(page.locator('#detect-root')).toBeEmpty();
  await expect(page).toHaveURL(/#\/note\/n-/);
  await expect(page.locator('#note-title-input')).toHaveValue('Zoom meeting 09:15');
  expect((await noteOf(page, await currentNoteId(page))).title).toBe('Zoom meeting 09:15');
  await expect(page.locator('.modal #modal-title')).toHaveText('Check before recording');
});

test('Không hỏi với Zoom: lần sau Zoom bật micro không hiện thẻ', async () => {
  test.setTimeout(90_000);
  const { page } = await open();
  micUsers(ZOOM);
  await expect(card(page).locator('#detect-title')).toHaveText('Zoom is using the mic');
  await card(page).locator('[data-action="detect-mute"]').click();
  await expect(page.locator('#detect-root')).toBeEmpty();
  await expect(page.locator('#toast-root')).toContainText('Won’t ask when Zoom uses the mic.');
  expect((await settingsOf(page)).detect.muted).toEqual(['Zoom']);

  // Phiên Zoom sau: không nhắc, kể cả sau khi mở lại app
  await zoomRestarts();
  await page.waitForTimeout(1500);
  await expect(page.locator('#detect-root')).toBeEmpty();
  await page.reload();
  await expect(page.locator('#view h1').first()).toBeVisible();
  await zoomRestarts();
  await page.waitForTimeout(1500);
  await expect(page.locator('#detect-root')).toBeEmpty();
});

test('đang ghi: Zoom bật micro không hiện thẻ; dừng ghi rồi Zoom bật lại thì nhắc', async () => {
  test.setTimeout(90_000);
  const { page } = await open();
  await recordFromHome(page);
  micUsers(ZOOM);
  await page.waitForTimeout(1500);
  await expect(page.locator('#detect-root')).toBeEmpty();
  await expect(page.locator('[data-action="rec-stop"]').first()).toBeVisible();

  // Helper vẫn theo dõi: sau khi dừng ghi, phiên Zoom mới hiện thẻ
  await page.locator('[data-action="rec-stop"]').first().click();
  await expect(page.locator('.modal #modal-title')).toHaveText('Review recording', { timeout: 15_000 });
  await page.keyboard.press('Escape');
  await zoomRestarts();
  await expect(card(page).locator('#detect-title')).toHaveText('Zoom is using the mic');
});
