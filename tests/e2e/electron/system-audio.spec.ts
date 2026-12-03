import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { FAKE_MEDIA_ARGS, currentNoteId, noteOf, recordFor, waitRecording } from '../recording/helpers';
import { launchApp, STORE_KEY, type Launched } from './launch';

/* Âm thanh của máy trên desktop (electron/system-audio.ts → src/recording/sysaudio.ts → capture.ts): cunot-helper giả
   (fake-helper.mjs, sóng sin 440 Hz biên độ 0.5) thay cho Core Audio tap, micro giả của Chromium, không chạy whisper-server.
   File ghi có 2 kênh: kênh 0 là micro, kênh 1 là âm thanh của máy. */

test.describe.configure({ mode: 'serial' });

const FAKE_HELPER = path.join(import.meta.dirname, 'fake-helper.mjs');
const tmp = mkdtempSync(path.join(tmpdir(), 'cu-not-sysaudio-'));
let run: Launched | null = null;
let pidsFile = '';
let launches = 0;

const pids = () => { try { return readFileSync(pidsFile, 'utf8').split('\n').filter(Boolean).map(Number); } catch { return []; } };
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const toasts = (page: Page) => page.locator('#toast-root');

/** Mở app với helper giả ở chế độ `mode` (FAKE_HELPER_MODE), cho phép micro giả, tắt đếm ngược và tự xử lý sau ghi */
async function open(mode = '') {
  pidsFile = path.join(tmp, `pids-${++launches}-${mode || 'ok'}`);
  run = await launchApp({ args: FAKE_MEDIA_ARGS, env: { CU_NOT_HELPER: FAKE_HELPER, FAKE_HELPER_MODE: mode, FAKE_HELPER_PIDS: pidsFile } });
  const { app, page } = run;
  // Đóng app khi đang ghi: hộp hỏi của macOS (will-prevent-unload) chọn Vẫn đóng, không treo test
  await app.evaluate(({ dialog, session }) => {
    session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === 'media'));
    session.defaultSession.setPermissionCheckHandler((_wc, permission) => permission === 'media');
    dialog.showMessageBoxSync = () => 1;
  });
  await page.evaluate(k => {
    const s = JSON.parse(localStorage.getItem(k) as string);
    s.settings.autoEnhance = false;
    s.settings.recording = { ...(s.settings.recording || {}), source: 'mic', countdown: false };
    localStorage.setItem(k, JSON.stringify(s));
  }, STORE_KEY);
  await page.reload();
  await expect(page.locator('#view h1').first()).toBeVisible();
  return run;
}

