// @vitest-environment node
import { EventEmitter } from 'node:events';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/* Đọc chữ trong ảnh ở tiến trình chính (electron/ocr.ts, #265), chạy với helper giả tests/e2e/electron/fake-helper.mjs (lệnh ocr). */

const ROOT = path.resolve(import.meta.dirname, '../..');
const FAKE = path.join(ROOT, 'tests/e2e/electron/fake-helper.mjs');
const ipc = vi.hoisted(() => ({ handlers: new Map<string, (...a: any[]) => any>() }));
vi.mock('electron', () => ({ app: { getAppPath: () => '/khong-co' }, ipcMain: { handle: (ch: string, fn: (...a: any[]) => any) => ipc.handlers.set(ch, fn) } }));
/** Thay spawn cho một ca; null: spawn thật */
const proc = vi.hoisted(() => ({ spawn: null as null | (() => unknown) }));
vi.mock('node:child_process', async importOriginal => {
  const real = await importOriginal<typeof import('node:child_process')>();
  const spawn = (...a: any[]) => (proc.spawn ? proc.spawn() : (real.spawn as any)(...a));
  return { ...real, default: { ...real, spawn }, spawn };
});
// Mỗi ca mở tiến trình Node thật: máy tải nặng thì lần mở đầu mất vài giây
vi.setConfig({ testTimeout: 20_000 });
type Ocr = typeof import('../../electron/ocr');

let dir = ''; let ocr: Ocr;
/** Ảnh n byte. Byte đầu chọn lỗi của helper giả: 1 error, 2 crash, 3 hang, 4 crash chỉ khi --serve; 7 đọc được. */
const img = (n = 3, first = 7) => { const b = new Uint8Array(n).fill(7); b[0] = first; return b; };
const ERROR = 1, CRASH = 2, HANG = 3, SERVE_CRASH = 4;
const read = (f: string) => { try { return readFileSync(path.join(dir, f), 'utf8').trim().split('\n').filter(Boolean); } catch { return []; } };
const pids = () => read('pids').map(Number);
const waitFor = async (fn: () => boolean) => { const t0 = Date.now(); while (!fn()) { if (Date.now() - t0 > 4000) throw new Error('timeout'); await new Promise(r => setTimeout(r, 20)); } };
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const script = (name: string, body: string) => { const f = path.join(dir, name); writeFileSync(f, '#!/bin/sh\n' + body); chmodSync(f, 0o755); return f; };

beforeEach(async () => {
  dir = mkdtempSync(path.join(tmpdir(), 'tawny-ocr-test-')); chmodSync(FAKE, 0o755);
  process.env.FAKE_OCR_LOG = path.join(dir, 'log'); process.env.FAKE_HELPER_PIDS = path.join(dir, 'pids'); process.env.FAKE_OCR_ARGS = path.join(dir, 'args');
  // Module mới cho mỗi ca: trạng thái helper (đang chạy, không có --serve) nhớ tới khi mở lại app
  vi.resetModules(); ocr = await import('../../electron/ocr');
});
afterEach(async () => {
  proc.spawn = null;
  ocr.killOcrNow(); await waitFor(() => !pids().some(alive));
  for (const k of ['FAKE_OCR_LOG', 'FAKE_HELPER_PIDS', 'FAKE_OCR_ARGS', 'FAKE_OCR_MODE', 'FAKE_OCR_TEXT']) delete process.env[k];
  rmSync(dir, { recursive: true, force: true });
});

