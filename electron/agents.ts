import { randomUUID } from 'node:crypto';
import { appendFileSync, mkdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { userInfo } from 'node:os';
import path from 'node:path';
import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import {
  agentText, baseEnv, BUILTIN_AGENTS, buildArgs, commandOk, commonDirs, diffSnapshots, findOnPath, loginArgv, loginPath, posixShell,
  readVersion, snapshot, splitTemplate, startAgent, type AgentDef, type Changed, type RunHandle, type RunKind,
} from './agent-runner.js';
import { cliDef, CLI_ENABLED, CLI_LLMS, cliModelOk, cliPrompt, parseMessages, runCliLlm, type CliLlmResult } from './cli-llm.js';
import { t } from './i18n.js';
import { devEnv } from './launch-guard.js';
import { stopJobsOf } from './window-life.js';

/* Agent trên máy (#55): IPC tawny:agents, kho cấu hình userData/agents.json, log userData/logs/agent.log.

   Cái gì được chạy do tiến trình chính quyết, không do renderer:
   - Lệnh tự thêm chỉ vào kho sau khi người dùng bấm Lưu trên hộp thoại native hiện đúng lệnh đó. Trang bị chèn mã không bấm được
     hộp native nên không tự thêm lệnh được.
   - Thư mục làm việc chỉ là thư mục người dùng đã chọn qua hộp chọn thư mục native (dirs trong kho).
   - Cảnh báo lần chạy đầu là hộp native; đồng ý thì ghi warned vào kho.
   Kho nằm ở userData, không trong localStorage: file sao lưu (src/data/backup.ts) không mang lệnh hay cờ đồng ý từ máy khác sang.
   Log chỉ ghi agent, tên lệnh, thư mục, mã thoát, thời gian; không ghi prompt hay output (nội dung cuộc họp). */

interface Store { custom: AgentDef[]; dirs: string[]; warned: boolean }
const storeFile = () => path.join(app.getPath('userData'), 'agents.json');
let store: Store | null = null;
function readStore(): Store {
  if (store) return store;
  let s: any = {};
  try { s = JSON.parse(readFileSync(storeFile(), 'utf8')); } catch { /* chưa có hay hỏng: bắt đầu trống */ }
  const custom = Array.isArray(s.custom) ? s.custom.filter((a: any) => a && typeof a.id === 'string' && typeof a.name === 'string' && typeof a.template === 'string') : [];
  store = { custom: custom.map((a: any) => ({ id: a.id, name: a.name, template: a.template })), dirs: Array.isArray(s.dirs) ? s.dirs.filter((d: unknown) => typeof d === 'string') : [], warned: s.warned === true };
  return store;
}
function writeStore() {
  try { writeFileSync(storeFile(), JSON.stringify(readStore(), null, 2), { mode: 0o600 }); } catch (e) { log(`could not save agents.json: ${(e as Error).message}`); }
}
/** Xoá toàn bộ dữ liệu (#93): bỏ lệnh tự thêm, thư mục đã chọn, cờ đã cảnh báo */
export function resetAgentStore() { store = null; detected = null; rmSync(storeFile(), { force: true }); }

let logFile = '';
function log(line: string) {
  try {
    if (!logFile) { const dir = path.join(app.getPath('userData'), 'logs'); mkdirSync(dir, { recursive: true }); logFile = path.join(dir, 'agent.log'); }
    appendFileSync(logFile, `[${new Date().toISOString()}] ${line}\n`);
  } catch { /* không ghi được log thì bỏ qua */ }
}

/* ---------- Môi trường chạy ---------- */
interface Env { shell: string | null; dirs: string[]; env: Record<string, string> }
let envPromise: Promise<Env> | null = null;
/** Dò một lần mỗi phiên, lúc mục Agent cần lần đầu (không lúc mở app).
    TAWNY_AGENT_PATH (chỉ khi chạy từ mã nguồn): PATH cố định, chạy thẳng không qua login shell, để e2e không thấy CLI thật trên máy. */
function runEnv(): Promise<Env> {
  if (envPromise) return envPromise;
  const u = userInfo(); const fixed = devEnv('TAWNY_AGENT_PATH');
  if (fixed !== undefined) {
    const dirs = fixed.split(path.delimiter).filter(d => path.isAbsolute(d));
    envPromise = Promise.resolve({ shell: null, dirs, env: baseEnv(u, '/bin/sh', { PATH: [...dirs, '/usr/bin', '/bin'].join(path.delimiter) }) });
    return envPromise;
  }
  const sh = posixShell(u.shell);
  const env = baseEnv(u, sh);
  envPromise = loginPath(sh, env).then(dirs => {
    log(`login shell ${sh}: ${dirs.length} PATH entries`);
    return { shell: sh, dirs: [...new Set([...dirs, ...commonDirs(u.homedir)])], env };
  });
  return envPromise;
}
const argvFor = (e: Env, file: string, args: string[]): [string, string[]] => (e.shell ? loginArgv(e.shell, file, args) : [file, args]);

/* ---------- Danh sách agent ---------- */
export interface AgentInfo extends AgentDef { found: { path: string; version: string } | null }
let detected: Promise<Map<string, AgentInfo['found']>> | null = null;
const allAgents = () => [...BUILTIN_AGENTS, ...readStore().custom];
const cmdOf = (a: AgentDef) => (splitTemplate(a.template) || [])[0] || '';
/** Dò mọi lệnh một lần, giữ kết quả cho tới khi bấm Dò lại hay lệnh tự thêm đổi */
async function detect(refresh = false) {
  if (detected && !refresh) return detected;
  detected = (async () => {
    const e = await runEnv(); const out = new Map<string, AgentInfo['found']>();
    for (const cmd of new Set(allAgents().map(cmdOf))) {
      const file = cmd ? findOnPath(cmd, e.dirs) : null;
      out.set(cmd, file ? { path: file, version: await readVersion(argvFor(e, file, ['--version']), e.env) } : null);
    }
    return out;
  })();
  return detected;
}
async function list(refresh = false) {
  if (!supported()) return { supported: false, agents: [], warned: false };
  const found = await detect(refresh);
  // Lệnh tự thêm mới chưa có trong kết quả dò: dò lại
  if (allAgents().some(a => !found.has(cmdOf(a)))) return list(true);
  return { supported: true, warned: readStore().warned, agents: allAgents().map(a => ({ ...a, found: found.get(cmdOf(a)) || null })) };
}
/** Windows chưa hỗ trợ: shim .cmd của npm cần cmd.exe, không truyền prompt nguyên văn được */
const supported = () => process.platform !== 'win32';

/* ---------- Chạy ---------- */
interface Run { handle: RunHandle | null; cwd: string; changed: Changed[]; stop(): void }
const runs = new Map<string, Run>();
export type AgentRunResult =
  | { ok: true; code: number | null; kind?: RunKind; result: string; changed: Changed[]; complete: boolean }
  | { ok: false; kind: 'missing' | 'template' | 'too-long' | 'dir' | 'warn' | 'busy' | 'error' | 'stopped' };

/** Thư mục đã được chọn qua hộp native, còn tồn tại; so đường dẫn thật */
function allowedDir(dir: unknown): string | null {
  if (typeof dir !== 'string' || !path.isAbsolute(dir)) return null;
  try { const real = realpathSync(dir); return statSync(real).isDirectory() && readStore().dirs.includes(real) ? real : null; } catch { return null; }
}
async function run(key: string, send: (text: string, stream: 'out' | 'err') => void, req: any): Promise<AgentRunResult> {
  if (!supported()) return { ok: false, kind: 'error' };
  if (!readStore().warned) return { ok: false, kind: 'warn' };
  if (runs.has(key)) return { ok: false, kind: 'busy' };
  const a = allAgents().find(x => x.id === req?.agent); if (!a) return { ok: false, kind: 'template' };
  const cwd = allowedDir(req?.cwd); if (!cwd) return { ok: false, kind: 'dir' };
  const prompt = typeof req?.prompt === 'string' ? req.prompt : '';
  const built = buildArgs(a.template, prompt, cwd); if ('kind' in built) return { ok: false, kind: built.kind };
  // Giữ chỗ ngay để Dừng bấm trong lúc liệt kê file vẫn có tác dụng
  let stopped = false;
  const job: Run = { handle: null, cwd, changed: [], stop() { stopped = true; job.handle?.stop(); } };
  runs.set(key, job);
  try {
    const e = await runEnv();
    const file = findOnPath(built.cmd, e.dirs);
    if (!file) { log(`${a.id}: ${built.cmd} not found`); return { ok: false, kind: 'missing' }; }
    const before = await snapshot(cwd);
    if (stopped) return { ok: false, kind: 'stopped' };
    const t0 = Date.now(); let result = ''; let buf = '';
    log(`start ${a.id} (${path.basename(file)}) in ${cwd}`);
    const onLine = (line: string) => { const r = agentText(line); if (r.result !== undefined) result = r.result; if (r.text) send(r.text + '\n', 'out'); };
    job.handle = startAgent({
      argv: argvFor(e, file, built.args), cwd, env: a.env ? { ...e.env, ...a.env } : e.env, stdin: built.stdin,
      onOut(text, stream) {
        if (stream === 'err') { send(text, 'err'); return; }
        buf += text; const lines = buf.split('\n'); buf = lines.pop() || '';
        lines.forEach(onLine);
      },
    });
    const end = await job.handle.done;
    if (buf) onLine(buf);
    log(`end ${a.id}: code ${end.code}${end.signal ? ` signal ${end.signal}` : ''}${end.kind ? ` (${end.kind})` : ''} after ${Math.round((Date.now() - t0) / 1000)} s`);
    if (end.kind === 'missing' || end.kind === 'error') return { ok: false, kind: end.kind };
    const diff = diffSnapshots(before, await snapshot(cwd));
    job.changed = diff.changed;
    return { ok: true, code: end.code, ...(end.kind ? { kind: end.kind } : {}), result, changed: diff.changed, complete: diff.complete };
  } finally {
    // Giữ danh sách file đổi để "Mở trong Finder" kiểm đường dẫn; lần chạy sau cùng id thì thay
    runs.delete(key); lastRuns.set(key, { cwd, changed: job.changed });
  }
}
const lastRuns = new Map<string, { cwd: string; changed: Changed[] }>();
/** Mở trong Finder: chỉ file có trong danh sách file đổi của đúng lần chạy đó */
function reveal(key: string, rel: unknown) {
  const r = lastRuns.get(key);
  if (!r || typeof rel !== 'string' || !r.changed.some(c => c.path === rel && c.kind !== 'deleted')) return false;
  const full = path.join(r.cwd, rel);
  if (path.relative(r.cwd, full).startsWith('..')) return false;
  shell.showItemInFolder(full);
  return true;
}

/* ---------- CLI làm model tóm tắt và hỏi đáp (#213) ----------
   Dùng chung môi trường chạy (runEnv), kết quả dò (detect) và bảng runs với Agent trên máy: Dừng, thoát app, renderer mất đều
   dừng cả lần chạy này. Không cần cảnh báo lần đầu và thư mục đã chọn: CLI chạy không tool trong thư mục tạm rỗng (electron/cli-llm.ts).
   Key `<sender>:llm:<id>`: id do renderer tăng mỗi lần gọi, nên tóm tắt 2 model song song và Hỏi đáp chạy cùng lúc được. */
export interface CliLlmInfo { id: string; found: { path: string; version: string } | null; models: string[]; login: string }
async function llmList(refresh = false): Promise<CliLlmInfo[]> {
  if (!supported()) return [];
  const found = await detect(refresh);
  return CLI_LLMS.filter(d => CLI_ENABLED.has(d.id)).map(d => ({ id: d.id, found: found.get(d.bin) || null, models: d.models, login: d.login }));
}
async function llmRun(key: string, send: (text: string) => void, req: any): Promise<CliLlmResult> {
  if (!supported()) return { ok: false, kind: 'unsupported' };
  const def = cliDef(req?.provider); if (!def) return { ok: false, kind: 'unsupported' };
  const model = req?.model ?? ''; if (!cliModelOk(model)) return { ok: false, kind: 'model' };
  const messages = parseMessages(req?.messages); if (!messages) return { ok: false, kind: 'error' };
  if (runs.has(key)) return { ok: false, kind: 'busy' };
  let stopped = false;
  const job: Run = { handle: null, cwd: '', changed: [], stop() { stopped = true; job.handle?.stop(); } };
  runs.set(key, job);
  try {
    const e = await runEnv();
    const file = findOnPath(def.bin, e.dirs);
    if (!file) { log(`${def.id}: ${def.bin} not found`); return { ok: false, kind: 'missing' }; }
    if (stopped) return { ok: false, kind: 'stopped' };
    const t0 = Date.now(); log(`llm start ${def.id} (${path.basename(file)})`);
    const r = await runCliLlm({
      def, model, prompt: cliPrompt(messages), tempRoot: app.getPath('temp'), argv: args => argvFor(e, file, args), env: e.env, onText: send,
      onStart: h => { job.handle = h; if (stopped) h.stop(); },
    });
    // Log chỉ có loại kết quả và thời gian, không có prompt hay câu trả lời
    // Thu hẹp bằng 'kind' in r: tsconfig không bật strict nên không thu hẹp theo ok
    log(`llm end ${def.id}: ${'kind' in r ? r.kind : 'ok'} after ${Math.round((Date.now() - t0) / 1000)} s`);
    return 'kind' in r ? { ok: false, kind: r.kind, ...(r.detail ? { detail: r.detail } : {}) } : { ok: true, text: r.text };
  } finally { runs.delete(key); }
}

/** Thoát app, xoá dữ liệu: dừng mọi agent đang chạy */
export function killAgentsNow() { for (const r of [...runs.values()]) r.stop(); }
function stopAgentsOf(senderId: number) { stopJobsOf(runs, senderId, r => r.stop()); }

/* ---------- Lệnh tự thêm ---------- */
function validTemplate(tpl: unknown): tpl is string {
  if (typeof tpl !== 'string' || !tpl.trim() || tpl.length > 2000) return false;
  const parts = splitTemplate(tpl); return !!parts && parts.length > 0 && commandOk(parts[0]);
}
async function saveCustom(win: BrowserWindow | null, a: any): Promise<{ ok: boolean; id?: string; kind?: 'invalid' | 'cancel' }> {
  const name = typeof a?.name === 'string' ? a.name.trim().slice(0, 60) : '';
  if (!name || !validTemplate(a?.template)) return { ok: false, kind: 'invalid' };
  const template = a.template.trim();
  const s = readStore(); const old = typeof a.id === 'string' ? s.custom.find(x => x.id === a.id) : undefined;
  if (old && old.template === template && old.name === name) return { ok: true, id: old.id };
  // Người dùng xác nhận đúng lệnh sẽ chạy, trên hộp native
  const opts = { type: 'warning' as const, buttons: [t('agents.save.cancel'), t('agents.save.ok')], defaultId: 0, cancelId: 0, message: t('agents.save.message', { name }), detail: t('agents.save.detail', { command: template }) };
  const r = win ? await dialog.showMessageBox(win, opts) : await dialog.showMessageBox(opts);
  if (r.response !== 1) return { ok: false, kind: 'cancel' };
  if (old) { old.name = name; old.template = template; } else s.custom.push({ id: `custom-${randomUUID().slice(0, 8)}`, name, template });
  writeStore(); detected = null;
  return { ok: true, id: old ? old.id : s.custom[s.custom.length - 1].id };
}

export function setupAgents(isAppUrl: (url: string) => boolean) {
  const winOf = (e: Electron.IpcMainInvokeEvent) => BrowserWindow.fromWebContents(e.sender);
  ipcMain.handle('tawny:agents', async (e, op: unknown, ...args: unknown[]) => {
    if (!isAppUrl(e.senderFrame?.url || '')) throw new Error('Not allowed');
    switch (op) {
      case 'list': return list(args[0] === true);
      case 'save': return saveCustom(winOf(e), args[0]);
      case 'remove': {
        const s = readStore(); const n = s.custom.length;
        s.custom = s.custom.filter(x => x.id !== args[0]);
        if (s.custom.length !== n) writeStore();
        return true;
      }
      case 'pick-dir': {
        const win = winOf(e); const opts = { title: t('agents.pickDir'), properties: ['openDirectory', 'createDirectory'] as ('openDirectory' | 'createDirectory')[] };
        const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
        if (r.canceled || !r.filePaths[0]) return null;
        let real: string; try { real = realpathSync(r.filePaths[0]); } catch { return null; }
        const s = readStore(); if (!s.dirs.includes(real)) { s.dirs.push(real); writeStore(); }
        return real;
      }
      case 'dir-ok': return !!allowedDir(args[0]);
      case 'warn': {
        if (readStore().warned) return true;
        const win = winOf(e);
        const opts = { type: 'warning' as const, buttons: [t('agents.warn.cancel'), t('agents.warn.ok')], defaultId: 0, cancelId: 0, message: t('agents.warn.message'), detail: t('agents.warn.detail') };
        const r = win ? await dialog.showMessageBox(win, opts) : await dialog.showMessageBox(opts);
        if (r.response !== 1) return false;
        readStore().warned = true; writeStore();
        return true;
      }
      case 'run': {
        const key = `${e.sender.id}:${Number(args[0])}`;
        const send = (text: string, stream: 'out' | 'err') => { if (!e.sender.isDestroyed()) e.sender.send('tawny:agent-out', Number(args[0]), text, stream); };
        try { return await run(key, send, args[1]); } catch (err) { log(`run failed: ${(err as Error).message}`); return { ok: false, kind: 'error' }; }
      }
      case 'stop': runs.get(`${e.sender.id}:${Number(args[0])}`)?.stop(); return true;
      case 'reveal': return reveal(`${e.sender.id}:${Number(args[0])}`, args[1]);
      default: throw new Error('Unknown op');
    }
  });
  ipcMain.handle('tawny:cli-llm', async (e, op: unknown, ...args: unknown[]) => {
    if (!isAppUrl(e.senderFrame?.url || '')) throw new Error('Not allowed');
    const id = Number(args[0]); const key = `${e.sender.id}:llm:${id}`;
    switch (op) {
      case 'list': return llmList(args[0] === true);
      case 'run': {
        if (!Number.isSafeInteger(id)) return { ok: false, kind: 'error' };
        const send = (text: string) => { if (!e.sender.isDestroyed()) e.sender.send('tawny:cli-llm-out', id, text); };
        try { return await llmRun(key, send, args[1]); } catch (err) { log(`llm run failed: ${(err as Error).message}`); return { ok: false, kind: 'error' }; }
      }
      case 'stop': runs.get(key)?.stop(); return true;
      default: throw new Error('Unknown op');
    }
  });
  app.on('render-process-gone', (_e, wc) => stopAgentsOf(wc.id));
  app.on('will-quit', killAgentsNow);
  process.on('exit', killAgentsNow);
}
