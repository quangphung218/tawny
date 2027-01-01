import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { connect, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { app, ipcMain, MessageChannelMain, utilityProcess, type MessagePortMain } from 'electron';
import { devEnv } from './launch-guard.js';

/* Âm thanh của máy (giọng người bên kia trong Zoom/Meet/Teams) qua tawny-helper audio-tap (native/tawny-helper, Core Audio tap, macOS 14.2+).
   Helper ghi PCM float32 LE mono ra stdout, trạng thái/lỗi JSON từng dòng ra stderr. Tiến trình chính chạy và dừng helper nhưng không đọc PCM:
   stdout của helper là socket tới một tiến trình riêng (pcm-relay.ts), tiến trình đó gửi mẩu ~100 ms thẳng tới AudioWorklet của trang qua MessagePort.
   Nếu tiến trình chính đọc PCM thì mỗi lần nó đứng quá ~0,3 giây, socket đầy, helper phải chờ và macOS bỏ các mẫu của lúc đó.
   Không có helper thì renderer quay về getDisplayMedia (setDisplayMediaRequestHandler). */

const HELPER_NAME = 'tawny-helper';
// Không có mẩu PCM nào sau chừng này thì coi như không thu được
const NO_DATA_MS = 2000;
// Phiên mở để macOS hỏi quyền (#284): giữ tới khi người dùng trả lời, tap có thể chưa gửi mẫu nào khi hộp hỏi còn mở
const ASK_MS = 60_000;
// Chờ helper tự thoát (dọn tap, aggregate device) trước khi buộc dừng
const STOP_GRACE_MS = 2000;
const PROBE_TIMEOUT_MS = 5000;
const DEFAULT_RATE = 48000;
// Chờ tiến trình chuyển PCM sẵn sàng
const RELAY_MS = 5000;

export type SysAudioKind = 'missing' | 'permission' | 'unsupported' | 'nodata' | 'error';
export type SysAudioResult = { ok: true; sampleRate: number } | { ok: false; kind: SysAudioKind };
/** permission: prompt là chưa hỏi, không đọc được, hoặc helper cũ không báo (#284). Bị từ chối là kind permission. */
export type SysAudioProbe = { ok: true; permission: 'granted' | 'prompt' } | { ok: false; kind: SysAudioKind };

interface HelperPaths { env?: string; resourcesPath?: string; appPath?: string }

/** Thứ tự: TAWNY_HELPER (off = tắt hẳn; test e2e trỏ tới fake-helper.mjs; bản đóng gói bỏ qua), bản đóng gói (Contents/Resources/native), chạy từ mã nguồn (resources/native trong repo). */
export function findHelper(o: HelperPaths = {}): string | null {
  const env = 'env' in o ? o.env : devEnv('TAWNY_HELPER');
  if (env === 'off') return null;
  if (env) return existsSync(env) ? env : null;
  const resources = 'resourcesPath' in o ? o.resourcesPath : process.resourcesPath;
  const candidates = [
    resources && path.join(resources, 'native', HELPER_NAME),
    path.join(o.appPath ?? app.getAppPath(), 'resources', 'native', HELPER_NAME),
  ];
  return candidates.find(p => p && existsSync(p)) || null;
}

const toKind = (k: unknown): SysAudioKind => (k === 'permission' || k === 'unsupported' ? k : 'error');

/** audio-tap --probe: helper in đúng 1 dòng JSON ra stdout. Không chạy được (ENOENT, EBADARCH, dyld thiếu symbol trên macOS cũ)
    hoặc thoát mà không in gì thì là unsupported; hết giờ hay in sai định dạng là error. */
export function probeHelper(bin: string, timeoutMs = PROBE_TIMEOUT_MS): Promise<SysAudioProbe> {
  return new Promise(resolve => {
    // Lỗi spawn ngoài ENOENT/EACCES… (ví dụ EBADARCH) thì execFile ném ngay, không qua callback
    try {
      execFile(bin, ['audio-tap', '--probe'], { timeout: timeoutMs, windowsHide: true }, (err, stdout) => {
        if (!String(stdout).trim()) { resolve({ ok: false, kind: (err as { killed?: boolean } | null)?.killed ? 'error' : 'unsupported' }); return; }
        try {
          const res = JSON.parse(String(stdout).split('\n')[0]);
          resolve(res?.ok === true ? { ok: true, permission: res.permission === 'granted' ? 'granted' : 'prompt' } : { ok: false, kind: toKind(res?.kind) });
        } catch { resolve({ ok: false, kind: 'error' }); }
      });
    } catch { resolve({ ok: false, kind: 'unsupported' }); }
  });
}

// Mọi helper đang chạy, để tắt khi app thoát
const live = new Set<ChildProcess>();

/** Nơi nhận PCM của helper. socket: làm stdout của helper; data: đã có mẩu đầu tiên; gone: không nhận được nữa (relay thoát) */
export interface Relay { socket: Socket; on(ev: 'data' | 'gone', cb: () => void): void; close(): void }

/** Mở tiến trình pcm-relay.ts và nối tới nó. port: nơi nó gửi PCM. null: không mở được trong RELAY_MS. */
export async function openRelay(port: MessagePortMain): Promise<Relay | null> {
  const dir = await mkdtemp(path.join(tmpdir(), 'tawny-pcm-')).catch(() => '');
  if (!dir) return null;
  const file = path.join(dir, 's'); const child = utilityProcess.fork(path.join(import.meta.dirname, 'pcm-relay.js'), [], { serviceName: 'Tawny PCM relay', stdio: 'ignore' });
  const on: Partial<Record<'data' | 'gone', () => void>> = {}; const seen = new Set<string>(); let closed = false;
  const fire = (ev: 'data' | 'gone') => { seen.add(ev); on[ev]?.(); };
  const close = () => { if (closed) return; closed = true; child.kill(); };
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(reject, RELAY_MS);
      child.on('message', m => { if (m === 'ready') { clearTimeout(timer); resolve(); } else if (m === 'data') fire('data'); else if (m === 'end') close(); });
      child.once('exit', () => { clearTimeout(timer); reject(new Error('relay')); if (!closed) fire('gone'); });
      child.postMessage(file, [port]);
    });
    const socket = await new Promise<Socket>((resolve, reject) => { const s = connect(file); s.once('connect', () => resolve(s)); s.once('error', reject); });
    socket.on('error', () => { /* relay đã thoát */ });
    return { socket, close, on(ev, cb) { on[ev] = cb; if (seen.has(ev)) cb(); } };
  } catch { close(); return null; }
  finally { void rm(dir, { recursive: true, force: true }).catch(() => {}); }
}

