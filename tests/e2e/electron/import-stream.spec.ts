import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { launchApp, STORE_KEY, type Launched, removeTempDir } from './launch';

/* Nhập file dài (#224, #223) trên bản desktop, với tawny-helper giả (fake-helper.mjs decode) và whisper-server giả xử lý lần lượt:
   giải mã ở tiến trình con qua IPC tawny:decode-*, tiến độ "Part i of N", Esc ẩn hộp và chạy nền (thanh xử lý, panel lời thoại),
   Huỷ dừng helper, thoát app giữa chừng không để lại file tạm. CI chạy spec này (không cần helper thật). */

test.describe.configure({ mode: 'serial' });

let run: Launched;
let app: ElectronApplication;
let page: Page;
const tmp = mkdtempSync(path.join(tmpdir(), 'tawny-import-stream-'));
const PIDS = path.join(tmp, 'helper-pids');
const MODE = path.join(tmp, 'decode-mode');
const lines = (f: string) => { try { return readFileSync(f, 'utf8').split('\n').filter(Boolean); } catch { return []; } };
const pids = () => lines(PIDS).map(Number);
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const tempFiles = () => { try { return readdirSync(path.join(run.userData, 'tmp')).filter(f => f.startsWith('tawny-decode-')); } catch { return []; } };
const notes = () => page.evaluate(() => (window as any).tawny.notes.load().notes as any[]);
const mode = (m: string) => writeFileSync(MODE, m);

/** m4a mà Chromium mở được (#403 kiểm file trước khi tạo ghi chú), thêm hộp free cho đủ cỡ. Helper giả không đọc nội dung */
function m4a(mb: number) { const free = Buffer.alloc(mb * 1024 * 1024); free.writeUInt32BE(free.length); free.write('free', 4, 'latin1'); return Buffer.concat([readFileSync(path.join(import.meta.dirname, 'fixtures', 'tone-2s.mp4')), free]); }

test.beforeAll(async () => {
  test.setTimeout(180_000);
  const bin = path.join(tmp, 'whisper-server');
  writeFileSync(bin, `#!/bin/sh\nexec "${process.execPath}" "${path.join(import.meta.dirname, 'fake-whisper-server.mjs')}" "$@"\n`, { mode: 0o755 });
  const model = path.join(tmp, 'ggml-test.bin'); writeFileSync(model, 'fake model');
  mode('');
  run = await launchApp({ env: {
    TAWNY_HELPER: path.join(import.meta.dirname, 'fake-helper.mjs'), FAKE_HELPER_PIDS: PIDS, FAKE_DECODE_MODE_FILE: MODE, FAKE_DECODE_SECONDS: '95',
    TAWNY_WHISPER_BIN: bin, TAWNY_WHISPER_MODEL: model, FAKE_WHISPER_SERIAL: '1', FAKE_WHISPER_MS_PER_S: '50',
  } });
  ({ app, page } = run);
  await page.evaluate(k => { const s = JSON.parse(localStorage.getItem(k) as string); s.settings.autoEnhance = false; localStorage.setItem(k, JSON.stringify(s)); }, STORE_KEY);
  await page.reload();
  await page.locator('#view h1, #view .title-input').first().waitFor();
});
test.afterAll(async () => {
  await run?.close().catch(() => {});
  for (const pid of pids()) if (alive(pid)) process.kill(pid, 'SIGKILL');
  removeTempDir(tmp);
});