describe('electron/ocr.ts', () => {
  it('gửi đủ byte ảnh, trả chữ có dấu và xuống dòng', async () => {
    process.env.FAKE_OCR_TEXT = 'Doanh thu "Q3"\n128,4 tỷ';
    expect(await ocr.readImageText(FAKE, img())).toEqual({ ok: true, text: 'Doanh thu "Q3"\n128,4 tỷ' });
  });

  it('#292: nhiều ảnh, kể cả gọi chồng nhau, dùng một tiến trình; mỗi lúc đọc một ảnh, đúng kết quả của từng ảnh', async () => {
    const sizes = [300_000, 1, 70_000, 5];
    expect(await Promise.all(sizes.map(n => ocr.readImageText(FAKE, img(n))))).toEqual(sizes.map(n => ({ ok: true, text: `ảnh ${n}` })));
    expect(await ocr.readImageText(FAKE, img(9))).toEqual({ ok: true, text: 'ảnh 9' });
    expect(read('args')).toEqual(['serve']);
    expect(read('log')).toEqual(Array.from({ length: 5 }, () => ['start', 'end']).flat());
  });

  it('ảnh lỗi: chỉ ảnh đó lỗi, tiến trình đọc tiếp ảnh sau', async () => {
    const r = await Promise.all([img(10), img(11, ERROR), img(12)].map(i => ocr.readImageText(FAKE, i)));
    expect(r).toEqual([{ ok: true, text: 'ảnh 10' }, { ok: false, kind: 'error' }, { ok: true, text: 'ảnh 12' }]);
    expect(read('args')).toEqual(['serve']);
  });

  it('tiến trình thoát giữa chừng: ảnh đó đọc lại bằng tiến trình riêng, ảnh sau mở --serve mới', async () => {
    const r = await Promise.all([img(10), img(11, SERVE_CRASH), img(12)].map(i => ocr.readImageText(FAKE, i)));
    expect(r).toEqual([10, 11, 12].map(n => ({ ok: true, text: `ảnh ${n}` })));
    expect(read('args')).toEqual(['serve', 'one', 'serve']);
  });

  it('ảnh làm cả hai cách đều thoát là error, ảnh sau vẫn đọc được', async () => {
    const r = await Promise.all([img(11, CRASH), img(12)].map(i => ocr.readImageText(FAKE, i)));
    expect(r).toEqual([{ ok: false, kind: 'error' }, { ok: true, text: 'ảnh 12' }]);
    expect(read('args')).toEqual(['serve', 'one', 'serve']);
  });

  it('--serve thoát hai lần liên tiếp: từ đó mỗi ảnh một tiến trình; một ảnh đọc được ở giữa thì đếm lại', async () => {
    const seq = [SERVE_CRASH, 7, SERVE_CRASH, SERVE_CRASH, 7, 7];
    for (const [i, f] of seq.entries()) expect(await ocr.readImageText(FAKE, img(i + 1, f))).toEqual({ ok: true, text: `ảnh ${i + 1}` });
    expect(read('args')).toEqual(['serve', 'one', 'serve', 'one', 'serve', 'one', 'one', 'one']);
  });

  it('tiến trình đang chờ ảnh bị dừng từ ngoài: ảnh sau mở tiến trình mới', async () => {
    await ocr.readImageText(FAKE, img());
    process.kill(pids()[0], 'SIGKILL'); await waitFor(() => !alive(pids()[0]));
    await new Promise(r => setTimeout(r, 50));
    expect(await ocr.readImageText(FAKE, img(4))).toEqual({ ok: true, text: 'ảnh 4' });
    expect(read('args')).toEqual(['serve', 'serve']);
  });

  it('helper cũ không có --serve (chờ hết stdin, không in dòng sẵn sàng): đọc bằng cách cũ, chỉ thử --serve một lần', async () => {
    process.env.FAKE_OCR_MODE = 'old'; ocr.ocrTiming.ready = 800;
    for (const n of [5, 6]) expect(await ocr.readImageText(FAKE, img(n))).toEqual({ ok: true, text: `ảnh ${n}` });
    expect(read('args')).toEqual(['serve', 'one', 'one']);
    await waitFor(() => !pids().some(alive));
  });

  it('không có helper, helper không có lệnh ocr hay không chạy được là unsupported', async () => {
    const noExec = path.join(dir, 'no-exec'); writeFileSync(noExec, 'x');
    // Ảnh lớn hơn bộ đệm của pipe: helper cũ thoát khi chưa đọc, lỗi EPIPE ở stdin không làm hỏng app
    for (const bin of [null, script('old', 'exit 64\n'), noExec, path.join(dir, 'khong-co')]) expect(await ocr.readImageText(bin, img(1_000_000)), String(bin)).toEqual({ ok: false, kind: 'unsupported' });
  });

  it('hết file descriptor: spawn trả child không có stdio rồi mới báo lỗi; ảnh đọc bằng cách cũ, không uncaughtException', async () => {
    proc.spawn = () => { const c: any = Object.assign(new EventEmitter(), { kill: () => false }); process.nextTick(() => c.emit('error', Object.assign(new Error('spawn EMFILE'), { code: 'EMFILE' }))); return c; };
    expect(await ocr.readImageText(FAKE, img(5))).toEqual({ ok: true, text: 'ảnh 5' });
    expect(read('args')).toEqual(['one']);
  });

  it('quá hạn: tiến trình bị dừng, không đọc lại, ảnh sau vẫn đọc được', async () => {
    const t0 = Date.now();
    const [a, b] = await Promise.all([ocr.readImageText(FAKE, img(3, HANG), 1500), ocr.readImageText(FAKE, img(4))]);
    expect(a).toEqual({ ok: false, kind: 'error' }); expect(b).toEqual({ ok: true, text: 'ảnh 4' });
    expect(Date.now() - t0).toBeGreaterThanOrEqual(1500);
    expect(read('args')).toEqual(['serve', 'serve']);
    await waitFor(() => !alive(pids()[0]));
  });

  it('hạn chờ gồm cả lần đọc lại bằng tiến trình riêng', async () => {
    // --serve sẵn sàng, thoát sau 0,7 giây khi nhận ảnh; `ocr` không bao giờ xong
    const bin = script('slow', 'if [ "$2" = "--serve" ]; then echo \'{"ok":true,"serve":true}\'; sleep 0.7; exit 3; fi\nexec sleep 30\n');
    const t0 = Date.now();
    expect(await ocr.readImageText(bin, img(), 1500)).toEqual({ ok: false, kind: 'error' });
    expect(Date.now() - t0).toBeLessThan(2100);
  });

  it('không có ảnh trong ocrTiming.idle ms: tiến trình tắt; ảnh tới trước hạn thì tính lại; ảnh sau đó mở tiến trình mới', async () => {
    expect(ocr.ocrTiming.idle).toBe(30_000);
    ocr.ocrTiming.idle = 700;
    await ocr.readImageText(FAKE, img());
    await new Promise(r => setTimeout(r, 400));
    await ocr.readImageText(FAKE, img());
    await new Promise(r => setTimeout(r, 400));
    expect(alive(pids()[0])).toBe(true);
    await waitFor(() => !alive(pids()[0]));
    expect(read('args')).toEqual(['serve']);
    expect((await ocr.readImageText(FAKE, img())).ok).toBe(true);
    expect(read('args')).toEqual(['serve', 'serve']);
  });

  it('thoát app khi đang đọc, còn ảnh xếp hàng: helper dừng, không mở thêm tiến trình', async () => {
    const all = [img(3, HANG), img(4), img(5)].map(i => ocr.readImageText(FAKE, i));
    await waitFor(() => read('log').length > 0);
    ocr.killOcrNow();
    expect((await Promise.all(all)).map(r => r.ok)).toEqual([false, false, false]);
    expect(read('args')).toEqual(['serve']);
    await waitFor(() => !alive(pids()[0]));
    const main = readFileSync(path.join(ROOT, 'electron/main.ts'), 'utf8');
    expect(main).toMatch(/app\.on\('will-quit', killOcrNow\)/); expect(main).toMatch(/process\.on\('exit', killOcrNow\)/);
  });

  it('thoát app khi tiến trình đang chờ ảnh, hay khi đang đọc bằng tiến trình riêng: helper dừng', async () => {
    await ocr.readImageText(FAKE, img());
    ocr.killOcrNow(); await waitFor(() => !alive(pids()[0]));
    const bin = script('one', `if [ "$2" = "--serve" ]; then exit 64; fi\necho $$ >> "${path.join(dir, 'pids')}"\nexec sleep 30\n`);
    const p = ocr.readImageText(bin, img());
    await waitFor(() => pids().length === 2);
    ocr.killOcrNow();
    expect((await p).ok).toBe(false);
    await waitFor(() => !alive(pids()[1]));
  });

  it('IPC từ chối trang ngoài app và dữ liệu không phải ảnh', async () => {
    ocr.setupOcr(url => url.startsWith('app:'));
    const h = ipc.handlers.get('tawny:ocr')!; const ev = (url: string) => ({ senderFrame: { url } });
    expect(() => h(ev('https://example.com'), img())).toThrow('Not allowed');
    for (const bad of ['/etc/passwd', null, [1, 2], new Uint8Array(0), { byteLength: 5 }, new Uint8Array(ocr.OCR_MAX_BYTES + 1)]) expect(() => h(ev('app://x'), bad)).toThrow('bad image');
  });
});
