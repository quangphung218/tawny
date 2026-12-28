import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { FAKE_MEDIA_ARGS, currentNoteId, noteOf, recordFor, waitRecording } from '../recording/helpers';
import { launchApp, STORE_KEY, todayAt, type Launched, removeTempDir } from './launch';

/* Tách người nói (src/transcript/diarize.ts, electron/diarize.ts): ghi "Micro và âm thanh của máy" với micro giả của Chromium
   và tawny-helper giả (kênh máy là sóng sin 440 Hz từ đầu), whisper-server giả trả 2 đoạn 0–2 giây và 2–4 giây
   cho track của Người bên kia, không câu nào cho track của Tôi (ca Huỷ và lỗi dùng chế độ other-after-2s: mỗi track một câu, đoạn đầu là Tôi). Không chạy sherpa-onnx: tiến trình chính thay handler IPC tawny:diarize bằng bản giả
   (stubDiarize), trả người nói 0 cho 0–2 giây và người nói 1 từ giây thứ 2, hoặc treo tới khi Huỷ, hoặc báo lỗi như worker.
   Giờ đóng băng 09:15, không chạy tóm tắt. */

test.describe.configure({ mode: 'serial' });

const FAKE_HELPER = path.join(import.meta.dirname, 'fake-helper.mjs');
const tmp = mkdtempSync(path.join(tmpdir(), 'tawny-diarize-'));
let run: Launched | null = null;

type StubMode = 'ok' | 'hang' | 'error';

test.beforeAll(() => {
  writeFileSync(path.join(tmp, 'whisper-server'), `#!/bin/sh\nexec "${process.execPath}" "${path.join(import.meta.dirname, 'fake-whisper-server.mjs')}" "$@"\n`, { mode: 0o755 });
  writeFileSync(path.join(tmp, 'ggml-test.bin'), 'fake model');
});
test.afterEach(async () => { await run?.close().catch(() => {}); run = null; });
test.afterAll(() => { removeTempDir(tmp); });

/** Thay worker tách người nói ở tiến trình chính. ok: trả kết quả sau 2 giây (kịp thấy bước trên thanh xử lý);
    hang: chờ tới khi renderer gửi tawny:diarize-abort; error: như worker báo lỗi. Đếm số lần gọi và số lần huỷ. */
async function stubDiarize(r: Launched, mode: StubMode) {
  await r.app.evaluate(({ ipcMain }, mode) => {
    const g = (globalThis as any).__diarize = { mode, calls: 0, aborts: 0, wavBytes: 0 };
    const pending = new Map<number, (v: unknown) => void>();
    ipcMain.removeHandler('tawny:diarize');
    ipcMain.removeAllListeners('tawny:diarize-abort');
    ipcMain.handle('tawny:diarize', (_e, id: number, wav: Uint8Array) => {
      g.calls++; g.wavBytes = wav?.length || 0;
      if (g.mode === 'error') return { ok: false, kind: 'error' };
      return new Promise(resolve => {
        pending.set(id, resolve);
        if (g.mode === 'ok') setTimeout(() => { pending.delete(id); resolve({ ok: true, segments: [[0, 2, 0], [2, 600, 1]] }); }, 2000);
      });
    });
    ipcMain.on('tawny:diarize-abort', (_e, id: number) => {
      g.aborts++;
      const done = pending.get(id); pending.delete(id);
      done?.({ ok: false, kind: 'cancel' });
    });
  }, mode);
}
const stubStats = (r: Launched) => r.app.evaluate(() => { const g = (globalThis as any).__diarize; return { calls: g.calls as number, aborts: g.aborts as number, wavBytes: g.wavBytes as number }; });

