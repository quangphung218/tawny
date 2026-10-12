// Tách người nói (sherpa-onnx) cho bản đóng gói, npm run dist:mac gọi hai lần:
//   node scripts/fetch-diarize.mjs              trước electron-builder: tải model nếu thiếu, luôn kiểm SHA-256,
//                                               vào resources/diarize (không commit)
//   node scripts/fetch-diarize.mjs --check-app  sau electron-builder: kiểm CuNot.app có model đúng SHA-256 ở
//                                               Contents/Resources/diarize, addon sherpa-onnx arm64 và thư viện của nó
//                                               trong app.asar.unpacked, rồi chạy worker bằng Electron của app trên 1 giây im lặng
// electron-builder.yml chép resources/diarize vào Contents/Resources/diarize; electron/diarize.ts đọc từ đó.
// Chạy lại không tải lại: file đã khớp SHA-256 thì giữ nguyên. Sai SHA-256, không tải được hay .app thiếu gì thì dừng (exit 1).
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { APP_PATH, machoDeps, parseRpaths, resolveDep } from './whisper-bundle.mjs';

export const ROOT = path.resolve(import.meta.dirname, '..');
export const DIARIZE_DIR = path.join(ROOT, 'resources', 'diarize');
/** Thư mục model trong .app: process.resourcesPath (Contents/Resources) + diarize, như diarizeRoot() ở electron/diarize.ts. */
export const APP_DIARIZE = path.join('Contents', 'Resources', 'diarize');
// asarUnpack trong electron-builder.yml đưa node_modules/sherpa-onnx-*/** ra đây; Electron nạp addon .node từ đó
export const APP_UNPACKED = path.join('Contents', 'Resources', 'app.asar.unpacked');
// Gói addon theo nền tảng mà sherpa-onnx-node tìm (optionalDependencies của nó)
export const ADDON_PKG = 'sherpa-onnx-darwin-arm64';
/** Worker do tsc -p electron build vào dist-electron, nằm trong app.asar; electron/diarize.ts fork file này. */
export const APP_WORKER = path.join('Contents', 'Resources', 'app.asar', 'dist-electron', 'diarize-worker.js');
const SYSTEM_LIB = /^(\/usr\/lib\/|\/System\/Library\/)/;
const RESULT_TAG = 'CU_NOT_DIARIZE_RESULT ';
/* Tên file khớp SEGMENTATION_FILE và EMBEDDING_FILE ở electron/diarize.ts.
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

const rel = p => path.relative(ROOT, p) || p;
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

/** Tải một model vào dir nếu chưa có hoặc sai SHA-256; trả đường dẫn file đã khớp. */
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

/** Các file Mach-O của gói addon trong app.asar.unpacked: addon .node và thư viện .dylib nằm trong gói. */
export function addonFiles(unpacked, pkg = ADDON_PKG) {
  const dir = path.join(unpacked, 'node_modules', pkg);
  const files = existsSync(dir) ? readdirSync(dir, { recursive: true }).map(String).filter(f => /\.(node|dylib)$/.test(f)).sort().map(f => path.join(dir, f)) : [];
  return { dir, addons: files.filter(f => f.endsWith('.node')), dylibs: files.filter(f => f.endsWith('.dylib')) };
}

const run = (cmd, args) => spawnSync(cmd, args, { encoding: 'utf8' });
const machoInfo = file => {
  const l = run('otool', ['-l', file]);
  if (l.error || l.status !== 0) throw new Error((l.stderr || l.error?.message || '').trim());
  return { deps: machoDeps(file), rpaths: parseRpaths(l.stdout) };
};
const archsOf = file => (run('lipo', ['-archs', file]).stdout || '').trim().split(/\s+/).filter(Boolean);

