import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { currentNoteId, FAKE_MEDIA_ARGS, noteOf, settingsOf, waitRecording } from '../recording/helpers';
import { launchApp, removeTempDir, STORE_KEY, type Launched } from './launch';

/* #287, #328, #329: dịch trực tiếp trong app thật. whisper-server, llama-server, helper và máy chủ file model đều giả.
   Model tải thật qua trình tải của app; mỗi test kết thúc phải không còn tiến trình llama-server nào. */
test.describe.configure({ mode: 'serial' });
test.skip(process.platform !== 'darwin', 'ghi hai kênh cần tawny-helper, chỉ có trên macOS');

const tmp = mkdtempSync(path.join(tmpdir(), 'tawny-translate-')); const at = (f: string) => path.join(tmp, f); const here = (f: string) => path.join(import.meta.dirname, f);
const LOG = at('llama.log'); const HOLD = at('hold'); const DIE = at('die'); const BYTES = Buffer.alloc(200_000, 3);
const log = () => (existsSync(LOG) ? readFileSync(LOG, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)) : []) as any[];
const alive = () => [...new Set(log().map(x => x.pid as number))].filter(p => { try { process.kill(p, 0); return true; } catch { return false; } });
let run: Launched | null = null; let web: Server; let cut = false; let slow = 0;

test.beforeAll(async () => {
  web = createServer((req, res) => {
    if (cut) { res.destroy(); return; }
    const from = Number(/bytes=(\d+)/.exec(String(req.headers.range))?.[1] || 0); const body = BYTES.subarray(from);
    res.writeHead(from ? 206 : 200, { 'Content-Length': body.length, ...(from ? { 'Content-Range': `bytes ${from}-${BYTES.length - 1}/${BYTES.length}` } : {}) });
    let i = 0; const go = () => { if (res.destroyed) return; if (i >= body.length) { res.end(); return; } res.write(body.subarray(i, i += slow ? 10_000 : body.length)); setTimeout(go, slow); }; go();
  });
  await new Promise<void>(r => web.listen(0, '127.0.0.1', () => r()));
  for (const s of ['whisper', 'llama']) writeFileSync(at(`${s}-server`), `#!/bin/sh\nexec "${process.execPath}" "${here(`fake-${s}-server.mjs`)}" "$@"\n`, { mode: 0o755 });
  writeFileSync(at('ggml-test.bin'), 'fake model'); writeFileSync(at('sysaudio'), 'granted');
  writeFileSync(at('catalog.json'), JSON.stringify([{ id: 'tr', kind: 'translate', file: 'hy.gguf', sizeMB: 1, sha256: createHash('sha256').update(BYTES).digest('hex'), url: `http://127.0.0.1:${(web.address() as AddressInfo).port}/hy` }]));
});
test.afterEach(async () => { cut = false; slow = 0; rmSync(HOLD, { force: true }); rmSync(DIE, { force: true }); await run?.close().catch(() => {}); run = null; await expect.poll(alive, { timeout: 5000 }).toEqual([]); rmSync(LOG, { force: true }); });
test.afterAll(() => { web.close(); removeTempDir(tmp); });

