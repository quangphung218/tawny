// Kiểm bản đóng gói mở được: chạy file thực thi của bản đóng gói, đợi vài giây, app phải còn sống và đã mở cửa sổ.
//   node scripts/check-packaged-launch.mjs [Tawny.app | release/linux-unpacked | release/win-unpacked] [--seconds 10]
// npm run dist:mac (dist:linux, dist:win) và job package-smoke của CI gọi sau electron-builder. Linux không màn hình: chạy
// dưới xvfb-run. Chết sớm (crash lúc nạp main, ký sai…) hay chưa có renderer thì exit 1, in mã thoát, log và (macOS) crash
// report mới nhất. macOS: tiến trình pcm-relay phải mở được. Dữ liệu app ghi vào thư mục tạm (--user-data-dir: bản đóng gói bỏ qua TAWNY_USER_DATA), không đụng dữ
// liệu thật. Trước đó kiểm Electron fuses (electron-builder.yml electronFuses, #78), LICENSE, THIRD_PARTY_NOTICES.md (#94, đúng phiên bản đang cài) và
// app.asar (#141): dưới MAX_ASAR_BYTES, node_modules chỉ có cây `dependencies` (gói renderer do Vite gộp ở devDependencies).
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { FuseV1Options, getCurrentFuseWire } from '@electron/fuses';
import { executableOf, resourcesDir } from './app-layout.mjs';
import { asarProblems } from './shipped-packages.mjs';
import { renderNotices } from './third-party-notices.mjs';
import { APP_PATH } from './whisper-bundle.mjs';

export const DEFAULT_SECONDS = 10;
// Renderer của cửa sổ chính: Electron tạo khi BrowserWindow được mở (electron/main.ts createWindow). Dòng lệnh của tiến trình
// renderer có --type=renderer trên mọi OS; macOS còn có tên "<app> Helper (Renderer)".
const RENDERER = '--type=renderer';
/** Giấy phép phải có trong thư mục tài nguyên của bản đóng gói (electron-builder.yml extraResources, #94) */
export const LICENSE_FILES = ['LICENSE', 'THIRD_PARTY_NOTICES.md'];
/** macOS: app chạy với --check-relay in dòng này khi mở được tiến trình chuyển âm thanh của máy (electron/system-audio.ts) */
const RELAY_OK = 'pcm-relay: ok';
const CRASH_DIR = path.join(homedir(), 'Library', 'Logs', 'DiagnosticReports');

const sleep = ms => new Promise(r => setTimeout(r, ms));

/** Đọc `ps -A -o pid=,ppid=,command=`. */
export function parsePs(out) {
  // Windows (PowerShell) kết thúc dòng bằng \r\n: "." của regex không khớp \r nên phải tách cả \r
  return out.split(/\r?\n/).map(l => l.match(/^\s*(\d+)\s+(\d+)\s+(.*)$/)).filter(Boolean)
    .map(m => ({ pid: Number(m[1]), ppid: Number(m[2]), command: m[3] }));
}
/** Mọi tiến trình con, cháu của pid. */
export function descendants(procs, pid) {
  const out = []; const queue = [pid];
  while (queue.length) {
    const p = queue.shift();
    for (const c of procs) if (c.ppid === p && !out.includes(c)) { out.push(c); queue.push(c.pid); }
  }
  return out;
}
export function hasRenderer(procs, pid) { return descendants(procs, pid).some(p => p.command.includes(RENDERER) || p.command.includes('Helper (Renderer)')); }

/** LICENSE và THIRD_PARTY_NOTICES.md có trong thư mục tài nguyên và không rỗng; trả danh sách lỗi */
export function licenseProblems(app, platform = process.platform) {
  const dir = resourcesDir(app, platform);
  return LICENSE_FILES.filter(f => { try { return !statSync(path.join(dir, f)).size; } catch { return true; } })
    .map(f => `thiếu ${path.join(dir, f)} (extraResources trong electron-builder.yml)`);
}

/** THIRD_PARTY_NOTICES.md trong bản đóng gói đúng từng phiên bản đang cài: bản commit được phép cũ số phiên bản (PR Dependabot),
    npm run electron:build sinh lại trước khi đóng gói. Thiếu file thì licenseProblems đã báo. */
export function noticesProblems(app, platform = process.platform, want = renderNotices()) {
  const file = path.join(resourcesDir(app, platform), 'THIRD_PARTY_NOTICES.md');
  let got; try { got = readFileSync(file, 'utf8'); } catch { return []; }
  return got && got !== want ? [`${file} khác bản sinh từ package-lock.json (chạy npm run electron:build trước electron-builder)`] : [];
}

