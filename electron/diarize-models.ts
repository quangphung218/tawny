import { existsSync, mkdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow, dialog, ipcMain, net, type WebContents } from 'electron';
import { EMBEDDING_FILE, SEGMENTATION_FILE } from './diarize-worker.js';
import { t } from './i18n.js';
import { devEnv } from './launch-guard.js';
import { addIntent, dropIntent, keepIntent, readIntents } from './model-intent.js';
import { DownloadError, downloadModel, importModelFile } from './whisper-models.js';

/* =====================================================================
   MODEL TÁCH NGƯỜI NÓI TẢI THEO NHU CẦU (#56): hai file onnx của sherpa-onnx không còn trong bản cài.
   Tải vào <userData>/models/diarize bằng cùng trình tải với model whisper (Range tiếp từ `.part`, SHA-256, đổi tên khi khớp).
   Renderer bắt đầu tải khi người dùng bật Tách người nói (hay bấm Tải ở thông báo thiếu model). Lượt tải dở mở app thì tải tiếp.
   Binary sherpa-onnx vẫn đóng gói (electron/diarize.ts tìm model ở thư mục đóng gói trước, rồi ở đây).
   ===================================================================== */
export interface DiarizeFile { file: string; url: string; sha256: string; sizeMB: number }
/** Trùng MODELS ở scripts/fetch-diarize.mjs (tests/unit/diarize-models.test.ts so): URL ghim theo commit, SHA-256 là nguồn sự thật. */
export const DIARIZE_FILES: DiarizeFile[] = [
  {
    file: SEGMENTATION_FILE, sizeMB: 6,
    url: 'https://huggingface.co/csukuangfj/sherpa-onnx-pyannote-segmentation-3-0/resolve/9403a6902bb58e3d5ae8c7e77c3422de279db2e0/model.onnx',
    sha256: '220ad67ca923bef2fa91f2390c786097bf305bceb5e261d4af67b38e938e1079',
  },
  {
    file: EMBEDDING_FILE, sizeMB: 30,
    url: 'https://huggingface.co/csukuangfj/speaker-embedding-models/resolve/a8055d6daef723a6a4ecf4de233708575bf4994f/3dspeaker_speech_campplus_sv_en_voxceleb_16k.onnx',
    sha256: '98daf9bcf1c8abf3db374fec4c27a5eda7c58705bb3f180d057b085a72a88bb5',
  },
];
const INTENT_ID = 'diarize';

