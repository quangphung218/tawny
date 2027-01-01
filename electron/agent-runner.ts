import { spawn, type ChildProcess } from 'node:child_process';
import { accessSync, constants, existsSync, statSync } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { ownGroup } from './child-groups.js';

/* Chạy agent CLI trên máy (#55): Claude Code, Codex CLI, Gemini CLI, Aider hay lệnh người dùng tự thêm.
   File này không import electron để unit test chạy thật với tiến trình con (tests/unit/agent-runner.test.ts);
   phần IPC, hộp thoại, log nằm ở electron/agents.ts.

   - Lệnh mẫu là dữ liệu (BUILTIN_AGENTS, lệnh tự thêm): tách thành argv, không qua shell. {prompt} thành đúng một tham số;
     mẫu không có {prompt} thì prompt đi vào stdin. Không có cờ bỏ qua quyền nào được thêm mặc định.
   - Không đọc process.env (tests/unit/launch-guard.test.ts): agent chạy qua login shell của người dùng
     (`<shell> -lc 'exec "$0" "$@"' <đường dẫn tuyệt đối> <tham số>`), nên có PATH và biến trong .zprofile/.bash_profile như
     khi gõ ở Terminal. Env truyền vào chỉ gồm HOME, USER… lấy từ os.userInfo(). */

/** Agent có sẵn. install: lệnh cài gợi ý khi không tìm thấy. env: biến thêm cho tiến trình agent, chỉ agent có sẵn có
    (kho lệnh tự thêm không giữ trường này) */
export interface AgentDef { id: string; name: string; template: string; builtin?: boolean; install?: string; env?: Record<string, string> }
/* Mẫu lệnh phải chạy được trong thư mục thường mà người dùng vừa chọn (chưa là git repo, CLI chưa từng mở ở đó):
   - Codex: `codex exec` từ chối chạy ngoài git repo nếu thiếu --skip-git-repo-check. Cờ này chỉ bỏ bước kiểm git repo;
     sandbox và hỏi quyền giữ mặc định.
   - Gemini ≥ 0.40: chạy không tương tác ở thư mục chưa trust thì thoát lỗi (FatalUntrustedWorkspaceError). Cờ --skip-trust
     có từ 0.40 nhưng bản cũ hơn (yargs strict) báo lỗi tham số lạ, nên dùng biến GEMINI_CLI_TRUST_WORKSPACE=true, đúng biến mà
     --skip-trust đặt và thông báo lỗi của Gemini hướng dẫn; bản cũ bỏ qua biến này. Trust chỉ cho phiên này, không ghi vào
     trustedFolders.json; approval mode vẫn mặc định. Biến đặt trong .zprofile (=false) vẫn thắng vì login shell đọc sau. */
export const BUILTIN_AGENTS: AgentDef[] = [
  { id: 'claude', name: 'Claude Code', template: 'claude -p {prompt} --output-format stream-json --verbose', builtin: true, install: 'npm install -g @anthropic-ai/claude-code' },
  { id: 'codex', name: 'Codex CLI', template: 'codex exec --skip-git-repo-check {prompt}', builtin: true, install: 'npm install -g @openai/codex' },
  { id: 'gemini', name: 'Gemini CLI', template: 'gemini -p {prompt}', builtin: true, install: 'npm install -g @google/gemini-cli', env: { GEMINI_CLI_TRUST_WORKSPACE: 'true' } },
  { id: 'aider', name: 'Aider', template: 'aider --message {prompt}', builtin: true, install: 'python -m pip install aider-install && aider-install' },
];

/** Prompt dài hơn mức này không đưa vào argv: Linux giới hạn một tham số 128 KB (MAX_ARG_STRLEN), macOS cả argv+env ~1 MB */
export const MAX_ARG_BYTES = 100_000;
/** Quá giờ mặc định của một lần chạy */
export const RUN_TIMEOUT_MS = 30 * 60_000;
/** Dừng: SIGINT cả nhóm tiến trình, quá chừng này chưa thoát thì SIGKILL */
export const KILL_AFTER_MS = 5_000;

/* ---------- Lệnh mẫu ---------- */

/** Tách lệnh mẫu kiểu shell: khoảng trắng ngăn tham số, nháy đơn giữ nguyên văn, nháy kép và \ thoát ký tự. Không mở rộng $, ~, glob.
    Trả null khi nháy chưa đóng. */
