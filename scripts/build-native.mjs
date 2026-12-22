// tawny-helper (Swift, native/tawny-helper) cho bản đóng gói, npm run dist:mac gọi hai lần:
//   node scripts/build-native.mjs              trước electron-builder: build bằng swiftc (arm64, macOS 13.0), ký ad-hoc
//                                              ra resources/native/tawny-helper (không commit), chạy thử audio-tap --probe
//   node scripts/build-native.mjs --check-app  sau electron-builder: kiểm Tawny.app có helper ở Contents/Resources/native,
//                                              in minos (otool -l, không được lớn hơn MIN_MACOS) và chạy được --probe
//                                              (kind=permission vẫn đạt: quyền tính theo app chạy helper)
// Thiếu swiftc hay Xcode Command Line Tools thì dừng (exit 1), in lệnh để có.
// electron-builder.yml chép resources/native vào Contents/Resources/native (chỉ bản macOS).
// Linux, Windows: không có tawny-helper (thu âm thanh của máy, lịch, app họp dùng micro chỉ có trên macOS). Cả hai lệnh in
// "bỏ qua" và thoát 0; --check-app kiểm bản đóng gói không chứa helper.
import { spawnSync } from 'node:child_process';
import { accessSync, constants, existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT } from './whisper-dev-env.mjs';
import { resourcesDir } from './app-layout.mjs';
import { APP_PATH } from './whisper-bundle.mjs';

export const HELPER_NAME = 'tawny-helper';
export const SRC_DIR = path.join(ROOT, 'native', HELPER_NAME);
export const OUT_DIR = path.join(ROOT, 'resources', 'native');
export const OUT_BIN = path.join(OUT_DIR, HELPER_NAME);
/** Chỗ helper trong .app: process.resourcesPath (Contents/Resources) + native. */
export const APP_HELPER = path.join('Contents', 'Resources', 'native', HELPER_NAME);
export const ENTITLEMENTS = path.join(ROOT, 'build', 'entitlements.mac.plist');
// Đích thấp nhất mà Electron 44 chạy được (https://www.electronjs.org/docs/latest/breaking-changes, 44.0: bỏ macOS 12).
// API mới hơn (Core Audio tap 14.2, EventKit full access và process object list 14) nằm sau #available trong mã Swift.
export const MIN_MACOS = '13.0';
export const TARGET = `arm64-apple-macos${MIN_MACOS}`;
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
  if (platform !== 'darwin') return { swiftc: '', missing: [{ what: 'tawny-helper chỉ build được trên macOS (cần swiftc của Xcode)', fix: 'chạy npm run dist:mac trên máy Mac' }] };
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

/** minos của Mach-O từ `otool -l`: LC_BUILD_VERSION (dòng minos) hoặc LC_VERSION_MIN_MACOSX (dòng version). Không có thì ''. */
export function parseMinos(otoolOut) {
  const m = String(otoolOut || '').match(/cmd LC_BUILD_VERSION[\s\S]*?\n\s*minos (\d+(?:\.\d+)*)/)
    || String(otoolOut || '').match(/cmd LC_VERSION_MIN_MACOSX[\s\S]*?\n\s*version (\d+(?:\.\d+)*)/);
  return m ? m[1] : '';
}

/** So hai số phiên bản dạng 13.0, 14.2.1: âm khi a < b, 0 khi bằng, dương khi a > b. */
export function compareVersions(a, b) {
  const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d;
  }
  return 0;
}

/** Kết quả probe có đạt không: ok, hoặc chỉ thiếu quyền (quyền tính cho app chạy helper, ở đây là Terminal/node). */
export function probePasses(result) {
  return !!result && (result.ok === true || result.kind === 'permission');
}

function spawn(cmd, args, opts = {}) {
  return spawnSync(cmd, args, { encoding: 'utf8', ...opts });
}

function fail(lines, fix) {
  console.error('\n✗ Chưa đóng gói được: thiếu tawny-helper cho bản desktop.');
  for (const l of lines) console.error(`  - ${l}`);
  if (fix.length) { console.error('  Cách sửa:'); for (const f of fix) console.error(`    ${f}`); }
  process.exit(1);
}

