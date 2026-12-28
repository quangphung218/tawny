import { randomUUID } from 'node:crypto';
import { accessSync, appendFileSync, chmodSync, constants, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { app, ipcMain } from 'electron';
import { userDiarizeDir } from './diarize-models.js';
import { devEnv } from './launch-guard.js';
import { stopJobsOf } from './window-life.js';
import { BINARY, DIARIZE_CONFIG, EMBEDDING_FILE, SEGMENTATION_FILE, startJob, type DiarizeJob, type DiarizeReply } from './diarize-worker.js';

export { BINARY, DIARIZE_CONFIG, EMBEDDING_FILE, SEGMENTATION_FILE };

/* Tách nhiều người nói trên máy bằng sherpa-onnx (tuỳ chọn Tách người nói, src/transcript/diarize.ts).
   Renderer gửi WAV 16 kHz mono của kênh máy; main ghi ra file tạm, chạy binary sherpa-onnx-offline-speaker-diarization
   (electron/diarize-worker.ts) thành tiến trình con, xoá file tạm khi xong. Binary, thư viện và model do
   scripts/fetch-diarize.mjs đặt vào resources/diarize (Contents/Resources/diarize khi đóng gói). */

// Quá giờ: 2 phút nạp model cộng nửa độ dài audio (máy Apple chip chạy nhanh hơn nhiều)
export const timeoutMs = (seconds: number) => 120_000 + Math.max(0, seconds) * 500;

export type DiarizeKind = 'missing' | 'cancel' | 'timeout' | 'error';
export type DiarizeResult = { ok: true; segments: [number, number, number][] } | { ok: false; kind: DiarizeKind };

/** Bản đóng gói: Contents/Resources/diarize. Chạy từ mã nguồn: resources/diarize. TAWNY_DIARIZE_DIR đè lên (test, chạy thử; bản đóng gói bỏ qua). */
export function diarizeRoot() {
  return devEnv('TAWNY_DIARIZE_DIR') || (app.isPackaged ? path.join(process.resourcesPath, 'diarize') : path.join(app.getAppPath(), 'resources', 'diarize'));
}
const isExec = (f: string) => { try { accessSync(f, constants.X_OK); return true; } catch { return false; } };
/** Binary (đóng gói) và hai model; thiếu thứ nào thì null. Model lấy ở thư mục đóng gói nếu đủ (chạy từ mã nguồn, bản cũ),
    không thì ở thư mục model tải về (#56, electron/diarize-models.ts). */
export function findDiarizer(root = diarizeRoot(), models = userDiarizeDir()) {
  const bin = path.join(root, BINARY);
  const has = (dir: string) => existsSync(path.join(dir, SEGMENTATION_FILE)) && existsSync(path.join(dir, EMBEDDING_FILE));
  const dir = has(root) ? root : has(models) ? models : '';
  return isExec(bin) && dir ? { bin, segmentation: path.join(dir, SEGMENTATION_FILE), embedding: path.join(dir, EMBEDDING_FILE) } : null;
}

/** Việc tách đang chạy mà runDiarize cần; startJob trả kiểu này */
export interface DiarizeRun { done: Promise<DiarizeReply>; kill(): void }
const jobs = new Map<string, (kind: DiarizeKind) => void>();
let logFile = '';
export { log as logDiarize };
function log(line: string) {
  try {
    if (!logFile) { const dir = path.join(app.getPath('userData'), 'logs'); mkdirSync(dir, { recursive: true }); logFile = path.join(dir, 'diarize.log'); }
    appendFileSync(logFile, `[${new Date().toISOString()}] ${line}\n`);
  } catch { /* không ghi được log thì bỏ qua */ }
}

/* ---------- File tạm (#93) ----------
   WAV kênh máy (lời trong cuộc họp) ghi vào userData/tmp (0700), không vào TMPDIR chung. Tiến trình chính chết giữa chừng
   (crash, buộc thoát) thì finish() không chạy: lần mở app sau sweepTempAudio xoá file còn lại, cả file bản cũ để ở TMPDIR. */
const TEMP_PREFIX = 'tawny-diarize-';
export function tempDir() { return path.join(app.getPath('userData'), 'tmp'); }
function ensureTempDir(dir: string) { mkdirSync(dir, { recursive: true, mode: 0o700 }); chmodSync(dir, 0o700); return dir; }
/** Xoá tawny-diarize-*.wav trong các thư mục cho trước. Gọi lúc mở app, trước khi có việc tách nào chạy. Trả số file đã xoá. */
export function sweepTempAudio(dirs: string[] = [tempDir(), tmpdir()]) {
  let n = 0;
  for (const dir of dirs) {
    let names: string[] = [];
    try { names = readdirSync(dir); } catch { continue; }
    for (const f of names) {
      if (!f.startsWith(TEMP_PREFIX) || !f.endsWith('.wav')) continue;
      try { rmSync(path.join(dir, f), { force: true }); n++; } catch { /* không xoá được thì để lần sau */ }
    }
  }
  return n;
}

/** Việc chạy tiếp trên file WAV tạm sau khi tách xong (nhận giọng, electron/voices.ts); null là không có. Kết quả của nó không đổi kết quả tách. */
export type AfterDiarize = (key: string, file: string, segments: [number, number, number][], diarizer: NonNullable<ReturnType<typeof findDiarizer>>) => Promise<DiarizeRun | null>;
/** Hạn của việc sau: mỗi người nghe nhiều nhất 60 giây (electron/voice-embed.ts), vài giây là xong */
export const AFTER_MS = 120_000;
/** Chạy một việc tách người nói. key dùng để huỷ (abortDiarize). Luôn xoá file tạm và kết thúc tiến trình con. quiet: không ghi dòng done vào log. */
export function runDiarize(key: string, wav: Uint8Array, seconds: number, opts: { diarizer?: ReturnType<typeof findDiarizer>; start?: (job: DiarizeJob) => DiarizeRun; dir?: string; after?: AfterDiarize; quiet?: boolean } = {}): Promise<DiarizeResult> {
  const diarizer = 'diarizer' in opts ? opts.diarizer : findDiarizer();
  if (!diarizer) return Promise.resolve({ ok: false, kind: 'missing' });
  const dir = opts.dir || tempDir();
  const file = path.join(dir, `${TEMP_PREFIX}${randomUUID()}.wav`);
  return new Promise(resolve => {
    let child: DiarizeRun | null = null; let timer: NodeJS.Timeout | undefined; const t0 = Date.now();
    const finish = (r: DiarizeResult) => {
      if (!jobs.has(key)) return;
      jobs.delete(key); clearTimeout(timer);
      child?.kill();
      rmSync(file, { force: true });
      resolve(r);
    };
    jobs.set(key, kind => { log(`cancelled (${kind})`); finish({ ok: false, kind }); });
    try {
      if (!opts.dir) ensureTempDir(dir);
      writeFileSync(file, wav, { mode: 0o600 });
      child = (opts.start || startJob)({ wav: file, ...diarizer, ...DIARIZE_CONFIG });
    } catch (e) { log(`could not start diarization: ${(e as Error).message}`); finish({ ok: false, kind: 'error' }); return; }
    timer = setTimeout(() => { log(`timed out after ${Math.round((Date.now() - t0) / 1000)} s`); finish({ ok: false, kind: 'timeout' }); }, timeoutMs(seconds));
    child.done.then(m => {
      if ('segments' in m) {
        // Số đo bộ nhớ của tiến trình tách, để đánh giá tác động lên máy với cuộc họp dài
        if (!opts.quiet) log(`done: ${Math.round(m.seconds || seconds)} s of audio in ${Math.round((Date.now() - t0) / 1000)} s, ${new Set(m.segments.map(s => s[2])).size} speakers, RSS ${mb(m.rss)} MB, peak RSS ${mb(m.maxRss)} MB`);
        const ok = () => finish({ ok: true, segments: m.segments });
        if (!opts.after || !jobs.has(key)) { ok(); return; }
        // Đã có kết quả tách: hết giờ ở việc sau vẫn trả kết quả đó
        clearTimeout(timer); timer = setTimeout(() => { log('voices: timed out'); ok(); }, AFTER_MS);
        // Đã huỷ trong lúc chờ: finish đã xoá file, việc sau không được chạy
        opts.after(key, file, m.segments, diarizer).then(next => { if (!next) return; if (!jobs.has(key)) { next.kill(); return; } child = next; return next.done; }).then(ok, ok);
      } else { log(`error (${m.kind}): ${m.message}`); finish({ ok: false, kind: m.kind }); }
    });
  });
}
const mb = (b: number) => Math.round(b / 1048576);
export function abortDiarize(key: string) { jobs.get(key)?.('cancel'); }
/** Thoát app: kết thúc mọi việc đang chạy, xoá file tạm */
export function killDiarizeNow() { for (const stop of [...jobs.values()]) stop('cancel'); }
/** Renderer của webContents này crash: dừng việc của nó (sau khi nạp lại, id việc đếm lại từ đầu và sẽ trùng khoá) */
export function abortDiarizeOf(senderId: number) { stopJobsOf(jobs, senderId, stop => stop('cancel')); }

export function setupDiarize(isAppUrl: (url: string) => boolean, after?: AfterDiarize) {
  // File tạm lần chạy trước để lại (app bị buộc thoát giữa lúc tách)
  const n = sweepTempAudio();
  if (n) log(`removed ${n} temp files from the previous run`);
  ipcMain.handle('tawny:diarize', (e, id: number, wav: unknown, seconds: unknown) => {
    if (!isAppUrl(e.senderFrame?.url || '')) throw new Error('Not allowed');
    if (!(wav instanceof Uint8Array) || !wav.length) return { ok: false, kind: 'error' };
    return runDiarize(`${e.sender.id}:${id}`, wav, Number(seconds) || 0, { after });
  });
  ipcMain.on('tawny:diarize-abort', (e, id: number) => { if (isAppUrl(e.senderFrame?.url || '')) abortDiarize(`${e.sender.id}:${id}`); });
  app.on('render-process-gone', (_e, wc) => abortDiarizeOf(wc.id));
}