async function open(mode: StubMode, diarizeOn: boolean, helperMode = '') {
  run = await launchApp({
    now: todayAt(9, 15), args: FAKE_MEDIA_ARGS,
    env: { TAWNY_HELPER: FAKE_HELPER, FAKE_HELPER_MODE: helperMode, FAKE_WHISPER_TRACKS: helperMode ? '1' : 'them', TAWNY_WHISPER_BIN: path.join(tmp, 'whisper-server'), TAWNY_WHISPER_MODEL: path.join(tmp, 'ggml-test.bin') },
  });
  const { app, page } = run;
  await app.evaluate(({ dialog, session }) => {
    session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === 'media'));
    session.defaultSession.setPermissionCheckHandler((_wc, permission) => permission === 'media');
    dialog.showMessageBoxSync = () => 1;
  });
  await stubDiarize(run, mode);
  await page.evaluate(k => {
    const s = JSON.parse(localStorage.getItem(k) as string);
    // Ghi chú nằm trong userData/notes/ (#160): xoá hết qua cầu nối
    { const nb = (window as any).tawny.notes; const cur = nb.load(); nb.writeSync({ put: [], del: cur.kind === 'ok' ? cur.notes.map((n: any) => n.id) : [], order: [] }); }
    s.settings.name = '';
    s.settings.calendars = { google: false, outlook: false, macos: false };
    s.settings.autoEnhance = false;
    s.settings.recording = { ...(s.settings.recording || {}), source: 'mic', countdown: false, diarizeLocal: false };
    localStorage.setItem(k, JSON.stringify(s));
  }, STORE_KEY);
  await page.reload();
  await expect(page.locator('#view h1').first()).toBeVisible();
  if (diarizeOn) await toggleDiarize(page, true);
  return run;
}

/** Cài đặt › công tắc Tách người nói, rồi về trang chủ */
async function toggleDiarize(page: Page, on: boolean) {
  await page.evaluate(() => { location.hash = '#/settings'; });
  const input = page.locator('input[data-key="recording.diarizeLocal"]');
  const sw = page.locator('label.switch', { has: input });
  await expect(sw).toContainText('Separate speakers');
  if ((await input.isChecked()) !== on) await sw.click();
  await expect(input).toBeChecked({ checked: on });
  expect(await page.evaluate(k => JSON.parse(localStorage.getItem(k) as string).settings.recording.diarizeLocal, STORE_KEY)).toBe(on);
  await page.evaluate(() => { location.hash = '#/home'; });
  await expect(page.locator('[data-action="new-rec"]').first()).toBeVisible();
}

