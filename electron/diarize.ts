import { randomUUID } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { app, ipcMain, utilityProcess } from 'electron';
import type { DiarizeJob, DiarizeReply } from './diarize-worker.js';

/* Tách nhiều người nói trên máy bằng sherpa-onnx (tuỳ chọn Tách người nói, src/transcript/diarize.ts).
   Renderer gửi WAV 16 kHz mono của kênh máy; main ghi ra file tạm, chạy electron/diarize-worker.ts trong utilityProcess,
   xoá file tạm khi xong. Model do scripts/fetch-diarize.mjs tải vào resources/diarize (Contents/Resources/diarize khi đóng gói). */

export const SEGMENTATION_FILE = 'pyannote-segmentation-3-0.onnx';
export const EMBEDDING_FILE = '3dspeaker_speech_campplus_sv_en_voxceleb_16k.onnx';
export const DIARIZE_CONFIG = { threshold: 0.5, minOn: 0.3, minOff: 0.5, threads: 2 };
// Quá giờ: 2 phút nạp model cộng nửa độ dài audio (máy Apple chip chạy nhanh hơn nhiều)
export const timeoutMs = (seconds: number) => 120_000 + Math.max(0, seconds) * 500;

export type DiarizeKind = 'missing' | 'cancel' | 'timeout' | 'error';
export type DiarizeResult = { ok: true; segments: [number, number, number][] } | { ok: false; kind: DiarizeKind };

/** Bản đóng gói: Contents/Resources/diarize. Chạy từ mã nguồn: resources/diarize. CU_NOT_DIARIZE_DIR đè lên (test, chạy thử). */
function diarizeRoot() {
  return process.env.CU_NOT_DIARIZE_DIR || (app.isPackaged ? path.join(process.resourcesPath, 'diarize') : path.join(app.getAppPath(), 'resources', 'diarize'));
}
export function findModels(root = diarizeRoot()) {
  const segmentation = path.join(root, SEGMENTATION_FILE), embedding = path.join(root, EMBEDDING_FILE);
  return existsSync(segmentation) && existsSync(embedding) ? { segmentation, embedding } : null;
}

/** Tiến trình con tối thiểu mà runDiarize cần; utilityProcess.fork trả kiểu này */
export interface WorkerProc {
  postMessage(m: DiarizeJob): void;
  kill(): boolean;
  on(ev: 'message', cb: (m: DiarizeReply) => void): unknown;
  on(ev: 'exit', cb: (code: number) => void): unknown;
}
const WORKER = path.join(import.meta.dirname, 'diarize-worker.js');
const jobs = new Map<string, (kind: DiarizeKind) => void>();
let logFile = '';
function log(line: string) {
  try {
    if (!logFile) { const dir = path.join(app.getPath('userData'), 'logs'); mkdirSync(dir, { recursive: true }); logFile = path.join(dir, 'diarize.log'); }
    appendFileSync(logFile, `[${new Date().toISOString()}] ${line}\n`);
  } catch { /* không ghi được log thì bỏ qua */ }
}

/** Chạy một việc tách người nói. key dùng để huỷ (abortDiarize). Luôn xoá file tạm và kết thúc tiến trình con. */
export function runDiarize(key: string, wav: Uint8Array, seconds: number, opts: { models?: ReturnType<typeof findModels>; fork?: () => WorkerProc; dir?: string } = {}): Promise<DiarizeResult> {
  const models = 'models' in opts ? opts.models : findModels();
  if (!models) return Promise.resolve({ ok: false, kind: 'missing' });
  const file = path.join(opts.dir || tmpdir(), `cunot-diarize-${randomUUID()}.wav`);
  return new Promise(resolve => {
    let child: WorkerProc | null = null; let timer: NodeJS.Timeout | undefined; const t0 = Date.now();
    const finish = (r: DiarizeResult) => {
      if (!jobs.has(key)) return;
      jobs.delete(key); clearTimeout(timer);
      try { child?.kill(); } catch { /* đã thoát */ }
      rmSync(file, { force: true });
      resolve(r);
    };
    jobs.set(key, kind => { log(`huỷ (${kind})`); finish({ ok: false, kind }); });
    try {
      writeFileSync(file, wav);
      child = (opts.fork || (() => utilityProcess.fork(WORKER, [], { serviceName: 'Cu Not diarize', stdio: 'ignore' }) as unknown as WorkerProc))();
    } catch (e) { log(`không chạy được worker: ${(e as Error).message}`); finish({ ok: false, kind: 'error' }); return; }
    timer = setTimeout(() => { log(`quá giờ sau ${Math.round((Date.now() - t0) / 1000)} s`); finish({ ok: false, kind: 'timeout' }); }, timeoutMs(seconds));
    child.on('message', m => {
      if ('segments' in m) {
        // Số đo bộ nhớ của worker, để đánh giá tác động lên máy với cuộc họp dài
        log(`xong ${Math.round(m.seconds)} s audio trong ${Math.round((Date.now() - t0) / 1000)} s, ${new Set(m.segments.map(s => s[2])).size} người, RSS ${mb(m.rss)} MB, đỉnh RSS ${mb(m.maxRss)} MB`);
        finish({ ok: true, segments: m.segments });
      } else { log(`lỗi (${m.kind}): ${m.message}`); finish({ ok: false, kind: m.kind }); }
    });
    child.on('exit', code => { log(`worker thoát (code ${code})`); finish({ ok: false, kind: 'error' }); });
    child.postMessage({ wav: file, ...models, ...DIARIZE_CONFIG });
  });
}
const mb = (b: number) => Math.round(b / 1048576);
export function abortDiarize(key: string) { jobs.get(key)?.('cancel'); }
/** Thoát app: kết thúc mọi việc đang chạy, xoá file tạm */
export function killDiarizeNow() { for (const stop of [...jobs.values()]) stop('cancel'); }

export function setupDiarize(isAppUrl: (url: string) => boolean) {
  ipcMain.handle('cu-not:diarize', (e, id: number, wav: unknown, seconds: unknown) => {
    if (!isAppUrl(e.senderFrame?.url || '')) throw new Error('Không được phép');
    if (!(wav instanceof Uint8Array) || !wav.length) return { ok: false, kind: 'error' };
    return runDiarize(`${e.sender.id}:${id}`, wav, Number(seconds) || 0);
  });
  ipcMain.on('cu-not:diarize-abort', (e, id: number) => { abortDiarize(`${e.sender.id}:${id}`); });
}
