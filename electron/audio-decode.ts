import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { chmodSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { open, type FileHandle } from 'node:fs/promises';
import path from 'node:path';
import { app, ipcMain, type WebContents } from 'electron';
import { tempDir } from './diarize.js';
import { findHelper } from './system-audio.js';

/* =====================================================================
   GIẢI MÃ FILE NHẬP THEO LUỒNG (#224): renderer không giải mã cả file bằng decodeAudioData nữa.
   1. Renderer chép file (Blob trong IndexedDB hay File vừa chọn) sang đây theo mẩu (tawny:decode-write), ghi vào
      userData/tmp/tawny-decode-<uuid>-src.<đuôi> (0600; AVFoundation chọn bộ đọc theo đuôi). Không nhận đường dẫn từ renderer: helper chỉ đọc file do chính app ghi.
   2. tawny-helper decode (AVFoundation, native/tawny-helper/Decode.swift) đọc từng buffer, ghi WAV 16-bit mono 16 kHz
      ra tawny-decode-<uuid>.wav. Xong thì xoá file nguồn ngay.
   3. Renderer đọc PCM theo đoạn (tawny:decode-read, mỗi lần tối đa READ_MAX_SAMPLES). Không tầng nào giữ cả file đã giải mã.
   4. tawny:decode-end (xong, lỗi, huỷ), renderer nạp lại hay crash, app thoát: tắt helper, xoá cả hai file (đồng bộ).
      Tiến trình chính chết giữa chừng thì stdin của helper đóng, helper tự thoát; lần mở app sau sweepDecodeTemp xoá file còn lại.
   Mã job do tiến trình chính cấp, khoá theo webContents: renderer chỉ đọc được job của chính nó.
   ===================================================================== */

export const DECODE_PREFIX = 'tawny-decode-';
/** Một lần đọc tối đa 2 phút âm thanh (3,84 MB) */
export const READ_MAX_SAMPLES = 16000 * 120;
/** Một lần ghi tối đa 16 MB */
export const WRITE_MAX_BYTES = 16 * 1024 * 1024;
const HEADER = 44;

/** unsupported, error: helper nói không đọc được file (error: hỏng giữa chừng). crash: helper không chạy được hay thoát mà không có kết quả
    (đĩa đầy khi ghi file ra), không nói gì về file. */
export type DecodeKind = 'unsupported' | 'no-audio' | 'error' | 'crash' | 'cancel';
export type DecodeResult = { ok: true; samples: number; channels: number } | { ok: false; kind: DecodeKind };

interface Job {
  src: string; out: string;
  srcFile: FileHandle | null; outFile: FileHandle | null;
  child: ChildProcess | null;
  samples: number;
  /** Kết thúc lượt chạy đang chờ (huỷ) */
  stop: ((kind: DecodeKind) => void) | null;
}
const jobs = new Map<string, Job>();

function ensureTempDir(dir: string) { mkdirSync(dir, { recursive: true, mode: 0o700 }); chmodSync(dir, 0o700); return dir; }

/** Xoá tawny-decode-* còn lại trong thư mục tạm (app tắt đột ngột lần trước). Gọi lúc mở app, trước khi có job nào. Trả số file đã xoá. */
export function sweepDecodeTemp(dir = tempDir()) {
  let n = 0; let names: string[] = [];
  try { names = readdirSync(dir); } catch { return 0; }
  for (const f of names) {
    if (!f.startsWith(DECODE_PREFIX)) continue;
    try { rmSync(path.join(dir, f), { force: true }); n++; } catch { /* để lần sau */ }
  }
  return n;
}

/** Tắt helper, đóng và xoá file của job (đồng bộ: chạy được trong before-quit, will-quit, process 'exit') */
function dropJob(key: string) {
  const job = jobs.get(key); if (!job) return;
  jobs.delete(key);
  job.stop?.('cancel');
  try { job.child?.kill('SIGTERM'); } catch { /* đã thoát */ }
  // Đóng fd không chờ: rmSync xoá tên file ngay, fd đóng sau vẫn đúng
  void job.srcFile?.close().catch(() => {}); void job.outFile?.close().catch(() => {});
  rmSync(job.src, { force: true }); rmSync(job.out, { force: true });
}
/** App thoát: tắt mọi helper decode, xoá mọi file tạm */
export function killDecodeNow() { for (const key of [...jobs.keys()]) dropJob(key); }
/** Renderer của webContents này nạp lại hay crash: bỏ job của nó */
export function dropDecodeOf(senderId: number) { for (const key of [...jobs.keys()]) if (key.startsWith(`${senderId}:`)) dropJob(key); }

/** Đọc dòng kết quả cuối của helper (stdout). Không có kết quả hợp lệ (cả helper cũ không có lệnh decode) thì crash. */
export function parseDecodeOut(stdout: string, code: number | null): DecodeResult {
  const line = stdout.trim().split('\n').filter(Boolean).pop() || '';
  let r: any = null; try { r = JSON.parse(line); } catch { /* không phải JSON */ }
  if (r && r.ok === true && Number.isInteger(r.samples) && r.samples >= 0 && code === 0) return { ok: true, samples: r.samples, channels: Number(r.channels) || 1 };
  if (r && r.ok === false) return { ok: false, kind: r.kind === 'no-audio' || r.kind === 'error' ? r.kind : 'unsupported' };
  return { ok: false, kind: 'crash' };
}

/** Đuôi của file nguồn: AVFoundation (AVURLAsset) chọn bộ đọc theo đuôi file, file .src không đọc được. Chỉ nhận chữ và số. */
export const srcExt = (ext: unknown) => (typeof ext === 'string' && /^[a-z0-9]{1,5}$/i.test(ext) ? ext.toLowerCase() : 'bin');

export function beginJob(key: string, dir = tempDir(), ext: unknown = '') {
  const id = randomUUID();
  ensureTempDir(dir);
  const job: Job = { src: path.join(dir, `${DECODE_PREFIX}${id}-src.${srcExt(ext)}`), out: path.join(dir, `${DECODE_PREFIX}${id}.wav`), srcFile: null, outFile: null, child: null, samples: 0, stop: null };
  jobs.set(`${key}:${id}`, job);
  return id;
}

async function writeJob(key: string, bytes: Uint8Array) {
  const job = jobs.get(key); if (!job) throw new Error('no job');
  if (!job.srcFile) {
    // 'wx': tên mới ngẫu nhiên, không mở file hay link đã có sẵn
    job.srcFile = await open(job.src, 'wx', 0o600);
    if (!jobs.has(key)) { await job.srcFile.close(); rmSync(job.src, { force: true }); throw new Error('no job'); }
  }
  await job.srcFile.write(bytes);
  return true;
}

/** Chạy helper trên file đã chép. onProgress: giây đã giải mã và độ dài file (giây, 0 nếu không biết). */
export function runJob(key: string, onProgress: (seconds: number, duration: number) => void, helper = findHelper()): Promise<DecodeResult> {
  const job = jobs.get(key); if (!job) return Promise.resolve({ ok: false, kind: 'cancel' });
  return new Promise(resolve => {
    let settled = false;
    const finish = (r: DecodeResult) => {
      if (settled) return; settled = true; job.stop = null;
      // .src không cần nữa: xoá ngay, không chờ job kết thúc (file nhập dài chiếm chỗ trên đĩa)
      rmSync(job.src, { force: true });
      if (r.ok) job.samples = r.samples; else rmSync(job.out, { force: true });
      resolve(r);
    };
    job.stop = kind => finish({ ok: false, kind });
    const go = async () => {
      if (job.srcFile) { const f = job.srcFile; job.srcFile = null; await f.close(); }
      if (!helper) { finish({ ok: false, kind: 'unsupported' }); return; }
      if (settled) return;
      let child: ChildProcess;
      // stdin để mở: tiến trình chính chết thì pipe đóng, helper tự thoát
      try { child = spawn(helper, ['decode', job.src, job.out], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true }); } catch { finish({ ok: false, kind: 'crash' }); return; }
      job.child = child;
      let out = ''; let errBuf = '';
      child.stdout?.on('data', d => { out += d; });
      child.stderr?.on('data', d => {
        errBuf += d; const parts = errBuf.split('\n'); errBuf = parts.pop() || '';
        for (const l of parts) { try { const m = JSON.parse(l); if (m?.event === 'progress') onProgress(Number(m.seconds) || 0, Number(m.duration) || 0); } catch { /* dòng không phải JSON */ } }
      });
      child.stdin?.on('error', () => { /* helper đã thoát */ });
      child.on('error', () => finish({ ok: false, kind: 'crash' }));
      child.on('close', code => { job.child = null; finish(parseDecodeOut(out, code)); });
    };
    go().catch(() => finish({ ok: false, kind: 'crash' }));
  });
}