async function pick(name: string, mimeType: string, buffer: Buffer) {
  await page.goto(page.url().replace(/#.*$/, '#/home'));
  await page.evaluate(() => {
    document.getElementById('audio-import')?.remove();
    const i = Object.assign(document.createElement('input'), { type: 'file', id: 'audio-import', hidden: true }); i.dataset.action = 'audio-import'; document.body.appendChild(i);
  });
  await page.locator('#audio-import').setInputFiles({ name, mimeType, buffer });
}

test('nhập m4a dài: giải mã ở helper, hộp hiện Part i of N; Esc ẩn hộp, job chạy nền tới xong; không còn file tạm', async () => {
  test.setTimeout(60_000);
  expect(await page.evaluate(() => (window as any).tawny.decode.available)).toBe(true);
  await pick('hop-dai.m4a', 'audio/mp4', m4a(3));
  await expect(page.locator('#w-progress-text')).toHaveText(/^Part [12] of 4/, { timeout: 20_000 });
  expect(pids().length).toBe(1);
  // Esc: ẩn hộp, không huỷ (#223)
  await page.keyboard.press('Escape');
  await expect(page.locator('#modal-root .modal')).toHaveCount(0);
  const bar = page.locator('#recbar-root .recbar.is-proc');
  await expect(bar).toContainText(/Part \d of 4/);
  // Panel lời thoại phía sau: đang tạo, không "Chưa có lời thoại"
  await expect(page.locator('[data-wprogress]')).toHaveText(/^Creating transcript… \d\/4$/);
  await expect(page.locator('#view')).not.toContainText('No transcript yet');
  await expect.poll(async () => (await notes()).find(n => n.title === 'hop-dai')?.tsource, { timeout: 30_000 }).toBe('whisper-local');
  await expect(bar).toHaveCount(0);
  expect(tempFiles()).toEqual([]);
});

test('hai job nền (review #223): job thứ hai báo đang chờ, nút Huỷ ở panel huỷ đúng job đó, job giữ thanh chạy tiếp tới xong', async () => {
  test.setTimeout(90_000);
  await pick('hop-a.m4a', 'audio/mp4', m4a(3));
  await expect(page.locator('#w-progress-text')).toHaveText(/^Part [12] of 4/, { timeout: 20_000 });
  await page.keyboard.press('Escape');
  const bar = page.locator('#recbar-root .recbar.is-proc');
  await expect(bar).toContainText('hop-a');
  await pick('hop-b.m4a', 'audio/mp4', m4a(3));
  await expect(page.locator('#w-progress-text')).toHaveText(/^Part [12] of 4/, { timeout: 20_000 });
  await page.keyboard.press('Escape');
  await expect(page.locator('#toast-root')).toContainText('The transcript of "hop-b" is being created in the background.');
  // Thanh vẫn của hop-a; panel của hop-b (ghi chú đang mở) có nút Huỷ riêng
  await expect(bar).toContainText('hop-a');
  const cancel = page.locator('#view [data-action="whisper-cancel"]');
  await expect(cancel).toBeVisible();
  await cancel.click();
  await expect(page.locator('#toast-root')).toContainText('Transcript creation cancelled.');
  await expect(page.locator('[data-wprogress]')).toHaveCount(0);
  // hop-a không bị huỷ theo: chạy tiếp tới xong (có thể đã xong trước bước này, whisper giả nhanh)
  await expect.poll(async () => (await notes()).find(n => n.title === 'hop-a')?.tsource, { timeout: 40_000 }).toBe('whisper-local');
  expect((await notes()).find(n => n.title === 'hop-b')?.tsource).toBe('whisper-pending');
  await expect(bar).toHaveCount(0);
  await expect.poll(() => tempFiles(), { timeout: 5_000 }).toEqual([]);
});

test('video: tách tiếng ở helper một lần, lượt chép đọc thẳng WAV 16 kHz (không gọi helper lần hai)', async () => {
  test.setTimeout(60_000);
  const before = pids().length;
  await pick('hop.mp4', 'video/mp4', Buffer.alloc(2 * 1024 * 1024, 3));
  await expect.poll(async () => (await notes()).find(n => n.title === 'hop')?.tsource, { timeout: 30_000 }).toBe('whisper-local');
  const n = (await notes()).find(x => x.title === 'hop');
  expect(n.audio.mime).toBe('audio/wav');
  expect(n.audio.duration).toBe(95);
  expect(pids().length - before).toBe(1);
  if (await page.locator('#modal-root .modal').count()) await page.keyboard.press('Escape');
  expect(tempFiles()).toEqual([]);
});

// #403: Chromium không mở được các byte này, chỉ helper trả lời được
test('m4a Lossless (chỉ helper đọc được): nhập, đúng độ dài, có lời thoại', async () => {
  test.setTimeout(60_000);
  await pick('lossless.m4a', 'audio/mp4', Buffer.alloc(1024 * 1024, 7));
  await expect.poll(async () => (await notes()).find(n => n.title === 'lossless')?.tsource, { timeout: 30_000 }).toBe('whisper-local');
  expect((await notes()).find(n => n.title === 'lossless').audio).toMatchObject({ mime: 'audio/mp4', duration: 95 });
  if (await page.locator('#modal-root .modal').count()) await page.keyboard.press('Escape');
  await expect.poll(() => tempFiles(), { timeout: 5_000 }).toEqual([]);
});
// Vòng sửa 1 của #409: helper đọc xong lúc người dùng đang gõ ở ghi chú khác. Trước đây app sang ghi chú mới, chữ gõ tiếp mất hay rơi vào đó
for (const [name, mime] of [['cham.m4a', 'audio/mp4'], ['cham-video.mp4', 'video/mp4']] as const) test(`${name}: đang gõ ở ghi chú khác thì không đổi màn, đủ chữ, chép lời chạy nền`, async () => {
  test.setTimeout(60_000);
  mode('slow'); const title = name.replace(/\..*/, ''); const first = (await notes())[0]; const at = (id: string) => notes().then(l => l.find(n => n.id === id));
  try {
    await pick(name, mime, Buffer.alloc(300_000, 7)); await page.evaluate(id => { location.hash = '#/note/' + id; }, first.id);
    const mine = page.locator('#view [data-action="note-tab"][data-value="mine"]'); if (await mine.count()) await mine.first().click();
    const box = page.locator('.pane-notes textarea, .pane-notes [contenteditable="true"]').first(); await box.click(); await page.keyboard.press('Meta+ArrowDown');
    const url = page.url(); let typed = '';
    // Gõ đều tay tới khi ghi chú mới đã có lời thoại, rồi thêm vài chữ
    for (let i = 0, after = 0; i < 400 && after < 10; i++) { const c = String.fromCharCode(97 + i % 26); typed += c; await page.keyboard.type(c); await page.waitForTimeout(60); if (i % 5 === 0 && (after || (await notes()).find(n => n.title === title)?.tsource === 'whisper-local')) after += 5; }
    const made = (await notes()).find(n => n.title === title); expect(made?.tsource).toBe('whisper-local');
    expect(page.url()).toBe(url); await expect(page.locator('#modal-root .modal')).toHaveCount(0);
    await expect.poll(async () => String((await at(first.id)).raw).includes(typed), { timeout: 5000 }).toBe(true); expect(made.raw || '').toBe('');
  } finally { mode(''); }
});
for (const [how, text] of [['unsupported', 'Tawny can’t read this file.'], ['crash', 'Could not read the sound from la.m4a.']] as const) {
  test(`helper ${how}: không tạo ghi chú, "${text}"`, async () => {
    const before = (await notes()).length; mode(how); await page.evaluate(() => { document.querySelector('#toast-root')!.innerHTML = ''; });
    await pick('la.m4a', 'audio/mp4', Buffer.alloc(1024 * 1024, 7));
    await expect(page.locator('#toast-root .toast-error')).toContainText(text, { timeout: 15_000 });
    expect((await notes()).length).toBe(before); expect(tempFiles()).toEqual([]); mode('');
  });
}

test('nút Huỷ lúc đang giải mã: helper dừng, báo đã huỷ, không còn file tạm', async () => {
  mode('slow');
  const before = pids().length;
  await pick('huy.m4a', 'audio/mp4', m4a(1));
  await expect.poll(() => pids().length, { timeout: 15_000 }).toBe(before + 1);
  const pid = pids()[before];
  await expect.poll(() => tempFiles().some(f => f.endsWith('.wav'))).toBe(true);
  await page.locator('#w-cancel').click();
  await expect(page.locator('#toast-root')).toContainText('Transcript creation cancelled.');
  await expect.poll(() => alive(pid)).toBe(false);
  await expect.poll(() => tempFiles()).toEqual([]);
  expect((await notes()).find(n => n.title === 'huy')?.tsource).toBe('whisper-pending');
});

test('thoát app giữa lúc giải mã: helper dừng, không còn file tạm (#216 cùng lớp)', async () => {
  mode('slow');
  const before = pids().length;
  await pick('thoat.m4a', 'audio/mp4', m4a(1));
  await expect.poll(() => pids().length, { timeout: 15_000 }).toBe(before + 1);
  const pid = pids()[before];
  await expect.poll(() => tempFiles().some(f => f.endsWith('.wav'))).toBe(true);
  await app.close();
  await expect.poll(() => alive(pid), { timeout: 10_000 }).toBe(false);
  expect(tempFiles()).toEqual([]);
});