export function splitTemplate(tpl: string): string[] | null {
  const out: string[] = []; let cur = ''; let has = false; let q: '' | "'" | '"' = '';
  for (let i = 0; i < tpl.length; i++) {
    const c = tpl[i];
    if (q === "'") { if (c === "'") q = ''; else cur += c; continue; }
    if (q === '"') {
      if (c === '"') q = '';
      else if (c === '\\' && i + 1 < tpl.length && '"\\$`'.includes(tpl[i + 1])) cur += tpl[++i];
      else cur += c;
      continue;
    }
    if (c === "'" || c === '"') { q = c; has = true; continue; }
    if (c === '\\' && i + 1 < tpl.length) { cur += tpl[++i]; has = true; continue; }
    if (/\s/.test(c)) { if (has || cur) out.push(cur); cur = ''; has = false; continue; }
    cur += c;
  }
  if (q) return null;
  if (has || cur) out.push(cur);
  return out;
}

/** Tên lệnh hợp lệ: tên trần (tìm trong PATH) hoặc đường dẫn tuyệt đối */
export function commandOk(cmd: string): boolean {
  return /^[A-Za-z0-9._+-]+$/.test(cmd) || (path.isAbsolute(cmd) && !cmd.includes('\0'));
}

export type BuildError = 'template' | 'too-long';
/** argv của một lần chạy: thay {prompt}, {cwd}. Mẫu không có {prompt} thì prompt đi vào stdin. */
export function buildArgs(tpl: string, prompt: string, cwd: string): { ok: true; cmd: string; args: string[]; stdin: string | null } | { ok: false; kind: BuildError } {
  const parts = splitTemplate(tpl);
  if (!parts || !parts.length || !commandOk(parts[0])) return { ok: false, kind: 'template' };
  const usesPrompt = parts.slice(1).some(p => p.includes('{prompt}'));
  if (usesPrompt && Buffer.byteLength(prompt) > MAX_ARG_BYTES) return { ok: false, kind: 'too-long' };
  const args = parts.slice(1).map(p => p.split('{prompt}').join(prompt).split('{cwd}').join(cwd));
  return { ok: true, cmd: parts[0], args, stdin: usesPrompt ? null : prompt };
}

/* ---------- Tìm CLI ---------- */

const isExec = (f: string) => { try { return statSync(f).isFile() && (accessSync(f, constants.X_OK), true); } catch { return false; } };
/** Thư mục hay có CLI cài bằng Homebrew, npm, pipx, bun, volta, mà login shell không phải lúc nào cũng thêm vào PATH */
export function commonDirs(home: string): string[] {
  return ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin', path.join(home, '.local/bin'), path.join(home, '.npm-global/bin'), path.join(home, '.bun/bin'), path.join(home, '.volta/bin'), path.join(home, '.cargo/bin')];
}
/** Đường dẫn tuyệt đối của lệnh: tìm theo thứ tự dirs; lệnh đã là đường dẫn tuyệt đối thì chỉ kiểm chạy được */
export function findOnPath(cmd: string, dirs: string[]): string | null {
  if (path.isAbsolute(cmd)) return isExec(cmd) ? cmd : null;
  if (!commandOk(cmd)) return null;
  for (const d of dirs) { if (!d || !path.isAbsolute(d)) continue; const f = path.join(d, cmd); if (isExec(f)) return f; }
  return null;
}

/* ---------- Login shell ---------- */

/** Shell hiểu `exec "$0" "$@"` và `printf %s "$PATH"`. fish, nu, xonsh… không theo cú pháp POSIX: dùng zsh hay sh của hệ thống. */
const POSIX_SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh']);
export function posixShell(userShell: string | null | undefined, exists: (f: string) => boolean = existsSync): string {
  if (userShell && path.isAbsolute(userShell) && POSIX_SHELLS.has(path.basename(userShell)) && exists(userShell)) return userShell;
  return exists('/bin/zsh') ? '/bin/zsh' : '/bin/sh';
}
/** argv chạy file qua login shell: tham số đi nguyên văn qua "$@", không ghép chuỗi lệnh */
export function loginArgv(shell: string, file: string, args: string[]): [string, string[]] {
  return [shell, ['-lc', 'exec "$0" "$@"', file, ...args]];
}
/** Env tối thiểu cho tiến trình con; login shell tự thêm PATH và biến trong hồ sơ của người dùng */
export function baseEnv(u: { username: string; homedir: string }, shell: string, extra: Record<string, string> = {}): Record<string, string> {
  return { HOME: u.homedir, USER: u.username, LOGNAME: u.username, SHELL: shell, LANG: 'en_US.UTF-8', TERM: 'dumb', NO_COLOR: '1', ...extra };
}
/** PATH của login shell (đọc một lần, quá 5 giây thì bỏ). Dòng cuối của stdout là PATH: hồ sơ in thêm chữ thì bỏ qua phần trước. */
export function loginPath(shell: string, env: Record<string, string>, timeoutMs = 5000): Promise<string[]> {
  return new Promise(resolve => {
    let out = ''; let done = false;
    const finish = (dirs: string[]) => { if (done) return; done = true; clearTimeout(timer); resolve(dirs); };
    let child: ChildProcess;
    try { child = spawn(shell, ['-lc', 'printf "\\n%s" "$PATH"'], { env, stdio: ['ignore', 'pipe', 'ignore'] }); } catch { resolve([]); return; }
    const timer = setTimeout(() => { child.kill('SIGKILL'); finish([]); }, timeoutMs);
    child.stdout!.on('data', d => { out += d; });
    child.on('error', () => finish([]));
    child.on('close', () => { const last = out.split('\n').pop() || ''; finish(last.split(':').filter(d => path.isAbsolute(d))); });
  });
}

