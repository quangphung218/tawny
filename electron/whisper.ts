import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync, type WriteStream } from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import { devEnv } from './launch-guard.js';
import { choosePort, HOST } from './whisper-port.js';

export { PREFERRED_PORT } from './whisper-port.js';

/* whisper.cpp đóng gói trong app (scripts/fetch-whisper.sh → resources/whisper, electron-builder.yml extraResources).
   Tiến trình chính chạy whisper-server trên 127.0.0.1, renderer gọi POST {endpoint}/inference (src/transcript/whisper.ts). */

export const DEFAULT_MODEL = 'ggml-large-v3-turbo-q5_0.bin';
// Model VAD (Silero) ở whisper/vad/, cùng tên VAD_MODEL ở scripts/whisper-dev-env.mjs
export const VAD_MODEL = 'ggml-silero-v5.1.2.bin';
const BIN_NAME = process.platform === 'win32' ? 'whisper-server.exe' : 'whisper-server';
// Chờ server tự thoát trước khi buộc dừng
const STOP_GRACE_MS = 2000;

/** Bản đóng gói: Contents/Resources/whisper. Chạy từ mã nguồn (electron:dev, e2e): resources/whisper trong repo. */
function whisperRoot() { return app.isPackaged ? path.join(process.resourcesPath, 'whisper') : path.join(app.getAppPath(), 'resources', 'whisper'); }

/** Thư mục model người dùng tải về (#56): <userData>/models/whisper */
export function userModelDir() { return path.join(app.getPath('userData'), 'models', 'whisper'); }
/** File ghi model người dùng chọn ({ file: 'ggml-….bin' }); không có hay file đã bị xoá thì dùng model đóng gói */
function selectionFile() { return path.join(app.getPath('userData'), 'whisper-model.json'); }
export function selectedUserModel(): string {
  try {
    const f = String(JSON.parse(readFileSync(selectionFile(), 'utf8')).file || '');
    if (!/^ggml-[A-Za-z0-9._-]+\.bin$/.test(f)) return '';
    const p = path.join(userModelDir(), f);
    return existsSync(p) ? p : '';
  } catch { return ''; }
}
/** Ghi model người dùng chọn; '' là quay về model đóng gói */
export function saveSelection(file: string) {
  if (!file) { try { rmSync(selectionFile(), { force: true }); } catch { /* không có */ } return; }
  writeFileSync(selectionFile(), JSON.stringify({ file }));
}
/** Model đóng gói trong app (resources/whisper/models), '' nếu không có */
export function bundledModel(): string {
  const dir = path.join(whisperRoot(), 'models');
  // Ưu tiên model mặc định, không có thì lấy file ggml-*.bin đầu tiên (fetch-whisper.sh tải theo WHISPER_MODEL)
  const files = existsSync(dir) ? readdirSync(dir).filter(f => /^ggml-.*\.bin$/.test(f)).sort() : [];
  const pick = files.includes(DEFAULT_MODEL) ? DEFAULT_MODEL : files[0];
  return pick ? path.join(dir, pick) : '';
}

/** Biến môi trường (test e2e, chạy thử từ mã nguồn) đè lên resources/whisper: TAWNY_WHISPER_BIN=off để tắt hẳn. Bản đóng gói bỏ qua.
    Thứ tự chọn model: TAWNY_WHISPER_MODEL (whisper:dev, electron:dev luôn đặt, nên lúc dev chọn model trong app không có tác dụng)
    > model người dùng chọn (#56) > model đóng gói. */
function findServer(): { bin: string; model: string; vad: string } | null {
  const envBin = devEnv('TAWNY_WHISPER_BIN');
  if (envBin === 'off') return null;
  const root = whisperRoot();
  const bin = envBin || path.join(root, 'bin', BIN_NAME);
  let model = devEnv('TAWNY_WHISPER_MODEL') || selectedUserModel();
  if (!model) {
    model = bundledModel();
  }
  if (!existsSync(bin) || !model || !existsSync(model)) return null;
  // Không có model VAD (whisper:dev cũ) thì vẫn chạy, chỉ không có --vad
  const vad = devEnv('TAWNY_WHISPER_VAD') || path.join(root, 'vad', VAD_MODEL);
  return { bin, model, vad: existsSync(vad) ? vad : '' };
}