/** Tóm tắt crash report .ips (dòng đầu là JSON tiêu đề, phần sau là JSON chi tiết): loại lỗi và vài frame của thread chết. */
export function summarizeIps(text, maxFrames = 6) {
  const nl = text.indexOf('\n');
  let body;
  try { body = JSON.parse(text.slice(nl + 1)); } catch { return ''; }
  const ex = body.exception || {};
  const thread = (body.threads || []).find(t => t.triggered) || {};
  const images = body.usedImages || [];
  const frames = (thread.frames || []).slice(0, maxFrames).map(f => `    ${images[f.imageIndex]?.name || '?'} ${f.symbol || `+${f.imageOffset}`}`);
  return [`  ${ex.type || '?'} (${ex.signal || '?'}) trên thread ${thread.name || thread.queue || '?'}`, ...frames].join('\n');
}

/** Fuse phải có trên bản đóng gói: tiến trình khác không chạy được Node trong app (ELECTRON_RUN_AS_NODE, NODE_OPTIONS,
    --inspect), app chỉ nạp code trong app.asar đã ký kèm hash. Khớp electronFuses trong electron-builder.yml. */
// Giá trị một ô trong fuse wire: ký tự '1' bật, '0' tắt (FuseState.ENABLE/DISABLE của @electron/fuses; test so hai giá trị)
export const FUSE_ON = 0x31, FUSE_OFF = 0x30;
export const REQUIRED_FUSES = {
  RunAsNode: false,
  EnableNodeOptionsEnvironmentVariable: false,
  EnableNodeCliInspectArguments: false,
  OnlyLoadAppFromAsar: true,
  EnableEmbeddedAsarIntegrityValidation: true,
};
/** So fuse wire (getCurrentFuseWire) với REQUIRED_FUSES, trả danh sách lỗi. */
export function fuseProblems(wire) {
  const out = [];
  for (const [name, want] of Object.entries(REQUIRED_FUSES)) {
    const got = wire[FuseV1Options[name]];
    const state = got === FUSE_ON ? true : got === FUSE_OFF ? false : null;
    if (state !== want) out.push(`fuse ${name} đang ${state === null ? `không đọc được (${got})` : state ? 'bật' : 'tắt'}, cần ${want ? 'bật' : 'tắt'}`);
  }
  return out;
}
/** Đọc fuse của file thực thi trong .app. */
export async function checkFuses(app) {
  const exe = executableOf(app);
  if (!exe || !existsSync(exe)) return [missingExe(app)];
  try { return fuseProblems(await getCurrentFuseWire(exe)); } catch (e) { return [`không đọc được fuse của ${exe}: ${e.message}`]; }
}

const missingExe = app => (process.platform === 'darwin' ? `không đọc được CFBundleExecutable trong ${path.join(app, 'Contents', 'Info.plist')}` : `không có file chạy ${executableOf(app)}`);
/* Windows không có ps: PowerShell in cùng định dạng "pid ppid dòng lệnh" để parsePs đọc chung. Gửi lệnh bằng -EncodedCommand
   (base64 UTF-16LE): dấu " trong -Command bị cách Windows tách tham số làm hỏng (package-smoke 03/12/2026 không thấy renderer). */
// Ghi thẳng ra [Console]::Out, nối bằng \n: qua Out-Default thì PowerShell ngắt dòng dài theo độ rộng console
export const PS_WIN = "$l = Get-CimInstance Win32_Process | ForEach-Object { '{0} {1} {2}' -f $_.ProcessId, $_.ParentProcessId, ($_.CommandLine -replace '[\\r\\n]', ' ') }; [Console]::Out.Write(($l -join [char]10))";
export const psWinArgs = () => ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(PS_WIN, 'utf16le').toString('base64')];
const listProcs = () => parsePs((process.platform === 'win32'
  ? spawnSync('powershell.exe', psWinArgs(), { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, windowsHide: true })
  : spawnSync('ps', ['-A', '-o', 'pid=,ppid=,command='], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })).stdout || '');
const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };

function newCrashReports(name, since) {
  if (process.platform !== 'darwin' || !existsSync(CRASH_DIR)) return [];
  const want = name.normalize('NFC');
  return readdirSync(CRASH_DIR).filter(f => f.normalize('NFC').startsWith(want) && f.endsWith('.ips'))
    .map(f => path.join(CRASH_DIR, f)).filter(f => statSync(f).mtimeMs >= since - 1000)
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
}

