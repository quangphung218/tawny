import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { closeApp, launchApp, type Launched } from './launch';

/* #129 Máy không có mạng: nhập file model từ đĩa. Hộp chọn file của hệ điều hành được thay bằng hàm trả đường dẫn sẵn.
   - AI models › Speech to text: file mang tên model trong danh mục mà bytes sai thì báo, không chép; file đúng (tên tuỳ ý) được
     chép theo tên trong danh mục và dùng luôn vì app chưa có model nào.
   - Cài đặt › Tách người nói: tải lỗi (máy chủ không tới được), nhập hai file .onnx thì sẵn sàng. */

test.describe.configure({ mode: 'serial' });

const tmp = mkdtempSync(path.join(tmpdir(), 'tawny-import-'));
const userData = path.join(tmp, 'user');
const src = path.join(tmp, 'usb');
const MODELS = path.join(tmp, 'models.log');
const PIDS = path.join(tmp, 'pids');
const lines = (f: string) => { try { return readFileSync(f, 'utf8').split('\n').filter(Boolean); } catch { return []; } };
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const MODEL = Buffer.from(Array.from({ length: 300_000 }, (_, i) => (i * 7) % 251));
const SEG = Buffer.alloc(50_000, 5); const EMB = Buffer.alloc(70_000, 6);
// Không máy chủ nào nghe ở cổng 1: mọi lượt tải lỗi ngay như khi không có mạng
const NOWHERE = 'http://127.0.0.1:1';
let run: Launched | null = null;
let page: Page;

const put = (name: string, b: Buffer) => { const p = path.join(src, name); writeFileSync(p, b); return p; };
async function pickReturns(paths: string[]) {
  await run!.app.evaluate(({ dialog }, ps) => { (dialog as any).showOpenDialog = async () => ({ canceled: false, filePaths: ps }); }, paths);
}
const whisperDir = () => path.join(userData, 'models', 'whisper');

test.beforeAll(async () => {
  mkdirSync(src, { recursive: true });
  writeFileSync(path.join(tmp, 'catalog.json'), JSON.stringify([
    { id: 'test', file: 'ggml-test.bin', sizeMB: 1, quality: 3, speed: 4, sha256: sha(MODEL), url: NOWHERE + '/model.bin', recommended: true },
  ]));
  writeFileSync(path.join(tmp, 'dcatalog.json'), JSON.stringify({
    'pyannote-segmentation-3-0.onnx': { url: NOWHERE + '/seg.onnx', sha256: sha(SEG) },
    '3dspeaker_speech_campplus_sv_en_voxceleb_16k.onnx': { url: NOWHERE + '/emb.onnx', sha256: sha(EMB) },
  }));
  const bin = path.join(tmp, 'whisper-server');
  writeFileSync(bin, `#!/bin/sh\nexec "${process.execPath}" "${path.join(import.meta.dirname, 'fake-whisper-server.mjs')}" "$@"\n`, { mode: 0o755 });
  // Không đặt TAWNY_WHISPER_MODEL: app chưa có model nào
  run = await launchApp({ env: {
    TAWNY_USER_DATA: userData, TAWNY_WHISPER_BIN: bin, TAWNY_WHISPER_CATALOG: path.join(tmp, 'catalog.json'),
    TAWNY_DIARIZE_CATALOG: path.join(tmp, 'dcatalog.json'), TAWNY_DIARIZE_DIR: path.join(tmp, 'no-diarize'),
    FAKE_WHISPER_MODELS: MODELS, FAKE_WHISPER_PIDS: PIDS,
  } });
  page = run.page;
});
test.afterAll(async () => {
  if (run) await closeApp(run.app).catch(() => {});
  for (const pid of lines(PIDS).map(Number)) try { process.kill(pid, 'SIGKILL'); } catch { /* đã thoát */ }
  rmSync(tmp, { recursive: true, force: true });
});

