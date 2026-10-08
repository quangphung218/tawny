import { spawn, type ChildProcess } from 'node:child_process';
import { createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync, type WriteStream } from 'node:fs';
import { createServer } from 'node:net';
import path from 'node:path';
import { app } from 'electron';

/* whisper.cpp đóng gói trong app (scripts/fetch-whisper.sh → resources/whisper, electron-builder.yml extraResources).
   Tiến trình chính chạy whisper-server trên 127.0.0.1, renderer gọi POST {endpoint}/inference (src/transcript/whisper.ts). */

const HOST = '127.0.0.1';
export const DEFAULT_MODEL = 'ggml-large-v3-turbo-q5_0.bin';
const BIN_NAME = process.platform === 'win32' ? 'whisper-server.exe' : 'whisper-server';
// Chờ server tự thoát trước khi buộc dừng
const STOP_GRACE_MS = 2000;

/** Bản đóng gói: Contents/Resources/whisper. Chạy từ mã nguồn (electron:dev, e2e): resources/whisper trong repo. */
function whisperRoot() { return app.isPackaged ? path.join(process.resourcesPath, 'whisper') : path.join(app.getAppPath(), 'resources', 'whisper'); }

/** Biến môi trường (test e2e, chạy thử) đè lên bản đóng gói: CU_NOT_WHISPER_BIN=off để tắt hẳn. */
function findServer(): { bin: string; model: string } | null {
  const envBin = process.env.CU_NOT_WHISPER_BIN;
  if (envBin === 'off') return null;
  const root = whisperRoot();
  const bin = envBin || path.join(root, 'bin', BIN_NAME);
  let model = process.env.CU_NOT_WHISPER_MODEL || '';
  if (!model) {
    const dir = path.join(root, 'models');
    // Ưu tiên model mặc định, không có thì lấy file ggml-*.bin đầu tiên (fetch-whisper.sh tải theo WHISPER_MODEL)
    const files = existsSync(dir) ? readdirSync(dir).filter(f => /^ggml-.*\.bin$/.test(f)).sort() : [];
    const pick = files.includes(DEFAULT_MODEL) ? DEFAULT_MODEL : files[0];
    if (pick) model = path.join(dir, pick);
  }
  if (!existsSync(bin) || !model || !existsSync(model)) return null;
  return { bin, model };
}

function portFree(port: number) {
  return new Promise<number>(resolve => {
    const srv = createServer();
    srv.once('error', () => resolve(0));
    srv.listen(port, HOST, () => { const p = (srv.address() as { port: number }).port; srv.close(() => resolve(p)); });
  });
}
/** Cổng ưu tiên: ít app khác dùng (cổng quen của server web hay bị trùng), cùng cổng với WEB_WHISPER_ENDPOINT */
export const PREFERRED_PORT = 17821;
/** Dùng lại cổng lần trước nếu còn trống (địa chỉ ổn định giữa các lần mở app), rồi PREFERRED_PORT, cuối cùng là cổng trống bất kỳ. */
async function pickPort(file: string) {
  let last = 0; try { last = Number(JSON.parse(readFileSync(file, 'utf8')).port) || 0; } catch { /* lần đầu */ }
  const stamp = () => `[${new Date().toISOString()}]`;
  let port = last ? await portFree(last) : 0;
  if (last && !port) log?.write(`${stamp()} cổng đã lưu ${last} đang bận\n`);
  if (!port && last !== PREFERRED_PORT) port = await portFree(PREFERRED_PORT);
  if (!port) {
    log?.write(`${stamp()} cổng ưu tiên ${PREFERRED_PORT} đang bận, lấy cổng trống bất kỳ\n`);
    port = await portFree(0);
  }
  log?.write(`${stamp()} chọn cổng ${port || 'không có'}\n`);
  try { writeFileSync(file, JSON.stringify({ port })); } catch { /* không lưu được thì lần sau lấy cổng khác */ }
  return port;
}

let child: ChildProcess | null = null;
let endpoint = '';
let quitting = false;
let restarts = 0;
let log: WriteStream | null = null;

function run(bin: string, model: string, port: number) {
  const args = ['-m', model, '--host', HOST, '--port', String(port)];
  log?.write(`\n[${new Date().toISOString()}] ${bin} ${args.join(' ')}\n`);
  const proc = spawn(bin, args, { cwd: path.dirname(bin), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  child = proc;
  proc.stdout?.pipe(log!, { end: false });
  proc.stderr?.pipe(log!, { end: false });
  proc.on('error', err => log?.write(`[${new Date().toISOString()}] không chạy được whisper-server: ${err.message}\n`));
  proc.on('exit', (code, signal) => {
    if (child === proc) child = null;
    log?.write(`[${new Date().toISOString()}] whisper-server thoát (code ${code}, signal ${signal})\n`);
    // Tự khởi động lại một lần nếu server chết khi app vẫn chạy, cùng cổng để renderer không phải đổi địa chỉ
    if (!quitting && restarts < 1) { restarts++; run(bin, model, port); }
  });
}

/** Chạy whisper-server đóng gói. Trả về địa chỉ (http://127.0.0.1:cổng) hoặc rỗng nếu app không có whisper.cpp. */
export async function startWhisper(): Promise<string> {
  const found = findServer();
  if (!found) return '';
  const userData = app.getPath('userData');
  const logs = path.join(userData, 'logs');
  mkdirSync(logs, { recursive: true });
  log = createWriteStream(path.join(logs, 'whisper-server.log'), { flags: 'a' });
  const port = await pickPort(path.join(userData, 'whisper.json'));
  if (!port) return '';
  run(found.bin, found.model, port);
  endpoint = `http://${HOST}:${port}`;
  return endpoint;
}

export function whisperEndpoint() { return endpoint; }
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
