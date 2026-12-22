import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { FAKE_MEDIA_ARGS, currentNoteId, noteOf, pendingAudio, recordFor, waitRecording } from '../recording/helpers';
import { closeApp, killApp, launchApp, relaunchApp, STORE_KEY, todayAt, type Launched, removeTempDir } from './launch';

/* Tôi / Người bên kia theo kênh (src/transcript/channels.ts): ghi "Micro và âm thanh của máy" với micro giả của Chromium (kênh 0)
   và tawny-helper giả ở chế độ other-after-2s (kênh 1: im lặng 2 giây đầu, sau đó sóng sin 440 Hz).
   whisper-server giả (fake-whisper-server.mjs) trả 2 đoạn 0–2 giây và 2–4 giây: đoạn đầu micro trội, đoạn sau kênh máy trội.
   Giờ đóng băng 09:15, không chạy tóm tắt. */

test.describe.configure({ mode: 'serial' });

const FAKE_HELPER = path.join(import.meta.dirname, 'fake-helper.mjs');
const tmp = mkdtempSync(path.join(tmpdir(), 'tawny-speakers-'));
let run: Launched | null = null;

test.beforeAll(() => {
  // Tiến trình chính chạy thẳng file whisper-server: bọc script giả trong một file thực thi (như whisper.spec.ts)
  writeFileSync(path.join(tmp, 'whisper-server'), `#!/bin/sh\nexec "${process.execPath}" "${path.join(import.meta.dirname, 'fake-whisper-server.mjs')}" "$@"\n`, { mode: 0o755 });
  writeFileSync(path.join(tmp, 'ggml-test.bin'), 'fake model');
});
test.afterEach(async () => { await run?.close().catch(() => {}); run = null; });
test.afterAll(() => { removeTempDir(tmp); });

const ENV = { TAWNY_HELPER: FAKE_HELPER, FAKE_HELPER_MODE: 'other-after-2s', TAWNY_WHISPER_BIN: path.join(tmp, 'whisper-server'), TAWNY_WHISPER_MODEL: path.join(tmp, 'ggml-test.bin') };
async function open() {
  run = await launchApp({
    now: todayAt(9, 15), args: FAKE_MEDIA_ARGS,
    env: ENV,
  });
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
    // Tên hiển thị trống: người dùng là 'Tôi' trong lời thoại
    s.settings.name = '';
    s.settings.calendars = { google: false, outlook: false, macos: false };
    s.settings.autoEnhance = false;
    s.settings.recording = { ...(s.settings.recording || {}), source: 'mic', countdown: false };
    localStorage.setItem(k, JSON.stringify(s));
  }, STORE_KEY);
  await page.reload();
  await expect(page.locator('#view h1').first()).toBeVisible();
  return run;
}

/** Trang chủ › Ghi âm ngay, chọn Micro và âm thanh của máy ở hộp kiểm tra, bắt đầu ghi. Trả về id ghi chú. */
async function recordMicAndSystem(page: Page) {
  await page.locator('[data-action="new-rec"]').first().click();
  await expect(page).toHaveURL(/#\/note\/n-/);
  await expect(page.locator('.modal #modal-title')).toHaveText('Check before recording');
  await page.locator('label.src-card', { has: page.locator('input[name="pc-source"][value="mic-tab"]') }).click();
  await page.locator('#pc-consent-field label.check').click();
  await page.locator('[data-action="pc-start"]').click();
  await waitRecording(page);
  await expect(page.locator('#toast-root')).toContainText('Recording started: mic and system audio.');
  return currentNoteId(page);
}

const whoLines = (page: Page) => page.locator('.t-line .t-who strong');

test('ghi micro và âm thanh của máy: lời thoại chia Tôi và Người bên kia; đổi tên trong Xem lại thì lời thoại dùng tên mới', async () => {
  test.setTimeout(120_000);
  const { page } = await open();
  const id = await recordMicAndSystem(page);
  await recordFor(page, 6);
  await page.locator('[data-action="rec-stop"]').first().click();

  // Xem lại bản ghi › Lưu: whisper.cpp đóng gói (giả) tạo lời thoại từ file 2 kênh
  await expect(page.locator('.modal #modal-title')).toHaveText('Review recording', { timeout: 15_000 });
  await page.locator('.modal [data-action="review-save"][data-then="none"]').click();
  await expect.poll(async () => (await noteOf(page, id)).transcript?.length || 0, { timeout: 20_000 }).toBe(2);
  const n = await noteOf(page, id);
  expect(n.audio.channels).toBe('mic+system');
  expect(n.tsource).toBe('whisper-local');
  expect(n.transcript.map((l: any[]) => [l[0], l[1]])).toEqual([
    ['me', 'Xin chào mọi người, mình bắt đầu nhé.'],
    ['spk2', 'Hôm nay mình chốt phương án hai.'],
  ]);
  await expect(page.locator('.modal')).toHaveCount(0);
  await expect(whoLines(page)).toHaveText(['Me', 'Other side']);

  // Menu … › Đặt tên người nói mở hộp Người nói (#153); đổi tên Người bên kia
  await page.locator('[data-action="open-note-menu"]').first().click();
  await page.getByRole('menuitem', { name: 'Name speakers' }).click();
  await expect(page.locator('.modal #modal-title')).toHaveText('Speakers');
  const other = page.locator('#spk-spk2');
  await expect(page.locator('label[for="spk-spk2"]')).toHaveText('Other side · 1 segment');
  await expect(other).toHaveValue('Other side');
  await expect(page.locator('#spk-me')).toHaveValue('Me');
  await other.fill('Chị Lan');
  await page.locator('.modal [data-action="speakers-save"]').click();
  await expect(page.locator('.modal')).toHaveCount(0);

  await expect(whoLines(page)).toHaveText(['Me', 'Chị Lan']);
  expect((await noteOf(page, id)).speakers).toEqual(expect.objectContaining({ spk2: 'Chị Lan' }));
});

test('app bị tắt ngang khi ghi micro và âm thanh của máy: khôi phục rồi chép lời, dòng của người khác không thành lời của tôi (#305)', async () => {
  test.setTimeout(120_000);
  const { app, page, userData } = await open();
  const id = await recordMicAndSystem(page);
  await expect.poll(async () => (await pendingAudio(page)).parts, { timeout: 30_000, intervals: [200] }).toBeGreaterThanOrEqual(1);
  await killApp(app);

  const again = await relaunchApp(userData, ENV);
  try {
    const p = again.page;
    await p.locator('[data-action="recover-save"]').click({ timeout: 10_000 });
    await expect.poll(async () => (await noteOf(p, id)).audio?.channels).toBe('mic+system');
    expect((await noteOf(p, id)).duration).toBe(1);
    await p.locator('[data-action="whisper-run"]').first().click();
    // Hai đoạn của whisper giả: 0–2 giây chỉ có micro, 2–4 giây tiếng của máy trội
    await expect(whoLines(p).last()).toHaveText('Other side', { timeout: 30_000 });
    expect((await noteOf(p, id)).transcript.map((l: any) => l[0])).toEqual(['me', 'spk2']);
  } finally { await closeApp(again.app, { userData }).catch(() => {}); }
});