function tool(cmd, args) {
  const r = spawn(cmd, args);
  if (r.error || r.status !== 0) fail([`${cmd} ${args.join(' ')} lỗi:`, ...(r.stderr || r.error?.message || '').trim().split('\n')], []);
  return r.stdout;
}

/** Kiểm một binary helper: chạy được, arm64, minos không lớn hơn MIN_MACOS, chữ ký hợp lệ, --probe đúng định dạng, có lệnh decode, ocr (cả --serve) và reminders. Trả { problems, result, minos }. */
export function checkHelper(bin, { run = spawn } = {}) {
  if (!isExec(bin)) return { problems: [`thiếu ${bin} (hoặc không có quyền chạy)`], result: null, minos: '' };
  const problems = [];
  const name = path.basename(bin);
  const archs = run('lipo', ['-archs', bin]);
  if (archs.status !== 0 || !(archs.stdout || '').split(/\s+/).includes('arm64')) problems.push(`${name} không có kiến trúc arm64 (lipo: ${(archs.stdout || archs.stderr || '').trim()})`);
  const otool = run('otool', ['-l', bin]);
  const minos = otool.status === 0 ? parseMinos(otool.stdout) : '';
  if (!minos) problems.push(`không đọc được minos của ${name} (otool -l: ${(otool.stderr || otool.error?.message || 'không có LC_BUILD_VERSION').trim()})`);
  else if (compareVersions(minos, MIN_MACOS) > 0) problems.push(`${name} có minos ${minos}, lớn hơn đích ${MIN_MACOS} (${TARGET}): máy macOS ${MIN_MACOS} không chạy được`);
  const sig = run('codesign', ['--verify', '--strict', bin]);
  if (sig.status !== 0) problems.push(`${name} chưa ký hợp lệ: ${(sig.stderr || '').trim()}`);
  const p = run(bin, ['audio-tap', '--probe'], { timeout: 15000 });
  if (p.error || p.status !== 0) return { problems: [...problems, `${name} audio-tap --probe thoát mã ${p.status ?? p.error?.message}: ${(p.stderr || '').trim()}`], result: null, minos };
  const { result, problem } = parseProbe(p.stdout);
  if (problem) problems.push(problem);
  else if (!probePasses(result)) problems.push(`audio-tap --probe báo ${result.kind}: ${result.detail || ''}`);
  // Lệnh giải mã file nhập (#224): helper cũ không có thì app quay về giải mã trong renderer, bản đóng gói phải có
  const d = run(bin, ['decode', '--probe'], { timeout: 15000 });
  if (d.error || d.status !== 0 || parseProbe(d.stdout).result?.ok !== true) problems.push(`${name} decode --probe không in {"ok":true} (mã ${d.status ?? d.error?.message}): ${(d.stdout || d.stderr || '').trim()}`);
  // Đọc chữ trong ảnh chụp (#265): thiếu lệnh này thì app bỏ qua chữ trên ảnh mà không báo, nên bản đóng gói phải có
  const o = run(bin, ['ocr', '--probe'], { timeout: 15000 });
  if (o.error || o.status !== 0 || parseProbe(o.stdout).result?.ok !== true) problems.push(`${name} ocr --probe không in {"ok":true} (mã ${o.status ?? o.error?.message}): ${(o.stdout || o.stderr || '').trim()}`);
  // Một tiến trình đọc nhiều ảnh (#292): stdin rỗng nên helper in dòng sẵn sàng rồi thoát. Thiếu thì app vẫn đọc được nhưng chậm hơn 2 lần
  const v = run(bin, ['ocr', '--serve'], { timeout: 15000 });
  if (v.error || v.status !== 0 || parseProbe(v.stdout).result?.serve !== true) problems.push(`${name} ocr --serve không in {"ok":true,"serve":true} (mã ${v.status ?? v.error?.message}): ${(v.stdout || v.stderr || '').trim()}`);
  // Lời nhắc (#156): --probe không chạm EventKit, nên không hỏi quyền lúc build
  const m = run(bin, ['reminders', '--probe'], { timeout: 15000 });
  if (m.error || m.status !== 0 || parseProbe(m.stdout).result?.ok !== true) problems.push(`${name} reminders --probe không in {"ok":true} (mã ${m.status ?? m.error?.message}): ${(m.stdout || m.stderr || '').trim()}`);
  return { problems, result, minos };
}

