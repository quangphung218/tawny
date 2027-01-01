import { execFile, type ChildProcess } from 'node:child_process';
import { open, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { app } from 'electron';
import { childEnv } from './launch-guard.js';

/* =====================================================================
   SERVER CÒN CHẠY SAU KHI APP BỊ TẮT ĐỘT NGỘT (#400). Force Quit hay crash thì tiến trình chính không kịp dừng whisper-server, llama-server:
   chúng chạy tiếp và giữ RAM. Mỗi server app chạy có một dòng trong <userData>/servers.json; lần mở sau dừng những server còn chạy.
   pid có thể đã được cấp lại cho tiến trình khác, nên chỉ dừng khi pid, thời điểm bắt đầu và dòng lệnh (đường dẫn binary, model, cổng) đều khớp.
   Server người dùng tự chạy không bao giờ có trong file này. Windows không có ps: không dừng gì.
   ===================================================================== */
export interface ServerEntry {
  pid: number;
  /** Lúc app gọi spawn (ms) */
  started: number;
  bin: string;
  /** Phần đầu của tham số: -m <model> --host … --port <cổng>. Không có đường dẫn bí mật của whisper-server (#77) */
  args: string;
}
/** Dòng `ps` của một tiến trình */
export interface Proc { pid: number; started: number; command: string }

/** ps báo tuổi tiến trình tròn giây */
const START_SLACK_MS = 3000;
const PS_LIMIT_MS = 3000;
const GONE_LIMIT_MS = 1000;
const HEAD_ARGS = 6;

const file = () => path.join(app.getPath('userData'), 'servers.json');
let list: ServerEntry[] = [];
let writing: Promise<unknown> = Promise.resolve();
/** Ghi file tạm rồi đổi tên: app bị tắt giữa chừng thì bản cũ còn nguyên */
function store() {
  writing = writing.then(async () => {
    const f = file();
    if (!list.length) { await rm(f, { force: true }); return; }
    await writeFile(f + '.tmp', JSON.stringify(list), { mode: 0o600 }); await rename(f + '.tmp', f);
  }).catch(() => { /* không ghi được: lần mở sau không biết server này */ });
  return writing;
}

/** Gọi ngay sau spawn. args: đúng tham số đã truyền, bắt đầu bằng -m, --host, --port */
export function trackServer(proc: ChildProcess, bin: string, args: string[], started = Date.now()) {
  if (!proc.pid || process.platform === 'win32') return;
  const entry: ServerEntry = { pid: proc.pid, started, bin, args: args.slice(0, HEAD_ARGS).join(' ') };
  list.push(entry); void store();
  proc.once('exit', () => { list = list.filter(x => x !== entry); void store(); });
}

/** "[[dd-]hh:]mm:ss" của ps → giây; NaN khi không đọc được */
export function etimeSeconds(s: string): number {
  const m = /^(?:(?:(\d+)-)?(\d+):)?(\d+):(\d+)$/.exec(s.trim()); if (!m) return NaN;
  return Number(m[1] || 0) * 86400 + Number(m[2] || 0) * 3600 + Number(m[3]) * 60 + Number(m[4]);
}
/** wrapper: bin là script, nên ps có thể chỉ hiện chương trình mà script gọi bằng exec (server giả lúc test) */
export function sameServer(e: ServerEntry, p: Proc | undefined, wrapper = false): boolean {
  if (!p || p.pid !== e.pid || !(Math.abs(p.started - e.started) <= START_SLACK_MS)) return false;
  const cmd = ` ${p.command} `;
  return cmd.includes(` ${e.args} `) && (wrapper || cmd.includes(` ${e.bin} `));
}

/** Tiến trình còn chạy trong các pid này; null khi không hỏi được */
function look(pids: number[]): Promise<Proc[] | null> {
  return new Promise(resolve => {
    // LC_ALL: ps ở locale C đổi chữ có dấu trong đường dẫn thành mã
    // Không được phép chạy ps (EPERM, ví dụ trong sandbox) thì execFile ném lỗi ngay, không gọi callback
    try {
      execFile('/bin/ps', ['-ww', '-o', 'pid=,etime=,command=', '-p', pids.join(',')], { env: childEnv({ LC_ALL: 'en_US.UTF-8' }), timeout: PS_LIMIT_MS, maxBuffer: 4 * 1024 * 1024 }, (err, out) => {
        // Mã 1 và không có dòng nào: không pid nào còn chạy
        if (err && !(err.code === 1 && !out.trim())) { resolve(null); return; }
        const now = Date.now();
        resolve(out.split('\n').flatMap(l => { const m = /^\s*(\d+)\s+(\S+)\s+(.*)$/.exec(l); return m ? [{ pid: Number(m[1]), started: now - etimeSeconds(m[2]) * 1000, command: m[3] }] : []; }));
      });
    } catch { resolve(null); }
  });
}
async function isScript(bin: string): Promise<boolean> {
  try { const f = await open(bin); try { return (await f.read(Buffer.alloc(2), 0, 2, 0)).buffer.toString('latin1') === '#!'; } finally { await f.close(); } } catch { return false; }
}
const valid = (e: any): e is ServerEntry => !!e && Number.isInteger(e.pid) && e.pid > 1 && Number.isFinite(e.started) && [e.bin, e.args].every(s => typeof s === 'string' && !!s);
const running = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };

/** Dừng server của lần chạy trước. Gọi một lần lúc mở app, trước khi chọn cổng (server cũ còn giữ cổng). Không bao giờ ném lỗi. */
export async function stopLeftServers(): Promise<void> {
  if (process.platform === 'win32') return;
  let old: ServerEntry[] = [];
  try { const v: unknown = JSON.parse(await readFile(file(), 'utf8')); if (Array.isArray(v)) old = v.filter(valid); } catch { return; /* chưa có file, hay file hỏng */ }
  const procs = old.length ? await look(old.map(e => e.pid)) : [];
  // Không hỏi được ps: giữ danh sách cho lần mở sau
  if (!procs) { list.push(...old); return; }
  const kept: ServerEntry[] = [];
  for (const e of old) {
    if (!sameServer(e, procs.find(p => p.pid === e.pid), await isScript(e.bin))) continue;
    // SIGKILL như killWhisperNow: server không giữ dữ liệu nào cần lưu
    try { process.kill(e.pid, 'SIGKILL'); } catch { /* vừa thoát */ }
    for (const until = Date.now() + GONE_LIMIT_MS; running(e.pid) && Date.now() < until;) await new Promise(r => setTimeout(r, 20));
    if (running(e.pid)) kept.push(e);
    console.error(`[tawny] stopped ${path.basename(e.bin)} (pid ${e.pid}) from the last session`);
  }
  list.push(...kept); await store();
}