/** Ghi Micro và âm thanh của máy 6 giây, Dừng, chọn giữ hay xoá file ở hộp Xem lại rồi Lưu. Trả về id ghi chú. */
async function recordAndSave(page: Page, keep: 'keep' | 'drop' = 'keep') {
  await page.locator('[data-action="new-rec"]').first().click();
  await expect(page).toHaveURL(/#\/note\/n-/);
  await expect(page.locator('.modal #modal-title')).toHaveText('Check before recording');
  await page.locator('label.src-card', { has: page.locator('input[name="pc-source"][value="mic-tab"]') }).click();
  await page.locator('#pc-consent-field label.check').click();
  await page.locator('[data-action="pc-start"]').click();
  await waitRecording(page);
  await expect(page.locator('#toast-root')).toContainText('Recording started: mic and system audio.');
  const id = await currentNoteId(page);
  await recordFor(page, 6);
  await page.locator('[data-action="rec-stop"]').first().click();
  await expect(page.locator('.modal #modal-title')).toHaveText('Review recording', { timeout: 15_000 });
  if (keep === 'drop') await page.locator('label.src-card', { has: page.locator('input[name="rv-keep"][value="drop"]') }).click();
  await page.locator('.modal [data-action="review-save"][data-then="none"]').click();
  return id;
}

const procBar = (page: Page) => page.locator('.recbar.is-proc');
const whoLines = (page: Page) => page.locator('.t-line .t-who strong');
const whoOf = async (page: Page, id: string) => ((await noteOf(page, id)).transcript || []).map((l: any[]) => l[0]);
/** Chờ whisper giả tạo xong 2 đoạn lời thoại */
const transcribed = (page: Page, id: string) => expect.poll(async () => (await noteOf(page, id)).transcript?.length || 0, { timeout: 20_000 }).toBe(2);

test('bật Tách người nói: thanh xử lý có bước Đang tách người nói, lời thoại chia 2 người bên kia', async () => {
  test.setTimeout(120_000);
  const r = await open('ok', true);
  const { page } = r;
  const id = await recordAndSave(page);
  await expect(procBar(page)).toContainText('Separating speakers', { timeout: 20_000 });
  await expect(procBar(page).locator('[data-action="proc-cancel"]')).toBeVisible();
  await expect(page.locator('#toast-root')).toContainText('Separated 2 people on the other side.', { timeout: 10_000 });
  await expect(procBar(page)).toHaveCount(0);
  expect(await whoOf(page, id)).toEqual(['spk2', 'spk3']);
  const n = await noteOf(page, id);
  expect(n.speakers).toEqual(expect.objectContaining({ spk2: 'Other side 1', spk3: 'Other side 2' }));
  await expect(whoLines(page)).toHaveText(['Other side 1', 'Other side 2']);
  const st = await stubStats(r);
  expect(st.calls).toBe(1);
  // WAV 16 kHz mono của kênh máy, khoảng 6 giây
  expect(st.wavBytes).toBeGreaterThan(16000 * 2 * 4);
  expect(n.audio?.size || 0).toBeGreaterThan(0);
});

test('bấm Huỷ ở bước tách: giữ nhãn Tôi / Người bên kia theo kênh', async () => {
  test.setTimeout(120_000);
  const r = await open('hang', true, 'other-after-2s');
  const { page } = r;
  const id = await recordAndSave(page);
  await expect(procBar(page)).toContainText('Separating speakers', { timeout: 20_000 });
  await procBar(page).locator('[data-action="proc-cancel"]').click();
  await expect(page.locator('#toast-root')).toContainText('Speaker separation cancelled.');
  await expect(procBar(page)).toHaveCount(0);
  expect((await stubStats(r)).aborts).toBe(1);
  expect(await whoOf(page, id)).toEqual(['me', 'spk2']);
  await expect(whoLines(page)).toHaveText(['You', 'Other side']);
});

test('worker lỗi: toast lý do, giữ nhãn Tôi / Người bên kia theo kênh', async () => {
  test.setTimeout(120_000);
  const r = await open('error', true, 'other-after-2s');
  const { page } = r;
  const id = await recordAndSave(page);
  await expect(page.locator('#toast-root')).toContainText('Couldn’t separate speakers. The transcript is still split into Me and Other side.', { timeout: 20_000 });
  await expect(procBar(page)).toHaveCount(0);
  expect((await stubStats(r)).calls).toBe(1);
  expect(await whoOf(page, id)).toEqual(['me', 'spk2']);
  await expect(whoLines(page)).toHaveText(['You', 'Other side']);
});

test('tắt Tách người nói: không có bước tách, không gọi worker', async () => {
  test.setTimeout(120_000);
  const r = await open('ok', true);
  const { page } = r;
  // Bật rồi tắt lại ở Cài đặt
  await toggleDiarize(page, false);
  let sawStep = false;
  const id = await recordAndSave(page);
  const watch = setInterval(() => { procBar(page).textContent().then(t => { if (t?.includes('Separating speakers')) sawStep = true; }, () => {}); }, 100);
  try {
    // Chép trực tiếp (#61) xong mà không cần tách: hai đoạn liền nhau của cùng người bên kia gộp thành một dòng ngay
    await expect.poll(async () => (await noteOf(page, id)).whisper?.live, { timeout: 20_000 }).toBe(true);
    // Chờ quá thời gian bản giả trả kết quả
    await page.waitForTimeout(3000);
  } finally { clearInterval(watch); }
  expect(sawStep).toBe(false);
  expect((await stubStats(r)).calls).toBe(0);
  expect(await whoOf(page, id)).toEqual(['spk2']);
  await expect(page.locator('#toast-root')).not.toContainText('on the other side.');
});

test('Chỉ giữ lời thoại khi đang bật tách: lời thoại vẫn được tách, file ghi âm bị xoá', async () => {
  test.setTimeout(120_000);
  const r = await open('ok', true);
  const { page } = r;
  const id = await recordAndSave(page, 'drop');
  await expect(procBar(page)).toContainText('Separating speakers', { timeout: 20_000 });
  // File chưa bị xoá khi đang tách
  const audioId = (await noteOf(page, id)).audio?.id;
  expect(audioId).toBeTruthy();
  await expect(page.locator('#toast-root')).toContainText('Separated 2 people on the other side.', { timeout: 10_000 });
  await expect.poll(async () => (await noteOf(page, id)).audio, { timeout: 5000 }).toBeUndefined();
  expect(await whoOf(page, id)).toEqual(['spk2', 'spk3']);
  await expect(whoLines(page)).toHaveText(['Other side 1', 'Other side 2']);
  expect((await stubStats(r)).calls).toBe(1);
  // File cũng không còn trong IndexedDB
  await expect.poll(() => page.evaluate(id => new Promise<boolean>((resolve, reject) => {
    const req = indexedDB.open('tawny-audio', 1);
    req.onerror = () => reject(req.error);
    req.onsuccess = () => { const g = req.result.transaction('clips', 'readonly').objectStore('clips').get(id); g.onsuccess = () => resolve(!!g.result); g.onerror = () => reject(g.error); };
  }), audioId)).toBe(false);
});
