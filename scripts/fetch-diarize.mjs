// Tách người nói (sherpa-onnx) cho bản đóng gói, npm run dist:mac gọi hai lần:
//   node scripts/fetch-diarize.mjs              trước electron-builder: tải model và binary sherpa-onnx-offline-speaker-diarization
//                                               (bản macOS arm64 chính thức của k2-fsa/sherpa-onnx) nếu thiếu, luôn kiểm SHA-256,
//                                               chép binary cùng thư viện nó cần vào resources/diarize/bin (không commit)
//   node scripts/fetch-diarize.mjs --check-app  sau electron-builder: kiểm CuNot.app có model đúng SHA-256, binary arm64 đã ký và
//                                               mọi thư viện nó cần ở Contents/Resources/diarize, rồi chạy binary đó trên 1 giây im lặng
// electron-builder.yml chép resources/diarize vào Contents/Resources/diarize; electron/diarize.ts đọc từ đó.
// Không dùng addon sherpa-onnx-node: Electron chặn external buffer mà addon tạo ("External buffers are not allowed").
// Chạy lại không tải lại: file đã khớp SHA-256 thì giữ nguyên. Sai SHA-256, không tải được hay .app thiếu gì thì dừng (exit 1).
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { accessSync, constants, createReadStream, existsSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { APP_PATH, machoDeps, stageBinary } from './whisper-bundle.mjs';

export const ROOT = path.resolve(import.meta.dirname, '..');
export const DIARIZE_DIR = path.join(ROOT, 'resources', 'diarize');
// Gói tải về và bản giải nén (không commit, không đóng gói)
export const SRC_DIR = path.join(ROOT, 'resources', 'diarize-src');
/** Thư mục tách người nói trong .app: process.resourcesPath (Contents/Resources) + diarize, như diarizeRoot() ở electron/diarize.ts. */
export const APP_DIARIZE = path.join('Contents', 'Resources', 'diarize');
/** BINARY ở electron/diarize-worker.ts: binary nằm ở bin/ trong thư mục diarize, thư viện nằm cạnh nó. */
export const BINARY = path.join('bin', 'sherpa-onnx-offline-speaker-diarization');
const SYSTEM_LIB = /^(\/usr\/lib\/|\/System\/Library\/)/;
/* Tên file khớp SEGMENTATION_FILE và EMBEDDING_FILE ở electron/diarize-worker.ts.
   segmentation: pyannote-segmentation-3.0 bản sherpa-onnx (huggingface.co/csukuangfj/sherpa-onnx-pyannote-segmentation-3-0, SHA-256 của LFS);
   embedding: 3D-Speaker CAM++ (release speaker-recongition-models của k2-fsa/sherpa-onnx, SHA-256 trong checksum.txt của release). */
export const MODELS = [
  {
    file: 'pyannote-segmentation-3-0.onnx',
    url: 'https://huggingface.co/csukuangfj/sherpa-onnx-pyannote-segmentation-3-0/resolve/main/model.onnx',
    sha256: '220ad67ca923bef2fa91f2390c786097bf305bceb5e261d4af67b38e938e1079',
  },
  {
    file: '3dspeaker_speech_campplus_sv_en_voxceleb_16k.onnx',
    url: 'https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models/3dspeaker_speech_campplus_sv_en_voxceleb_16k.onnx',
    sha256: '357a834f702b80161e5b981182c038e18553c1f2ca752ed6cec2052365d4129b',
  },
];
/* Bản dựng sẵn macOS arm64, thư viện động, không TTS (release v1.13.8 của k2-fsa/sherpa-onnx, SHA-256 theo digest của asset
   trên GitHub). Có bin/sherpa-onnx-offline-speaker-diarization và lib/ (libonnxruntime…). */
export const SHERPA = {
  version: '1.13.8',
  file: 'sherpa-onnx-v1.13.8-osx-arm64-shared-no-tts.tar.bz2',
  url: 'https://github.com/k2-fsa/sherpa-onnx/releases/download/v1.13.8/sherpa-onnx-v1.13.8-osx-arm64-shared-no-tts.tar.bz2',
  sha256: '91b96512c4fa1960f8a9ed5360a6c8dda53a4b5015d0590244f14086a234557a',
};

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
  if (!download(m.url, part)) { rmSync(part, { force: true }); throw new Error(`Không tải được ${m.file}.`); }
  const got = await sha256(part);
  if (got !== m.sha256) { rmSync(part, { force: true }); throw new Error(`${m.file} tải về sai SHA-256 (${got}).`); }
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
 * Kiểm binary tách người nói trong một thư mục diarize (resources/diarize hay Contents/Resources/diarize): có quyền chạy, arm64,
 * mọi thư viện ngoài hệ thống mà binary và các .dylib trong bin/ cần đều là @executable_path|@loader_path/<tên> có file trong bin/,
 * và (khi signed) mọi file đều có chữ ký hợp lệ. Trả danh sách lỗi, rỗng là đủ.
 */
export function checkBinary(dir, { depsOf = machoDeps, archs = archsOf, signed = null } = {}) {
  const bin = path.join(dir, BINARY); const binDir = path.dirname(bin);
  if (!isExec(bin)) return [`thiếu ${bin} (hoặc không có quyền chạy)`];
  const problems = [];
  const a = archs(bin);
  if (!a.includes('arm64')) problems.push(`${BINARY} không có kiến trúc arm64 (lipo: ${a.join(' ') || 'không đọc được'})`);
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
export async function probeBinary(dir, { worker = path.join(ROOT, 'dist-electron', 'diarize-worker.js') } = {}) {
  let m;
  try { m = await import(pathToFileURL(worker).href); } catch (e) { return { result: null, problem: `không nạp được ${rel(worker)} (chạy npm run electron:build): ${e.message}` }; }
  const tmp = mkdtempSync(path.join(tmpdir(), 'cunot-diarize-check-'));
  try {
    const wav = path.join(tmp, 'im-lang-1s.wav');
    writeFileSync(wav, silentWav(1));
    const job = m.startJob({ ...m.DIARIZE_CONFIG, wav, bin: path.join(dir, m.BINARY), segmentation: path.join(dir, m.SEGMENTATION_FILE), embedding: path.join(dir, m.EMBEDDING_FILE) });
    const timer = setTimeout(() => job.kill(), 120_000);
    const r = await job.done.finally(() => clearTimeout(timer));
    return r.ok ? { result: r, problem: '' } : { result: r, problem: `tách người nói lỗi (${r.kind}): ${r.message}` };
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}

/** Giải nén gói sherpa-onnx, chép binary cùng thư viện nó cần vào resources/diarize/bin (đổi sang @executable_path, ký ad-hoc). */
function stageSherpa(tarball) {
  const out = path.join(SRC_DIR, path.basename(tarball, '.tar.bz2'));
  rmSync(out, { recursive: true, force: true });
  const x = spawnSync('tar', ['-xjf', tarball, '-C', SRC_DIR], { encoding: 'utf8' });
  if (x.status !== 0) throw new Error(`Không giải nén được ${path.basename(tarball)}: ${(x.stderr || '').trim()}`);
  const src = path.join(out, BINARY);
  if (!isExec(src)) throw new Error(`Gói ${path.basename(tarball)} không có ${BINARY}.`);
  const binDir = path.join(DIARIZE_DIR, 'bin');
  rmSync(binDir, { recursive: true, force: true }); mkdirSync(binDir, { recursive: true });
  console.log(`${BINARY} ← ${rel(src)}`);
  const lost = stageBinary(src, path.join(DIARIZE_DIR, BINARY));
  if (lost.length) throw new Error(`Không tìm thấy thư viện ${lost.join(', ')}.`);
}

function failApp(lines, fix) {
  console.error('\n✗ Chưa đóng gói được: bản desktop thiếu phần tách người nói.');
  for (const l of lines) console.error(`  - ${l}`);
  if (fix.length) { console.error('  Cách sửa:'); for (const f of fix) console.error(`    ${f}`); }
  process.exit(1);
}

async function checkApp(app) {
  if (!existsSync(app)) failApp([`không có ${rel(app)}`], ['chạy npm run dist:mac']);
  const name = path.basename(app); const dir = path.join(app, APP_DIARIZE);
  const modelProblems = await checkModels(dir);
  const binProblems = checkBinary(dir, { signed: signatureOf });
  const problems = [...modelProblems, ...binProblems].map(p => `${name}: ${p}`);
  if (problems.length) failApp(problems, ['node scripts/fetch-diarize.mjs (tải model và binary vào resources/diarize), kiểm extraResources của diarize trong electron-builder.yml, rồi xoá release/ và chạy lại npm run dist:mac']);
  const { result, problem } = await probeBinary(dir);
  if (problem) failApp([`${name}: chạy thử ${BINARY} của app: ${problem}`], ['xem lỗi trên; thiếu thư viện thì node scripts/fetch-diarize.mjs rồi xoá release/ và chạy lại npm run dist:mac']);
  console.log(`✓ ${rel(app)} có model tách người nói (SHA-256 khớp) và ${BINARY} đã ký ở ${APP_DIARIZE}`);
  console.log(`  chạy được trên 1 giây im lặng: ${result.segments.length} khúc, đỉnh RSS ${Math.round(result.maxRss / 1048576)} MB`);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href && process.argv.includes('--check-app')) {
  const i = process.argv.indexOf('--check-app');
  await checkApp(path.resolve(process.argv[i + 1] || APP_PATH));
} else if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  if (process.platform !== 'darwin') fail('scripts/fetch-diarize.mjs cần macOS (otool, install_name_tool, codesign).', 'chạy trên máy Mac.');
  for (const m of MODELS) {
    try { await fetchModel(m); } catch (e) { fail(e.message, 'kiểm tra mạng rồi chạy lại node scripts/fetch-diarize.mjs.'); }
  }
  try { stageSherpa(await fetchModel(SHERPA, { dir: SRC_DIR })); } catch (e) { fail(e.message, 'kiểm tra mạng, xoá resources/diarize-src rồi chạy lại node scripts/fetch-diarize.mjs.'); }
  const problems = checkBinary(DIARIZE_DIR);
  if (problems.length) fail(`Binary tách người nói chưa dùng được: ${problems.join('; ')}`, 'xoá resources/diarize-src rồi chạy lại node scripts/fetch-diarize.mjs.');
  console.log(`\nModel và binary tách người nói (sherpa-onnx ${SHERPA.version}) sẵn sàng ở ${rel(DIARIZE_DIR)}.`);
}
