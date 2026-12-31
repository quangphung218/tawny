import { spawn, type ChildProcess } from 'node:child_process';
import { createServer, type Server } from 'node:net';
import { randomBytes } from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync, type WriteStream } from 'node:fs';
import path from 'node:path';
import { Transform } from 'node:stream';
import { app } from 'electron';
import { devEnv } from './launch-guard.js';
import { trackServer } from './server-pids.js';
import { choosePort, HOST } from './whisper-port.js';
import { IDLE_MS, onDemand } from './whisper-demand.js';

export { PREFERRED_PORT } from './whisper-port.js';

/* whisper.cpp đóng gói trong app (scripts/fetch-whisper.sh → resources/whisper, electron-builder.yml extraResources).
   Tiến trình chính chạy whisper-server trên 127.0.0.1, renderer gọi POST {endpoint}/inference (src/transcript/whisper.ts) qua tawny:http.
   Lúc mở app chỉ chọn cổng (renderer đọc địa chỉ đồng bộ); server chạy khi có request đầu tiên và tắt sau 10 phút rảnh (#88, whisper-demand.ts). */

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
/** File ggml-*.bin app sẽ chọn trong một thư mục: model mặc định nếu có, không thì file đầu tiên theo tên; '' nếu không có.
    `.part` (tải dở) không khớp nên không bao giờ được chọn. */
export function pickModelIn(dir: string): string {
  let files: string[] = [];
  try { files = readdirSync(dir).filter(f => /^ggml-[A-Za-z0-9._-]+\.bin$/.test(f)).sort(); } catch { /* chưa có thư mục */ }
  const pick = files.includes(DEFAULT_MODEL) ? DEFAULT_MODEL : files[0];
  return pick ? path.join(dir, pick) : '';
}
/** Model đóng gói trong app (resources/whisper/models), '' nếu không có. Bản cài từ #56 không đóng gói model; còn đọc để
    chạy từ mã nguồn với resources/whisper (fetch-whisper.sh) và cho bản dựng cũ. */
export function bundledModel(): string { return pickModelIn(path.join(whisperRoot(), 'models')); }

/** Biến môi trường (test e2e, chạy thử từ mã nguồn) đè lên resources/whisper: TAWNY_WHISPER_BIN=off để tắt hẳn. Bản đóng gói bỏ qua.
    Thứ tự chọn model: TAWNY_WHISPER_MODEL (whisper:dev, electron:dev luôn đặt, nên lúc dev chọn model trong app không có tác dụng)
    > model người dùng chọn (#56) > model đóng gói > model đã tải về (lựa chọn bị xoá, vd. Xoá toàn bộ dữ liệu #93).
    Có binary mà chưa có model nào: vẫn chuẩn bị địa chỉ (model ''), server chỉ chạy sau khi có model (restartWhisper). */