/** Trang chủ › Ghi âm ngay, chọn nguồn Micro và âm thanh của máy ở hộp kiểm tra, bắt đầu ghi. Trả về id ghi chú. */
async function recordSystemAudio(page: Page) {
  await page.locator('[data-action="new-rec"]').first().click();
  await expect(page).toHaveURL(/#\/note\/n-/);
  await expect(page.locator('.modal #modal-title')).toHaveText('Check before recording');
  const card = page.locator('label.src-card', { has: page.locator('input[name="pc-source"][value="mic-tab"]') });
  await expect(card).toContainText('Mic and system audio');
  await card.click();
  await expect(page.locator('input[name="pc-source"][value="mic-tab"]')).toBeChecked();
  await page.locator('#pc-consent-field label.check').click();
  await page.locator('[data-action="pc-start"]').click();
  await waitRecording(page);
  return currentNoteId(page);
}

/** Dừng ghi, chờ file ghi âm được lưu vào ghi chú */
async function stopAndSaved(page: Page, id: string) {
  await page.locator('[data-action="rec-stop"]').first().click();
  await expect.poll(async () => (await noteOf(page, id)).audio?.size || 0, { timeout: 15_000 }).toBeGreaterThan(0);
  return (await noteOf(page, id)).audio;
}

/** Giải mã file ghi âm trong trang (IndexedDB cu-not-audio › clips) và đo RMS từng kênh, cả bài và 1 giây cuối */
function analyse(page: Page, audioId: string) {
  return page.evaluate(id => new Promise<{ channels: number; duration: number; rms: number[]; tailRms: number[] }>((resolve, reject) => {
    const r = indexedDB.open('cu-not-audio', 1);
    r.onerror = () => reject(r.error);
    r.onsuccess = () => {
      const get = r.result.transaction('clips', 'readonly').objectStore('clips').get(id);
      get.onerror = () => reject(get.error);
      get.onsuccess = async () => {
        try {
          const ctx = new OfflineAudioContext(2, 1, 48000);
          const buf = await ctx.decodeAudioData(await (get.result as Blob).arrayBuffer());
          const rms = (d: Float32Array) => { let s = 0; for (const v of d) s += v * v; return Math.sqrt(s / Math.max(1, d.length)); };
          const chans = Array.from({ length: buf.numberOfChannels }, (_, c) => buf.getChannelData(c));
          resolve({
            channels: buf.numberOfChannels, duration: buf.duration,
            rms: chans.map(rms), tailRms: chans.map(d => rms(d.subarray(Math.max(0, d.length - buf.sampleRate)))),
          });
        } catch (e) { reject(e); }
      };
    };
  }), audioId);
}

test.afterEach(async () => {
  await run?.close().catch(() => {});
  run = null;
  for (const pid of pids()) if (alive(pid)) process.kill(pid, 'SIGKILL');
});
test.afterAll(() => { rmSync(tmp, { recursive: true, force: true }); });

test('Micro và âm thanh của máy: toast đã bắt đầu, file 2 kênh, kênh 1 có tiếng của máy', async () => {
  test.setTimeout(90_000);
  const { page } = await open();
  const id = await recordSystemAudio(page);
  await expect(toasts(page)).toContainText('Recording started: mic and system audio.');
  await expect(toasts(page)).not.toContainText('Couldn’t capture system audio');
  await recordFor(page, 5);
  const audio = await stopAndSaved(page, id);
  expect(audio.channels).toBe('mic+system');
  const a = await analyse(page, audio.id);
  expect(a.channels).toBe(2);
  expect(a.duration).toBeGreaterThan(4);
  // Sin biên độ 0.5 có RMS ~0.35; bộ mã hoá Opus làm lệch chút ít
  expect(a.rms[1]).toBeGreaterThan(0.1);
});

test('helper báo thiếu quyền: vẫn ghi micro, không thử getDisplayMedia, toast chỉ tới Cài đặt hệ thống', async () => {
  test.setTimeout(90_000);
  const { page } = await open('permission');
  // Đếm lời gọi getDisplayMedia ngay trong trang: thiếu quyền thì đường dự phòng cũng không thu được (electron#52738), app không được gọi
  await page.evaluate(() => {
    const w = window as any; w.__gdm = 0;
    navigator.mediaDevices.getDisplayMedia = async () => { w.__gdm++; throw new DOMException('Permission denied by system', 'NotAllowedError'); };
  });
  const id = await recordSystemAudio(page);
  await expect(toasts(page)).toContainText('Couldn’t capture system audio. Recording from the mic only.');
  await expect(toasts(page)).toContainText('System Settings › Privacy & Security');
  await expect(toasts(page)).not.toContainText('mic and system audio');
  expect(pids()).toHaveLength(1);
  expect(await page.evaluate(() => (window as any).__gdm)).toBe(0);
  await recordFor(page, 2);
  const audio = await stopAndSaved(page, id);
  expect(audio.channels).toBeUndefined();
  expect((await analyse(page, audio.id)).duration).toBeGreaterThan(1);
});

/** Cài đặt › Nâng cao › Quyền của app: hàng Âm thanh của máy */
async function sysAudioRow(page: Page) {
  await page.evaluate(() => { location.hash = '#/settings'; });
  const adv = page.locator('#s-advanced');
  if ((await adv.getAttribute('open')) === null) await adv.locator('summary').click();
  const row = page.locator('#s-perms .settings-row', { hasText: 'System audio' });
  await expect(row).toBeVisible();
  return row;
}

test('helper báo thiếu quyền: hàng Âm thanh của máy ở Cài đặt ghi Đang bị chặn kèm hướng dẫn, lúc ghi không gọi getDisplayMedia', async () => {
  test.setTimeout(90_000);
  const r = await open('permission');
  const { app, page } = r;
  // Theo dõi getDisplayMedia từ lúc trang nạp, trước mọi mã của app
  await app.context().addInitScript(() => {
    const w = window as any; w.__gdmCalls = 0;
    const md = navigator.mediaDevices; if (!md) return;
    const orig = md.getDisplayMedia?.bind(md);
    md.getDisplayMedia = (...a: any[]) => { w.__gdmCalls++; return orig ? orig(...a) : Promise.reject(new DOMException('no', 'NotAllowedError')); };
  });
  await page.reload();
  await expect(page.locator('#view h1').first()).toBeVisible();
  expect(await page.evaluate(() => (window as any).__gdmCalls)).toBe(0);

  await sysAudioRow(page);
  await expect(page.locator('#cap-tab')).toHaveText('Blocked', { timeout: 10_000 });
  await expect(page.locator('#cap-tab-help')).toBeVisible();
  await expect(page.locator('#cap-tab-help')).toContainText('How to turn access back on.');
  await expect(page.locator('#cap-tab-help')).toContainText('Open System Settings › Privacy & Security › Screen & System Audio Recording, turn on Tawny, then record again.');

  await page.evaluate(() => { location.hash = '#/home'; });
  const id = await recordSystemAudio(page);
  await expect(toasts(page)).toContainText('Couldn’t capture system audio. Recording from the mic only.');
  await recordFor(page, 2);
  await stopAndSaved(page, id);
  expect(await page.evaluate(() => (window as any).__gdmCalls)).toBe(0);
});

test('helper báo máy không hỗ trợ: badge Cần macOS 14.2 trở lên, không có hướng dẫn mở quyền', async () => {
  test.setTimeout(90_000);
  const { page } = await open('unsupported');
  await sysAudioRow(page);
  await expect(page.locator('#cap-tab')).toHaveText('Requires macOS 14.2 or later, using the older capture method', { timeout: 10_000 });
  await expect(page.locator('#cap-tab .badge')).toHaveClass(/badge-later/);
  await expect(page.locator('#cap-tab-help')).toHaveCount(0);
});

test('helper chết sau 2 giây: toast bị ngắt, ghi tiếp tới khi Dừng, file vẫn lưu', async () => {
  test.setTimeout(90_000);
  const { page } = await open('die-after-2s');
  const id = await recordSystemAudio(page);
  await expect(toasts(page)).toContainText('Recording started: mic and system audio.');
  await expect(toasts(page)).toContainText('System audio was cut off. Still recording from the mic.', { timeout: 10_000 });
  // Vẫn đang ghi sau khi helper chết
  await expect(page.locator('[data-action="rec-stop"]').first()).toBeVisible();
  await recordFor(page, 5);
  expect(pids().filter(alive)).toEqual([]);
  const audio = await stopAndSaved(page, id);
  expect(audio.channels).toBe('mic+system');
  const a = await analyse(page, audio.id);
  expect(a.channels).toBe(2);
  expect(a.duration).toBeGreaterThan(4);
  // Có tiếng của máy trong 2 giây đầu, giây cuối kênh 1 im lặng
  expect(a.rms[1]).toBeGreaterThan(0.05);
  expect(a.tailRms[1]).toBeLessThan(0.02);
});

test('dừng ghi hoặc thoát app: không còn tiến trình helper', async () => {
  test.setTimeout(120_000);
  const { page } = await open();
  const first = await recordSystemAudio(page);
  await expect.poll(() => pids().filter(alive)).toHaveLength(1);
  await recordFor(page, 2);
  await stopAndSaved(page, first);
  await expect.poll(() => pids().filter(alive), { timeout: 10_000 }).toEqual([]);

  // Lần ghi thứ hai rồi thoát app khi đang ghi (hộp hỏi đã chọn sẵn Vẫn đóng trong open())
  await page.keyboard.press('Escape');
  await expect(page.locator('#modal-root .modal')).toHaveCount(0);
  await page.evaluate(() => { location.hash = '#/home'; });
  await page.locator('[data-action="new-rec"]').first().click();
  await waitRecording(page);
  await expect(toasts(page)).toContainText('Recording started: mic and system audio.');
  await expect.poll(() => pids().filter(alive)).toHaveLength(1);
  const all = pids();
  expect(all).toHaveLength(2);
  // beforeunload do tiến trình chính xử lý (will-prevent-unload); có listener thì Playwright không tự đóng hộp đã không còn
  page.on('dialog', () => {});
  await run!.close();
  run = null;
  await expect.poll(() => all.filter(alive), { timeout: 10_000 }).toEqual([]);
});