/**
 * Kiểm addon sherpa-onnx trong app.asar.unpacked: có addon .node arm64, mọi thư viện ngoài hệ thống mà addon và các
 * .dylib trong gói cần (otool -L, @rpath theo LC_RPATH, @loader_path theo thư mục của file) đều có file thật.
 * infoOf(file) trả { deps, rpaths }; exeDir là Contents/MacOS (cho @executable_path). Trả danh sách lỗi, rỗng là đủ.
 */
export function checkAddon(unpacked, { pkg = ADDON_PKG, exeDir = '', infoOf = machoInfo, archs = archsOf, exists = existsSync } = {}) {
  const { dir, addons, dylibs } = addonFiles(unpacked, pkg);
  if (!addons.length) return [`thiếu addon ${pkg}/*.node trong ${unpacked}${existsSync(dir) ? '' : ` (không có ${dir})`}`];
  const problems = [];
  for (const f of addons) {
    const a = archs(f);
    if (!a.includes('arm64')) problems.push(`${path.relative(dir, f)} không có kiến trúc arm64 (lipo: ${a.join(' ') || 'không đọc được'})`);
  }
  for (const f of [...addons, ...dylibs]) {
    let info;
    try { info = infoOf(f); } catch (e) { problems.push(`không đọc được thư viện của ${path.relative(dir, f)}: ${e.message}`); continue; }
    for (const d of info.deps) {
      if (SYSTEM_LIB.test(d)) continue;
      if (!resolveDep(d, { fileDir: path.dirname(f), exeDir, rpaths: info.rpaths, exists })) problems.push(`${path.relative(dir, f)} cần ${d}, không có file thật${info.rpaths.length ? ` (rpath: ${info.rpaths.join(', ')})` : ''}`);
    }
  }
  return problems;
}

/** WAV 16 kHz mono 16 bit toàn số 0 (im lặng), đúng định dạng worker nhận từ electron/diarize.ts. */
export function silentWav(seconds = 1, rate = 16000) {
  const n = Math.round(seconds * rate); const b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVE', 8); b.write('fmt ', 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  return b;
}

/**
 * Mã chạy trong Electron của app (ELECTRON_RUN_AS_NODE): nạp worker trong app.asar, gọi runJob như utilityProcess,
 * in một dòng RESULT_TAG + JSON. Đường dẫn và việc truyền qua biến môi trường của spawn.
 */
export const WORKER_PROBE = `import(process.env.CU_NOT_DIARIZE_WORKER).then(m => {
  const r = m.runJob({ ...m.DIARIZE_CONFIG, ...JSON.parse(process.env.CU_NOT_DIARIZE_JOB) });
  console.log(${JSON.stringify(RESULT_TAG)} + JSON.stringify(r.ok ? { ok: true, segments: r.segments.length, maxRss: r.maxRss } : r));
}, e => { console.log(${JSON.stringify(RESULT_TAG)} + JSON.stringify({ ok: false, kind: 'import', message: e.message })); });`;

/** Đọc kết quả của WORKER_PROBE từ stdout. Trả { result, problem }: problem rỗng là worker chạy được. */
export function parseWorkerProbe({ status, stdout = '', stderr = '', error } = {}) {
  const line = String(stdout).split('\n').reverse().find(l => l.startsWith(RESULT_TAG));
  const tail = String(stderr || error?.message || '').trim().split('\n').slice(-5).join(' | ');
  if (!line) return { result: null, problem: `worker không in kết quả (mã thoát ${status ?? 'không có'})${tail ? `: ${tail}` : ''}` };
  let result;
  try { result = JSON.parse(line.slice(RESULT_TAG.length)); } catch { return { result: null, problem: `worker in kết quả không phải JSON: ${line}` }; }
  if (!result.ok) {
    const what = { missing: 'không nạp được addon sherpa-onnx-node', import: 'không nạp được worker' }[result.kind] || 'tách người nói lỗi';
    return { result, problem: `${what}: ${result.message}` };
  }
  if (status !== 0) return { result, problem: `worker xong nhưng Electron thoát mã ${status}${tail ? `: ${tail}` : ''}` };
  return { result, problem: '' };
}