function findServer(): { bin: string; model: string; vad: string } | null {
  const envBin = devEnv('TAWNY_WHISPER_BIN');
  if (envBin === 'off') return null;
  const root = whisperRoot();
  const bin = envBin || path.join(root, 'bin', BIN_NAME);
  let model = devEnv('TAWNY_WHISPER_MODEL') || selectedUserModel() || bundledModel() || pickModelIn(userModelDir());
  if (model && !existsSync(model)) model = '';
  if (!existsSync(bin)) return null;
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

/** Ghi stdout/stderr của whisper-server vào log, thay đường dẫn bí mật bằng /<hidden> (#178). whisper.cpp 1.7.6 không in đường dẫn này,
    lọc ở đây để bản sau đổi câu log cũng không lộ. Ghi theo dòng: đường dẫn không bị cắt đôi giữa hai lần đọc. */
export function hideRequestPath(requestPath: string) {
  let rest = '';
  const hide = (s: string) => s.split(requestPath).join('/<hidden>');
  return new Transform({
    transform(chunk, _enc, cb) {
      const text = rest + chunk.toString('utf8'); const cut = text.lastIndexOf('\n') + 1;
      rest = text.slice(cut);
      // Dòng quá dài không có xuống dòng: vẫn ghi, giữ lại phần cuối đủ dài để không cắt đôi đường dẫn
      // (che trước rồi mới cắt: phần giữ lại ngắn hơn đường dẫn nên không chứa trọn một đường dẫn nào)
      if (rest.length > 4096) { const h = hide(rest); const k = requestPath.length - 1; cb(null, hide(text.slice(0, cut)) + h.slice(0, -k)); rest = h.slice(-k); return; }
      cb(null, hide(text.slice(0, cut)));
    },
    flush(cb) { cb(null, hide(rest)); },
  });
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
let endpoint = '';
let logFile = '';
let quitting = false;
let restarts = 0;
let log: WriteStream | null = null;
let server: { bin: string; model: string; vad: string; port: number; requestPath: string } | null = null;
// Tiến trình được dừng có chủ ý (tắt vì rảnh): thoát thì không tự chạy lại
const planned = new WeakSet<ChildProcess>();
// Chờ server nạp model và trả lời GET /: model lớn trên máy chậm có thể mất vài giây, quá hạn thì báo không chạy được
const READY_TIMEOUT_MS = 120_000;
const READY_POLL_MS = 50;
const stamp = () => `[${new Date().toISOString()}]`;

/** Ghi một dòng, hay stdout và stderr của một tiến trình, vào whisper-server.log (dùng chung với whisper-live.ts) */
export function logWhisper(line: string) { log?.write(`${stamp()} ${line}\n`); }
export function pipeWhisperLog(proc: ChildProcess, requestPath: string) {
  if (!log) return;
  proc.stdout?.pipe(hideRequestPath(requestPath)).pipe(log, { end: false }); proc.stderr?.pipe(hideRequestPath(requestPath)).pipe(log, { end: false });
}
/** Binary và model VAD của whisper-server đóng gói; null khi app không có whisper.cpp */
export function whisperBinary() { return server ? { bin: server.bin, vad: server.vad } : null; }

function run(bin: string, model: string, port: number, requestPath: string, vad: string) {
  const args = serverArgs(model, port, requestPath, vad);
  log?.write(`\n${stamp()} ${bin} ${logArgs(args).join(' ')}\n`);
  const proc = spawn(bin, args, { cwd: path.dirname(bin), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  child = proc; trackServer(proc, bin, args);
  pipeWhisperLog(proc, requestPath);
  proc.on('error', err => log?.write(`${stamp()} could not start whisper-server: ${err.message}\n`));
  proc.on('exit', (code, signal) => {
    if (child === proc) child = null;
    log?.write(`${stamp()} whisper-server exited (code ${code}, signal ${signal})\n`);
    // Tự khởi động lại một lần nếu server chết khi app vẫn chạy, cùng cổng và đường dẫn để renderer không phải đổi địa chỉ.
    // Tắt vì rảnh thì không chạy lại: request sau tự chạy (demand.use).
    // Chạy lại đi qua boot như lần chạy theo nhu cầu: chờ sẵn sàng rồi làm nóng (#192) trước khi nhả request nào.
    if (!quitting && !planned.has(proc) && restarts < 1) { restarts++; void boot(bin, model, port, requestPath, vad); }
  });
  return proc;
}
const alive = (proc: ChildProcess) => child === proc && proc.exitCode === null && proc.signalCode === null;

/* Làm nóng (#192). whisper.cpp v1.7.6 server.cpp dựng mọi reply verbose_json bằng whisper_lang_auto_detect trên mel của state.
   Request có VAD mà không giữ đoạn tiếng nào thì whisper_full trả về trước khi tính mel. Nếu đó là request đầu tiên của
   server vừa chạy, mel rỗng, hàm dò trả -2, whisper_lang_str_full(-2) trả NULL và server SIGSEGV. Request làm nóng có
   1 giây im lặng, tắt VAD (tham số request reset sau mỗi request) và trả json (không dò ngôn ngữ). Nó tính mel trước request
   thật đầu tiên, nên đoạn im lặng sau đó chỉ ra kết quả rỗng. Chỉ cần khi server chạy với --vad. */
export const WARM_TIMEOUT_MS = 60_000;
/** WAV PCM 16-bit mono 16 kHz, 1 giây im lặng */
export function warmWav(): Uint8Array<ArrayBuffer> {
  const n = 16000; const b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(16000, 24); b.writeUInt32LE(32000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  return new Uint8Array(b);
}
export const WARM_FIELDS: [string, string][] = [['response_format', 'json'], ['vad', 'false'], ['language', 'en'], ['temperature', '0'], ['temperature_inc', '0'], ['no_timestamps', 'true']];
/** true khi server trả lời 2xx */
export async function warmUp(base = endpoint): Promise<boolean> {
  const t0 = Date.now();
  try {
    const fd = new FormData();
    fd.append('file', new Blob([warmWav()], { type: 'audio/wav' }), 'tawny-warmup.wav');
    for (const [k, v] of WARM_FIELDS) fd.append(k, v);
    const res = await fetch(base + '/inference', { method: 'POST', body: fd, signal: AbortSignal.timeout(WARM_TIMEOUT_MS) });
    await res.text().catch(() => '');
    log?.write(`${stamp()} whisper-server warm-up ${res.ok ? 'done' : `failed (HTTP ${res.status})`} in ${Date.now() - t0} ms\n`);
    return res.ok;
  } catch (e) {
    log?.write(`${stamp()} whisper-server warm-up failed: ${(e as Error).message}\n`);
    return false;
  }
}

/** Lượt khởi động đang chạy (spawn → sẵn sàng → làm nóng); null khi không có. Request tới trong lúc tự chạy lại chờ nó. */
let booting: Promise<boolean> | null = null;
/** Chạy server, chờ GET / trả lời, rồi làm nóng nếu có --vad. true khi tiến trình này sẵn sàng nhận request. */
function boot(bin: string, model: string, port: number, requestPath: string, vad: string): Promise<boolean> {
  const p = (async () => {
    const proc = run(bin, model, port, requestPath, vad);
    if (!(await waitReady(proc))) return false;
    if (vad && !(await warmUp()) && alive(proc)) {
      // Làm nóng hỏng vì server vừa thoát: chờ sự kiện exit để lượt tự chạy lại (nếu còn) bắt đầu trước khi trả kết quả
      await new Promise<void>(resolve => { const t = setTimeout(resolve, 1000); proc.once('exit', () => { clearTimeout(t); resolve(); }); });
    }
    return alive(proc);
  })().finally(() => { if (booting === p) booting = null; });
  booting = p;
  return p;
}
/** Chờ tới khi không còn lượt khởi động nào (lượt này có thể nối sang lượt tự chạy lại); trả kết quả lượt cuối */
async function booted(ok: boolean): Promise<boolean> {
  while (booting) ok = await booting;
  return ok;
}

/** GET {endpoint}/ trả lời (whisper-server nạp model xong mới mở cổng). false nếu tiến trình thoát hay quá hạn. */
export async function waitReady(proc: ChildProcess, base = endpoint): Promise<boolean> {
  const until = Date.now() + READY_TIMEOUT_MS;
  while (Date.now() < until) {
    if (proc.exitCode !== null || proc.signalCode !== null) return false;
    try {
      const res = await fetch(base + '/', { signal: AbortSignal.timeout(2000) });
      await res.body?.cancel();
      if (res.ok) return true;
    } catch { /* chưa mở cổng */ }
    await new Promise(r => setTimeout(r, READY_POLL_MS));
  }
  log?.write(`${stamp()} whisper-server not ready after ${READY_TIMEOUT_MS / 1000} s\n`);
  return false;
}

/* Giữ cổng khi whisper-server không chạy (#88): socket nghe trên đúng cổng đó để app khác (hay Tawny thứ hai với userData khác)
   thấy cổng bận và chọn cổng khác, như khi server chạy suốt. Nhả ra ngay trước khi chạy server, giữ lại sau khi server tắt vì rảnh.
   Không ai gọi tới đây: renderer chỉ gọi qua tawny:http, mà useWhisper chạy server trước. Kết nối lạc thì đóng ngay. */
let hold: Server | null = null;
function holdPort(port: number): Promise<void> {
  if (hold) return Promise.resolve();
  return new Promise(resolve => {
    const srv = createServer(sock => sock.destroy());
    srv.once('error', err => { log?.write(`${stamp()} could not hold port ${port}: ${err.message}\n`); resolve(); });
    srv.listen(port, HOST, () => { hold = srv; resolve(); });
  });
}
function releasePort(): Promise<void> {
  const srv = hold; hold = null;
  return srv ? new Promise(resolve => srv.close(() => resolve())) : Promise.resolve();
}

/** Dừng một tiến trình: SIGTERM, quá hạn thì SIGKILL; xong khi nó đã thoát. */
export function stopProc(proc: ChildProcess): Promise<void> {
  if (proc.exitCode !== null || proc.signalCode !== null) return Promise.resolve();
  return new Promise(resolve => {
    const timer = setTimeout(() => { proc.kill('SIGKILL'); }, STOP_GRACE_MS);
    proc.once('exit', () => { clearTimeout(timer); resolve(); });
    proc.kill('SIGTERM');
  });
}

const demand = onDemand({
  running: () => whisperRunning(),
  async start() {
    // Chưa có model (#56): không chạy server; renderer xếp ghi chú vào hàng chờ tới khi tải xong
    if (!server || quitting || !server.model) return false;
    // Mỗi lần chạy theo nhu cầu lại được tự chạy lại một lần nếu server chết
    restarts = 0;
    const t0 = Date.now();
    await releasePort();
    // Lượt tự chạy lại nối sau lượt này (làm nóng làm server thoát): useWhisper chờ nó trước khi nhả request
    const ok = await boot(server.bin, server.model, server.port, server.requestPath, server.vad);
    if (ok) log?.write(`${stamp()} whisper-server ready in ${Date.now() - t0} ms\n`);
    return ok;
  },
  async stop() {
    const proc = child;
    if (!proc) return;
    planned.add(proc);
    log?.write(`${stamp()} stopping whisper-server: no requests for ${Math.round(idleMs() / 1000)} s\n`);
    await stopProc(proc);
    if (!quitting && server) await holdPort(server.port);
  },
  idleMs: idleMs(),
});
/** Thời gian rảnh trước khi tắt: TAWNY_WHISPER_IDLE_MS cho e2e (bản đóng gói luôn 10 phút) */
function idleMs() { const v = Number(devEnv('TAWNY_WHISPER_IDLE_MS')); return Number.isFinite(v) && v > 0 ? v : IDLE_MS; }

/** Chuẩn bị whisper-server đóng gói: chọn cổng và đường dẫn bí mật, chưa chạy (chạy khi có request đầu tiên, #88).
    Trả về địa chỉ (http://127.0.0.1:cổng/<đường dẫn bí mật>) hoặc rỗng nếu app không có whisper.cpp. */
export async function prepareWhisper(): Promise<string> {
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
  server = { ...found, port, requestPath };
  // pickPort chỉ thử mở rồi đóng: giữ cổng tới khi server chạy
  await holdPort(port);
  endpoint = `http://${HOST}:${port}${requestPath}`;
  return endpoint;
}

/** Request tới whisper-server đóng gói (url bắt đầu bằng địa chỉ của nó): chạy server nếu chưa chạy và giữ nó tới khi gọi release.
    null nếu url không phải của server đóng gói (Ollama, server người dùng tự chạy). */
export async function useWhisper(url: string): Promise<{ ok: boolean; release: () => void } | null> {
  if (!endpoint || !server || (url !== endpoint && !url.startsWith(endpoint + '/'))) return null;
  await switched();
  const held = await demand.use();
  // Server đang tự chạy lại sau khi thoát: chờ nó sẵn sàng và làm nóng xong (#192)
  return booting ? { ...held, ok: await booted(held.ok) } : held;
}
/** Model whisper-server dùng (đang chạy, hay sẽ chạy ở request sau), '' nếu app không có whisper.cpp hay chưa có model */
export function whisperModelPath() { return server ? server.model : ''; }

/** Đổi model (#56): request sau chạy whisper-server với model mới, cùng cổng và cùng đường dẫn (renderer giữ địa chỉ cũ).
    Server đang chạy model cũ thì dừng hẳn (không tự chạy lại) và giữ cổng như khi tắt vì rảnh. Renderer chặn đổi model khi
    đang tạo lời thoại (whisperBusy), nên không có request nào bị cắt. false khi app không có whisper.cpp, đang thoát hay thiếu file. */
let switching: Promise<boolean> = Promise.resolve(true);
export function restartWhisper(model: string): Promise<boolean> {
  switching = switching.then(async () => {
    if (!server || quitting || !existsSync(model)) return false;
    server = { ...server, model };
    const old = child;
    if (old) {
      planned.add(old);
      log?.write(`${stamp()} stopping whisper-server: speech model changed\n`);
      await stopProc(old);
      if (!quitting && server) await holdPort(server.port);
    }
    return !quitting;
  }, () => false);
  return switching;
}

/** Chờ mọi lượt đổi model đang chạy xong (#302): trong lúc server cũ đang dừng, demand vẫn thấy nó chạy và sẽ giao request cho nó.
    Lượt đổi mới xếp thêm trong lúc chờ thì chờ tiếp. Không gọi trong restartWhisper: lượt đổi sẽ chờ chính nó. */
async function switched(): Promise<void> {
  for (let p: Promise<boolean> | null = null; p !== switching;) { p = switching; await p.catch(() => false); }
}

/** Chạy sẵn server (renderer báo "Đang nạp model…" trong lúc chờ); đếm giờ rảnh từ lúc xong. false nếu không chạy được. */
export async function warmWhisper(): Promise<boolean> {
  if (!endpoint || !server) return false;
  await switched();
  const { ok, release } = await demand.use();
  release();
  return ok;
}

export function whisperEndpoint() { return endpoint; }
/** Đường dẫn thật của whisper-server.log (trong userData), để hộp lỗi whisper chỉ đúng chỗ. */
export function whisperLogFile() { return logFile; }
export function whisperRunning() { return !!child && child.exitCode === null && child.signalCode === null; }

/** Tắt server khi thoát app: SIGTERM, quá hạn thì SIGKILL. */
export function stopWhisper(): Promise<void> {
  quitting = true;
  demand.cancel();
  void releasePort();
  const proc = child;
  if (!proc) { log?.end(); log = null; return Promise.resolve(); }
  return stopProc(proc).then(() => { if (child === proc) child = null; log?.end(); log = null; });
}
/** Dọn đồng bộ khi tiến trình chính thoát bất ngờ (process 'exit'). */
export function killWhisperNow() { quitting = true; demand.cancel(); try { child?.kill('SIGKILL'); } catch { /* đã thoát */ } }
