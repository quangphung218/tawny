// @vitest-environment node
import { chmodSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/* Giải mã file nhập theo luồng ở tiến trình chính (electron/audio-decode.ts, #224), chạy với helper giả
   tests/e2e/electron/fake-helper.mjs (lệnh decode). Kiểm: file tạm, đọc theo đoạn, huỷ dừng helper, thoát app xoá file,
   helper cũ/không có thì unsupported, mã job theo webContents. */

const ROOT = path.resolve(import.meta.dirname, '../..');
const FAKE = path.join(ROOT, 'tests/e2e/electron/fake-helper.mjs');
const ipc = vi.hoisted(() => ({ handlers: new Map<string, (...a: any[]) => any>(), on: new Map<string, (...a: any[]) => any>(), appOn: new Map<string, (...a: any[]) => any>(), userData: '' }));
vi.mock('electron', () => ({
  app: { getAppPath: () => '/khong-co', getPath: () => ipc.userData, on: (ev: string, fn: (...a: any[]) => any) => ipc.appOn.set(ev, fn) },
  ipcMain: { handle: (ch: string, fn: (...a: any[]) => any) => ipc.handlers.set(ch, fn), on: (ch: string, fn: (...a: any[]) => any) => ipc.on.set(ch, fn) },
}));

const mod = await import('../../electron/audio-decode');
const { beginJob, writeJob, runJob, readJob, dropJob, killDecodeNow, sweepDecodeTemp, parseDecodeOut, decodeJobs, DECODE_PREFIX } = mod;

let dir = '';
let pidsFile = '';
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const pids = () => { try { return readFileSync(pidsFile, 'utf8').trim().split('\n').filter(Boolean).map(Number); } catch { return []; } };
const ls = (d: string) => { try { return readdirSync(d); } catch { return []; } };
const files = () => [...ls(dir), ...ls(path.join(dir, 'tmp'))].filter(f => f.startsWith(DECODE_PREFIX));
const sample = (i: number) => ((i / 16000) % 20 >= 19.5 ? 0 : Math.round(0.3 * Math.sin(i / 5) * 0x7fff));
const waitFor = async (fn: () => boolean, ms = 4000) => { const t0 = Date.now(); while (!fn()) { if (Date.now() - t0 > ms) throw new Error('timeout'); await new Promise(r => setTimeout(r, 20)); } };

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'tawny-decode-test-'));
  pidsFile = path.join(dir, 'pids');
  chmodSync(FAKE, 0o755);
  process.env.FAKE_HELPER_PIDS = pidsFile;
  delete process.env.FAKE_DECODE_MODE; delete process.env.FAKE_DECODE_SECONDS; delete process.env.FAKE_DECODE_MS;
});
afterEach(() => { killDecodeNow(); rmSync(dir, { recursive: true, force: true }); });

async function job(key = '1', bytes = new Uint8Array([1, 2, 3])) {
  const id = beginJob(key, dir); const k = `${key}:${id}`;
  await writeJob(k, bytes);
  return k;
}