/** TAWNY_DIARIZE_CATALOG (dev, e2e): file JSON { url, sha256 } theo tên file, đè URL và SHA của DIARIZE_FILES; bản đóng gói bỏ qua */
function files(): DiarizeFile[] {
  const f = devEnv('TAWNY_DIARIZE_CATALOG');
  if (!f) return DIARIZE_FILES;
  try {
    const raw = JSON.parse(readFileSync(f, 'utf8'));
    return DIARIZE_FILES.map(d => (raw && raw[d.file] && /^https?:\/\//.test(raw[d.file].url) && /^[0-9a-f]{64}$/.test(raw[d.file].sha256) ? { ...d, url: raw[d.file].url, sha256: raw[d.file].sha256 } : d));
  } catch { return DIARIZE_FILES; }
}

export function userDiarizeDir() { return path.join(app.getPath('userData'), 'models', 'diarize'); }
const modelsRoot = () => path.dirname(userDiarizeDir());

export type DiarizeModelState = { state: 'none' | 'partial' | 'downloading' | 'ready'; have: number; total: number; error?: string };
const size = (f: string) => { try { return statSync(f).size; } catch { return 0; } };

let job: { ctrl: AbortController; promise: Promise<void>; have: number; total: number } | null = null;
let lastError = '';
let listener: WebContents | null = null;
/** ready: thư mục đóng gói (bundled) đã có đủ model, hay đã tải đủ vào userData */
export function diarizeModelState(bundledDir: string): DiarizeModelState {
  const fs = files();
  if (fs.every(d => existsSync(path.join(bundledDir, d.file))) || fs.every(d => existsSync(path.join(userDiarizeDir(), d.file)))) return { state: 'ready', have: 0, total: 0 };
  if (job) return { state: 'downloading', have: job.have, total: job.total };
  const dir = userDiarizeDir();
  const have = fs.reduce((s, d) => s + size(path.join(dir, d.file)) + size(path.join(dir, d.file + '.part')), 0);
  const total = fs.reduce((s, d) => s + d.sizeMB * 1e6, 0);
  return { state: have ? 'partial' : 'none', have, total, ...(lastError ? { error: lastError } : {}) };
}
function emit(bundledDir: string) { if (listener && !listener.isDestroyed()) listener.send('tawny:dmodels-progress', diarizeModelState(bundledDir)); }

/** Tải lần lượt các file còn thiếu. Đang tải thì trả lượt đang chạy. */
export function downloadDiarize(bundledDir: string, fetchImpl: typeof fetch = (u, i) => net.fetch(String(u), i as any)): Promise<void> {
  if (job) return job.promise;
  if (diarizeModelState(bundledDir).state === 'ready') return Promise.resolve();
  const dir = userDiarizeDir(); mkdirSync(dir, { recursive: true });
  lastError = '';
  addIntent(modelsRoot(), 'diarize', INTENT_ID);
  const ctrl = new AbortController();
  const list = files();
  const est = list.reduce((s, d) => s + d.sizeMB * 1e6, 0);
  const j = { ctrl, have: 0, total: est, promise: Promise.resolve() };
  let last = 0;
  j.promise = (async () => {
    let done = 0;
    for (const d of list) {
      const dest = path.join(dir, d.file);
      if (existsSync(dest)) { done += size(dest); continue; }
      await downloadModel({ url: d.url, dest, sha256: d.sha256, fetch: fetchImpl, signal: ctrl.signal,
        onProgress: (have, total) => {
          // Tổng ước lượng, thay phần của file đang tải bằng số byte thật máy chủ báo
          j.have = done + have; j.total = Math.max(j.have, est - d.sizeMB * 1e6 + total);
          const now = Date.now(); if (now - last > 250) { last = now; emit(bundledDir); }
        } });
      done += size(dest);
    }
  })()
    .then(() => { dropIntent(modelsRoot(), 'diarize', INTENT_ID); })
    .catch((e: unknown) => {
      const kind = e instanceof DownloadError ? e.kind : 'network';
      if (!keepIntent(kind)) dropIntent(modelsRoot(), 'diarize', INTENT_ID);
      if (kind !== 'aborted') lastError = kind;
    })
    .finally(() => { job = null; emit(bundledDir); });
  job = j;
  emit(bundledDir);
  return j.promise;
}
/** Huỷ: dừng và xoá file dở (giữ file đã tải đủ và đã kiểm SHA) */
export async function cancelDiarize(bundledDir: string) {
  dropIntent(modelsRoot(), 'diarize', INTENT_ID);
  const j = job; if (j) { j.ctrl.abort(); await j.promise; }
  for (const d of files()) rmSync(path.join(userDiarizeDir(), d.file + '.part'), { force: true });
  lastError = ''; emit(bundledDir);
}
/** Xoá toàn bộ dữ liệu (#93): dừng lượt tải; downloads.json do wipeModelChoice xoá */
export function stopDiarizeDownload() { job?.ctrl.abort(); }

/** Nhập file model từ đĩa (máy không có mạng, #129). Mỗi file khớp theo SHA-256 với DIARIZE_FILES và lưu theo tên đúng
    (file tải từ Hugging Face tên là model.onnx). ok: số file đã chép; failed: file không phải model tách người nói hay không đọc
    được; busy: đang tải hay đang nhập. */
export type DiarizeImport = { ok: number; exists: number; failed: number; busy: boolean };
let importing = false;
export async function importDiarize(bundledDir: string, srcs: string[]): Promise<DiarizeImport> {
  if (job || importing) return { ok: 0, exists: 0, failed: 0, busy: true };
  importing = true;
  try {
    const dir = userDiarizeDir(); mkdirSync(dir, { recursive: true });
    const r: DiarizeImport = { ok: 0, exists: 0, failed: 0, busy: false };
    for (const src of srcs) {
      const x = await importModelFile(src, dir, files());
      if (x.result === 'ok') { r.ok++; rmSync(path.join(dir, x.file + '.part'), { force: true }); }
      else if (x.result === 'exists') r.exists++;
      else r.failed++;
    }
    if (diarizeModelState(bundledDir).state === 'ready') { dropIntent(modelsRoot(), 'diarize', INTENT_ID); lastError = ''; }
    emit(bundledDir);
    return r;
  } finally { importing = false; }
}

export function setupDiarizeModels(isAppUrl: (url: string) => boolean, bundledDir: () => string) {
  const ok = (e: Electron.IpcMainInvokeEvent) => { if (!isAppUrl(e.senderFrame?.url || '')) throw new Error('Not allowed'); listener = e.sender; };
  ipcMain.handle('tawny:dmodels-state', e => { ok(e); return diarizeModelState(bundledDir()); });
  ipcMain.handle('tawny:dmodels-download', e => { ok(e); void downloadDiarize(bundledDir()); return diarizeModelState(bundledDir()); });
  ipcMain.handle('tawny:dmodels-cancel', async e => { ok(e); await cancelDiarize(bundledDir()); return diarizeModelState(bundledDir()); });
  ipcMain.handle('tawny:dmodels-import', async e => {
    ok(e);
    const win = BrowserWindow.fromWebContents(e.sender);
    const opts = { title: t('models.importDiarize'), properties: ['openFile', 'multiSelections'] as ('openFile' | 'multiSelections')[], filters: [{ name: t('models.diarizeFilter'), extensions: ['onnx'] }] };
    const pick = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
    const r = pick.canceled || !pick.filePaths.length ? null : await importDiarize(bundledDir(), pick.filePaths);
    return { result: r, state: diarizeModelState(bundledDir()) };
  });
  // Mở app: tải tiếp lượt người dùng đã bấm mà chưa xong
  if (readIntents(modelsRoot()).diarize.includes(INTENT_ID)) {
    if (diarizeModelState(bundledDir()).state === 'ready') dropIntent(modelsRoot(), 'diarize', INTENT_ID);
    else void downloadDiarize(bundledDir());
  }
}