/** Chạy worker của .app bằng chính Electron trong .app trên 1 giây im lặng, với model ở Contents/Resources/diarize. */
export function probeWorker(app, { spawn = spawnSync } = {}) {
  const exe = path.join(app, 'Contents', 'MacOS', path.basename(app, '.app'));
  const tmp = mkdtempSync(path.join(tmpdir(), 'cunot-diarize-check-'));
  try {
    const wav = path.join(tmp, 'im-lang-1s.wav');
    writeFileSync(wav, silentWav(1));
    const job = { wav, segmentation: path.join(app, APP_DIARIZE, MODELS[0].file), embedding: path.join(app, APP_DIARIZE, MODELS[1].file) };
    const r = spawn(exe, ['-e', WORKER_PROBE], {
      encoding: 'utf8', timeout: 120_000,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', CU_NOT_DIARIZE_WORKER: pathToFileURL(path.join(app, APP_WORKER)).href, CU_NOT_DIARIZE_JOB: JSON.stringify(job) },
    });
    return parseWorkerProbe(r);
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}

function failApp(lines, fix) {
  console.error('\n✗ Chưa đóng gói được: bản desktop thiếu phần tách người nói.');
  for (const l of lines) console.error(`  - ${l}`);
  if (fix.length) { console.error('  Cách sửa:'); for (const f of fix) console.error(`    ${f}`); }
  process.exit(1);
}

async function checkApp(app) {
  if (!existsSync(app)) failApp([`không có ${rel(app)}`], ['chạy npm run dist:mac']);
  const name = path.basename(app);
  const modelProblems = await checkModels(path.join(app, APP_DIARIZE));
  const addonProblems = checkAddon(path.join(app, APP_UNPACKED), { exeDir: path.join(app, 'Contents', 'MacOS') });
  const problems = [...modelProblems, ...addonProblems].map(p => `${name}: ${p}`);
  const fix = [];
  if (modelProblems.length) fix.push('node scripts/fetch-diarize.mjs (tải model vào resources/diarize), rồi xoá release/ và chạy lại npm run dist:mac');
  if (addonProblems.length) fix.push(`npm install (cài sherpa-onnx-node và ${ADDON_PKG}), kiểm asarUnpack có node_modules/sherpa-onnx-*/** trong electron-builder.yml, rồi xoá release/ và chạy lại npm run dist:mac`);
  if (problems.length) failApp(problems, fix);
  const { result, problem } = probeWorker(app);
  if (problem) failApp([`${name}: chạy thử worker tách người nói bằng Electron của app: ${problem}`], [`xem lỗi trên; thiếu addon thì npm install rồi xoá release/ và chạy lại npm run dist:mac`]);
  console.log(`✓ ${rel(app)} có model tách người nói ở ${APP_DIARIZE} (SHA-256 khớp) và addon ${ADDON_PKG} ở ${APP_UNPACKED}`);
  console.log(`  worker chạy được trên 1 giây im lặng: ${result.segments} khúc, đỉnh RSS ${Math.round(result.maxRss / 1048576)} MB`);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href && process.argv.includes('--check-app')) {
  const i = process.argv.indexOf('--check-app');
  await checkApp(path.resolve(process.argv[i + 1] || APP_PATH));
} else if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  for (const m of MODELS) {
    try { await fetchModel(m); } catch (e) { fail(e.message, 'kiểm tra mạng rồi chạy lại node scripts/fetch-diarize.mjs.'); }
  }
  if (!existsSync(path.join(ROOT, 'node_modules', 'sherpa-onnx-node'))) {
    console.warn('! Chưa cài sherpa-onnx-node: bản đóng gói sẽ không tách được người nói (công tắc Tách người nói báo lỗi). Chạy: npm install');
  }
  console.log(`\nModel tách người nói sẵn sàng ở ${rel(DIARIZE_DIR)}.`);
}
