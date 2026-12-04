import { existsSync, mkdirSync, readFileSync, rmSync, statfsSync } from 'node:fs';
import path from 'node:path';
import { ipcMain, net, type WebContents } from 'electron';
import { devEnv } from './launch-guard.js';
import { bundledModel, restartWhisper, saveSelection, userModelDir, whisperModelPath } from './whisper.js';
import { CATALOG, DownloadError, downloadModel, fileState, parseCatalog, type WhisperModel } from './whisper-models.js';

/* =====================================================================
   QUẢN LÝ MODEL WHISPER (#56): liệt kê, tải nền (tạm dừng, tiếp tục, huỷ), xoá, chọn model cho whisper-server.
   File nằm ở <userData>/models/whisper; model đóng gói trong app vẫn dùng được và không xoá được.
   Mỗi model chỉ có một lượt tải (bấm Tải hai lần dùng chung lượt đang chạy). Tiến độ gửi qua 'tawny:wmodels-progress'.
   ===================================================================== */
export type ModelRow = WhisperModel & { state: 'none' | 'partial' | 'ready' | 'downloading'; have: number; total: number; active: boolean; error?: string };
export interface ModelsList { models: ModelRow[]; bundled: { file: string; active: boolean } | null; free: number | null; dir: string }

/** TAWNY_WHISPER_CATALOG (dev, e2e): đường dẫn file JSON danh mục thay thế; bản đóng gói bỏ qua */
function catalog(): WhisperModel[] {
  const f = devEnv('TAWNY_WHISPER_CATALOG');
  if (!f) return CATALOG;
  try { return parseCatalog(JSON.parse(readFileSync(f, 'utf8'))); } catch { return []; }
}
const byId = (id: unknown) => catalog().find(m => m.id === id);

type Job = { ctrl: AbortController; promise: Promise<void>; have: number; total: number; error?: string };
const jobs = new Map<string, Job>();
const errors = new Map<string, string>();
let listener: WebContents | null = null;
function emit(id: string, extra: Partial<ModelRow> = {}) {
  if (!listener || listener.isDestroyed()) return;
  const m = byId(id); if (!m) return;
  listener.send('tawny:wmodels-progress', rowOf(m, extra));
}

function rowOf(m: WhisperModel, extra: Partial<ModelRow> = {}): ModelRow {
  const dir = userModelDir();
  const j = jobs.get(m.id);
  const f = fileState(dir, m, path.join);
  const active = whisperModelPath() === path.join(dir, m.file);
  if (j) return { ...m, state: 'downloading', have: j.have, total: j.total, active, ...extra };
  const err = errors.get(m.id);
  return { ...m, state: f.state, have: f.have, total: f.state === 'ready' ? f.have : 0, active, ...(err ? { error: err } : {}), ...extra };
}

export function listModels(): ModelsList {
  const dir = userModelDir();
  let free: number | null = null;
  try { mkdirSync(dir, { recursive: true }); const s = statfsSync(dir); free = Number(s.bavail) * Number(s.bsize); } catch { /* không đọc được dung lượng trống */ }
  const b = bundledModel();
  return { models: catalog().map(m => rowOf(m)), bundled: b ? { file: path.basename(b), active: whisperModelPath() === b } : null, free, dir };
}

