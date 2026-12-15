// @vitest-environment node
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/* Đọc chữ trong ảnh ở tiến trình chính (electron/ocr.ts, #265), chạy với helper giả tests/e2e/electron/fake-helper.mjs (lệnh ocr). */

const ROOT = path.resolve(import.meta.dirname, '../..');
const FAKE = path.join(ROOT, 'tests/e2e/electron/fake-helper.mjs');
const ipc = vi.hoisted(() => ({ handlers: new Map<string, (...a: any[]) => any>() }));
vi.mock('electron', () => ({ app: { getAppPath: () => '/khong-co' }, ipcMain: { handle: (ch: string, fn: (...a: any[]) => any) => ipc.handlers.set(ch, fn) } }));
const { killOcrNow, OCR_MAX_BYTES, readImageText, setupOcr } = await import('../../electron/ocr');

let dir = '';
const img = (n = 3) => new Uint8Array(n).fill(7);
const read = (f: string) => { try { return readFileSync(path.join(dir, f), 'utf8').trim().split('\n').filter(Boolean); } catch { return []; } };
const waitFor = async (fn: () => boolean) => { const t0 = Date.now(); while (!fn()) { if (Date.now() - t0 > 4000) throw new Error('timeout'); await new Promise(r => setTimeout(r, 20)); } };
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'tawny-ocr-test-')); chmodSync(FAKE, 0o755);
  process.env.FAKE_OCR_LOG = path.join(dir, 'log'); process.env.FAKE_HELPER_PIDS = path.join(dir, 'pids');
});
afterEach(() => { for (const k of ['FAKE_OCR_LOG', 'FAKE_HELPER_PIDS', 'FAKE_OCR_MODE', 'FAKE_OCR_TEXT']) delete process.env[k]; rmSync(dir, { recursive: true, force: true }); });

describe('electron/ocr.ts', () => {
  it('gửi đủ byte ảnh qua stdin, trả chữ có dấu và xuống dòng', async () => {
    expect(await readImageText(FAKE, img(300_000))).toEqual({ ok: true, text: 'ảnh 300000' });
    process.env.FAKE_OCR_TEXT = 'Doanh thu "Q3"\n128,4 tỷ';
    expect(await readImageText(FAKE, img())).toEqual({ ok: true, text: 'Doanh thu "Q3"\n128,4 tỷ' });
  });

  it('gọi chồng nhau: mỗi lúc chỉ một helper chạy', async () => {
    await Promise.all(Array.from({ length: 4 }, () => readImageText(FAKE, img())));
    expect(read('log')).toEqual(Array.from({ length: 4 }, () => ['start', 'end']).flat());
  });

  it('helper chạy quá giờ bị dừng, ảnh sau vẫn đọc được', async () => {
    process.env.FAKE_OCR_MODE = 'hang';
    expect(await readImageText(FAKE, img(), 1500)).toEqual({ ok: false, kind: 'error' });
    const [pid] = read('pids').map(Number);
    await waitFor(() => !alive(pid));
    delete process.env.FAKE_OCR_MODE;
    expect((await readImageText(FAKE, img())).ok).toBe(true);
  });

  it('ảnh lỗi, helper thoát giữa chừng là error; không có helper, helper cũ hay không chạy được là unsupported', async () => {
    for (const m of ['error', 'crash']) { process.env.FAKE_OCR_MODE = m; expect(await readImageText(FAKE, img())).toEqual({ ok: false, kind: 'error' }); }
    const old = path.join(dir, 'old'); writeFileSync(old, '#!/bin/sh\nexit 64\n'); chmodSync(old, 0o755);
    const noExec = path.join(dir, 'no-exec'); writeFileSync(noExec, 'x');
    // Ảnh lớn hơn bộ đệm của pipe: helper cũ thoát khi chưa đọc, lỗi EPIPE ở stdin không làm hỏng app
    for (const bin of [null, old, noExec, path.join(dir, 'khong-co')]) expect(await readImageText(bin, img(1_000_000)), String(bin)).toEqual({ ok: false, kind: 'unsupported' });
  });

  it('thoát app: helper đang đọc dừng', async () => {
    process.env.FAKE_OCR_MODE = 'hang';
    const p = readImageText(FAKE, img());
    await waitFor(() => read('pids').length > 0);
    killOcrNow();
    expect((await p).ok).toBe(false);
    const main = readFileSync(path.join(ROOT, 'electron/main.ts'), 'utf8');
    expect(main).toMatch(/app\.on\('will-quit', killOcrNow\)/); expect(main).toMatch(/process\.on\('exit', killOcrNow\)/);
  });

  it('IPC từ chối trang ngoài app và dữ liệu không phải ảnh', async () => {
    setupOcr(url => url.startsWith('app:'));
    const h = ipc.handlers.get('tawny:ocr')!; const ev = (url: string) => ({ senderFrame: { url } });
    expect(() => h(ev('https://example.com'), img())).toThrow('Not allowed');
    for (const bad of ['/etc/passwd', null, [1, 2], new Uint8Array(0), { byteLength: 5 }, new Uint8Array(OCR_MAX_BYTES + 1)]) expect(() => h(ev('app://x'), bad)).toThrow('bad image');
  });
});