test('Speech to text: file sai bị từ chối, không chép; file đúng tên tuỳ ý được chép theo tên danh mục và dùng luôn', async () => {
  await page.evaluate(() => { location.hash = '#/ai'; });
  const table = page.locator('#wm-table');
  await expect(table).toContainText('No speech model yet.');
  const btn = table.getByRole('button', { name: 'Import model file…' });
  await expect(btn).toBeVisible();

  // Tên đúng, bytes sai (bản hỏng hay khác phiên bản)
  await pickReturns([put('ggml-test.bin', Buffer.from('damaged'))]);
  await btn.click();
  await expect(page.locator('#toast-root')).toContainText('ggml-test.bin does not match the expected file');
  expect(readdirSync(whisperDir())).toEqual([]);
  await expect(table.locator('[data-wm="test"]')).toContainText('Not downloaded');

  // File đúng, người dùng đã đổi tên khi chép sang USB
  await pickReturns([put('whisper model.bin', MODEL)]);
  await table.getByRole('button', { name: 'Import model file…' }).click();
  await expect(page.locator('#toast-root')).toContainText('ggml-test.bin imported. Transcripts now use it.');
  await expect(table.locator('[data-wm="test"]')).toContainText('In use');
  await expect(table).not.toContainText('No speech model yet.');
  expect(readdirSync(whisperDir())).toEqual(['ggml-test.bin']);
  expect(readFileSync(path.join(whisperDir(), 'ggml-test.bin')).equals(MODEL)).toBe(true);
  expect(JSON.parse(readFileSync(path.join(userData, 'whisper-model.json'), 'utf8'))).toEqual({ file: 'ggml-test.bin' });
  // whisper-server chạy theo nhu cầu với đúng file vừa nhập
  expect(await page.evaluate(() => (window as any).tawny.whisperStart())).toBe(true);
  await expect.poll(() => lines(MODELS).at(-1)).toBe(path.join(whisperDir(), 'ggml-test.bin'));

  // Nhập lại cùng model: báo đã có, không ghi đè
  await pickReturns([put('again.bin', MODEL)]);
  await table.getByRole('button', { name: 'Import model file…' }).click();
  await expect(page.locator('#toast-root')).toContainText('ggml-test.bin is already on this computer.');
});

test('Tách người nói: tải không được thì nhập hai file .onnx, dòng trạng thái báo sẵn sàng', async () => {
  test.setTimeout(60_000);
  await page.evaluate(() => { location.hash = '#/settings'; });
  const sw = page.locator('input[data-key="recording.diarizeLocal"]');
  await sw.scrollIntoViewIfNeeded();
  await page.locator('label.switch', { has: sw }).click();
  const status = page.locator('#dm-status');
  await expect(status).toContainText('The download stopped.', { timeout: 30_000 });

  // Một file lạ: không chép gì
  await pickReturns([put('notes.onnx', Buffer.from('not a model'))]);
  await status.getByRole('button', { name: 'Import files…' }).click();
  await expect(page.locator('#toast-root')).toContainText('These files are not the speaker separation model.');

  await pickReturns([put('model.onnx', SEG), put('campplus.onnx', EMB)]);
  await status.getByRole('button', { name: 'Import files…' }).click();
  await expect(status).toContainText('Speaker separation model ready.');
  await expect(page.locator('#toast-root')).toContainText('Speaker separation model imported.');
  const dir = path.join(userData, 'models', 'diarize');
  expect(readdirSync(dir).filter(f => !f.endsWith('.part')).sort()).toEqual(['3dspeaker_speech_campplus_sv_en_voxceleb_16k.onnx', 'pyannote-segmentation-3-0.onnx']);
  expect(readFileSync(path.join(dir, 'pyannote-segmentation-3-0.onnx')).equals(SEG)).toBe(true);
  expect(existsSync(path.join(dir, 'import.tmp'))).toBe(false);
});
