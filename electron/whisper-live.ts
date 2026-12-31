import { spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import { onDemand } from './whisper-demand.js';
import { trackServer } from './server-pids.js';
import { portFree } from './whisper-port.js';
import { devEnv } from './launch-guard.js';
import { logWhisper, newRequestPath, pipeWhisperLog, serverArgs, stopProc, waitReady, warmUp, whisperBinary } from './whisper.js';

/* =====================================================================
   WHISPER-SERVER THỨ HAI CHO LỜI THOẠI TRỰC TIẾP (#330): chạy model nhỏ đã tải khi model người dùng chọn không theo kịp lời nói
   (recording/live-model.ts quyết định). Server chính giữ model đã chọn, dùng để chép lại cả file sau khi dừng ghi.
   Chỉ chạy khi renderer xin, tắt sau LIVE_IDLE_MS không có request. Mỗi lần chạy có cổng và đường dẫn bí mật mới: tắt rồi thì
   cổng cũ có thể thuộc về app khác, nên địa chỉ cũ bị từ chối (useLiveWhisper) chứ không gửi âm thanh tới đó.
   ===================================================================== */
export const LIVE_IDLE_MS = 2 * 60_000;

interface Live { model: string; endpoint: string; port: number; requestPath: string }
let live: Live | null = null;
let child: ChildProcess | null = null;
let quitting = false;
/** Mọi địa chỉ đã cấp từ lúc mở app */
const issued = new Set<string>();
export function liveWhisperRunning() { return !!child && child.exitCode === null && child.signalCode === null; }
const alive = (proc: ChildProcess) => child === proc && liveWhisperRunning();

function idleMs() { const v = Number(devEnv('TAWNY_WHISPER_IDLE_MS')); return Number.isFinite(v) && v > 0 ? v : LIVE_IDLE_MS; }

const demand = onDemand({
  running: liveWhisperRunning,
  async start() {
    const own = whisperBinary(); const cur = live;
    if (!own || !cur || quitting) return false;
    const args = serverArgs(cur.model, cur.port, cur.requestPath, own.vad);
    logWhisper(`live model: ${path.basename(cur.model)}`);
    const proc = spawn(own.bin, args, { cwd: path.dirname(own.bin), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    child = proc; trackServer(proc, own.bin, args);
    pipeWhisperLog(proc, cur.requestPath);
    proc.on('error', err => logWhisper(`could not start whisper-server for the live model: ${err.message}`));
    proc.on('exit', (code, signal) => {
      if (child === proc) { child = null; live = null; }
      logWhisper(`whisper-server for the live model exited (code ${code}, signal ${signal})`);
    });
    if (!(await waitReady(proc, cur.endpoint))) { if (alive(proc)) await stopProc(proc); return false; }
    if (own.vad) await warmUp(cur.endpoint);
    return alive(proc);
  },
  async stop() { if (child) await stopProc(child); },
  idleMs: idleMs(),
});

let turn: Promise<unknown> = Promise.resolve();
/** Chạy server với `model` nếu chưa chạy; trả địa chỉ của nó, '' khi không chạy được. Các lượt gọi nối tiếp nhau. */
export function startLiveWhisper(model: string): Promise<string> {
  const p = turn.then(async () => {
    if (!model || !whisperBinary()) return '';
    if (child && live?.model !== model) await stopProc(child);
    if (!live) {
      const port = await portFree(0); if (!port) return '';
      const requestPath = newRequestPath();
      live = { model, port, requestPath, endpoint: `http://127.0.0.1:${port}${requestPath}` };
      issued.add(live.endpoint);
    }
    const { endpoint } = live;
    const { ok, release } = await demand.use(); release();
    if (!ok && live?.endpoint === endpoint) live = null;
    return ok ? endpoint : '';
  });
  turn = p.catch(() => {});
  return p.catch(() => '');
}

/** Request tới server này: giữ nó tới khi gọi release. null nếu url không phải của nó; ném lỗi nếu server đó đã tắt. */
export async function useLiveWhisper(url: string): Promise<{ ok: boolean; release: () => void } | null> {
  const mine = [...issued].find(e => url === e || url.startsWith(e + '/')); if (!mine) return null;
  const held = await demand.use();
  if (held.ok && live?.endpoint === mine) return held;
  held.release();
  throw new Error('The live speech server has stopped');
}

/** Dừng server nếu nó đang dùng file model này (sắp xoá file) */
export async function releaseLiveModel(model: string) { await turn; if (child && live?.model === model) await stopProc(child); }

export function stopLiveWhisper(): Promise<void> { quitting = true; demand.cancel(); return child ? stopProc(child) : Promise.resolve(); }
export function killLiveWhisperNow() { quitting = true; demand.cancel(); try { child?.kill('SIGKILL'); } catch { /* đã thoát */ } }
