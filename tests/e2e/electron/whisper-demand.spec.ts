import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { FAKE_MEDIA_ARGS, noteOf, recordFor, recordFromHome } from '../recording/helpers';
import { launchApp, type Launched, removeTempDir } from './launch';
import { fireTimers, waitingTimers, watchTimers } from './main-process';

/* #88: whisper-server đóng gói không chạy lúc mở app; lần đầu cần lời thoại thì chạy nó, rảnh quá giờ thì tiến trình thoát, lần sau chạy lại.
   Từ #61 lần đầu cần là lúc bắt đầu ghi (chép trực tiếp); Tạo lại lời thoại từ file vẫn báo "Getting ready…" khi server chưa chạy.
   Hẹn tắt vì rảnh đặt dài một giờ (TAWNY_WHISPER_IDLE_MS) và chỉ chạy khi test cho chạy (fireTimers): máy chậm thì server không tắt giữa hai bước.
   Server giả nạp "model" 800 ms. */

test.describe.configure({ mode: 'serial' });

const IDLE_MS = 3_600_000;
let run: Launched;
let app: ElectronApplication;
let page: Page;
const tmp = mkdtempSync(path.join(tmpdir(), 'tawny-whisper-demand-'));
const PIDS = path.join(tmp, 'pids');
const pids = () => { try { return readFileSync(PIDS, 'utf8').split('\n').filter(Boolean).map(Number); } catch { return []; } };
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };

test.beforeAll(async () => {
  test.setTimeout(180_000);
  const bin = path.join(tmp, 'whisper-server');
  writeFileSync(bin, `#!/bin/sh\nexec "${process.execPath}" "${path.join(import.meta.dirname, 'fake-whisper-server.mjs')}" "$@"\n`, { mode: 0o755 });
  const model = path.join(tmp, 'ggml-test.bin');
  writeFileSync(model, 'fake model');
  run = await launchApp({ args: FAKE_MEDIA_ARGS, env: { TAWNY_WHISPER_BIN: bin, TAWNY_WHISPER_MODEL: model, FAKE_WHISPER_PIDS: PIDS, FAKE_WHISPER_LOAD_MS: '800', TAWNY_WHISPER_IDLE_MS: String(IDLE_MS), FAKE_SERVER_STAY: '1' } });
  ({ app, page } = run);
  await watchTimers(app, 'whisper-demand', IDLE_MS);
  await app.evaluate(({ session }) => {
    session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === 'media'));
    session.defaultSession.setPermissionCheckHandler((_wc, permission) => permission === 'media');
  });
  // Chữ phụ của thanh xử lý (procSet): ghi lại mọi giá trị đã hiện
  await page.evaluate(() => {
    const w = window as any; w.__sub = [];
    new MutationObserver(() => { const s = document.querySelector('#recbar-root .recbar.is-proc .rb-title > span'); const v = (s?.textContent || '').split(' · ')[0]; if (v && w.__sub[w.__sub.length - 1] !== v) w.__sub.push(v); })
      .observe(document.getElementById('recbar-root') as HTMLElement, { childList: true, subtree: true, characterData: true });
  });
});

test.afterAll(async () => {
  await run?.close().catch(() => {});
  for (const pid of pids()) if (alive(pid)) process.kill(pid, 'SIGKILL');
  removeTempDir(tmp);
});

let lastId = '';
/** Ghi 2 giây rồi dừng, chờ lời thoại từ whisper-server */
async function transcribeOnce(first: boolean) {
  await page.evaluate(() => { location.hash = '#/home'; });
  // Hộp Kiểm tra trước khi ghi chỉ hiện lần đầu
  const id = lastId = await recordFromHome(page, { precheck: first });
  await recordFor(page, 2);
  // Chép trực tiếp (#61): server chạy ngay trong lúc ghi, trước khi dừng
  if (first) await expect.poll(() => pids().length, { timeout: 10_000 }).toBe(1);
  await page.locator('[data-action="rec-stop"]').first().click();
  await expect.poll(async () => (await noteOf(page, id)).tsource, { timeout: 30_000 }).toBe('whisper-local');
  // Spec không cài model tóm tắt: sau lời thoại app tự tóm tắt nhanh trên máy (#66), không mở hộp nào
  await expect.poll(async () => (await noteOf(page, id)).enhanced?.by?.provider, { timeout: 15_000 }).toBe('local');
  await expect(page.locator('#modal-root .modal')).toHaveCount(0);
  return id;
}