/** PCM s16le của mẫu [from, to) trong file đã giải mã */
async function readJob(key: string, from: number, to: number): Promise<Uint8Array> {
  const job = jobs.get(key); if (!job || job.child || job.stop) throw new Error('no job');
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to < from || to > job.samples || to - from > READ_MAX_SAMPLES) throw new Error('bad range');
  if (!job.outFile) job.outFile = await open(job.out, 'r');
  const buf = new Uint8Array((to - from) * 2);
  let off = 0;
  while (off < buf.length) {
    const { bytesRead } = await job.outFile.read(buf, off, buf.length - off, HEADER + from * 2 + off);
    if (!bytesRead) break; off += bytesRead;
  }
  return off === buf.length ? buf : buf.subarray(0, off);
}

export function setupAudioDecode(isAppUrl: (url: string) => boolean) {
  sweepDecodeTemp();
  const ok = (e: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent) => isAppUrl(e.senderFrame?.url || '');
  const watched = new WeakSet<WebContents>();
  const watch = (wc: WebContents) => {
    if (watched.has(wc)) return; watched.add(wc);
    // Trang nạp lại (không tính đổi hash) hay đóng: renderer mất mã job, bỏ job của nó
    wc.on('did-start-navigation', ev => { if (ev.isMainFrame && !ev.isSameDocument) dropDecodeOf(wc.id); });
    wc.once('destroyed', () => dropDecodeOf(wc.id));
  };
  ipcMain.on('tawny:decode-available', e => { e.returnValue = ok(e) && process.platform === 'darwin' && !!findHelper(); });
  ipcMain.handle('tawny:decode-begin', (e, ext: unknown) => { if (!ok(e)) throw new Error('Not allowed'); watch(e.sender); return beginJob(String(e.sender.id), tempDir(), ext); });
  ipcMain.handle('tawny:decode-write', (e, id: unknown, bytes: unknown) => {
    if (!ok(e)) throw new Error('Not allowed');
    if (!(bytes instanceof Uint8Array) || bytes.byteLength > WRITE_MAX_BYTES) throw new Error('bad bytes');
    return writeJob(`${e.sender.id}:${String(id)}`, bytes);
  });
  ipcMain.handle('tawny:decode-run', (e, id: unknown) => {
    if (!ok(e)) throw new Error('Not allowed');
    const wc = e.sender;
    return runJob(`${wc.id}:${String(id)}`, (s, d) => { if (!wc.isDestroyed()) wc.send('tawny:decode-progress', String(id), s, d); });
  });
  ipcMain.handle('tawny:decode-read', (e, id: unknown, from: unknown, to: unknown) => {
    if (!ok(e)) throw new Error('Not allowed');
    return readJob(`${e.sender.id}:${String(id)}`, Number(from), Number(to));
  });
  ipcMain.handle('tawny:decode-end', (e, id: unknown) => { if (!ok(e)) throw new Error('Not allowed'); dropJob(`${e.sender.id}:${String(id)}`); return true; });
  app.on('render-process-gone', (_e, wc) => dropDecodeOf(wc.id));
}

/** Cho unit test: các job đang có */
export const decodeJobs = jobs;
export { readJob, writeJob, dropJob };
