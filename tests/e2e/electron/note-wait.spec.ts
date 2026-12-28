import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { finishWelcome } from '../onboard-steps';
import { FAKE_MEDIA_ARGS, noteOf, recordFor, recordFromHome } from '../recording/helpers';
import { closeApp, compileElectron, editStore, relaunchApp, removeTempDir } from './launch';

/* #321 người mới, thư mục dữ liệu rỗng, chưa có model: màn chào tự tải model, ghi xong thì ghi chú báo tiến độ tải, mạng bị chặn 15 giây
   thì ghi chú báo bị dừng, có mạng lại thì tự tải tiếp, tắt mở app giữa chừng vẫn đúng, tải xong thì lời thoại và tóm tắt nhanh tự hiện.
   Không bấm gì từ lúc dừng ghi. Máy chủ file giả gửi `rate` byte mỗi 50 ms: 0 là giữ kết nối mà không gửi gì. */
const tmp = mkdtempSync(path.join(tmpdir(), 'tawny-wait-'));
const userData = path.join(tmp, 'user'); const PIDS = path.join(tmp, 'pids');
const MODEL = Buffer.from(Array.from({ length: 3_000_000 }, (_, i) => (i * 17) % 251));
const SLOW = 2_000;
const net = { rate: SLOW, ranges: [] as number[] };
let server: Server; let app: ElectronApplication | null = null; let page: Page;

async function open() {
  ({ app, page } = await relaunchApp(userData, {
    TAWNY_WHISPER_BIN: path.join(tmp, 'whisper-server'), TAWNY_WHISPER_CATALOG: path.join(tmp, 'catalog.json'), FAKE_WHISPER_PIDS: PIDS,
  }, 'en-US', FAKE_MEDIA_ARGS));
  await app.evaluate(({ session }) => {
    session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === 'media'));
    session.defaultSession.setPermissionCheckHandler((_wc, permission) => permission === 'media');
  });
}

