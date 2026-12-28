// Tách người nói (sherpa-onnx) cho bản đóng gói, npm run dist:mac gọi hai lần:
//   node scripts/fetch-diarize.mjs              trước electron-builder: tải model và binary sherpa-onnx-offline-speaker-diarization
//                                               (bản dựng sẵn chính thức của k2-fsa/sherpa-onnx cho macOS arm64, Linux x64,
//                                               Windows x64) nếu thiếu, luôn kiểm SHA-256, chép binary cùng thư viện nó cần
//                                               vào resources/diarize/bin (không commit); biên dịch voice-embed
//                                               (native/voice-embed, #154) với C API trong cùng gói, đặt cạnh binary đó
//   node scripts/fetch-diarize.mjs --check-app  sau electron-builder: kiểm bản đóng gói (scripts/app-layout.mjs) có binary và mọi
//                                               thư viện nó cần ở <tài nguyên>/diarize (macOS: arm64, đã ký), không có model onnx
//                                               (#56: người dùng tải trong app, electron/diarize-models.ts), rồi chạy binary đó
//                                               trên 1 giây im lặng với model ở resources/diarize của máy build;
//                                               voice-embed kiểm như vậy, chạy thử trên 8 giây tiếng máy tạo
// electron-builder.yml chép binary trong resources/diarize vào <tài nguyên>/diarize; model chỉ dùng lúc dev và lúc kiểm.
// electron/diarize.ts tìm model ở <tài nguyên>/diarize rồi ở <userData>/models/diarize. Model giống nhau trên mọi OS.
// Không dùng addon sherpa-onnx-node: Electron chặn external buffer mà addon tạo ("External buffers are not allowed").
// Chạy lại không tải lại: file đã khớp SHA-256 thì giữ nguyên. Sai SHA-256, không tải được hay .app thiếu gì thì dừng (exit 1).
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { accessSync, chmodSync, constants, copyFileSync, createReadStream, existsSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { resourcesDir } from './app-layout.mjs';
import { MIN_MACOS, compareVersions, parseMinos } from './macho.mjs';
import { APP_PATH, machoDeps, stageBinary, tool } from './whisper-bundle.mjs';

export const ROOT = path.resolve(import.meta.dirname, '..');
export const DIARIZE_DIR = path.join(ROOT, 'resources', 'diarize');
// Gói tải về và bản giải nén (không commit, không đóng gói)
export const SRC_DIR = path.join(ROOT, 'resources', 'diarize-src');
/** Thư mục tách người nói trong .app: process.resourcesPath (Contents/Resources) + diarize, như diarizeRoot() ở electron/diarize.ts. */
export const APP_DIARIZE = path.join('Contents', 'Resources', 'diarize');
/** binaryName ở electron/diarize-worker.ts: binary nằm ở bin/ trong thư mục diarize, thư viện nằm cạnh nó. */
export const binaryName = (platform = process.platform) => path.join('bin', `sherpa-onnx-offline-speaker-diarization${platform === 'win32' ? '.exe' : ''}`);
export const BINARY = binaryName();
/** embedBinaryName ở electron/voice-embed.ts: chương trình tính embedding giọng nói (#154), nằm cạnh binary tách người nói */
export const embedBinaryName = (platform = process.platform) => path.join('bin', `voice-embed${platform === 'win32' ? '.exe' : ''}`);
/** Số chiều của model embedding (MODELS[1]) */
const EMBED_DIM = 512;
const EMBED_SRC = path.join(ROOT, 'native', 'voice-embed', 'voice-embed.c');
/** Thư viện C API của sherpa-onnx mà voice-embed cần, trong lib/ của gói (Linux, Windows; macOS chép theo otool) */
const C_API = { darwin: 'libsherpa-onnx-c-api.dylib', linux: 'libsherpa-onnx-c-api.so', win32: 'sherpa-onnx-c-api.dll' };
/** Thư mục tách người nói của một bản đóng gói */
export const appDiarizeDir = (app, platform = process.platform) => path.join(resourcesDir(app, platform), 'diarize');
const SYSTEM_LIB = /^(\/usr\/lib\/|\/System\/Library\/)/;
/* Tên file khớp SEGMENTATION_FILE và EMBEDDING_FILE ở electron/diarize-worker.ts.
   URL ghim theo commit của repo Hugging Face (resolve/<commit>/), không theo main hay asset release: asset release của GitHub
   tải lên lại được với cùng tên (3D-Speaker bị thay ngày 2026-11-19, #89), commit thì không đổi.
   segmentation: pyannote-segmentation-3.0 bản sherpa-onnx (huggingface.co/csukuangfj/sherpa-onnx-pyannote-segmentation-3-0,
     commit 9403a69 ngày 2024-10-08; SHA-256 là LFS oid của model.onnx ở commit đó).
   embedding: 3D-Speaker CAM++ (huggingface.co/csukuangfj/speaker-embedding-models, commit a8055d6 ngày 2026-11-19; SHA-256 là LFS oid
     ở commit đó, trùng digest của asset trên release speaker-recongition-models của k2-fsa/sherpa-onnx và dòng của file trong
     checksum.txt của release đó, kiểm 2026-12-03). Bản trước (357a834f…, commit 0743f30) khác nội dung; đo 2026-12-03 trên 10 khúc
     giọng đọc của macOS (4 giọng): bản này tách đúng 4 người, bản trước ra 8. */
export const MODELS = [
  {
    file: 'pyannote-segmentation-3-0.onnx',
    url: 'https://huggingface.co/csukuangfj/sherpa-onnx-pyannote-segmentation-3-0/resolve/9403a6902bb58e3d5ae8c7e77c3422de279db2e0/model.onnx',
    sha256: '220ad67ca923bef2fa91f2390c786097bf305bceb5e261d4af67b38e938e1079',
  },
  {
    file: '3dspeaker_speech_campplus_sv_en_voxceleb_16k.onnx',
    url: 'https://huggingface.co/csukuangfj/speaker-embedding-models/resolve/a8055d6daef723a6a4ecf4de233708575bf4994f/3dspeaker_speech_campplus_sv_en_voxceleb_16k.onnx',
    sha256: '98daf9bcf1c8abf3db374fec4c27a5eda7c58705bb3f180d057b085a72a88bb5',
  },
];
/* Bản dựng sẵn, thư viện động, không TTS (release v1.13.8 của k2-fsa/sherpa-onnx, SHA-256 theo digest của asset trên GitHub,
   kiểm lại bằng shasum 04/12/2026).
   Mỗi gói còn có include/ và lib/ của C API: voice-embed biên dịch và chạy với chúng, nên cùng phiên bản với binary tách người nói.
   macOS arm64: bin/sherpa-onnx-offline-speaker-diarization và lib/ (libonnxruntime…), đổi sang @executable_path khi chép.
   Linux x64: binary có RUNPATH $ORIGIN, nên chép lib/libonnxruntime.so cạnh binary trong bin/.
   Windows x64 (MT: CRT tĩnh, không cần Visual C++ Redistributable): bin/ đã có .exe và onnxruntime*.dll nằm cạnh. */
const SHERPA_VERSION = '1.13.8';
const SHERPA_BUILDS = {
  darwin: { name: 'osx-arm64-shared-no-tts', sha256: '91b96512c4fa1960f8a9ed5360a6c8dda53a4b5015d0590244f14086a234557a' },
  linux: { name: 'linux-x64-shared-no-tts', sha256: 'd0f96c8b65c6cd0974fada22737e337de81bc8cd2abbec2e39caf358b1eec5fc' },
  win32: { name: 'win-x64-shared-MT-Release-no-tts', sha256: '4b0a94f7b5c606b1b64a19a831c2127559e4b3d34e195465ebc7be73d9ed4783' },
};
/** Gói sherpa-onnx cho hệ điều hành platform; null nếu không có bản dựng sẵn */
export function sherpaFor(platform = process.platform) {
  const b = SHERPA_BUILDS[platform];
  if (!b) return null;
  const file = `sherpa-onnx-v${SHERPA_VERSION}-${b.name}.tar.bz2`;
  return { version: SHERPA_VERSION, file, url: `https://github.com/k2-fsa/sherpa-onnx/releases/download/v${SHERPA_VERSION}/${file}`, sha256: b.sha256 };
}
export const SHERPA = sherpaFor('darwin');

const rel = p => path.relative(ROOT, p) || p;
const isExec = f => { try { accessSync(f, constants.X_OK); return statSync(f).isFile(); } catch { return false; } };
function fail(msg, fix) {
  console.error(`\n✗ ${msg}`);
  if (fix) console.error(`  Cách sửa: ${fix}`);
  process.exit(1);
}
export function sha256(file) {
  return new Promise((resolve, reject) => {
    const h = createHash('sha256');
    createReadStream(file).on('data', d => h.update(d)).on('end', () => resolve(h.digest('hex'))).on('error', reject);
  });
}

/** Tải một file (model hay gói sherpa-onnx) vào dir nếu chưa có hoặc sai SHA-256; trả đường dẫn file đã khớp. */
export async function fetchModel(m, { dir = DIARIZE_DIR, download = (url, out) => spawnSync('curl', ['-fL', '--retry', '3', '--progress-bar', '-o', out, url], { stdio: 'inherit' }).status === 0 } = {}) {
  const file = path.join(dir, m.file);
  mkdirSync(dir, { recursive: true });
  if (existsSync(file)) {
    if (await sha256(file) === m.sha256) { console.log(`✓ ${m.file} đã có, SHA-256 khớp`); return file; }
    console.log(`! ${rel(file)} sai SHA-256 (tải dở hoặc hỏng), tải lại`);
    rmSync(file);
  }
  console.log(`… Tải ${m.file} từ ${m.url}`);
  const part = file + '.part';
  if (!download(m.url, part)) {
    rmSync(part, { force: true });
    throw Object.assign(new Error(`Không tải được ${m.file} từ ${m.url}.`), { fix: 'kiểm tra mạng rồi chạy lại node scripts/fetch-diarize.mjs.' });
  }
  const got = await sha256(part);
  if (got !== m.sha256) {
    rmSync(part, { force: true });
    // Tải đủ mà khác hash: nguồn đã đổi file (tải lại sẽ ra đúng hash này), không phải lỗi mạng
    throw Object.assign(new Error(`${m.file} ở ${m.url} đã khác bản đã ghim: SHA-256 cần ${m.sha256}, nhận ${got}. File công bố ở nguồn đã đổi.`),
      { fix: 'kiểm file mới (npm run diarize:measure), rồi cập nhật url (ghim theo commit) và sha256 trong scripts/fetch-diarize.mjs.' });
  }
  renameSync(part, file);
  console.log(`✓ ${m.file} đã tải, SHA-256 khớp`);
  return file;
}

/** Kiểm model trong một thư mục như app đọc: có đủ file và đúng SHA-256. Trả danh sách lỗi, rỗng là đủ. */
export async function checkModels(dir, { models = MODELS, hash = sha256 } = {}) {
  const problems = [];
  for (const m of models) {
    const file = path.join(dir, m.file);
    if (!existsSync(file)) { problems.push(`thiếu model ${m.file} trong ${dir}`); continue; }
    const got = await hash(file);
    if (got !== m.sha256) problems.push(`model ${m.file} sai SHA-256 (${got}, cần ${m.sha256})`);
  }
  return problems;
}

const run = (cmd, args) => spawnSync(cmd, args, { encoding: 'utf8' });
const archsOf = file => (run('lipo', ['-archs', file]).stdout || '').trim().split(/\s+/).filter(Boolean);
/** Chữ ký hợp lệ (ad-hoc cũng được): '' là đạt, không thì lỗi của codesign */
const signatureOf = file => { const r = run('codesign', ['--verify', '--strict', file]); return r.status === 0 ? '' : (r.stderr || r.error?.message || 'codesign lỗi').trim(); };

/**
 * Kiểm một binary (name: mặc định binary tách người nói) trong một thư mục diarize (resources/diarize hay Contents/Resources/diarize):
 * có quyền chạy, arm64, mọi thư viện ngoài hệ thống mà binary và các .dylib trong bin/ cần đều là @executable_path|@loader_path/<tên>
 * có file trong bin/, (khi signed) mọi file đều có chữ ký hợp lệ, và (khi minosOf) binary chạy được từ MIN_MACOS. libs: thư viện phải
 * nằm cạnh binary trên Linux, Windows. Trả danh sách lỗi, rỗng là đủ.
 */
export function checkBinary(dir, { depsOf = machoDeps, archs = archsOf, signed = null, minosOf = null, platform = process.platform, name = binaryName(platform), libs = [platform === 'win32' ? 'onnxruntime.dll' : 'libonnxruntime.so'] } = {}) {
  const bin = path.join(dir, name); const binDir = path.dirname(bin);
  if (!isExec(bin)) return [`thiếu ${bin} (hoặc không có quyền chạy)`];
  // Linux, Windows: thư viện của bản dựng sẵn phải nằm cạnh binary (RUNPATH $ORIGIN, thư mục của .exe)
  if (platform !== 'darwin') return libs.filter(lib => !existsSync(path.join(binDir, lib))).map(lib => `thiếu ${path.join(binDir, lib)} (thư viện binary tách người nói cần)`);
  const problems = [];
  const a = archs(bin);
  if (!a.includes('arm64')) problems.push(`${name} không có kiến trúc arm64 (lipo: ${a.join(' ') || 'không đọc được'})`);
  const minos = minosOf ? minosOf(bin) : MIN_MACOS;
  if (!minos || compareVersions(minos, MIN_MACOS) > 0) problems.push(`${name} có minos ${minos || 'không đọc được'}, phải từ ${MIN_MACOS} trở xuống`);
  const machos = [bin, ...readdirSync(binDir).filter(f => /\.dylib$/.test(f)).sort().map(f => path.join(binDir, f))];
  for (const f of machos) {
    let deps;
    try { deps = depsOf(f); } catch (e) { problems.push(`không đọc được thư viện của ${path.basename(f)}: ${e.message}`); continue; }
    for (const d of deps) {
      if (SYSTEM_LIB.test(d)) continue;
      const local = /^@(executable|loader)_path\/[^/]+$/.test(d) && existsSync(path.join(binDir, path.basename(d)));
      if (!local) problems.push(`${path.basename(f)} cần ${d}, không nằm trong ${binDir}`);
    }
    const sig = signed ? signed(f) : '';
    if (sig) problems.push(`${path.basename(f)} chưa ký hoặc chữ ký hỏng: ${sig}`);
  }
  return problems;
}

/** Kiểm voice-embed như binary tách người nói, thêm thư viện C API và minos (biên dịch trên máy build) */
export function checkEmbedder(dir, { platform = process.platform, minosOf = f => parseMinos(tool('otool', ['-l', f])), ...rest } = {}) {
  return checkBinary(dir, { ...rest, platform, minosOf, name: embedBinaryName(platform), libs: [platform === 'win32' ? 'onnxruntime.dll' : 'libonnxruntime.so', C_API[platform]] });
}

/** WAV 16 kHz mono 16 bit toàn số 0 (im lặng), đúng định dạng electron/diarize.ts ghi ra file tạm. */
export function silentWav(seconds = 1, rate = 16000) {
  const n = Math.round(seconds * rate); const b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVE', 8); b.write('fmt ', 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  return b;
}

/**
 * Chạy binary trong thư mục diarize trên 1 giây im lặng bằng đúng startJob mà app dùng (dist-electron/diarize-worker.js, có sau
 * npm run electron:build). Trả { result, problem }: problem rỗng là chạy được.
 */
export async function probeBinary(dir, { worker = path.join(ROOT, 'dist-electron', 'diarize-worker.js'), models = dir } = {}) {
  let m;
  try { m = await import(pathToFileURL(worker).href); } catch (e) { return { result: null, problem: `không nạp được ${rel(worker)} (chạy npm run electron:build): ${e.message}` }; }
  const tmp = mkdtempSync(path.join(tmpdir(), 'tawny-diarize-check-'));
  try {
    const wav = path.join(tmp, 'im-lang-1s.wav');
    writeFileSync(wav, silentWav(1));
    const job = m.startJob({ ...m.DIARIZE_CONFIG, wav, bin: path.join(dir, m.BINARY), segmentation: path.join(models, m.SEGMENTATION_FILE), embedding: path.join(models, m.EMBEDDING_FILE) });
    const timer = setTimeout(() => job.kill(), 120_000);
    const r = await job.done.finally(() => clearTimeout(timer));
    return r.ok ? { result: r, problem: '' } : { result: r, problem: `tách người nói lỗi (${r.kind}): ${r.message}` };
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}

/** Chạy voice-embed trong thư mục diarize bằng đúng startEmbed mà app dùng, trên 8 giây tiếng máy tạo. Trả lỗi, rỗng là chạy được. */
export async function probeEmbedder(dir, { worker = path.join(ROOT, 'dist-electron', 'voice-embed.js'), models = dir } = {}) {
  let m;
  try { m = await import(pathToFileURL(worker).href); } catch (e) { return `không nạp được ${rel(worker)} (chạy npm run electron:build): ${e.message}`; }
  const tmp = mkdtempSync(path.join(tmpdir(), 'tawny-voice-check-'));
  try {
    const wav = path.join(tmp, 'tieng-8s.wav'); const b = silentWav(8);
    for (let i = 0; i < 8 * 16000; i++) b.writeInt16LE(Math.round(6000 * Math.sin(i / 20) * Math.sin(i / 1300) + 3000 * Math.sin(i / 7)), 44 + i * 2);
    writeFileSync(wav, b);
    const job = m.startEmbed({ bin: path.join(dir, embedBinaryName()), embedding: path.join(models, MODELS[1].file), wav, threads: 1 }, new Map([['a', [[0, 8]]]]));
    const timer = setTimeout(() => job.kill(), 120_000);
    const r = await job.done.finally(() => clearTimeout(timer));
    if (!r.ok) return `voice-embed lỗi: ${r.message}`;
    const n = r.voices.get('a')?.embedding.length || 0;
    return n === EMBED_DIM ? '' : `voice-embed trả vector ${n} số, cần ${EMBED_DIM}`;
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}

/** Lệnh biên dịch voice-embed với gói sherpa-onnx đã giải nén ở pkg. Windows: gcc của MinGW-w64, link tĩnh phần của MinGW. CC đè tên trình biên dịch. */
export function embedCompile(pkg, out, platform = process.platform, cc = process.env.CC) {
  const inc = `-I${path.join(pkg, 'include')}`; const lib = f => path.join(pkg, 'lib', f);
  if (platform === 'darwin') return ['xcrun', cc || 'clang', '-O2', '-arch', 'arm64', `-mmacosx-version-min=${MIN_MACOS}`, inc, EMBED_SRC, lib(C_API.darwin), `-Wl,-rpath,${path.join(pkg, 'lib')}`, '-o', out];
  if (platform === 'win32') return [cc || 'gcc', '-O2', '-s', '-static', inc, EMBED_SRC, lib('sherpa-onnx-c-api.lib'), '-o', out];
  return [cc || 'gcc', '-O2', '-s', inc, EMBED_SRC, lib(C_API.linux), '-Wl,-rpath,$ORIGIN', '-lm', '-o', out];
}

/** Windows: tar của Git Bash (GNU) hiểu "D:\\…" là máy ở xa; dùng bsdtar của Windows */
const TAR = process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar';

/** Giải nén gói sherpa-onnx, biên dịch voice-embed với nó, chép hai binary cùng thư viện chúng cần vào resources/diarize/bin.
    macOS: đổi sang @executable_path, ký ad-hoc. Linux: chép libonnxruntime.so cạnh binary. Windows: chép .exe và mọi .dll trong bin/. */
function stageSherpa(tarball, platform = process.platform) {
  const out = path.join(SRC_DIR, path.basename(tarball, '.tar.bz2'));
  rmSync(out, { recursive: true, force: true });
  const x = spawnSync(TAR, ['-xjf', tarball, '-C', SRC_DIR], { encoding: 'utf8' });
  if (x.status !== 0) throw new Error(`Không giải nén được ${path.basename(tarball)}: ${(x.stderr || x.error?.message || '').trim()}`);
  const name = binaryName(platform);
  const src = path.join(out, name);
  if (!isExec(src)) throw new Error(`Gói ${path.basename(tarball)} không có ${name}.`);
  const embedder = path.join(out, embedBinaryName(platform));
  const [cc, ...args] = embedCompile(out, embedder, platform);
  const c = spawnSync(cc, args, { encoding: 'utf8' });
  if (c.error || c.status !== 0) throw Object.assign(new Error(`Không biên dịch được voice-embed (${cc}): ${(c.stderr || c.error?.message || '').trim()}`),
    { fix: platform === 'darwin' ? 'xcode-select --install, rồi chạy lại.' : `cài gcc${platform === 'win32' ? ' (MinGW-w64)' : ''}, rồi chạy lại.` });
  const binDir = path.join(DIARIZE_DIR, 'bin');
  rmSync(binDir, { recursive: true, force: true }); mkdirSync(binDir, { recursive: true });
  console.log(`${name} ← ${rel(src)}`);
  if (platform === 'darwin') {
    const lost = [...stageBinary(src, path.join(DIARIZE_DIR, name)), ...stageBinary(embedder, path.join(DIARIZE_DIR, embedBinaryName(platform)))];
    if (lost.length) throw new Error(`Không tìm thấy thư viện ${lost.join(', ')}.`);
    return;
  }
  const copy = (from, to, mode) => { copyFileSync(from, to); chmodSync(to, mode); console.log(`  + ${path.basename(to)} ← ${rel(from)}`); };
  copy(src, path.join(DIARIZE_DIR, name), 0o755);
  copy(embedder, path.join(DIARIZE_DIR, embedBinaryName(platform)), 0o755);
  const libs = platform === 'win32'
    ? readdirSync(path.dirname(src)).filter(f => f.toLowerCase().endsWith('.dll')).map(f => path.join(path.dirname(src), f))
    : readdirSync(path.join(out, 'lib')).filter(f => /^libonnxruntime\.so/.test(f)).map(f => path.join(out, 'lib', f));
  if (!libs.length) throw new Error(`Gói ${path.basename(tarball)} không có thư viện onnxruntime.`);
  for (const f of [...libs, path.join(out, 'lib', C_API[platform])]) copy(f, path.join(binDir, path.basename(f)), 0o644);
}

function failApp(lines, fix) {
  console.error('\n✗ Chưa đóng gói được: bản desktop thiếu phần tách người nói.');
  for (const l of lines) console.error(`  - ${l}`);
  if (fix.length) { console.error('  Cách sửa:'); for (const f of fix) console.error(`    ${f}`); }
  process.exit(1);
}

/** Model onnx trong thư mục diarize của bản đóng gói: phải rỗng (#56, người dùng tải trong app) */
export function bundledModelProblems(dir) {
  let names = [];
  try { names = readdirSync(dir); } catch { return []; }
  return names.filter(f => f.endsWith('.onnx')).map(f => `bản cài không được có model tách người nói (#56, người dùng tải trong app): ${path.join(dir, f)}`);
}

async function checkApp(app) {
  if (!existsSync(app)) failApp([`không có ${rel(app)}`], ['chạy npm run dist:mac (dist:linux, dist:win)']);
  const name = path.basename(app); const dir = appDiarizeDir(app);
  const signed = process.platform === 'darwin' ? signatureOf : null;
  const binProblems = [...new Set([...checkBinary(dir, { signed }), ...checkEmbedder(dir, { signed })])];
  // Model để chạy thử: bản ở resources/diarize của máy build (fetch-diarize.mjs đã tải, kiểm SHA-256)
  const localModels = await checkModels(DIARIZE_DIR);
  const problems = [...bundledModelProblems(dir), ...binProblems].map(p => `${name}: ${p}`).concat(localModels);
  if (problems.length) failApp(problems, ['node scripts/fetch-diarize.mjs (tải model và binary vào resources/diarize), kiểm extraResources của diarize trong electron-builder.yml (chỉ bin/), rồi xoá release/ và chạy lại npm run dist:mac']);
  const { result, problem } = await probeBinary(dir, { models: DIARIZE_DIR });
  if (problem) failApp([`${name}: chạy thử ${BINARY} của app: ${problem}`], ['xem lỗi trên; thiếu thư viện thì node scripts/fetch-diarize.mjs rồi xoá release/ và chạy lại npm run dist:mac']);
  const embed = await probeEmbedder(dir, { models: DIARIZE_DIR });
  if (embed) failApp([`${name}: chạy thử ${embedBinaryName()} của app: ${embed}`], ['node scripts/fetch-diarize.mjs rồi xoá release/ và chạy lại npm run dist:mac']);
  console.log(`✓ ${rel(app)} có ${BINARY} và ${embedBinaryName()}${process.platform === 'darwin' ? ' đã ký' : ''} ở ${rel(dir)}, không có model tách người nói`);
  console.log(`  chạy được trên 1 giây im lặng: ${result.segments.length} khúc, đỉnh RSS ${Math.round(result.maxRss / 1048576)} MB`);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href && process.argv.includes('--check-app')) {
  const i = process.argv.indexOf('--check-app');
  await checkApp(path.resolve(process.argv[i + 1] || APP_PATH));
} else if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const sherpa = sherpaFor();
  if (!sherpa) fail(`sherpa-onnx chưa có bản dựng sẵn cho ${process.platform}.`, 'chạy trên macOS, Linux hoặc Windows.');
  for (const m of MODELS) {
    try { await fetchModel(m); } catch (e) { fail(e.message, e.fix); }
  }
  try { stageSherpa(await fetchModel(sherpa, { dir: SRC_DIR })); } catch (e) { fail(e.message, e.fix || 'xoá resources/diarize-src rồi chạy lại node scripts/fetch-diarize.mjs.'); }
  const problems = [...new Set([...checkBinary(DIARIZE_DIR), ...checkEmbedder(DIARIZE_DIR)])];
  if (problems.length) fail(`Binary tách người nói chưa dùng được: ${problems.join('; ')}`, 'xoá resources/diarize-src rồi chạy lại node scripts/fetch-diarize.mjs.');
  console.log(`\nModel và binary tách người nói (sherpa-onnx ${sherpa.version}) sẵn sàng ở ${rel(DIARIZE_DIR)}.`);
}
