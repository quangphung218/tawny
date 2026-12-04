import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { FAKE_MEDIA_ARGS, noteOf, recordFor, recordFromHome } from '../recording/helpers';
import { launchApp, type Launched } from './launch';

/* #88: whisper-server đóng gói không chạy lúc mở app; lần tạo lời thoại đầu chạy nó (thanh dưới báo "Loading model…"),
   rảnh quá giờ thì tiến trình thoát, lần sau chạy lại. Giờ rảnh rút còn 3 giây (TAWNY_WHISPER_IDLE_MS), server giả nạp "model" 800 ms. */

test.describe.configure({ mode: 'serial' });

const IDLE_MS = 3000;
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
  run = await launchApp({ args: FAKE_MEDIA_ARGS, env: { TAWNY_WHISPER_BIN: bin, TAWNY_WHISPER_MODEL: model, FAKE_WHISPER_PIDS: PIDS, FAKE_WHISPER_LOAD_MS: '800', TAWNY_WHISPER_IDLE_MS: String(IDLE_MS) } });
  ({ app, page } = run);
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
  rmSync(tmp, { recursive: true, force: true });
});

/** Ghi 2 giây rồi dừng, chờ lời thoại từ whisper-server */
async function transcribeOnce(first: boolean) {
  await page.evaluate(() => { location.hash = '#/home'; });
  // Hộp Kiểm tra trước khi ghi chỉ hiện lần đầu
  const id = await recordFromHome(page, { precheck: first });
  await recordFor(page, 2);
  await page.locator('[data-action="rec-stop"]').first().click();
  await expect.poll(async () => (await noteOf(page, id)).tsource, { timeout: 30_000 }).toBe('whisper-local');
  // Spec không cài model tóm tắt: đóng hộp "No summary model selected" hiện sau lời thoại
  const dialog = page.locator('#modal-root [role="dialog"], #modal-root .modal');
  await expect(dialog.first()).toBeVisible();
  await page.locator('#modal-root [data-action="close-modal"]').first().click();
  await expect(dialog).toHaveCount(0);
  return id;
}

test('mở app, chưa tạo lời thoại: không có tiến trình whisper-server', async () => {
  await page.waitForTimeout(1500);
  expect(pids()).toEqual([]);
});

test('lần tạo lời thoại đầu: chạy whisper-server, thanh dưới báo Loading model… rồi whisper nghe file', async () => {
  test.setTimeout(60_000);
  const id = await transcribeOnce(true);
  expect(pids()).toHaveLength(1);
  const sub: string[] = await page.evaluate(() => (window as any).__sub);
  expect(sub).toContain('Loading model…');
  expect(sub.indexOf('Loading model…')).toBeLessThan(sub.indexOf('whisper.cpp is listening to the file…'));
  expect((await noteOf(page, id)).transcript[0][1]).toBe('Xin chào mọi người, mình bắt đầu nhé.');
});

test('rảnh quá giờ: tiến trình thoát; lần tạo lời thoại sau chạy lại và vẫn ra lời thoại', async () => {
  test.setTimeout(60_000);
  const [first] = pids();
  await expect.poll(() => alive(first), { timeout: IDLE_MS + 5000 }).toBe(false);
  // Tắt vì rảnh thì không tự chạy lại
  await page.waitForTimeout(1000);
  expect(pids()).toHaveLength(1);
  const id = await transcribeOnce(false);
  expect(pids()).toHaveLength(2);
  expect(alive(pids()[1])).toBe(true);
  expect((await noteOf(page, id)).transcript).toHaveLength(2);
});

test('thoát app khi server đang chạy: không còn tiến trình whisper-server', async () => {
  const all = pids();
  await run.close();
  await expect.poll(() => all.filter(alive), { timeout: 10_000 }).toEqual([]);
});