/* ---------- Dò phiên bản ---------- */

/** Dòng cuối có chữ của `<cli> --version` (hồ sơ đăng nhập có thể in chữ trước đó); lỗi, quá giờ hay không in gì thì '' */
export function readVersion(argv: [string, string[]], env: Record<string, string>, timeoutMs = 8000): Promise<string> {
  return new Promise(resolve => {
    let out = ''; let done = false;
    const finish = () => { if (done) return; done = true; clearTimeout(timer); resolve((out.split('\n').map(l => l.trim()).filter(Boolean).pop() || '').slice(0, 120)); };
    let child: ChildProcess;
    try { child = spawn(argv[0], argv[1], { env, stdio: ['ignore', 'pipe', 'pipe'] }); } catch { resolve(''); return; }
    const timer = setTimeout(() => { child.kill('SIGKILL'); finish(); }, timeoutMs);
    child.stdout!.on('data', d => { out += d; }); child.stderr!.on('data', d => { if (!out) out += d; });
    child.on('error', finish); child.on('close', finish);
  });
}

/* ---------- File đổi trong thư mục làm việc ---------- */

const SKIP_DIRS = new Set(['.git', 'node_modules', '.hg', '.svn', '.venv', '__pycache__', '.next', 'dist', 'build', 'target']);
export interface Snapshot { files: Map<string, string>; complete: boolean }
/** Liệt kê file (đường dẫn tương đối → mtime:size) bằng fs/promises để không chặn tiến trình chính.
    Chạm giới hạn mục hay độ sâu thì complete=false: diffSnapshots không suy ra file "đã xoá" từ bản thiếu. */
export async function snapshot(root: string, { limit = 20_000, depth = 8 } = {}): Promise<Snapshot> {
  const files = new Map<string, string>(); let complete = true; let seen = 0;
  async function walk(dir: string, d: number) {
    if (!complete) return;
    if (d > depth) { complete = false; return; }
    let ents;
    try { ents = await readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      if (++seen > limit) { complete = false; return; }
      const full = path.join(dir, e.name);
      if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) await walk(full, d + 1); continue; }
      if (!e.isFile()) continue;
      try { const s = await stat(full); files.set(path.relative(root, full), `${s.mtimeMs}:${s.size}`); } catch { /* vừa bị xoá */ }
    }
  }
  await walk(root, 0);
  return { files, complete };
}
export type ChangeKind = 'added' | 'modified' | 'deleted';
export interface Changed { path: string; kind: ChangeKind }
/** File thêm, sửa, xoá giữa hai lần liệt kê (tối đa max mục). Một trong hai bản thiếu thì không báo xoá. */
export function diffSnapshots(a: Snapshot, b: Snapshot, max = 200): { changed: Changed[]; complete: boolean } {
  const out: Changed[] = [];
  for (const [p, v] of b.files) { const old = a.files.get(p); if (old === undefined) out.push({ path: p, kind: 'added' }); else if (old !== v) out.push({ path: p, kind: 'modified' }); }
  const both = a.complete && b.complete;
  if (both) for (const p of a.files.keys()) if (!b.files.has(p)) out.push({ path: p, kind: 'deleted' });
  out.sort((x, y) => x.path.localeCompare(y.path));
  return { changed: out.slice(0, max), complete: both && out.length <= max };
}

/* ---------- Đọc output ---------- */