async function stop(pid) {
  const kids = descendants(listProcs(), pid);
  // Windows: SIGTERM của Node là TerminateProcess, không tắt tiến trình con; taskkill /T tắt cả cây
  if (process.platform === 'win32') { spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' }); return; }
  try { process.kill(pid, 'SIGTERM'); } catch { /* đã thoát */ }
  for (let i = 0; i < 20 && alive(pid); i++) await sleep(250);
  for (const p of [{ pid }, ...kids]) if (alive(p.pid)) try { process.kill(p.pid, 'SIGKILL'); } catch { /* đã thoát */ }
}

/** Trả danh sách lỗi, rỗng là app còn sống sau `seconds` giây và có renderer. */
export async function checkLaunch(app, { seconds = DEFAULT_SECONDS, log = console.log } = {}) {
  if (!existsSync(app)) return [`không có ${app}`];
  const exe = executableOf(app);
  if (!exe || !existsSync(exe)) return [missingExe(app)];
  const userData = mkdtempSync(path.join(tmpdir(), 'tawny-launch-'));
  const started = Date.now();
  const proc = spawn(exe, [`--user-data-dir=${userData}`, ...(process.platform === 'darwin' ? ['--check-relay'] : [])], { env: { ...process.env, ELECTRON_ENABLE_LOGGING: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = ''; let relay = process.platform !== 'darwin'; const keep = d => { output += d; relay ||= output.includes(RELAY_OK); output = output.slice(-4000); };
  proc.stdout.on('data', keep); proc.stderr.on('data', keep);
  let exited = null;
  proc.on('exit', (code, signal) => { exited = { code, signal }; });
  proc.on('error', err => { exited = { code: null, signal: null, error: err.message }; });
  log(`Chạy ${exe} trong ${seconds} giây…`);
  const problems = [];
  try {
    for (let t = 0; t < seconds * 1000 && !exited; t += 250) await sleep(250);
    if (exited) {
      const ms = Date.now() - started;
      problems.push(`app thoát sau ${(ms / 1000).toFixed(1)} giây (${exited.error || `code ${exited.code}, signal ${exited.signal}`})`);
      if (output.trim()) problems.push(`log:\n${output.trim()}`);
      await sleep(3000); // ReportCrash cần chút thời gian để ghi .ips
      const [ips] = newCrashReports(path.basename(exe), started);
      if (ips) problems.push(`crash report ${ips}\n${summarizeIps(readFileSync(ips, 'utf8'))}`);
    } else if (!hasRenderer(listProcs(), proc.pid)) {
      const procs = listProcs(); const kids = descendants(procs, proc.pid);
      problems.push(`app còn chạy nhưng sau ${seconds} giây chưa có tiến trình renderer (${RENDERER}: chưa mở cửa sổ); đọc được ${procs.length} tiến trình, ${kids.length} tiến trình con của app`);
      for (const k of kids.slice(0, 8)) problems.push(`tiến trình con: ${k.pid} ${k.command.slice(0, 160)}`);
      if (output.trim()) problems.push(`log:\n${output.trim()}`);
    }
    if (!exited && !relay) problems.push(`sau ${seconds} giây chưa mở được tiến trình chuyển âm thanh của máy (không có dòng "${RELAY_OK}"): bản ghi sẽ không có tiếng của người khác`);
  } finally {
    if (!exited) await stop(proc.pid);
    // Windows giữ khoá file của tiến trình vừa tắt thêm một lúc: xoá thư mục tạm lỗi thì bỏ qua
    try { rmSync(userData, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 }); } catch { /* thư mục tạm của hệ điều hành */ }
  }
  return problems;
}

/** app.asar trong thư mục tài nguyên: cỡ và gói trong node_modules (#141); trả danh sách lỗi. */
export function appAsarProblems(app, platform = process.platform, opts = {}) {
  return asarProblems(path.join(resourcesDir(app, platform), 'app.asar'), opts);
}

/** Mọi kiểm tra của bản đóng gói: fuse (#78), giấy phép (#94), app.asar (#141) rồi mở thử. `launch` thay được trong test. */
export async function checkApp(app, { seconds = DEFAULT_SECONDS, launch = checkLaunch } = {}) {
  const problems = existsSync(app) ? [...await checkFuses(app), ...licenseProblems(app), ...noticesProblems(app), ...appAsarProblems(app)] : [];
  problems.push(...await launch(app, { seconds }));
  return problems;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const args = process.argv.slice(2);
  const i = args.indexOf('--seconds');
  const seconds = i >= 0 ? Number(args.splice(i, 2)[1]) || DEFAULT_SECONDS : DEFAULT_SECONDS;
  const app = path.resolve(args[0] || APP_PATH);
  const problems = await checkApp(app, { seconds });
  if (problems.length) {
    console.error(`\n✗ ${path.basename(app)} không mở được.`);
    for (const p of problems) console.error(`  - ${p}`);
    console.error('  Chẩn đoán từng giả thuyết: bash scripts/diagnose-packaged-launch.sh');
    process.exit(1);
  }
  console.log(`✓ ${path.basename(app)} còn chạy sau ${seconds} giây và đã mở cửa sổ`);
}
