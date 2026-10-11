// cunot-helper (Swift, native/cunot-helper) cho bản đóng gói, npm run dist:mac gọi hai lần:
//   node scripts/build-native.mjs              trước electron-builder: build bằng swiftc (arm64, macOS 14.2), ký ad-hoc
//                                              ra resources/native/cunot-helper (không commit), chạy thử audio-tap --probe
//   node scripts/build-native.mjs --check-app  sau electron-builder: kiểm CuNot.app có helper ở Contents/Resources/native
//                                              và chạy được --probe (kind=permission vẫn đạt: quyền tính theo app chạy helper)
// Thiếu swiftc hay Xcode Command Line Tools thì dừng (exit 1), in lệnh để có.
// electron-builder.yml chép resources/native vào Contents/Resources/native.
import { spawnSync } from 'node:child_process';
import { accessSync, constants, existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT } from './whisper-dev-env.mjs';
import { APP_PATH } from './whisper-bundle.mjs';

export const HELPER_NAME = 'cunot-helper';
export const SRC_DIR = path.join(ROOT, 'native', HELPER_NAME);
export const OUT_DIR = path.join(ROOT, 'resources', 'native');
export const OUT_BIN = path.join(OUT_DIR, HELPER_NAME);
/** Chỗ helper trong .app: process.resourcesPath (Contents/Resources) + native. */
export const APP_HELPER = path.join('Contents', 'Resources', 'native', HELPER_NAME);
export const ENTITLEMENTS = path.join(ROOT, 'build', 'entitlements.mac.plist');
// Core Audio tap (AudioHardwareCreateProcessTap) có từ macOS 14.2
export const TARGET = 'arm64-apple-macos14.2';
export const PROBE_KINDS = ['permission', 'unsupported', 'error'];
export const CLT_FIX = 'xcode-select --install';

const rel = p => path.relative(ROOT, p) || p;
const isExec = f => { try { accessSync(f, constants.X_OK); return statSync(f).isFile(); } catch { return false; } };

/** Các file .swift của helper, sắp theo tên (swiftc lấy main.swift làm điểm vào). */
export function swiftSources(dir = SRC_DIR) {
  return existsSync(dir) ? readdirSync(dir).filter(f => f.endsWith('.swift')).sort().map(f => path.join(dir, f)) : [];
}

export function swiftcArgs(sources, out = OUT_BIN) {
  return ['swiftc', '-O', '-target', TARGET, '-o', out, ...sources];
}

export function codesignArgs(file, entitlements = ENTITLEMENTS) {
  return ['--force', '--sign', '-', '--options', 'runtime', '--entitlements', entitlements, file];
}

/**
 * Tìm swiftc qua xcrun. `run(cmd, args)` trả { status, stdout, stderr, error } như spawnSync.
 * Trả { swiftc, missing }: missing rỗng là đủ, không thì mỗi mục có what (thiếu gì) và fix (lệnh để có).
 */
export function findToolchain({ run = spawn, platform = process.platform } = {}) {
  if (platform !== 'darwin') return { swiftc: '', missing: [{ what: 'cunot-helper chỉ build được trên macOS (cần swiftc của Xcode)', fix: 'chạy npm run dist:mac trên máy Mac' }] };
  const sel = run('xcode-select', ['-p']);
  if (sel.error || sel.status !== 0) return { swiftc: '', missing: [{ what: 'chưa cài Xcode Command Line Tools', fix: CLT_FIX }] };
  const r = run('xcrun', ['--find', 'swiftc']);
  const swiftc = r.status === 0 && !r.error ? (r.stdout || '').trim() : '';
  if (!swiftc) return { swiftc: '', missing: [{ what: `không tìm thấy swiftc trong ${(sel.stdout || '').trim() || 'Xcode Command Line Tools'}`, fix: `${CLT_FIX} (hoặc cài Xcode rồi chạy sudo xcode-select -s /Applications/Xcode.app)` }] };
  return { swiftc, missing: [] };
}

/**
 * Đọc kết quả `audio-tap --probe`: đúng 1 dòng JSON { ok: true } hoặc { ok: false, kind, detail }.
 * Trả { result, problem }: problem rỗng là đúng định dạng.
 */
export function parseProbe(stdout) {
  const lines = String(stdout || '').split('\n').filter(l => l.trim());
  if (lines.length !== 1) return { result: null, problem: `--probe phải in đúng 1 dòng JSON, đã in ${lines.length} dòng` };
  let result;
  try { result = JSON.parse(lines[0]); } catch { return { result: null, problem: `--probe in dòng không phải JSON: ${lines[0]}` }; }
  if (!result || typeof result !== 'object' || typeof result.ok !== 'boolean') return { result: null, problem: `--probe thiếu trường ok: ${lines[0]}` };
  if (!result.ok && !PROBE_KINDS.includes(result.kind)) return { result: null, problem: `--probe có kind lạ: ${lines[0]}` };
  return { result, problem: '' };
}