/** App tiếng Anh, người khác nói tiếng Anh, đang ghi hai kênh */
async function record(env: Record<string, string> = {}) {
  run = await launchApp({ defaultSource: true, args: FAKE_MEDIA_ARGS, env: { TAWNY_HELPER: here('fake-helper.mjs'), FAKE_SYSAUDIO_FILE: at('sysaudio'), TAWNY_WHISPER_BIN: at('whisper-server'), TAWNY_WHISPER_MODEL: at('ggml-test.bin'), FAKE_WHISPER_TRACKS: '1', FAKE_WHISPER_VARY: '1', FAKE_WHISPER_MS_PER_S: '60', FAKE_WHISPER_HEARS: 'me=en,them=en', TAWNY_WHISPER_CATALOG: at('catalog.json'), TAWNY_LLAMA_BIN: at('llama-server'), FAKE_LLAMA_LOG: LOG, FAKE_LLAMA_HOLD: HOLD, FAKE_LLAMA_DIE: DIE, ...env } });
  const { app, page } = run;
  await app.evaluate(({ dialog, session }) => { session.defaultSession.setPermissionRequestHandler((_wc, p, cb) => cb(p === 'media')); session.defaultSession.setPermissionCheckHandler((_wc, p) => p === 'media'); dialog.showMessageBoxSync = () => 1; });
  await page.evaluate(k => { const s = JSON.parse(localStorage.getItem(k) as string); s.settings.autoEnhance = false; s.settings.recording = { ...(s.settings.recording || {}), countdown: false, precheck: false }; localStorage.setItem(k, JSON.stringify(s)); }, STORE_KEY);
  await page.reload(); await expect(page.locator('#view h1').first()).toBeVisible();
  await page.locator('[data-action="new-rec"]').first().click(); await waitRecording(page);
  return page;
}
const button = (page: Page) => page.locator('#rec-translate');
const agree = async (page: Page) => { await button(page).click(); await expect(page.locator('.modal #modal-title')).toHaveText('Download the translation model?'); await page.locator('[data-action="confirm-ok"]').click(); };
const orig = (page: Page) => page.locator('.rl-orig');
const translated = (page: Page) => page.locator('#transcript-list .t-tr:not(:empty)');
/** Nút dừng bấm được, dừng xong có file ghi và lời thoại gốc */
async function stop(page: Page) {
  const id = await currentNoteId(page); await page.locator('[data-action="rec-stop"]').first().click();
  await expect.poll(async () => (await noteOf(page, id)).audio?.size || 0, { timeout: 15_000 }).toBeGreaterThan(0); return noteOf(page, id);
}

test('bật lần đầu: hỏi, tải có phần trăm, rồi dịch; câu gốc hiện trước; có ở cửa sổ nổi; dừng ghi thì server dừng', async () => {
  test.setTimeout(120_000); slow = 150;
  const page = await record(); await expect(button(page)).toHaveAttribute('aria-pressed', 'false'); expect(log()).toEqual([]);
  await agree(page); await expect(button(page)).toHaveText(/[1-9]\d?%/); await expect(button(page)).toHaveText('Translate', { timeout: 15_000 }); expect((await settingsOf(page)).recording.translate).toBe(true);
  writeFileSync(HOLD, ''); await expect(orig(page)).toHaveText('Translating…', { timeout: 40_000 }); await expect(page.locator('.rl-say')).not.toContainText('VI:');
  rmSync(HOLD); await expect(page.locator('.rl-say')).toContainText('VI: ', { timeout: 30_000 }); await expect(orig(page)).not.toHaveText(/^$|Translating|VI:/);
  // Câu gốc và bản dịch không đè lên nhau, không che hàng nút; thanh có tối đa 7 nút
  const box = async (s: string) => (await page.locator(s).first().boundingBox())!; const [o, s, line] = [await box('.rl-orig'), await box('.rl-say'), await box('.rl-line')]; expect(o.y + o.height).toBeLessThanOrEqual(s.y + 1); expect(o.y).toBeLessThan(line.y + line.height);
  expect(await page.locator('.rl .rec-toolbar button:visible').count()).toBeLessThanOrEqual(7);
  await page.screenshot({ path: test.info().outputPath('stage.png') });
  await run!.app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows().find(x => x.webContents.getURL().includes('/index.html'))!.close(); });
  const popup = () => run!.app.windows().find(p => p.url().endsWith('popup.html')); await expect.poll(() => !!popup()).toBe(true); const pop = popup()!;
  await expect(pop.locator('[data-say]')).toContainText('VI: ', { timeout: 30_000 }); await expect(pop.locator('.is-card')).toHaveCSS('min-height', '154px'); await pop.screenshot({ path: test.info().outputPath('card.png') });
  await run!.app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows().find(x => x.webContents.getURL().includes('/index.html'))!; w.showInactive(); w.emit('focus'); });
  expect(alive()).toHaveLength(1); const n = await stop(page); await expect.poll(alive, { timeout: 5000 }).toEqual([]); expect(JSON.stringify(n.transcript)).not.toContain('VI: ');
});