test.beforeAll(async () => {
  compileElectron();
  server = createServer((req, res) => {
    let i = Number((/bytes=(\d+)-/.exec(String(req.headers.range || '')) || [])[1] || 0);
    net.ranges.push(i);
    // Mạng bị chặn: không trả cả header
    const send = () => {
      if (res.destroyed) return;
      if (net.rate) {
        if (!res.headersSent) res.writeHead(i ? 206 : 200, { 'Content-Length': MODEL.length - i, ...(i ? { 'Content-Range': `bytes ${i}-${MODEL.length - 1}/${MODEL.length}` } : {}) });
        res.write(MODEL.subarray(i, i + net.rate)); i += net.rate;
        if (i >= MODEL.length) { res.end(); return; }
      }
      setTimeout(send, 50);
    };
    send();
  });
  await new Promise<void>(r => server.listen(0, '127.0.0.1', () => r()));
  writeFileSync(path.join(tmp, 'catalog.json'), JSON.stringify([{ id: 'test', file: 'ggml-test.bin', sizeMB: 3, quality: 3, speed: 4, recommended: true,
    sha256: createHash('sha256').update(MODEL).digest('hex'), url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/model.bin` }]));
  writeFileSync(path.join(tmp, 'whisper-server'), `#!/bin/sh\nexec "${process.execPath}" "${path.join(import.meta.dirname, 'fake-whisper-server.mjs')}" "$@"\n`, { mode: 0o755 });
});
test.afterAll(async () => {
  if (app) await closeApp(app).catch(() => {});
  server?.closeAllConnections(); server?.close();
  try { for (const pid of readFileSync(PIDS, 'utf8').split('\n').filter(Boolean)) try { process.kill(Number(pid), 'SIGKILL'); } catch { /* đã thoát */ } } catch { /* chưa chạy server */ }
  removeTempDir(tmp);
});

test('người mới ghi bản đầu tiên khi model chưa tải xong: ghi chú báo tiến độ, báo bị dừng, tự tải tiếp, rồi tự có lời thoại và tóm tắt', async () => {
  test.setTimeout(150_000);
  await open();
  // Màn chào: tự tải, không bấm gì; đổi ngôn ngữ cuộc họp thì tên phần nghe đổi theo
  await expect(page.locator('#ob-stt')).toContainText(/Downloading the English speech model… \d+%/);
  await page.locator('.ob-langs label', { hasText: 'Vietnamese' }).click();
  await expect(page.locator('#ob-stt')).toContainText(/Downloading the Vietnamese speech model… \d+%/);
  await finishWelcome(page, 'Lan');
  // Chỉ micro giả, không chạm nguồn âm thanh của máy (#284)
  await editStore(page, s => { s.settings.recording = { ...(s.settings.recording || {}), source: 'mic' }; });
  await page.reload();
  expect((await editStore(page, () => {})).settings.language).toBe('vi');

  const id = await recordFromHome(page);
  await recordFor(page, 3);
  await page.locator('[data-action="rec-stop"]').first().click();
  // Hàm, không phải hằng: mở lại app thì `page` là cửa sổ mới
  const wait = () => page.locator('[data-wait]'); const part = (k: string) => wait().locator(`[data-w="${k}"]`);
  await expect(part('title')).toHaveText('Downloading the Vietnamese speech model');
  await expect(part('count')).toHaveText(/^\d+% of 3 MB$/);
  await expect(page.locator('.modal')).toHaveCount(0);
  await expect(page.locator('.editor-head .badge')).toHaveText('Waiting for transcript');
  await expect(page.locator('#side-pane [data-action="rec-start"], [data-action="whisper-run"]')).toHaveCount(0);

  // Gõ ghi chú trong lúc tiến độ đổi: chữ, con trỏ và ⌘Z giữ nguyên
  const area = page.locator('#notes-area'); const before = await part('count').textContent();
  await area.click(); await area.pressSequentially('Chốt giá', { delay: 60 });
  await expect(part('count')).not.toHaveText(before!);
  await area.pressSequentially(' với Minh.', { delay: 60 });
  await expect(area).toBeFocused(); await expect(area).toHaveValue('Chốt giá với Minh.');

  // Chặn mạng: sau 15 giây không có byte mới thì báo; vẫn báo như vậy khi app tự thử lại mà chưa có dữ liệu
  net.rate = 0; const t0 = Date.now();
  await expect(part('hint')).toContainText('No data for 15 seconds.', { timeout: 20_000 });
  expect(Date.now() - t0).toBeGreaterThan(13_000);
  await expect(part('btn')).toHaveText('Try again'); await expect(wait()).not.toContainText('Downloading');
  const tries = net.ranges.length;
  await expect.poll(() => net.ranges.length, { timeout: 8000 }).toBeGreaterThan(tries);
  await expect(part('btn')).toBeVisible();

  // Có mạng lại: tự tải tiếp từ chỗ dừng, không bấm
  net.rate = SLOW;
  await expect(part('title')).toHaveText('Downloading the Vietnamese speech model', { timeout: 20_000 });
  await expect(part('btn')).toBeHidden();
  expect(net.ranges.at(-1)).toBeGreaterThan(0);

  // Tắt app giữa chừng rồi mở lại: ghi chú vẫn báo đang tải
  await page.waitForTimeout(600);
  await closeApp(app!); app = null;
  await open();
  await page.evaluate(x => { location.hash = '#/note/' + x; }, id);
  await expect(part('title')).toHaveText('Downloading the Vietnamese speech model');
  await expect(page.locator('.editor-head .badge')).toHaveText('Waiting for transcript');

  // Tải xong: lời thoại và tóm tắt nhanh tự hiện
  net.rate = 400_000;
  await expect(page.locator('#transcript-list')).toContainText('Xin chào mọi người, mình bắt đầu nhé.', { timeout: 30_000 });
  await expect(wait()).toHaveCount(0);
  await expect.poll(async () => !!(await noteOf(page, id)).enhanced, { timeout: 10_000 }).toBe(true);
  await expect(page.locator('.editor-head .badge')).toHaveCount(0); await expect(page.locator('.toolbar [data-action="open-share"]')).toHaveText('Send minutes');
  expect((await noteOf(page, id)).raw).toBe('Chốt giá với Minh.');
});