export interface TapSession { readonly pid: number | undefined; stop(): Promise<void> }

function stopProc(proc: ChildProcess): Promise<void> {
  if (proc.exitCode !== null || proc.signalCode !== null) return Promise.resolve();
  return new Promise(resolve => {
    const timer = setTimeout(() => { proc.kill('SIGKILL'); }, STOP_GRACE_MS);
    proc.once('exit', () => { clearTimeout(timer); resolve(); });
    proc.kill('SIGTERM');
  });
}

/** Chạy `audio-tap`, PCM đi thẳng vào `relay`. Kết quả có khi relay nhận mẩu PCM đầu tiên, helper báo lỗi/thoát, hoặc hết `noDataMs` mà chưa có dữ liệu.
    `signal` dừng cả lúc chưa có kết quả. onEnded: helper dừng giữa chừng. Helper thoát thì relay cũng được đóng.
    Không spawn được (ENOENT, EBADARCH) hoặc thoát mà chưa in PCM hay dòng JSON nào (dyld lỗi trên macOS cũ) thì là unsupported. */
export function startTap(bin: string, relay: Relay, onEnded: () => void, opts: { noDataMs?: number; signal?: AbortSignal } = {}): Promise<{ result: SysAudioResult; session: TapSession | null }> {
  return new Promise(resolve => {
    if (opts.signal?.aborted) { relay.socket.destroy(); relay.close(); resolve({ result: { ok: false, kind: 'nodata' }, session: null }); return; }
    let proc: ChildProcess;
    // stdin để mở: tiến trình chính chết thì pipe đóng, helper tự thoát. Lỗi spawn như EBADARCH thì spawn ném ngay
    try { proc = spawn(bin, ['audio-tap'], { stdio: ['pipe', relay.socket, 'pipe'], windowsHide: true }); }
    catch { relay.socket.destroy(); relay.close(); resolve({ result: { ok: false, kind: 'unsupported' }, session: null }); return; }
    // Helper có bản riêng của socket; giữ bản này thì relay không biết lúc nào helper đóng stdout
    relay.socket.destroy();
    live.add(proc);
    let rate = DEFAULT_RATE;
    let errKind: SysAudioKind | '' = '';
    // Helper đã in PCM hay dòng JSON nào chưa
    let spoke = false;
    let settled = false;
    let stopping = false;
    const session: TapSession = {
      get pid() { return proc.pid; },
      stop() { stopping = true; return stopProc(proc); },
    };
    const settle = (result: SysAudioResult) => {
      if (settled) return;
      settled = true; clearTimeout(timer);
      resolve({ result, session: result.ok ? session : null });
    };
    const giveUp = () => { if (settled) return; stopping = true; void stopProc(proc); settle({ ok: false, kind: 'nodata' }); };
    const timer = setTimeout(giveUp, opts.noDataMs ?? NO_DATA_MS);
    opts.signal?.addEventListener('abort', giveUp, { once: true });

    proc.stdin?.on('error', () => { /* helper đã thoát */ });
    relay.on('data', () => { if (stopping) return; spoke = true; settle({ ok: true, sampleRate: rate }); });
    // Không còn ai nhận PCM: dừng helper, 'exit' bên dưới báo như khi helper tự dừng
    relay.on('gone', () => { void stopProc(proc); });
    let line = '';
    proc.stderr?.on('data', (b: Buffer) => {
      line += b.toString('utf8');
      let i;
      while ((i = line.indexOf('\n')) >= 0) {
        const raw = line.slice(0, i); line = line.slice(i + 1);
        try {
          const ev = JSON.parse(raw);
          spoke = true;
          if (ev?.event === 'started' && Number(ev.sampleRate) > 0) rate = Number(ev.sampleRate);
          if (ev?.event === 'error') errKind = toKind(ev.kind);
        } catch { /* dòng không phải JSON */ }
      }
    });
    // 'error' trước khi có kết quả: không chạy được helper (ENOENT, EACCES)
    proc.on('error', () => { live.delete(proc); relay.close(); settle({ ok: false, kind: 'unsupported' }); });
    proc.on('exit', () => {
      live.delete(proc);
      // Helper tự dừng: relay gửi nốt phần đã đọc rồi báo 'end' và được đóng ở openRelay; quá 1 giây thì đóng luôn
      if (stopping || !settled) relay.close(); else setTimeout(() => relay.close(), 1000);
      if (!settled) { settle({ ok: false, kind: errKind || (spoke ? 'error' : 'unsupported') }); return; }
      if (!stopping) onEnded();
    });
  });
}