test('không có mạng và huỷ tải: ghi và chép lời vẫn chạy, không có server dịch; có mạng lại bật thì dịch được', async () => {
  test.setTimeout(120_000); cut = true;
  const page = await record(); await agree(page); await expect(page.locator('#transcript-list .t-line, .rl.has-said').first()).toBeAttached({ timeout: 40_000 }); expect(log()).toEqual([]);
  // Cửa sổ vừa: đang tải hay mất mạng thì nút vẫn có chữ, để không giống lúc đang dịch
  const size = (w: number) => run!.app.evaluate(({ BrowserWindow }, width) => { BrowserWindow.getAllWindows().find(x => x.webContents.getURL().includes('/index.html'))!.setContentSize(width, 760); }, w);
  await expect(button(page)).toHaveText('Offline', { timeout: 60_000 }); await size(900); await expect.poll(() => page.evaluate(() => innerWidth)).toBe(900); await expect(button(page).locator('.rec-translate-text')).toBeVisible(); await page.screenshot({ path: test.info().outputPath('offline-900.png') }); await size(1280);
  await button(page).click(); await expect(button(page)).toHaveAttribute('aria-pressed', 'false'); cut = false; await button(page).click(); if (await page.locator('[data-action="confirm-ok"]').isVisible()) await page.locator('[data-action="confirm-ok"]').click();
  await expect(translated(page).first()).toBeAttached({ timeout: 40_000 }); await stop(page);
});

test('Model AI: thẻ Dịch trực tiếp thẳng lề với thẻ khác, không tràn ngang ở 360 px', async () => {
  test.setTimeout(90_000); const page = await record(); await stop(page); await page.keyboard.press('Escape'); await page.evaluate(() => { location.hash = '#/settings/ai'; }); const card = page.locator('section[aria-labelledby="ai-tr-title"]'); await expect(card).toBeVisible();
  for (const width of [1280, 360]) {
    await run!.app.evaluate(({ BrowserWindow }, w) => { BrowserWindow.getAllWindows().find(x => x.webContents.getURL().includes('/index.html'))!.setContentSize(w, 760); }, width); await expect.poll(() => page.evaluate(() => innerWidth)).toBe(width);
    const b = (await card.boundingBox())!; const h = (await page.locator('#ai-tr-title').boundingBox())!; const grid = (await page.locator('.ai-grid').boundingBox())!;
    expect(h.x - b.x).toBeLessThan(40); expect(b.y - (grid.y + grid.height)).toBeGreaterThanOrEqual(12); expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0); await page.screenshot({ path: test.info().outputPath(`ai-${width}.png`) });
  }
});

test('server dịch thoát giữa chừng: câu đó giữ câu gốc, câu sau dịch lại được, bản ghi không dừng', async () => {
  test.setTimeout(150_000);
  const page = await record(); await agree(page); await expect(translated(page).first()).toBeAttached({ timeout: 60_000 }); const count = await translated(page).count();
  writeFileSync(DIE, ''); await expect.poll(() => existsSync(DIE), { timeout: 40_000 }).toBe(false); await expect.poll(() => translated(page).count(), { timeout: 60_000 }).toBeGreaterThan(count);
  expect(new Set(log().filter(x => x.ev === 'start').map(x => x.pid)).size).toBe(2); await expect(page.locator('.toast.is-error')).toHaveCount(0); expect((await stop(page)).transcript.length).toBeGreaterThan(0);
});

test('tắt dịch và dừng ghi lúc đang dịch: câu gốc ở lại, tiến trình thoát', async () => {
  test.setTimeout(150_000); writeFileSync(HOLD, '');
  const page = await record(); await agree(page); await expect(orig(page)).toHaveText('Translating…', { timeout: 60_000 }); expect(alive()).toHaveLength(1);
  await button(page).click(); await expect(orig(page)).toHaveText(''); await expect.poll(alive, { timeout: 5000 }).toEqual([]);
  await button(page).click(); await expect(orig(page)).toHaveText('Translating…', { timeout: 60_000 }); expect(alive()).toHaveLength(1);
  const n = await stop(page); await expect.poll(alive, { timeout: 5000 }).toEqual([]); expect(n.transcript.length).toBeGreaterThan(0);
});
