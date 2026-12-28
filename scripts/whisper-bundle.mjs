// whisper.cpp cho bản đóng gói, npm run dist:mac gọi hai lần:
//   node scripts/whisper-bundle.mjs              trước electron-builder: kiểm và chép whisper-server, thư viện đi kèm,
//                                                model VAD vào resources/whisper-bundle (không commit)
//   node scripts/whisper-bundle.mjs --check-app  sau electron-builder: kiểm bản đóng gói (Tawny.app, linux-unpacked,
//                                                win-unpacked: scripts/app-layout.mjs) có whisper ở đúng chỗ app đọc
// Cùng cách đó cho llama-server của phần dịch trực tiếp (#287): resources/llama (fetch-llama.sh) → resources/llama-bundle → <tài nguyên>/llama/bin,
// electron/translate.ts đọc. Không có model .gguf trong bản cài: người dùng tải trong app vào <userData>/models/translate.
// Thiếu thứ gì thì dừng (exit 1), in thiếu gì và lệnh để có.
// Bản cài không có model whisper (#56): người dùng tải trong app (electron/whisper-download.ts) vào <userData>/models/whisper.
// --check-app báo lỗi nếu có ggml-*.bin trong whisper/models của bản đóng gói.
// electron-builder.yml chép resources/whisper-bundle vào <tài nguyên>/whisper; electron/whisper.ts đọc
// process.resourcesPath/whisper/bin/whisper-server(.exe) và whisper/vad/<model VAD>.
// macOS chép thêm thư viện ngoài hệ thống (otool, install_name_tool); Linux và Windows dùng binary link tĩnh của
// fetch-whisper.sh, Linux kiểm thêm bằng ldd.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { accessSync, chmodSync, constants, copyFileSync, createReadStream, existsSync, mkdirSync, readdirSync, realpathSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { defaultApp, exeName, resourcesDir } from './app-layout.mjs';
import { MIN_MACOS, compareVersions, parseMinos } from './macho.mjs';
import { ROOT, VAD_MODEL, VAD_SHA256 } from './whisper-dev-env.mjs';

export const BUNDLE_DIR = path.join(ROOT, 'resources', 'whisper-bundle');
export const LLAMA_BUNDLE_DIR = path.join(ROOT, 'resources', 'llama-bundle');
// Bản đóng gói của máy đang chạy (scripts/app-layout.mjs, productName trong electron-builder.yml)
export const APP_PATH = defaultApp();
/** Thư mục whisper trong .app: process.resourcesPath (Contents/Resources) + whisper, như whisperRoot() ở electron/whisper.ts. */
export const APP_WHISPER = path.join('Contents', 'Resources', 'whisper');
/** Thư mục whisper của một bản đóng gói trên hệ điều hành platform */
export const appWhisperDir = (app, platform = process.platform) => path.join(resourcesDir(app, platform), 'whisper');
export const appLlamaDir = (app, platform = process.platform) => path.join(resourcesDir(app, platform), 'llama');
// Thư viện có sẵn trên mọi máy Mac, không cần chép theo
const SYSTEM_LIB = /^(\/usr\/lib\/|\/System\/Library\/)/;

const rel = p => path.relative(ROOT, p) || p;
const isExec = f => { try { accessSync(f, constants.X_OK); return statSync(f).isFile(); } catch { return false; } };
const nonEmpty = f => { try { return statSync(f).size > 0; } catch { return false; } };

/** Lệnh tạo binary tĩnh và model VAD trong resources/whisper (không tải model whisper). */
export function fetchCmd() { return 'WHISPER_MODEL=none bash scripts/fetch-whisper.sh'; }

/**
 * Chọn nguồn: resources/whisper (scripts/fetch-whisper.sh) rồi resources/whisper-dev (npm run whisper:dev).
 * Không lấy whisper-server trong PATH (Homebrew): bản đó link thư viện động của Homebrew.
 */
export function findSources({ root = ROOT, platform = process.platform } = {}) {
  const dirs = [path.join(root, 'resources', 'whisper'), path.join(root, 'resources', 'whisper-dev')];
  const bins = dirs.map(d => path.join(d, 'bin', exeName('whisper-server', platform)));
  const vads = dirs.map(d => path.join(d, 'vad', VAD_MODEL));
  const bin = bins.find(isExec) || '';
  const vad = vads.find(nonEmpty) || '';
  const missing = [];
  if (!bin) missing.push({ what: `whisper-server (không có ở ${bins.map(rel).join(' hay ')})`, fix: fetchCmd() });
  if (!vad) missing.push({ what: `model VAD ${VAD_MODEL} (không có ở ${vads.map(rel).join(' hay ')})`, fix: fetchCmd() });
  return { bin, vad, missing };
}