/** Bắt đầu hay tiếp tục tải (từ `.part` có sẵn). Đang tải thì trả lượt đang chạy. */
export function startDownload(id: unknown, fetchImpl: typeof fetch = (u, i) => net.fetch(String(u), i as any)): Promise<void> | null {
  const m = byId(id); if (!m) return null;
  const running = jobs.get(m.id); if (running) return running.promise;
  const dir = userModelDir(); mkdirSync(dir, { recursive: true });
  const dest = path.join(dir, m.file);
  if (existsSync(dest)) return Promise.resolve();
  errors.delete(m.id);
  const ctrl = new AbortController();
  let last = 0;
  const job: Job = { ctrl, have: 0, total: 0, promise: Promise.resolve() };
  job.promise = downloadModel({ url: m.url, dest, sha256: m.sha256, fetch: fetchImpl, signal: ctrl.signal,
    onProgress: (have, total) => { job.have = have; job.total = total; const now = Date.now(); if (now - last > 250 || have === total) { last = now; emit(m.id); } } })
    .catch((e: unknown) => { if (!(e instanceof DownloadError && e.kind === 'aborted')) errors.set(m.id, e instanceof DownloadError ? e.kind : 'network'); })
    .finally(() => { jobs.delete(m.id); emit(m.id); });
  jobs.set(m.id, job);
  emit(m.id);
  return job.promise;
}
/** Tạm dừng: dừng lượt tải, giữ `.part` để tiếp tục sau (kể cả sau khi mở lại app) */
export async function pauseDownload(id: unknown) { const j = jobs.get(String(id)); if (!j) return; j.ctrl.abort(); await j.promise; }
/** Huỷ: dừng và xoá `.part` */
export async function cancelDownload(id: unknown) {
  const m = byId(id); if (!m) return;
  await pauseDownload(m.id);
  rmSync(path.join(userModelDir(), m.file + '.part'), { force: true }); errors.delete(m.id); emit(m.id);
}
/** Xoá model đã tải. Không xoá model whisper-server đang dùng (Windows không xoá được file đang mở) hay đang tải. */
export function removeModel(id: unknown): 'ok' | 'active' | 'busy' | 'missing' {
  const m = byId(id); if (!m) return 'missing';
  if (jobs.has(m.id)) return 'busy';
  const f = path.join(userModelDir(), m.file);
  if (whisperModelPath() === f) return 'active';
  rmSync(f, { force: true }); rmSync(f + '.part', { force: true }); errors.delete(m.id);
  return 'ok';
}
/** Dùng model đã tải (id) hay model đóng gói ('bundled'): lưu lựa chọn rồi chạy lại whisper-server cùng cổng, cùng đường dẫn. */
export async function useModel(id: unknown): Promise<'ok' | 'missing' | 'no-server'> {
  let file = ''; let full = '';
  if (id === 'bundled') { full = bundledModel(); if (!full) return 'missing'; }
  else { const m = byId(id); if (!m) return 'missing'; full = path.join(userModelDir(), m.file); if (!existsSync(full)) return 'missing'; file = m.file; }
  saveSelection(file);
  return (await restartWhisper(full)) ? 'ok' : 'no-server';
}
/** Xoá toàn bộ dữ liệu (#93): dừng mọi lượt tải (giữ `.part` và model đã tải: không phải dữ liệu cá nhân), bỏ lựa chọn model,
    quay về model đóng gói. */
export function wipeModelChoice() {
  for (const j of jobs.values()) j.ctrl.abort();
  saveSelection('');
  const b = bundledModel();
  if (b && whisperModelPath() && whisperModelPath() !== b) void restartWhisper(b);
}

export function setupWhisperModels(isAppUrl: (url: string) => boolean) {
  const ok = (e: Electron.IpcMainInvokeEvent) => { if (!isAppUrl(e.senderFrame?.url || '')) throw new Error('Not allowed'); listener = e.sender; };
  ipcMain.handle('tawny:wmodels-list', e => { ok(e); return listModels(); });
  ipcMain.handle('tawny:wmodels-download', (e, id: unknown) => { ok(e); void startDownload(id); return listModels(); });
  ipcMain.handle('tawny:wmodels-pause', async (e, id: unknown) => { ok(e); await pauseDownload(id); return listModels(); });
  ipcMain.handle('tawny:wmodels-cancel', async (e, id: unknown) => { ok(e); await cancelDownload(id); return listModels(); });
  ipcMain.handle('tawny:wmodels-remove', (e, id: unknown) => { ok(e); return { result: removeModel(id), list: listModels() }; });
  ipcMain.handle('tawny:wmodels-use', async (e, id: unknown) => { ok(e); return { result: await useModel(id), list: listModels() }; });
}
