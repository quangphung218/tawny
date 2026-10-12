// whisper.cpp cho bản đóng gói, npm run dist:mac gọi hai lần:
//   node scripts/whisper-bundle.mjs              trước electron-builder: kiểm và chép whisper-server, thư viện đi kèm, model,
//                                                model VAD vào resources/whisper-bundle (không commit)
//   node scripts/whisper-bundle.mjs --check-app  sau electron-builder: kiểm CuNot.app có whisper ở đúng chỗ app đọc
// Thiếu thứ gì thì dừng (exit 1), in thiếu gì và lệnh để có. Model: WHISPER_MODEL, mặc định ggml-small-q5_1.bin.
// electron-builder.yml chép resources/whisper-bundle vào Contents/Resources/whisper; electron/whisper.ts đọc
// process.resourcesPath/whisper/bin/whisper-server và whisper/models/ggml-*.bin.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { accessSync, chmodSync, constants, copyFileSync, createReadStream, existsSync, mkdirSync, readdirSync, realpathSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { DEFAULT_DEV_MODEL, MODEL_SHA256, ROOT, VAD_MODEL, VAD_SHA256 } from './whisper-dev-env.mjs';

export const BUNDLE_DIR = path.join(ROOT, 'resources', 'whisper-bundle');
// productName trong electron-builder.yml (không dấu, xem lý do ở đó)
export const APP_PATH = path.join(ROOT, 'release', 'mac-arm64', 'CuNot.app');
/** Thư mục whisper trong .app: process.resourcesPath (Contents/Resources) + whisper, như whisperRoot() ở electron/whisper.ts. */
export const APP_WHISPER = path.join('Contents', 'Resources', 'whisper');
// DEFAULT_MODEL của electron/whisper.ts: có file này thì app chọn nó trước mọi model khác
export const APP_PREFERRED_MODEL = 'ggml-large-v3-turbo-q5_0.bin';
// Thư viện có sẵn trên mọi máy Mac, không cần chép theo
const SYSTEM_LIB = /^(\/usr\/lib\/|\/System\/Library\/)/;

const rel = p => path.relative(ROOT, p) || p;
const isExec = f => { try { accessSync(f, constants.X_OK); return statSync(f).isFile(); } catch { return false; } };
const nonEmpty = f => { try { return statSync(f).size > 0; } catch { return false; } };

export function bundleModel(env = process.env) { return env.WHISPER_MODEL || DEFAULT_DEV_MODEL; }
/** Lệnh tạo đủ binary tĩnh và model trong resources/whisper. */
export function fetchCmd(model) { return `WHISPER_MODEL=${model} bash scripts/fetch-whisper.sh`; }

/**
 * Chọn nguồn: resources/whisper (scripts/fetch-whisper.sh) rồi resources/whisper-dev (npm run whisper:dev).
 * Không lấy whisper-server trong PATH (Homebrew): bản đó link thư viện động của Homebrew.
 */