/** Đường dẫn bí mật cho mọi route của whisper-server (--request-path, có từ whisper.cpp v1.7.6), mỗi lần mở app một giá trị.
    whisper-server trả Access-Control-Allow-Origin: * và có /load nạp model từ đường dẫn bất kỳ (file sai thì exit(1)):
    trang web khác không đoán được đường dẫn này thì không gọi được /inference, /load, /health (#77). */
export function newRequestPath() { return '/' + randomBytes(16).toString('hex'); }

/* Chống lời thoại bịa trên đoạn im lặng: --vad bỏ đoạn không có tiếng người trước khi whisper nghe,
   -nc không lấy chữ của đoạn trước làm ngữ cảnh cho đoạn sau (gây lặp câu), --suppress-nst chặn token không phải lời nói. */
export function serverArgs(model: string, port: number, requestPath: string, vad = '') {
  if (!/^\/[0-9a-f]{32}$/.test(requestPath)) throw new Error('requestPath must be / followed by 32 hex characters');
  return ['-m', model, '--host', HOST, '--port', String(port), '--request-path', requestPath, '-nc', '--suppress-nst', ...(vad ? ['--vad', '-vm', vad] : [])];
}
/** Dòng lệnh ghi vào whisper-server.log, đã che đường dẫn bí mật */
export function logArgs(args: string[]) {
  return args.map((a, i) => (args[i - 1] === '--request-path' ? '/<hidden>' : a));
}

/** Cổng lưu ở whisper.json để địa chỉ ổn định giữa các lần mở app; thứ tự chọn ở choosePort (whisper-port.ts). */
async function pickPort(file: string) {
  let last = 0; try { last = Number(JSON.parse(readFileSync(file, 'utf8')).port) || 0; } catch { /* lần đầu */ }
  const port = await choosePort({ last, log: line => log?.write(`[${new Date().toISOString()}] ${line}\n`) });
  // Không có cổng thì giữ cổng đã lưu cho lần sau
  if (port) try { writeFileSync(file, JSON.stringify({ port })); } catch { /* không lưu được thì lần sau lấy cổng khác */ }
  return port;
}

let child: ChildProcess | null = null;
// Tiến trình bị thay khi đổi model (#56): exit của nó không được tự chạy lại model cũ
const replaced = new WeakSet<ChildProcess>();
// Thông số lần chạy hiện tại, để đổi model chạy lại cùng cổng và cùng đường dẫn bí mật (renderer giữ địa chỉ cũ)
let current: { bin: string; model: string; port: number; requestPath: string; vad: string } | null = null;
let endpoint = '';
let logFile = '';
let quitting = false;
let restarts = 0;
let log: WriteStream | null = null;