/** Tắt mọi helper khi app thoát (will-quit, process 'exit'): SIGTERM để helper kịp xoá tap. */
export function killSystemAudioNow() {
  for (const proc of live) { try { proc.kill('SIGTERM'); } catch { /* đã thoát */ } }
}

export function setupSystemAudio(isAppUrl: (url: string) => boolean) {
  // Mỗi cửa sổ (webContents) một phiên
  const sessions = new Map<number, TapSession>(); let seq = 0;
  // Helper đang mở, chưa có kết quả: lệnh dừng hay lần mở sau phải dừng được nó
  const opening = new Map<number, AbortController>();
  const stopFor = async (id: number) => {
    opening.get(id)?.abort(); opening.delete(id);
    const s = sessions.get(id); if (!s) return;
    sessions.delete(id);
    await s.stop();
  };
  const allowed = (e: Electron.IpcMainInvokeEvent) => { if (!isAppUrl(e.senderFrame?.url || '')) throw new Error('Not allowed'); };

  ipcMain.handle('tawny:sysaudio-probe', async (e): Promise<SysAudioProbe> => {
    allowed(e);
    const bin = findHelper();
    return bin ? probeHelper(bin) : { ok: false, kind: 'missing' };
  });

  ipcMain.handle('tawny:sysaudio-start', async (e, ask?: unknown): Promise<SysAudioResult> => {
    allowed(e);
    const id = e.sender.id;
    await stopFor(id);
    const bin = findHelper();
    if (!bin) return { ok: false, kind: 'missing' };
    const ctl = new AbortController(); opening.set(id, ctl);
    const { port1, port2 } = new MessageChannelMain(); const key = ++seq;
    const fail = (r: SysAudioResult): SysAudioResult => { if (opening.get(id) === ctl) opening.delete(id); port2.close(); return r.ok ? { ok: false, kind: 'error' } : r; };
    const relay = await openRelay(port1);
    if (!relay) return fail({ ok: false, kind: 'error' });
    // Helper có thể dừng trước khi trang nhận port: báo sau khi port đã gửi
    let sent = false; let ended = false;
    const tell = () => { if (!e.sender.isDestroyed()) e.sender.send('tawny:sysaudio-ended', key); };
    // Tin gửi trước khi worklet nhận port nằm chờ trong port2
    const { result, session } = await startTap(bin, relay, () => {
      if (sessions.get(id) === session) sessions.delete(id);
      ended = true; if (sent) tell();
    }, { signal: ctl.signal, ...(ask === true ? { noDataMs: ASK_MS } : {}) });
    if (!result.ok || !session || e.sender.isDestroyed()) { await session?.stop(); return fail(result); }
    if (opening.get(id) === ctl) opening.delete(id);
    if (!ended) sessions.set(id, session);
    e.sender.once('destroyed', () => { void stopFor(id); });
    e.sender.postMessage('tawny:sysaudio-port', { sampleRate: result.sampleRate, key }, [port2]);
    sent = true; if (ended) tell();
    return result;
  });

  // scripts/check-packaged-launch.mjs hỏi: bản đóng gói có chạy được pcm-relay.js trong app.asar không. Không chạy helper nên macOS không hỏi quyền
  if (process.argv.includes('--check-relay')) void openRelay(new MessageChannelMain().port1).then(r => { console.log(`pcm-relay: ${r ? 'ok' : 'failed'}`); r?.socket.destroy(); r?.close(); });

  ipcMain.handle('tawny:sysaudio-stop', async e => { allowed(e); await stopFor(e.sender.id); });
  // Renderer crash: webContents vẫn còn (không có 'destroyed') nên helper sẽ thu tiếp âm thanh của máy cho tới lần ghi sau. Dừng ngay.
  app.on('render-process-gone', (_e, wc) => { void stopFor(wc.id); });
}