/** Kết quả probe có đạt không: ok, hoặc chỉ thiếu quyền (quyền tính cho app chạy helper, ở đây là Terminal/node). */
export function probePasses(result) {
  return !!result && (result.ok === true || result.kind === 'permission');
}

function spawn(cmd, args, opts = {}) {
  return spawnSync(cmd, args, { encoding: 'utf8', ...opts });
}

function fail(lines, fix) {
  console.error('\n✗ Chưa đóng gói được: thiếu cunot-helper cho bản desktop.');
  for (const l of lines) console.error(`  - ${l}`);
  if (fix.length) { console.error('  Cách sửa:'); for (const f of fix) console.error(`    ${f}`); }
  process.exit(1);
}

function tool(cmd, args) {
  const r = spawn(cmd, args);
  if (r.error || r.status !== 0) fail([`${cmd} ${args.join(' ')} lỗi:`, ...(r.stderr || r.error?.message || '').trim().split('\n')], []);
  return r.stdout;
}

/** Kiểm một binary helper: chạy được, arm64, chữ ký hợp lệ, --probe đúng định dạng. Trả { problems, result }. */
export function checkHelper(bin, { run = spawn } = {}) {
  if (!isExec(bin)) return { problems: [`thiếu ${bin} (hoặc không có quyền chạy)`], result: null };
  const problems = [];
  const archs = run('lipo', ['-archs', bin]);
  if (archs.status !== 0 || !(archs.stdout || '').split(/\s+/).includes('arm64')) problems.push(`${path.basename(bin)} không có kiến trúc arm64 (lipo: ${(archs.stdout || archs.stderr || '').trim()})`);
  const sig = run('codesign', ['--verify', '--strict', bin]);
  if (sig.status !== 0) problems.push(`${path.basename(bin)} chưa ký hợp lệ: ${(sig.stderr || '').trim()}`);
  const p = run(bin, ['audio-tap', '--probe'], { timeout: 15000 });
  if (p.error || p.status !== 0) return { problems: [...problems, `${path.basename(bin)} audio-tap --probe thoát mã ${p.status ?? p.error?.message}: ${(p.stderr || '').trim()}`], result: null };
  const { result, problem } = parseProbe(p.stdout);
  if (problem) problems.push(problem);
  else if (!probePasses(result)) problems.push(`audio-tap --probe báo ${result.kind}: ${result.detail || ''}`);
  return { problems, result };
}

function printProbe(result) {
  console.log(`  audio-tap --probe: ${JSON.stringify(result)}`);
  if (result && !result.ok && result.kind === 'permission') console.log('  (thiếu quyền tính cho app đang chạy lệnh này; CuNot.app sẽ được macOS hỏi riêng)');
}

function build() {
  const tc = findToolchain();
  if (tc.missing.length) fail(tc.missing.map(m => m.what), [...new Set(tc.missing.map(m => m.fix))]);
  const sources = swiftSources();
  if (!sources.length) fail([`không có file .swift trong ${rel(SRC_DIR)}`], []);
  rmSync(OUT_DIR, { recursive: true, force: true });
  mkdirSync(OUT_DIR, { recursive: true });
  console.log(`cunot-helper → ${rel(OUT_BIN)} (${TARGET}, swiftc ${tc.swiftc})`);
  const [cmd, ...args] = ['xcrun', ...swiftcArgs(sources)];
  tool(cmd, args);
  tool('codesign', codesignArgs(OUT_BIN));
  const { problems, result } = checkHelper(OUT_BIN);
  if (problems.length) fail(problems, ['sửa lỗi ở native/cunot-helper rồi chạy lại node scripts/build-native.mjs']);
  printProbe(result);
  console.log('✓ cunot-helper sẵn sàng để đóng gói');
}

function checkApp(app) {
  if (!existsSync(app)) fail([`không có ${rel(app)}`], ['chạy npm run dist:mac']);
  const { problems, result } = checkHelper(path.join(app, APP_HELPER));
  if (problems.length) fail(problems.map(p => `${path.basename(app)}: ${p}`), ['xoá release/ rồi chạy lại npm run dist:mac']);
  console.log(`✓ ${rel(app)} có cunot-helper ở ${APP_HELPER}`);
  printProbe(result);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const i = process.argv.indexOf('--check-app');
  if (i >= 0) checkApp(path.resolve(process.argv[i + 1] || APP_PATH));
  else build();
}
