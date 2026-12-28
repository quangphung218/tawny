import { existsSync, mkdirSync, readFileSync, rmSync, statfsSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { BrowserWindow, dialog, ipcMain, net, type WebContents } from 'electron';
import { t } from './i18n.js';
import { devEnv } from './launch-guard.js';
import { addIntent, clearIntents, dropIntent, keepIntent, readIntents } from './model-intent.js';
import { bundledModel, restartWhisper, saveSelection, userModelDir, whisperModelPath } from './whisper.js';
import { releaseLiveModel, startLiveWhisper } from './whisper-live.js';
import { stopTranslate, translateAvailable, translateUses } from './translate.js';
import { CATALOG, downloadModel, errorKind, fileState, importModelFile, isModelFile, parseCatalog, TRANSLATE_MODEL, type ImportResult, type WhisperModel } from './whisper-models.js';

/* =====================================================================
   QUẢN LÝ MODEL WHISPER (#56): liệt kê, tải nền (tạm dừng, tiếp tục, huỷ), xoá, chọn model cho whisper-server.
   File nằm ở <userData>/models/whisper; model đóng gói trong app vẫn dùng được và không xoá được.
   Mỗi model chỉ có một lượt tải (bấm Tải hai lần dùng chung lượt đang chạy). Tiến độ gửi qua 'tawny:wmodels-progress'.
   Bản cài không có model (#56): tải xong model đầu tiên thì tự dùng; lượt tải dở người dùng đã bấm thì mở app tải tiếp
   (model-intent.ts), Tạm dừng thì không.
   Mất mạng hay 15 giây không có byte mới (#321): dòng model báo partial kèm error, rồi tự thử lại tới khi có byte mới. Lượt tự thử
   (Job.quiet) không báo "đang tải" khi chưa có byte nào.
   Model dịch (#287) dùng chung trình tải này, là dòng `translate` riêng: không bao giờ là model của whisper-server.
   ===================================================================== */
export type ModelRow = WhisperModel & { state: 'none' | 'partial' | 'ready' | 'downloading'; have: number; total: number; active: boolean; error?: string };
/** ready: whisper-server đã có model để chạy (chưa có thì renderer xếp ghi chú vào hàng chờ) */
export interface ModelsList { models: ModelRow[]; bundled: { file: string; active: boolean } | null; free: number | null; dir: string; ready: boolean; translate: ModelRow | null }
/** Thư mục chung của mọi model tải về (<userData>/models), nơi có downloads.json */
const modelsRoot = () => path.dirname(userModelDir());

/** TAWNY_WHISPER_CATALOG (dev, e2e): đường dẫn file JSON danh mục thay thế, có thể có một mục kind: 'translate'; bản đóng gói bỏ qua */
function everyModel(): WhisperModel[] {
  const f = devEnv('TAWNY_WHISPER_CATALOG');
  if (!f) return [...CATALOG, TRANSLATE_MODEL];
  try { return parseCatalog(JSON.parse(readFileSync(f, 'utf8'))); } catch { return []; }
}
const catalog = () => everyModel().filter(m => !m.kind);
const translateModel = () => (translateAvailable() ? everyModel().find(m => m.kind === 'translate') : undefined);
const byId = (id: unknown) => everyModel().find(m => m.id === id);
const dirOf = (m: WhisperModel) => (m.kind ? path.join(modelsRoot(), m.kind) : userModelDir());
/** File model dịch đã tải xong, '' khi chưa có */
export async function translateModelFile(): Promise<string> {
  const m = translateModel(); const f = m ? path.join(dirOf(m), m.file) : '';
  return f && (await stat(f).then(s => s.size > 0, () => false)) ? f : '';
}

type Job = { ctrl: AbortController; promise: Promise<void>; have: number; total: number; quiet: boolean };
const jobs = new Map<string, Job>();
/** Không nhận được byte nào trong chừng này thì coi như bị dừng */
export const STALL_MS = 15_000;
/** Chờ bao lâu trước lần tự thử lại thứ 1, 2, 3…; các lần sau dùng số cuối */
const RETRY_MS = [2000, 4000, 8000, 15_000];
const retries = new Map<string, { n: number; timer?: ReturnType<typeof setTimeout> }>();
function dropRetry(id: string) { clearTimeout(retries.get(id)?.timer); retries.delete(id); }
function retryLater(id: string, fetchImpl: typeof fetch, idleMs: number) {
  const r = retries.get(id) || { n: 0 }; clearTimeout(r.timer);
  r.timer = setTimeout(() => { void launch(id, fetchImpl, true, idleMs); }, RETRY_MS[Math.min(r.n, RETRY_MS.length - 1)]);
  r.timer.unref?.(); r.n++; retries.set(id, r);
}
const errors = new Map<string, string>();
let listener: WebContents | null = null;
function emit(id: string, extra: Partial<ModelRow> = {}) {
  if (!listener || listener.isDestroyed()) return;
  const m = byId(id); if (!m) return;
  listener.send('tawny:wmodels-progress', rowOf(m, extra));
}

function rowOf(m: WhisperModel, extra: Partial<ModelRow> = {}): ModelRow {
  const dir = dirOf(m);
  const j = jobs.get(m.id);
  const f = fileState(dir, m, path.join);
  const own = path.join(dir, m.file); const active = m.kind ? translateUses(own) : whisperModelPath() === own;
  if (j && !j.quiet) return { ...m, state: 'downloading', have: j.have, total: j.total, active, ...extra };
  const err = errors.get(m.id);
  return { ...m, state: f.state, have: f.have, total: f.state === 'ready' ? f.have : 0, active, ...(err ? { error: err } : {}), ...extra };
}

export function listModels(): ModelsList {
  const dir = userModelDir();
  let free: number | null = null;
  try { mkdirSync(dir, { recursive: true }); const s = statfsSync(dir); free = Number(s.bavail) * Number(s.bsize); } catch { /* không đọc được dung lượng trống */ }
  const b = bundledModel(); const tr = translateModel();
  return { models: catalog().map(m => rowOf(m)), bundled: b ? { file: path.basename(b), active: whisperModelPath() === b } : null, free, dir, ready: !!whisperModelPath(), translate: tr ? rowOf(tr) : null };
}

/* Tải xong khi app chưa có model nào: dùng luôn model đó. Nối tiếp nhau để hai lượt xong cùng lúc chỉ lượt xong trước được dùng
   (lượt sau thấy whisperModelPath() đã có). */
let autoUse: Promise<unknown> = Promise.resolve();
function useIfNone(id: string) {
  autoUse = autoUse.then(async () => { if (!whisperModelPath()) await useModel(id); }).catch(() => {});
  return autoUse;
}

const netFetch: typeof fetch = (u, i) => net.fetch(String(u), i as any);
/** Bắt đầu hay tiếp tục tải (từ `.part` có sẵn). Đang tải thì trả lượt đang chạy. */
export function startDownload(id: unknown, fetchImpl: typeof fetch = netFetch, idleMs = STALL_MS): Promise<void> | null { return launch(id, fetchImpl, false, idleMs); }
/** quiet: lượt tự thử lại, giữ trạng thái lỗi cũ tới khi có byte mới. Người dùng bấm Thử lại lúc đó thì hiện là đang tải. */
function launch(id: unknown, fetchImpl: typeof fetch, quiet: boolean, idleMs: number): Promise<void> | null {
  const m = byId(id); if (!m) return null;
  const running = jobs.get(m.id);
  if (running) { if (running.quiet && !quiet) { running.quiet = false; errors.delete(m.id); emit(m.id); } return running.promise; }
  if (quiet) clearTimeout(retries.get(m.id)?.timer); else dropRetry(m.id);
  const dir = dirOf(m); const dest = path.join(dir, m.file);
  if (existsSync(dest)) { dropRetry(m.id); return Promise.resolve(); }
  if (!quiet) errors.delete(m.id);
  addIntent(modelsRoot(), 'whisper', m.id);
  const ctrl = new AbortController();
  let last = 0; let seen = -1;
  const job: Job = { ctrl, have: fileState(dir, m, path.join).have, total: 0, quiet, promise: Promise.resolve() };
  job.promise = (async () => {
    mkdirSync(dir, { recursive: true });
    await downloadModel({ url: m.url, dest, sha256: m.sha256, fetch: fetchImpl, signal: ctrl.signal, idleMs,
      onProgress: (have, total) => {
        job.have = have; job.total = total;
        // Lần gọi đầu của mỗi request chỉ là header, chưa có byte mới
        const fresh = seen >= 0 && have > seen; seen = have;
        const back = fresh && job.quiet;
        if (fresh) { retries.delete(m.id); if (back) { job.quiet = false; errors.delete(m.id); } }
        const now = Date.now(); if (back || now - last > 250 || have === total) { last = now; emit(m.id); }
      } });
  })()
    .then(async () => { dropRetry(m.id); errors.delete(m.id); dropIntent(modelsRoot(), 'whisper', m.id); jobs.delete(m.id); if (!m.kind) await useIfNone(m.id); })
    .catch((e: unknown) => {
      const kind = errorKind(e);
      if (!keepIntent(kind)) dropIntent(modelsRoot(), 'whisper', m.id);
      if (kind !== 'aborted') errors.set(m.id, kind);
      if (kind === 'network' || kind === 'stalled') retryLater(m.id, fetchImpl, idleMs); else dropRetry(m.id);
    })
    .finally(() => { jobs.delete(m.id); emit(m.id); });
  jobs.set(m.id, job);
  emit(m.id);
  return job.promise;
}
/** Tạm dừng: dừng lượt tải, giữ `.part` để tiếp tục khi bấm Tiếp tục; mở lại app không tự tải tiếp */
export async function pauseDownload(id: unknown) {
  if (typeof id === 'string') { dropIntent(modelsRoot(), 'whisper', id); dropRetry(id); }
  const j = jobs.get(String(id)); if (j) { j.ctrl.abort(); await j.promise; }
  // Đang chờ tự thử lại: từ đây là tạm dừng, không còn là lỗi
  if (errors.delete(String(id))) emit(String(id));
}
/** Huỷ: dừng và xoá `.part` */
export async function cancelDownload(id: unknown) {
  const m = byId(id); if (!m) return;
  errors.delete(m.id); // trước pauseDownload: chỉ báo renderer một lần, ở dưới
  await pauseDownload(m.id);
  rmSync(path.join(dirOf(m), m.file + '.part'), { force: true }); emit(m.id);
}
/** Bấm Xoá model dịch: việc dịch sau cuộc họp nhường, bản đang ghi thì không (removeModel trả 'active') */
export async function freeModel(id: unknown) { if (byId(id)?.kind === 'translate') await stopTranslate('note'); }
/** Xoá model đã tải. Không xoá model whisper-server đang dùng (Windows không xoá được file đang mở) hay đang tải. */
export function removeModel(id: unknown): 'ok' | 'active' | 'busy' | 'missing' {
  const m = byId(id); if (!m) return 'missing';
  if (jobs.has(m.id)) return 'busy';
  dropRetry(m.id);
  const f = path.join(dirOf(m), m.file);
  if (whisperModelPath() === f || translateUses(f)) return 'active';
  rmSync(f, { force: true }); rmSync(f + '.part', { force: true }); errors.delete(m.id);
  return 'ok';
}
/** Dùng model đã tải (id) hay model đóng gói ('bundled'): lưu lựa chọn rồi chạy lại whisper-server cùng cổng, cùng đường dẫn. */
export async function useModel(id: unknown): Promise<'ok' | 'missing' | 'no-server'> {
  let file = ''; let full = '';
  if (id === 'bundled') { full = bundledModel(); if (!full) return 'missing'; }
  else { const m = catalog().find(x => x.id === id); if (!m) return 'missing'; full = path.join(userModelDir(), m.file); if (!existsSync(full)) return 'missing'; file = m.file; }
  saveSelection(file);
  return (await restartWhisper(full)) ? 'ok' : 'no-server';
}
/** Model nhanh cho lời thoại trực tiếp (#330): model nên dùng (nhỏ) đã tải, khi nó nhỏ hơn model đang chọn. Không có thì ''. */
export async function liveModel(): Promise<string> {
  const active = whisperModelPath(); const m = catalog().find(x => x.recommended);
  if (!active || !m) return '';
  const file = path.join(userModelDir(), m.file);
  const size = (f: string) => stat(f).then(s => s.size, () => 0);
  const [small, now] = await Promise.all([size(file), size(active)]);
  return small && small < now ? file : '';
}

/** Kết quả nhập file model (#129). used: app vừa chuyển sang dùng model này (trước đó chưa có model nào); busy: đang nhập
    hay model này đang tải; canceled: người dùng đóng hộp chọn file */
export type ImportReply = { result: ImportResult['result'] | 'busy' | 'canceled'; file: string; used: boolean };
let importing = false;
/** Nhập một file model whisper từ đĩa (máy không có mạng, #129). Tên có trong danh mục thì SHA-256 phải khớp; file ggml-*.bin
    ngoài danh mục vẫn nhận (whisper-server chạy được mọi model ggml). Chép xong: bỏ lượt tải dở của model đó, chưa có model nào
    thì dùng luôn. */
export async function importModel(src: string): Promise<ImportReply> {
  const cat = catalog();
  const named = cat.find(m => m.file === path.basename(src));
  if (importing || (named && jobs.has(named.id) && !jobs.get(named.id)!.quiet)) return { result: 'busy', file: path.basename(src), used: false };
  importing = true;
  try {
    // Máy mất mạng: lượt tự thử lại không chặn nhập file, và không ghi vào cùng model lúc đang chép
    const waiting = named && (retries.has(named.id) || jobs.has(named.id));
    const err = named && errors.get(named.id);
    if (waiting) await pauseDownload(named.id);
    const dir = userModelDir(); mkdirSync(dir, { recursive: true });
    const r = await importModelFile(src, dir, cat, isModelFile);
    if (r.result !== 'ok') { if (waiting && err) errors.set(named.id, err); if (waiting) void launch(named.id, netFetch, true, STALL_MS); return { ...r, used: false }; }
    const m = cat.find(x => x.file === r.file);
    // Tên lạ mà trùng SHA một model đang tải: file đã đủ, dừng lượt tải và bỏ `.part`
    if (m) { await cancelDownload(m.id); dropIntent(modelsRoot(), 'whisper', m.id); }
    const full = path.join(dir, r.file);
    let used = false;
    autoUse = autoUse.then(async () => {
      if (whisperModelPath()) return;
      saveSelection(r.file); used = true;
      await restartWhisper(full);
    }).catch(() => {});
    await autoUse;
    // Sự kiện của cancelDownload ở trên (chưa dùng) có thể tới renderer sau câu trả lời: gửi thêm trạng thái cuối
    if (used && m) emit(m.id);
    return { ...r, used };
  } finally { importing = false; }
}

/** Xoá toàn bộ dữ liệu (#93): dừng mọi lượt tải (giữ `.part` và model đã tải: không phải dữ liệu cá nhân), bỏ lựa chọn model,
    quay về model đóng gói. */
export function wipeModelChoice() {
  for (const id of [...retries.keys()]) dropRetry(id);
  for (const j of jobs.values()) j.ctrl.abort();
  errors.clear(); // không còn lượt thử lại nào: đừng báo sẽ tự tải tiếp
  // Lần mở sau không tự tải lại model người dùng đã bỏ
  try { clearIntents(modelsRoot()); } catch { /* không xoá được thì thôi */ }
  saveSelection('');
  const b = bundledModel();
  if (b && whisperModelPath() && whisperModelPath() !== b) void restartWhisper(b);
}

/** Mở app: tải tiếp lượt chưa xong còn trong downloads.json (người dùng bấm Tải, hay màn chào tự tải, #321). Không bắt đầu lượt mới. */
export function resumeDownloads(fetchImpl?: typeof fetch) {
  for (const id of readIntents(modelsRoot()).whisper) {
    const m = byId(id);
    if (!m || fileState(dirOf(m), m, path.join).state === 'ready') { dropIntent(modelsRoot(), 'whisper', id); continue; }
    void startDownload(m.id, fetchImpl);
  }
}

export function setupWhisperModels(isAppUrl: (url: string) => boolean) {
  const ok = (e: Electron.IpcMainInvokeEvent) => { if (!isAppUrl(e.senderFrame?.url || '')) throw new Error('Not allowed'); listener = e.sender; };
  ipcMain.handle('tawny:wmodels-list', e => { ok(e); return listModels(); });
  ipcMain.handle('tawny:wmodels-download', (e, id: unknown) => { ok(e); void startDownload(id); return listModels(); });
  ipcMain.handle('tawny:wmodels-pause', async (e, id: unknown) => { ok(e); await pauseDownload(id); return listModels(); });
  ipcMain.handle('tawny:wmodels-cancel', async (e, id: unknown) => { ok(e); await cancelDownload(id); return listModels(); });
  ipcMain.handle('tawny:wmodels-remove', async (e, id: unknown) => { ok(e); const m = byId(id); if (m) await releaseLiveModel(path.join(dirOf(m), m.file)); await freeModel(id); return { result: removeModel(id), list: listModels() }; });
  ipcMain.handle('tawny:wmodels-use', async (e, id: unknown) => { ok(e); return { result: await useModel(id), list: listModels() }; });
  // Lời thoại trực tiếp khi model đang chọn không theo kịp (#330): địa chỉ server model nhanh, '' khi không có
  ipcMain.handle('tawny:whisper-live', async e => { ok(e); return startLiveWhisper(await liveModel()); });
  ipcMain.handle('tawny:wmodels-import', async e => {
    ok(e);
    const win = BrowserWindow.fromWebContents(e.sender);
    const opts = { title: t('models.importWhisper'), properties: ['openFile'] as 'openFile'[], filters: [{ name: t('models.whisperFilter'), extensions: ['bin'] }] };
    const pick = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
    const src = pick.canceled ? '' : pick.filePaths[0] || '';
    const reply: ImportReply = src ? await importModel(src) : { result: 'canceled', file: '', used: false };
    return { ...reply, list: listModels() };
  });
  resumeDownloads();
}