/** Một dòng stdout thành chữ hiện cho người dùng. Dòng stream-json của Claude Code: lấy chữ của assistant, kết quả cuối
    (result) trả về riêng để Lưu vào ghi chú; dòng JSON khác (system, tool_use) bỏ qua. Dòng không phải JSON giữ nguyên. */
export function agentText(line: string): { text: string; result?: string } {
  const s = line.trim();
  if (!s.startsWith('{')) return { text: line };
  let j: any;
  try { j = JSON.parse(s); } catch { return { text: line }; }
  if (j && j.type === 'result' && typeof j.result === 'string') return { text: '', result: j.result };
  if (j && j.type === 'assistant' && j.message && Array.isArray(j.message.content)) {
    return { text: j.message.content.filter((c: any) => c && c.type === 'text' && typeof c.text === 'string').map((c: any) => c.text).join('\n') };
  }
  if (j && typeof j.type === 'string') return { text: '' };
  return { text: line };
}

/* ---------- Chạy ---------- */

export type RunKind = 'missing' | 'error' | 'stopped' | 'timeout';
export interface RunEnd { code: number | null; signal: string | null; kind?: RunKind; message?: string }
export interface RunHandle { done: Promise<RunEnd>; stop(): void; pid?: number }
export interface StartOpts {
  argv: [string, string[]]; cwd: string; env: Record<string, string>; stdin: string | null;
  onOut(text: string, stream: 'out' | 'err'): void; timeoutMs?: number; killAfterMs?: number;
  /** Thay process.kill (test) */
  kill?: (pid: number, sig: NodeJS.Signals) => void;
}
/** Chạy agent thành nhóm tiến trình riêng (detached) để Dừng gửi SIGINT cho cả tiến trình con của agent. */
export function startAgent(o: StartOpts): RunHandle {
  // Nhóm không còn tiến trình nào (ESRCH) thì không gửi riêng cho pid: pid đó có thể đã thuộc tiến trình khác
  const kill = o.kill || ((pid: number, sig: NodeJS.Signals) => { try { process.kill(-pid, sig); } catch (e) { if ((e as NodeJS.ErrnoException).code === 'ESRCH') return; try { process.kill(pid, sig); } catch { /* đã thoát */ } } });
  let child: ChildProcess; let stopKind: RunKind | undefined; let exited = false;
  let killTimer: NodeJS.Timeout | undefined; let timeout: NodeJS.Timeout | undefined;
  const done = new Promise<RunEnd>(resolve => {
    let ended = false;
    // Đã Dừng thì giữ hẹn SIGKILL dù tiến trình chính của agent đã thoát: tiến trình cháu bỏ qua SIGINT và không giữ pipe
    // vẫn còn trong nhóm sau 'close' (#213)
    const end = (r: RunEnd) => { if (ended) return; ended = true; exited = true; if (!stopKind) clearTimeout(killTimer); clearTimeout(timeout); resolve(r); };
    try {
      child = ownGroup(spawn(o.argv[0], o.argv[1], { cwd: o.cwd, env: o.env, detached: process.platform !== 'win32', stdio: [o.stdin === null ? 'ignore' : 'pipe', 'pipe', 'pipe'] }));
    } catch (e) { end({ code: null, signal: null, kind: 'error', message: (e as Error).message }); return; }
    child.stdout!.setEncoding('utf8'); child.stderr!.setEncoding('utf8');
    child.stdout!.on('data', (d: string) => o.onOut(d, 'out'));
    child.stderr!.on('data', (d: string) => o.onOut(d, 'err'));
    if (o.stdin !== null && child.stdin) { child.stdin.on('error', () => {}); child.stdin.end(o.stdin); }
    child.on('error', (e: NodeJS.ErrnoException) => end({ code: null, signal: null, kind: e.code === 'ENOENT' ? 'missing' : 'error', message: e.message }));
    child.on('close', (code, signal) => end({ code, signal, ...(stopKind ? { kind: stopKind } : {}) }));
    timeout = setTimeout(() => stop('timeout'), o.timeoutMs ?? RUN_TIMEOUT_MS);
  });
  function stop(kind: RunKind = 'stopped') {
    if (exited || !child || !child.pid || stopKind) return;
    stopKind = kind;
    const pid = child.pid;
    kill(pid, 'SIGINT');
    // SIGKILL cả nhóm, không chỉ khi tiến trình chính chưa thoát (ESRCH khi nhóm đã trống thì bỏ qua)
    killTimer = setTimeout(() => kill(pid, 'SIGKILL'), o.killAfterMs ?? KILL_AFTER_MS);
  }
  return { done, stop: () => stop('stopped'), get pid() { return child?.pid; } };
}