describe('audio-decode: giải mã theo luồng ở tiến trình chính', () => {
  it('chép file theo mẩu, helper ghi WAV, đọc đúng PCM từng đoạn; .src xoá ngay khi giải mã xong; end xoá .wav', async () => {
    process.env.FAKE_DECODE_SECONDS = '12';
    const id = beginJob('1', dir); const k = `1:${id}`;
    await writeJob(k, new Uint8Array(1000)); await writeJob(k, new Uint8Array(500));
    const src = path.join(dir, `${DECODE_PREFIX}${id}-src.bin`);
    expect(readFileSync(src).length).toBe(1500);
    const progress: number[] = [];
    const r = await runJob(k, s => progress.push(s), FAKE);
    expect(r).toEqual({ ok: true, samples: 12 * 16000, channels: 2 });
    expect(progress.length).toBeGreaterThan(0);
    expect(existsSync(src)).toBe(false);
    const b = await readJob(k, 16000 * 3, 16000 * 3 + 100);
    const s = new Int16Array(b.buffer, b.byteOffset, b.byteLength / 2);
    expect(Array.from(s)).toEqual(Array.from({ length: 100 }, (_, i) => sample(16000 * 3 + i)));
    // Ngoài phạm vi, quá 2 phút một lần: từ chối
    await expect(readJob(k, 0, 12 * 16000 + 1)).rejects.toThrow('bad range');
    await expect(readJob(k, -1, 10)).rejects.toThrow('bad range');
    dropJob(k);
    expect(files()).toEqual([]);
    await expect(readJob(k, 0, 10)).rejects.toThrow('no job');
  });

  it('mã job theo webContents: renderer khác không đọc được', async () => {
    process.env.FAKE_DECODE_SECONDS = '2';
    const k = await job('7');
    expect((await runJob(k, () => {}, FAKE)).ok).toBe(true);
    const id = k.split(':')[1];
    await expect(readJob(`8:${id}`, 0, 10)).rejects.toThrow('no job');
  });

  it('huỷ lúc đang giải mã (end): helper dừng, kết quả cancel, không còn file nào', async () => {
    process.env.FAKE_DECODE_MODE = 'slow'; process.env.FAKE_DECODE_MS = '20000';
    const k = await job();
    const p = runJob(k, () => {}, FAKE);
    await waitFor(() => pids().length > 0);
    const [pid] = pids();
    await waitFor(() => files().some(f => f.endsWith('.wav')));
    dropJob(k);
    expect(await p).toEqual({ ok: false, kind: 'cancel' });
    await waitFor(() => !alive(pid));
    expect(files()).toEqual([]);
  });

  it('thoát app giữa lúc giải mã (killDecodeNow): helper dừng, xoá cả .src và .wav', async () => {
    process.env.FAKE_DECODE_MODE = 'slow'; process.env.FAKE_DECODE_MS = '20000';
    const k1 = await job('1'); const k2 = await job('2');
    const p = runJob(k1, () => {}, FAKE);
    await waitFor(() => pids().length > 0);
    expect(files().length).toBeGreaterThanOrEqual(2);
    killDecodeNow();
    expect(files()).toEqual([]);
    expect(decodeJobs.size).toBe(0);
    expect((await p).ok).toBe(false);
    await waitFor(() => !alive(pids()[0]));
    void k2;
  });

  it('helper chết giữa chừng (không in JSON): crash, không phải unsupported (renderer giải mã như cũ, #403 không nói file hỏng), xoá .wav dở', async () => {
    process.env.FAKE_DECODE_MODE = 'crash';
    const k = await job();
    expect(await runJob(k, () => {}, FAKE)).toEqual({ ok: false, kind: 'crash' });
    expect(files()).toEqual([]);
  });

  it('không có helper, helper không chạy được, helper cũ (thoát 64): không kết luận file hỏng', async () => {
    expect(await runJob(await job('1'), () => {}, null)).toEqual({ ok: false, kind: 'unsupported' });
    expect(await runJob(await job('2'), () => {}, path.join(dir, 'khong-co'))).toEqual({ ok: false, kind: 'crash' });
    const old = path.join(dir, 'old-helper'); writeFileSync(old, '#!/bin/sh\necho "Cách dùng: tawny-helper audio-tap" >&2\nexit 64\n'); chmodSync(old, 0o755);
    expect(await runJob(await job('3'), () => {}, old)).toEqual({ ok: false, kind: 'crash' });
  });

  it('video không có tiếng: no-audio', async () => {
    process.env.FAKE_DECODE_MODE = 'no-audio';
    expect(await runJob(await job(), () => {}, FAKE)).toEqual({ ok: false, kind: 'no-audio' });
  });

  it('file nguồn không theo link đặt sẵn: tên file tạm đã có (kể cả symlink) thì ghi lỗi, không ghi qua link', async () => {
    const id = beginJob('1', dir); const k = `1:${id}`;
    const target = path.join(dir, 'victim'); writeFileSync(target, 'giữ nguyên');
    symlinkSync(target, path.join(dir, `${DECODE_PREFIX}${id}-src.bin`));
    await expect(writeJob(k, new Uint8Array([1]))).rejects.toThrow();
    expect(readFileSync(target, 'utf8')).toBe('giữ nguyên');
  });

  it('mở app: xoá tawny-decode-* còn lại từ lần app tắt đột ngột, không đụng file khác', () => {
    writeFileSync(path.join(dir, `${DECODE_PREFIX}a.src`), 'x'); writeFileSync(path.join(dir, `${DECODE_PREFIX}a.wav`), 'x'); writeFileSync(path.join(dir, 'tawny-diarize-x.wav'), 'x');
    expect(sweepDecodeTemp(dir)).toBe(2);
    expect(readdirSync(dir).sort()).toEqual(['tawny-diarize-x.wav']);
  });

  it('đuôi file nguồn (AVFoundation chọn bộ đọc theo đuôi): chỉ chữ và số, còn lại thành bin (không có ../ hay /)', () => {
    expect(mod.srcExt('M4A')).toBe('m4a');
    expect(mod.srcExt('mp4')).toBe('mp4');
    for (const bad of ['../x', 'a/b', '', 'toolongext', null, 5]) expect(mod.srcExt(bad)).toBe('bin');
    const id = beginJob('9', dir, '../../etc');
    expect(decodeJobs.get(`9:${id}`)!.src).toBe(path.join(dir, `${DECODE_PREFIX}${id}-src.bin`));
  });

  it('main.ts dọn helper ở will-quit/exit, không ở before-quit (lần thoát còn huỷ được: hộp "đang ghi", chọn Ở lại)', () => {
    const main = readFileSync(path.join(ROOT, 'electron/main.ts'), 'utf8');
    expect(main).toMatch(/app\.on\('will-quit', killDecodeNow\)/);
    expect(main).toMatch(/process\.on\('exit', killDecodeNow\)/);
    expect(main).not.toMatch(/before-quit[^\n]*killDecodeNow/);
  });

  it('parseDecodeOut: chỉ ok khi thoát 0 và JSON đúng; kind lạ thành unsupported', () => {
    expect(parseDecodeOut('{"ok":true,"samples":5,"channels":2}\n', 0)).toEqual({ ok: true, samples: 5, channels: 2 });
    expect(parseDecodeOut('{"ok":true,"samples":5}\n', 1)).toEqual({ ok: false, kind: 'crash' });
    expect(parseDecodeOut('{"ok":false,"kind":"no-audio"}', 1)).toEqual({ ok: false, kind: 'no-audio' });
    expect(parseDecodeOut('{"ok":false,"kind":"error"}', 1)).toEqual({ ok: false, kind: 'error' });
    expect(parseDecodeOut('{"ok":false,"kind":"la"}', 1)).toEqual({ ok: false, kind: 'unsupported' });
    expect(parseDecodeOut('', null)).toEqual({ ok: false, kind: 'crash' });
  });

  it('IPC: renderer nạp lại trang thì job của nó bị bỏ, file xoá; trang ngoài app bị từ chối', async () => {
    ipc.userData = dir;
    mod.setupAudioDecode(url => url.startsWith('file://'));
    const listeners = new Map<string, (...a: any[]) => void>();
    const wc = { id: 42, isDestroyed: () => false, send: vi.fn(), on: (ev: string, fn: any) => listeners.set(ev, fn), once: (ev: string, fn: any) => listeners.set(ev, fn) };
    const ev = { sender: wc, senderFrame: { url: 'file:///app/index.html' } };
    const id = await ipc.handlers.get('tawny:decode-begin')!(ev);
    await ipc.handlers.get('tawny:decode-write')!(ev, id, new Uint8Array([1, 2]));
    expect(files().length).toBe(1);
    await expect(Promise.resolve().then(() => ipc.handlers.get('tawny:decode-begin')!({ ...ev, senderFrame: { url: 'https://example.com' } }))).rejects.toThrow('Not allowed');
    listeners.get('did-start-navigation')!({ isMainFrame: true, isSameDocument: true });
    expect(files().length).toBe(1);
    listeners.get('did-start-navigation')!({ isMainFrame: true, isSameDocument: false });
    expect(files()).toEqual([]);
  });
});