function run(bin: string, model: string, port: number, requestPath: string, vad: string) {
  current = { bin, model, port, requestPath, vad };
  const args = serverArgs(model, port, requestPath, vad);
  log?.write(`\n[${new Date().toISOString()}] ${bin} ${logArgs(args).join(' ')}\n`);
  const proc = spawn(bin, args, { cwd: path.dirname(bin), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  child = proc;
  proc.stdout?.pipe(log!, { end: false });
  proc.stderr?.pipe(log!, { end: false });
  proc.on('error', err => log?.write(`[${new Date().toISOString()}] could not start whisper-server: ${err.message}\n`));
  proc.on('exit', (code, signal) => {
    if (child === proc) child = null;
    log?.write(`[${new Date().toISOString()}] whisper-server exited (code ${code}, signal ${signal})\n`);
    // Tự khởi động lại một lần nếu server chết khi app vẫn chạy, cùng cổng và đường dẫn để renderer không phải đổi địa chỉ
    if (!quitting && !replaced.has(proc) && restarts < 1) { restarts++; run(bin, model, port, requestPath, vad); }
  });
}

/** Chạy whisper-server đóng gói. Trả về địa chỉ (http://127.0.0.1:cổng/<đường dẫn bí mật>) hoặc rỗng nếu app không có whisper.cpp. */
export async function startWhisper(): Promise<string> {
  const found = findServer();
  if (!found) return '';
  const userData = app.getPath('userData');
  const logs = path.join(userData, 'logs');
  mkdirSync(logs, { recursive: true });
  logFile = path.join(logs, 'whisper-server.log');
  log = createWriteStream(logFile, { flags: 'a' });
  const port = await pickPort(path.join(userData, 'whisper.json'));
  // Mọi cổng đều bận: choosePort đã ghi lý do vào whisper-server.log
  if (!port) return '';
  const requestPath = newRequestPath();
  run(found.bin, found.model, port, requestPath, found.vad);
  endpoint = `http://${HOST}:${port}${requestPath}`;
  return endpoint;
}

export function whisperEndpoint() { return endpoint; }
/** Model whisper-server đang chạy (đường dẫn đầy đủ), '' nếu chưa chạy */
export function whisperModelPath() { return current ? current.model : ''; }

/** Chờ một tiến trình thoát: SIGTERM, quá hạn thì SIGKILL */
function stopProc(proc: ChildProcess): Promise<void> {
  if (proc.exitCode !== null || proc.signalCode !== null) return Promise.resolve();
  return new Promise(resolve => {
    const timer = setTimeout(() => { proc.kill('SIGKILL'); }, STOP_GRACE_MS);
    proc.once('exit', () => { clearTimeout(timer); resolve(); });
    proc.kill('SIGTERM');
  });
}
/** Đổi model (#56): dừng server cũ (không tự chạy lại model cũ), chờ nó thoát hẳn rồi chạy model mới cùng cổng, cùng đường dẫn.
    Không đụng cờ quitting và log của lúc thoát app. Server mới chết giữa chừng thì vẫn tự chạy lại một lần như lúc mở app.
    Trả false khi không có server để đổi (app không có whisper.cpp, đang thoát) hoặc file model không có. */
let switching: Promise<boolean> = Promise.resolve(true);
export function restartWhisper(model: string): Promise<boolean> {
  switching = switching.then(async () => {
    if (!current || quitting || !existsSync(model)) return false;
    const old = child;
    if (old) { replaced.add(old); await stopProc(old); }
    if (quitting || !current) return false;
    restarts = 0;
    const { bin, port, requestPath, vad } = current;
    run(bin, model, port, requestPath, vad);
    return true;
  }, () => false);
  return switching;
}
/** Đường dẫn thật của whisper-server.log (trong userData), để hộp lỗi whisper chỉ đúng chỗ. */
export function whisperLogFile() { return logFile; }
export function whisperRunning() { return !!child && child.exitCode === null && child.signalCode === null; }

/** Tắt server khi thoát app: SIGTERM, quá hạn thì SIGKILL. */
export function stopWhisper(): Promise<void> {
  quitting = true;
  const proc = child;
  if (!proc || proc.exitCode !== null || proc.signalCode !== null) { child = null; return Promise.resolve(); }
  return new Promise(resolve => {
    const timer = setTimeout(() => { proc.kill('SIGKILL'); }, STOP_GRACE_MS);
    proc.once('exit', () => { clearTimeout(timer); child = null; log?.end(); log = null; resolve(); });
    proc.kill('SIGTERM');
  });
}
/** Dọn đồng bộ khi tiến trình chính thoát bất ngờ (process 'exit'). */
export function killWhisperNow() { quitting = true; try { child?.kill('SIGKILL'); } catch { /* đã thoát */ } }