export function findSources({ root = ROOT, model = bundleModel() } = {}) {
  const dirs = [path.join(root, 'resources', 'whisper'), path.join(root, 'resources', 'whisper-dev')];
  const bins = dirs.map(d => path.join(d, 'bin', 'whisper-server'));
  const models = dirs.map(d => path.join(d, 'models', model));
  const vads = dirs.map(d => path.join(d, 'vad', VAD_MODEL));
  const bin = bins.find(isExec) || '';
  const modelFile = models.find(nonEmpty) || '';
  const vad = vads.find(nonEmpty) || '';
  const missing = [];
  if (!bin) missing.push({ what: `whisper-server (không có ở ${bins.map(rel).join(' hay ')})`, fix: fetchCmd(model) });
  if (!modelFile) missing.push({ what: `model ${model} (không có ở ${models.map(rel).join(' hay ')})`, fix: model === DEFAULT_DEV_MODEL ? `npm run whisper:dev, hoặc ${fetchCmd(model)}` : `WHISPER_MODEL=${model} npm run whisper:dev, hoặc ${fetchCmd(model)}` });
  if (!vad) missing.push({ what: `model VAD ${VAD_MODEL} (không có ở ${vads.map(rel).join(' hay ')})`, fix: fetchCmd(model) });
  return { bin, model: modelFile, vad, missing };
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

/** Model mà electron/whisper.ts sẽ chọn trong thư mục models (findServer). */
export function appModelPick(dir) {
  const files = existsSync(dir) ? readdirSync(dir).filter(f => /^ggml-.*\.bin$/.test(f)).sort() : [];
  return files.includes(APP_PREFERRED_MODEL) ? APP_PREFERRED_MODEL : files[0] || '';
}

/**
 * Kiểm một thư mục whisper như app đọc (resources/whisper-bundle hoặc Contents/Resources/whisper trong .app).
 * Trả danh sách lỗi, rỗng là đủ: có whisper-server chạy được, app chọn đúng model, mọi thư viện ngoài hệ thống nằm cạnh binary.
 */
export function checkWhisperDir(dir, { model = bundleModel(), depsOf = machoDeps } = {}) {
  const problems = [];
  const binDir = path.join(dir, 'bin'); const bin = path.join(binDir, 'whisper-server');
  if (!isExec(bin)) problems.push(`thiếu ${path.join(dir, 'bin', 'whisper-server')} (hoặc không có quyền chạy)`);
  const pick = appModelPick(path.join(dir, 'models'));
  if (!pick) problems.push(`thiếu model ggml-*.bin trong ${path.join(dir, 'models')}`);
  else if (pick !== model) problems.push(`app sẽ chọn model ${pick}, không phải ${model}`);
  else if (!nonEmpty(path.join(dir, 'models', pick))) problems.push(`model ${pick} rỗng`);
  if (!nonEmpty(path.join(dir, 'vad', VAD_MODEL))) problems.push(`thiếu model VAD ${path.join(dir, 'vad', VAD_MODEL)}`);
  if (problems.length) return problems;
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
  console.error('\n✗ Chưa đóng gói được: thiếu whisper.cpp cho bản desktop.');
  for (const l of lines) console.error(`  - ${l}`);
  if (fix.length) { console.error('  Cách sửa:'); for (const f of fix) console.error(`    ${f}`); }
  process.exit(1);
}

async function prepare() {
  if (process.platform !== 'darwin') fail(['scripts/whisper-bundle.mjs cần otool, install_name_tool của macOS.'], ['chạy npm run dist:mac trên máy Mac.']);
  const model = bundleModel();
  // WHISPER_BUNDLE_SRC: thư mục gốc khác để tìm resources/ (test)
  const src = findSources({ root: process.env.WHISPER_BUNDLE_SRC || ROOT, model });
  if (src.missing.length) fail(src.missing.map(m => m.what), [...new Set(src.missing.map(m => m.fix))]);
  const expected = (process.env.WHISPER_MODEL_SHA256 || MODEL_SHA256[model] || '').toLowerCase();
  if (expected) {
    const got = await sha256(src.model);
    if (got !== expected) fail([`${rel(src.model)} sai SHA-256 (tải dở hoặc hỏng)`], [`xoá file đó rồi chạy npm run whisper:dev${model === DEFAULT_DEV_MODEL ? '' : ` với WHISPER_MODEL=${model}`}`]);
  }
  if (await sha256(src.vad) !== VAD_SHA256) fail([`${rel(src.vad)} sai SHA-256 (tải dở hoặc hỏng)`], ['xoá file đó rồi chạy npm run whisper:dev']);
  rmSync(BUNDLE_DIR, { recursive: true, force: true });
  for (const sub of ['bin', 'models', 'vad']) mkdirSync(path.join(BUNDLE_DIR, sub), { recursive: true });
  console.log(`whisper.cpp cho bản đóng gói → ${rel(BUNDLE_DIR)}`);
  console.log(`  whisper-server ← ${rel(src.bin)}`);
  const lost = stageBinary(src.bin, path.join(BUNDLE_DIR, 'bin', 'whisper-server'));
  if (lost.length) fail(lost.map(l => `không tìm thấy thư viện ${l}`), [`build whisper-server tĩnh: ${fetchCmd(model)}`]);
  copy(src.model, path.join(BUNDLE_DIR, 'models', model));
  console.log(`  model ${model} ← ${rel(src.model)}${expected ? ' (SHA-256 khớp)' : ''}`);
  copy(src.vad, path.join(BUNDLE_DIR, 'vad', VAD_MODEL));
  console.log(`  model VAD ${VAD_MODEL} ← ${rel(src.vad)} (SHA-256 khớp)`);
  const problems = checkWhisperDir(BUNDLE_DIR, { model });
  if (problems.length) fail(problems, [fetchCmd(model)]);
  console.log('✓ whisper.cpp sẵn sàng để đóng gói');
}

function checkApp(app) {
  if (!existsSync(app)) fail([`không có ${rel(app)}`], ['chạy npm run dist:mac']);
  const model = bundleModel();
  const dir = path.join(app, APP_WHISPER);
  const problems = checkWhisperDir(dir, { model });
  if (problems.length) fail(problems.map(p => `${path.basename(app)}: ${p}`), ['xoá release/ rồi chạy lại npm run dist:mac']);
  console.log(`✓ ${rel(app)} có whisper-server, model ${model} và model VAD ${VAD_MODEL} ở ${APP_WHISPER}`);
  for (const sub of ['bin', 'models', 'vad']) for (const f of readdirSync(path.join(dir, sub))) console.log(`  ${sub}/${f} (${statSync(path.join(dir, sub, f)).size} byte)`);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const i = process.argv.indexOf('--check-app');
  if (i >= 0) checkApp(path.resolve(process.argv[i + 1] || APP_PATH));
  else await prepare();
}
