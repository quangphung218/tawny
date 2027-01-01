import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { access, mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { app, ipcMain, type WebContents } from 'electron';
import { childEnv, devEnv } from './launch-guard.js';
import { trackServer } from './server-pids.js';
import { cleanAnswer, parseAsk, requestBody, type TranslateAsk } from './translate-text.js';
import { stopProc } from './whisper.js';
import { HOST, portFree } from './whisper-port.js';

/* =====================================================================
   DỊCH TRỰC TIẾP TRÊN MÁY (#287): llama-server của llama.cpp (scripts/fetch-llama.sh → resources/llama) chạy model Hy-MT3.
   Hai việc giữ server: 'live' là dịch trong lúc ghi, 'note' là dịch lời thoại của ghi chú sau cuộc họp. Renderer gọi translate-start khi bắt đầu
   một việc, translate-stop khi xong; không còn việc nào thì server dừng. Không tin riêng renderer: hết ghi thì bỏ 'live' (translateRec), không có
   câu nào trong NOTE_IDLE_MS thì bỏ 'note'; renderer mất, xoá dữ liệu và thoát app đều dừng server.
   Server chỉ nghe trên 127.0.0.1, cổng và key mới mỗi lần chạy. Key đi qua biến môi trường nên không hiện trong danh sách tiến trình.
   Server thoát giữa chừng: câu sau chạy lại, tối đa MAX_CRASHES lần mỗi lần bật. Mọi lỗi trả về '' và renderer giữ câu gốc.
   ===================================================================== */
const BIN_NAME = process.platform === 'win32' ? 'llama-server.exe' : 'llama-server';
const READY_MS = 60_000;
const MAX_CRASHES = 3;
/** Một câu lâu hơn chừng này thì renderer đã bỏ (LATE_MS ở src/transcript/translate.ts) */
const ANSWER_MS = 10_000;
/** Câu của việc 'note': máy không có GPU cần tới 10 giây cho một câu dài (đo trên M2 chỉ dùng CPU, #287) */
const NOTE_ANSWER_MS = 30_000;
/** Việc 'note' không gửi câu nào lâu chừng này: trang đã nạp lại hay bị lỗi, server không được chạy tiếp */
export const NOTE_IDLE_MS = 60_000;
export type TranslateFor = 'live' | 'note';
/** Ngữ cảnh: danh sách tên, 5 câu trước và câu dài nhất chỉ cần dưới 1500 token. Giữ nhỏ để đỡ RAM. */
const CTX = 2048;

const llamaRoot = () => (app.isPackaged ? path.join(process.resourcesPath, 'llama') : path.join(app.getAppPath(), 'resources', 'llama'));
/** Số luồng CPU: chừa phần lớn cho whisper và cuộc họp. Mac chạy model trên GPU nên gần như không dùng tới. */
export const threadsFor = (cores: number) => Math.max(1, Math.min(4, Math.floor(cores / 2)));
export function llamaArgs(model: string, port: number, threads: number): string[] {
  return ['-m', model, '--host', HOST, '--port', String(port), '-c', String(CTX), '-np', '1', '-b', '512', '-ub', '512', '-t', String(threads), '-tb', String(threads), '--threads-http', '2',
    '--poll', '0', '--cache-ram', '0', '--no-slots', '--no-ui', '--offline'];
}

interface Server { proc: ChildProcess; base: string; key: string; model: string }
let bin = '';
let modelFile: () => Promise<string> = async () => '';
let server: Server | null = null;
/** Các việc đang cần server. turn đổi mỗi lần server được bật hay dừng: lượt khởi động của lần trước không được dùng cho lần sau */
const want = new Set<TranslateFor>(); let idle: ReturnType<typeof setTimeout> | null = null; let turn = 0; let crashes = 0; let quitting = false;
let starting: Promise<boolean> | null = null; let stopping: Promise<void> | null = null;
const jobs = new Map<string, AbortController>();

const running = (s: Server | null): s is Server => !!s && s.proc.exitCode === null && s.proc.signalCode === null;
/** App có llama-server. Không có (chưa build lúc dev) thì renderer không hiện nút dịch */
export const translateAvailable = () => !!bin;
export const translateRunning = () => running(server);
/** Server đang mở file model này (Windows không xoá được file đang mở) */
export const translateUses = (file: string) => running(server) && server.model === file;

async function launch(mine: number): Promise<boolean> {
  const model = await modelFile(); const port = model && bin ? await portFree(0) : 0;
  if (!port) return false;
  const file = path.join(app.getPath('userData'), 'logs', 'llama-server.log');
  // Ghi nối (cờ 'a') sau khi làm rỗng: Xoá toàn bộ dữ liệu cắt file về 0 byte trong lúc server còn mở nó
  const ok = await mkdir(path.dirname(file), { recursive: true }).then(() => writeFile(file, '')).then(() => true, () => false);
  if (!want.size || quitting || mine !== turn) return false;
  const key = randomBytes(24).toString('hex');
  const args = llamaArgs(model, port, threadsFor(os.availableParallelism()));
  const proc = spawn(bin, args, { cwd: path.dirname(bin), env: childEnv({ LLAMA_API_KEY: key }), stdio: ['ignore', ok ? 'pipe' : 'ignore', ok ? 'pipe' : 'ignore'], windowsHide: true });
  const s: Server = { proc, base: `http://${HOST}:${port}`, key, model }; server = s; trackServer(proc, bin, args);
  if (ok) { const log = createWriteStream(file, { flags: 'a' }); log.on('error', () => {}); proc.stdout?.pipe(log, { end: false }); proc.stderr?.pipe(log, { end: false }); proc.once('close', () => log.end()); }
  proc.on('error', err => console.error(`[tawny] llama-server: ${err.message}`));
  proc.on('exit', (code, signal) => {
    if (server === s) server = null;
    if (want.size && mine === turn && !quitting) { crashes++; console.error(`[tawny] llama-server exited (code ${code}, signal ${signal})`); }
  });
  try { if (proc.pid) os.setPriority(proc.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* không đổi được thì thôi */ }
  for (const until = Date.now() + READY_MS; Date.now() < until && proc.pid && running(s) && mine === turn; await new Promise(r => setTimeout(r, 50))) {
    // /health trả 503 lúc còn nạp model
    if (await fetch(s.base + '/health', { signal: AbortSignal.timeout(2000) }).then(async r => { await r.body?.cancel(); return r.ok; }, () => false)) return mine === turn;
  }
  if (running(s)) await stopProc(proc);
  return false;
}
async function ensure(): Promise<boolean> {
  const mine = turn;
  while (stopping) await stopping;
  if (!want.size || quitting || mine !== turn) return false;
  if (starting) return starting;
  if (running(server)) return true;
  if (crashes >= MAX_CRASHES) return false;
  starting = launch(mine).catch(() => false).finally(() => { starting = null; });
  return starting;
}

function noteAlive() {
  if (idle) clearTimeout(idle); idle = null;
  if (want.has('note')) { idle = setTimeout(() => { void stopTranslate('note'); }, NOTE_IDLE_MS); idle.unref(); }
}
/** Bật dịch cho một việc: nạp model trước câu đầu. false khi không chạy được. */
export function startTranslate(who: TranslateFor = 'live'): Promise<boolean> {
  if (!want.size) turn++;
  if (!want.has(who)) { want.add(who); crashes = 0; }
  noteAlive(); return ensure();
}
/** Một việc không cần dịch nữa; thiếu who là mọi việc. Không còn việc nào thì huỷ mọi câu đang dịch và tắt server; xong khi tiến trình đã thoát */
export function stopTranslate(who?: TranslateFor): Promise<void> {
  if (who) want.delete(who); else want.clear();
  noteAlive(); if (want.size) return Promise.resolve();
  turn++;
  for (const c of jobs.values()) c.abort();
  const wait = starting; const s = server; const before = stopping;
  if (!wait && !running(s)) return before || Promise.resolve();
  const p: Promise<void> = (async () => { await before; if (running(s)) await stopProc(s.proc); await wait; })().finally(() => { if (stopping === p) stopping = null; });
  stopping = p; return p;
}
export function quitTranslate(): Promise<void> { quitting = true; return stopTranslate(); }
export function killTranslateNow() { quitting = true; try { server?.proc.kill('SIGKILL'); } catch { /* đã thoát */ } }
let recording = false;
/** Trạng thái ghi vừa đổi (tawny:rec-state): hết ghi thì việc 'live' không được còn giữ server */
export function translateRec(active: boolean) { if (recording && !active) void stopTranslate('live'); recording = active; }

async function answer(a: TranslateAsk, signal: AbortSignal): Promise<string | null> {
  if (!(await ensure()) || !running(server) || signal.aborted) return null;
  const { base, key } = server;
  const res = await fetch(base + '/v1/chat/completions', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` }, body: JSON.stringify(requestBody(a)), signal: AbortSignal.any([signal, AbortSignal.timeout(a.note ? NOTE_ANSWER_MS : ANSWER_MS)]) });
  if (!res.ok) { await res.body?.cancel(); return null; }
  const c = ((await res.json()) as any)?.choices?.[0];
  // Hết số token tối đa: câu dịch bị cắt giữa chừng
  return c?.finish_reason === 'length' ? '' : cleanAnswer(c?.message?.content, a);
}
/** Dịch một câu. '' khi model trả câu không dùng được: hỏi lại cũng vậy. null khi chưa có câu trả lời (server không chạy, hết giờ, bị huỷ): thử lại sau được */
export async function translateLine(raw: unknown, owner = 0): Promise<string | null> {
  const a = parseAsk(raw); if (!a) return '';
  noteAlive();
  const id = `${owner}:${a.id}`; const ctrl = new AbortController(); jobs.set(id, ctrl);
  try { return await answer(a, ctrl.signal); } catch { return null; } finally { if (jobs.get(id) === ctrl) jobs.delete(id); }
}

/** model: đường dẫn file model đã tải, '' khi chưa có (whisper-download.ts translateModelFile) */
export async function setupTranslate(isAppUrl: (url: string) => boolean, model: () => Promise<string>) {
  const override = devEnv('TAWNY_LLAMA_BIN'); const file = override || path.join(llamaRoot(), 'bin', BIN_NAME);
  modelFile = async () => devEnv('TAWNY_LLAMA_MODEL') || model();
  bin = override !== 'off' && (await access(file).then(() => true, () => false)) ? file : '';
  const ok = (e: { senderFrame: Electron.WebFrameMain | null; sender: WebContents }) => isAppUrl(e.senderFrame?.url || '');
  const who = (v: unknown): TranslateFor => (v === 'note' ? 'note' : 'live');
  ipcMain.handle('tawny:translate-start', (e, w: unknown) => (ok(e) ? startTranslate(who(w)) : false));
  ipcMain.handle('tawny:translate-line', (e, a: unknown) => (ok(e) ? translateLine(a, e.sender.id) : null));
  ipcMain.on('tawny:translate-abort', (e, id: unknown) => { if (ok(e)) jobs.get(`${e.sender.id}:${String(id)}`)?.abort(); });
  ipcMain.on('tawny:translate-stop', (e, w: unknown) => { if (ok(e)) void stopTranslate(who(w)); });
}