test('mở app, chưa tạo lời thoại: không có tiến trình whisper-server', async () => {
  await page.waitForTimeout(1500);
  expect(pids()).toEqual([]);
});

test('lần ghi đầu: bắt đầu ghi thì chạy whisper-server để chép trực tiếp, dừng thì chỉ chép đoạn cuối', async () => {
  test.setTimeout(60_000);
  const id = await transcribeOnce(true);
  expect(pids()).toHaveLength(1);
  const sub: string[] = await page.evaluate(() => (window as any).__sub);
  expect(sub).toContain('Transcribing the last part…');
  expect(sub).not.toContain('Transcribing…');
  const n = await noteOf(page, id);
  expect(n.whisper.live).toBe(true);
  expect(n.transcript[0][1]).toMatch(/^Xin chào mọi người, mình bắt đầu nhé\./);
});

test('rảnh quá giờ: tiến trình thoát; Tạo lại lời thoại từ file chạy lại server (Getting ready…) và vẫn ra lời thoại', async () => {
  test.setTimeout(60_000);
  const [first] = pids();
  // Không còn request nào: server còn chạy và đang đếm giờ rảnh. Hết giờ thì tiến trình thoát
  await expect.poll(() => waitingTimers(app)).toBe(1); expect(alive(first)).toBe(true);
  await fireTimers(app);
  await expect.poll(() => alive(first)).toBe(false);
  // Tắt vì rảnh thì không tự chạy lại
  await page.waitForTimeout(1000);
  expect(pids()).toHaveLength(1);
  // Tạo lại lời thoại mở hộp các bước: ghi lại mọi chữ của bước 2 (#w-s2)
  await page.evaluate(() => {
    const w = window as any; w.__steps = [];
    new MutationObserver(() => { const v = document.querySelector('#w-s2')?.textContent || ''; if (v && w.__steps[w.__steps.length - 1] !== v) w.__steps.push(v); })
      .observe(document.getElementById('modal-root') as HTMLElement, { childList: true, subtree: true, characterData: true });
  });
  await page.evaluate(id => { location.hash = '#/note/' + id; }, lastId);
  await page.locator('.toolbar [data-action="open-note-menu"]').click(); await page.locator('.menu [data-action="whisper-run"]:not([data-lang])').click();
  await page.locator('#modal-root [data-action="confirm-ok"]').click();
  await expect.poll(async () => (await noteOf(page, lastId)).whisper?.live, { timeout: 30_000 }).toBeUndefined();
  await expect.poll(async () => (await noteOf(page, lastId)).transcript.length, { timeout: 30_000 }).toBe(2);
  expect(pids()).toHaveLength(2);
  expect(alive(pids()[1])).toBe(true);
  const steps: string[] = await page.evaluate(() => (window as any).__steps);
  // Bước 2 đổi thành Getting ready… trong lúc server nạp model, rồi về lại chữ Transcribe (thời lượng)
  expect(steps).toContain('Getting ready…');
  expect(steps.indexOf('Getting ready…')).toBeLessThan(steps.map(x => x.startsWith('Transcribe (')).lastIndexOf(true));
});

test('thoát app khi server đang chạy: không còn tiến trình whisper-server', async () => {
  const all = pids();
  await run.close();
  await expect.poll(() => all.filter(alive), { timeout: 10_000 }).toEqual([]);
});