export const LLAMA_CMD = 'bash scripts/fetch-llama.sh';
/** llama-server do scripts/fetch-llama.sh build, '' khi chưa có */
export function findLlama({ root = ROOT, platform = process.platform } = {}) {
  const bin = path.join(root, 'resources', 'llama', 'bin', exeName('llama-server', platform));
  return isExec(bin) ? bin : '';
}

/** Đọc `otool -L`: bỏ dòng đầu (tên file) và id của chính thư viện. */
export function parseOtoolL(out, self = '') {
  return out.split('\n').slice(1).map(l => l.trim().replace(/\s+\(compatibility version.*$/, '')).filter(d => d && d !== self);
}
/** Đọc `otool -l`: các đường dẫn LC_RPATH. */
export function parseRpaths(out) {
  const lines = out.split('\n'); const r = [];
  lines.forEach((l, i) => { if (/cmd LC_RPATH$/.test(l.trim())) { const m = lines.slice(i + 1, i + 4).join('\n').match(/path (.+?) \(offset/); if (m) r.push(m[1]); } });
  return r;
}
/** Đường dẫn thật của một thư viện mà file cần; '' nếu không tìm thấy. */
export function resolveDep(dep, { fileDir, exeDir, rpaths = [], exists = existsSync }) {
  const at = p => p.replace(/^@loader_path/, fileDir).replace(/^@executable_path/, exeDir);
  const cands = dep.startsWith('@rpath/') ? rpaths.map(r => path.join(at(r), dep.slice('@rpath/'.length))) : [at(dep)];
  return cands.find(c => exists(c)) || '';
}

export function tool(cmd, args) {
  const r = spawnSync(cmd, args, { encoding: 'utf8' });
  if (r.error || r.status !== 0) throw new Error(`${cmd} ${args.join(' ')}: ${(r.stderr || r.error?.message || '').trim()}`);
  return r.stdout;
}
/** Thư viện mà file Mach-O cần, đọc bằng otool (Xcode Command Line Tools). */
export function machoDeps(file) {
  let self = '';
  try { self = tool('otool', ['-D', file]).split('\n')[1]?.trim() || ''; } catch { /* file chạy, không có id */ }
  return parseOtoolL(tool('otool', ['-L', file]), self);
}

/** Model whisper (ggml-*.bin) trong thư mục models; bản cài phải rỗng (#56) */
export function modelsIn(dir) {
  return existsSync(dir) ? readdirSync(dir).filter(f => /^ggml-.*\.bin$/.test(f)).sort() : [];
}

/**
 * Kiểm một thư mục whisper như app đọc (resources/whisper-bundle hoặc Contents/Resources/whisper trong .app).
 * Trả danh sách lỗi, rỗng là đủ: có whisper-server chạy được, không có model whisper (#56), có model VAD,
 * mọi thư viện ngoài hệ thống nằm cạnh binary.
 */
export function checkWhisperDir(dir, { depsOf = machoDeps, platform = process.platform, lddOf = lddMissing } = {}) {
  const problems = [];
  const binDir = path.join(dir, 'bin'); const bin = path.join(binDir, exeName('whisper-server', platform));
  if (!isExec(bin)) problems.push(`thiếu ${bin} (hoặc không có quyền chạy)`);
  for (const f of modelsIn(path.join(dir, 'models'))) problems.push(`bản cài không được có model whisper (#56, người dùng tải trong app): ${path.join(dir, 'models', f)}`);
  if (!nonEmpty(path.join(dir, 'vad', VAD_MODEL))) problems.push(`thiếu model VAD ${path.join(dir, 'vad', VAD_MODEL)}`);
  return problems.length ? problems : checkLibs(bin, { depsOf, platform, lddOf });
}
/** Thư mục llama như app đọc: có llama-server chạy được với thư viện của máy, không có model dịch */
export function checkLlamaDir(dir, { depsOf = machoDeps, platform = process.platform, lddOf = lddMissing } = {}) {
  const bin = path.join(dir, 'bin', exeName('llama-server', platform));
  if (!isExec(bin)) return [`thiếu ${bin} (hoặc không có quyền chạy)`];
  const models = readdirSync(dir, { recursive: true }).map(String).filter(f => f.endsWith('.gguf'));
  if (models.length) return models.map(f => `bản cài không được có model dịch (người dùng tải trong app): ${path.join(dir, f)}`);
  return checkLibs(bin, { depsOf, platform, lddOf });
}
/** Thư viện mà bin cần: của hệ thống, hay nằm cạnh bin */
function checkLibs(bin, { depsOf, platform, lddOf }) {
  const problems = []; const binDir = path.dirname(bin); const name = path.basename(bin);
  // Linux: binary link tĩnh với ggml/whisper, chỉ cần thư viện hệ thống; ldd báo "not found" là thiếu. Windows: link tĩnh cả CRT.
  if (platform === 'linux') return lddOf(bin).map(l => `${name} cần ${l}, máy này không có`);
  if (platform !== 'darwin') return problems;
  const machos = [bin, ...readdirSync(binDir).filter(f => /\.dylib$/.test(f)).map(f => path.join(binDir, f))];
  for (const f of machos) {
    let deps;
    try { deps = depsOf(f); } catch (e) { problems.push(`không đọc được thư viện của ${path.basename(f)}: ${e.message}`); continue; }
    for (const d of deps) {
      if (SYSTEM_LIB.test(d)) continue;
      const local = /^@(executable|loader)_path\/[^/]+$/.test(d) && existsSync(path.join(binDir, path.basename(d)));
      if (!local) problems.push(`${path.basename(f)} cần ${d}, không nằm trong ${binDir}`);
    }
  }
  return problems;
}

/** macOS: whisper-server (hay llama-server) và thư viện cạnh nó phải chạy được từ MIN_MACOS. Trả danh sách lỗi. */
export function checkMinos(dir, { platform = process.platform, minosOf = f => parseMinos(tool('otool', ['-l', f])) } = {}) {
  if (platform !== 'darwin') return [];
  const binDir = path.join(dir, 'bin');
  return readdirSync(binDir).filter(f => f === 'whisper-server' || f === 'llama-server' || /\.dylib$/.test(f)).flatMap(f => {
    const v = minosOf(path.join(binDir, f));
    if (!v) return [`không đọc được minos của ${f}`];
    return compareVersions(v, MIN_MACOS) > 0 ? [`${f} có minos ${v}, macOS ${MIN_MACOS} không chạy được: build lại ${f.endsWith('.dylib') ? 'whisper-server' : f}`] : [];
  });
}

/** Thư viện ldd báo "not found" (Linux) */
export function parseLddMissing(out) {
  return String(out || '').split('\n').map(l => l.match(/^\s*(\S+)\s+=>\s+not found/)).filter(Boolean).map(m => m[1]);
}
function lddMissing(file) {
  const r = spawnSync('ldd', [file], { encoding: 'utf8' });
  if (r.error) return [`(không chạy được ldd: ${r.error.message})`];
  return parseLddMissing(r.stdout);
}

function sha256(file) {
  return new Promise((resolve, reject) => {
    const h = createHash('sha256');
    createReadStream(file).on('data', d => h.update(d)).on('end', () => resolve(h.digest('hex'))).on('error', reject);
  });
}
// APFS: nhân bản file thay vì chép, model vài trăm MB không tốn thêm chỗ
const copy = (from, to) => copyFileSync(from, to, constants.COPYFILE_FICLONE);

/**
 * Chép whisper-server vào out/bin, kèm mọi thư viện ngoài hệ thống (ví dụ libomp của Homebrew) và thư viện mà chúng cần.
 * Đổi đường dẫn thư viện trong binary sang @executable_path/<tên> rồi ký ad-hoc lại (install_name_tool làm hỏng chữ ký).
 * Trả danh sách thư viện không tìm được.
 */
export function stageBinary(srcBin, outBin) {
  const exeDir = path.dirname(srcBin); const binDir = path.dirname(outBin);
  copy(srcBin, outBin); chmodSync(outBin, 0o755);
  const queue = [{ src: srcBin, dst: outBin }]; const libs = new Set(); const lost = [];
  while (queue.length) {
    const { src, dst } = queue.shift();
    const rpaths = parseRpaths(tool('otool', ['-l', src]));
    for (const dep of machoDeps(src)) {
      if (SYSTEM_LIB.test(dep)) continue;
      const real = resolveDep(dep, { fileDir: path.dirname(src), exeDir, rpaths });
      if (!real) { lost.push(`${dep} (${path.basename(src)} cần)`); continue; }
      const name = path.basename(real); const ref = `@executable_path/${name}`;
      if (!libs.has(name)) {
        libs.add(name);
        const out = path.join(binDir, name);
        copy(realpathSync(real), out); chmodSync(out, 0o644);
        tool('install_name_tool', ['-id', ref, out]);
        queue.push({ src: real, dst: out });
        console.log(`  + thư viện ${name} ← ${real}`);
      }
      if (dep !== ref) tool('install_name_tool', ['-change', dep, ref, dst]);
    }
  }
  if (libs.size) for (const f of [outBin, ...[...libs].map(n => path.join(binDir, n))]) tool('codesign', ['--force', '--sign', '-', f]);
  return lost;
}

function fail(lines, fix) {
  console.error('\n✗ Chưa đóng gói được: thiếu whisper.cpp hay llama.cpp cho bản desktop.');
  for (const l of lines) console.error(`  - ${l}`);
  if (fix.length) { console.error('  Cách sửa:'); for (const f of fix) console.error(`    ${f}`); }
  process.exit(1);
}

async function prepare() {
  // WHISPER_BUNDLE_SRC: thư mục gốc khác để tìm resources/ (test)
  const root = process.env.WHISPER_BUNDLE_SRC || ROOT; const src = findSources({ root }); const llama = findLlama({ root });
  if (!llama) src.missing.push({ what: `llama-server (không có ở ${path.join('resources', 'llama', 'bin')})`, fix: LLAMA_CMD });
  if (src.missing.length) fail(src.missing.map(m => m.what), [...new Set(src.missing.map(m => m.fix))]);
  if (await sha256(src.vad) !== VAD_SHA256) fail([`${rel(src.vad)} sai SHA-256 (tải dở hoặc hỏng)`], ['xoá file đó rồi chạy npm run whisper:dev']);
  // Xoá cả bản chép cũ (có models/ từ trước #56)
  rmSync(BUNDLE_DIR, { recursive: true, force: true });
  for (const sub of ['bin', 'vad']) mkdirSync(path.join(BUNDLE_DIR, sub), { recursive: true });
  console.log(`whisper.cpp cho bản đóng gói → ${rel(BUNDLE_DIR)}`);
  console.log(`  whisper-server ← ${rel(src.bin)}`);
  const out = path.join(BUNDLE_DIR, 'bin', exeName('whisper-server'));
  if (process.platform === 'darwin') {
    const lost = stageBinary(src.bin, out);
    if (lost.length) fail(lost.map(l => `không tìm thấy thư viện ${l}`), [`build whisper-server tĩnh: ${fetchCmd()}`]);
  } else { copyFileSync(src.bin, out); chmodSync(out, 0o755); }
  copy(src.vad, path.join(BUNDLE_DIR, 'vad', VAD_MODEL));
  console.log(`  model VAD ${VAD_MODEL} ← ${rel(src.vad)} (SHA-256 khớp)`);
  console.log('  không chép model whisper: người dùng tải trong app (#56)');
  const problems = [...checkWhisperDir(BUNDLE_DIR), ...checkMinos(BUNDLE_DIR)];
  if (problems.length) fail(problems, [fetchCmd()]);
  // fetch-llama.sh link tĩnh: chỉ một file, không chép thư viện theo
  rmSync(LLAMA_BUNDLE_DIR, { recursive: true, force: true }); mkdirSync(path.join(LLAMA_BUNDLE_DIR, 'bin'), { recursive: true });
  const llamaOut = path.join(LLAMA_BUNDLE_DIR, 'bin', exeName('llama-server')); copyFileSync(llama, llamaOut); chmodSync(llamaOut, 0o755);
  console.log(`  llama-server ← ${rel(llama)}`);
  const bad = checkLlamaDir(LLAMA_BUNDLE_DIR); if (!bad.length) bad.push(...checkMinos(LLAMA_BUNDLE_DIR));
  if (bad.length) fail(bad, [LLAMA_CMD]);
  console.log('✓ whisper.cpp và llama-server sẵn sàng để đóng gói');
}

function checkApp(app) {
  if (!existsSync(app)) fail([`không có ${rel(app)}`], ['chạy npm run dist:mac (dist:linux, dist:win)']);
  const dir = appWhisperDir(app);
  let problems = checkWhisperDir(dir);
  if (!problems.length) problems = checkMinos(dir);
  const llama = appLlamaDir(app); if (!problems.length) problems = checkLlamaDir(llama);
  if (!problems.length) problems = checkMinos(llama);
  if (problems.length) fail(problems.map(p => `${path.basename(app)}: ${p}`), ['xoá release/ rồi chạy lại npm run dist:mac (dist:linux, dist:win)']);
  console.log(`✓ ${rel(app)} có whisper-server và model VAD ${VAD_MODEL} ở ${rel(dir)}, không có model whisper`);
  console.log(`✓ ${rel(app)} có llama-server ở ${rel(llama)}, không có model dịch`);
  for (const sub of ['bin', 'vad']) for (const f of readdirSync(path.join(dir, sub))) console.log(`  ${sub}/${f} (${statSync(path.join(dir, sub, f)).size} byte)`);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const i = process.argv.indexOf('--check-app');
  if (i >= 0) checkApp(path.resolve(process.argv[i + 1] || APP_PATH));
  else await prepare();
}