function printMinos(minos) {
  console.log(`  minos: ${minos} (đích ${MIN_MACOS})`);
}

function printProbe(result) {
  console.log(`  audio-tap --probe: ${JSON.stringify(result)}`);
  if (result && !result.ok && result.kind === 'permission') console.log('  (thiếu quyền tính cho app đang chạy lệnh này; Tawny.app sẽ được macOS hỏi riêng)');
}

/** Linux, Windows: không build helper. Trả true nếu đã bỏ qua. */
export function skipOnOtherOs(platform = process.platform, log = console.log) {
  if (platform === 'darwin') return false;
  log(`✓ Bỏ qua tawny-helper: chỉ có trên macOS (máy này là ${platform}). App tắt các tính năng cần helper.`);
  return true;
}

function build() {
  if (skipOnOtherOs()) return;
  const tc = findToolchain();
  if (tc.missing.length) fail(tc.missing.map(m => m.what), [...new Set(tc.missing.map(m => m.fix))]);
  const sources = swiftSources();
  if (!sources.length) fail([`không có file .swift trong ${rel(SRC_DIR)}`], []);
  rmSync(OUT_DIR, { recursive: true, force: true });
  mkdirSync(OUT_DIR, { recursive: true });
  console.log(`tawny-helper → ${rel(OUT_BIN)} (${TARGET}, swiftc ${tc.swiftc})`);
  const [cmd, ...args] = ['xcrun', ...swiftcArgs(sources)];
  tool(cmd, args);
  tool('codesign', codesignArgs(OUT_BIN));
  const { problems, result, minos } = checkHelper(OUT_BIN);
  if (problems.length) fail(problems, ['sửa lỗi ở native/tawny-helper rồi chạy lại node scripts/build-native.mjs']);
  printMinos(minos);
  printProbe(result);
  console.log('✓ tawny-helper sẵn sàng để đóng gói');
}

/** File thừa trong thư mục native của app: macOS chỉ được có HELPER_NAME (helper tên cũ còn trong resources/native bị
    electron-builder chép theo cả thư mục); Linux, Windows không được có file nào (extraResources native chỉ ở mac:). */
export function strayNative(dir, platform = process.platform) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter(f => platform !== 'darwin' || f !== HELPER_NAME).sort();
}

function checkApp(app) {
  if (!existsSync(app)) fail([`không có ${rel(app)}`], ['chạy npm run dist:mac (dist:linux, dist:win)']);
  const nativeDir = path.join(resourcesDir(app), 'native');
  const stray = strayNative(nativeDir);
  if (process.platform !== 'darwin') {
    if (stray.length) fail(stray.map(f => `${rel(path.join(nativeDir, f))}: bản ${process.platform} không dùng helper của macOS`), ['kiểm extraResources native trong electron-builder.yml (chỉ đặt ở mac:)']);
    skipOnOtherOs();
    return;
  }
  if (stray.length) fail(stray.map(f => `${rel(path.join(nativeDir, f))}: không phải ${HELPER_NAME}`), ['node scripts/build-native.mjs (xoá resources/native rồi build lại helper), rồi đóng gói lại']);
  const { problems, result, minos } = checkHelper(path.join(app, APP_HELPER));
  if (problems.length) fail(problems.map(p => `${path.basename(app)}: ${p}`), ['xoá release/ rồi chạy lại npm run dist:mac']);
  console.log(`✓ ${rel(app)} có tawny-helper ở ${APP_HELPER}`);
  printMinos(minos);
  printProbe(result);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const i = process.argv.indexOf('--check-app');
  if (i >= 0) checkApp(path.resolve(process.argv[i + 1] || APP_PATH));
  else build();
}
