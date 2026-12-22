// npm run whisper:dev: chuẩn bị whisper.cpp chạy thẳng trên Mac (Metal) cho npm run electron:dev.
//   npm run whisper:dev
//   WHISPER_MODEL=ggml-large-v3-turbo-q5_0.bin npm run whisper:dev
// Chạy lại không tải hay build lại: model đã khớp SHA-256 và binary đã có Metal thì giữ nguyên.
// Kết quả (không commit, xem .gitignore) ở resources/whisper-dev/, ghi vào resources/whisper-dev/whisper-dev.json.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, copyFileSync, createReadStream, existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { cpus } from 'node:os';
import path from 'node:path';
import { BUNDLE_BIN, DEFAULT_DEV_MODEL, DEV_DIR, MODEL_SHA256, ROOT, STATE_FILE, VAD_MODEL, VAD_SHA256, VAD_URL, metalInfo, whisperTag } from './whisper-dev-env.mjs';
import { MIN_MACOS } from './macho.mjs';

// Lần đầu nạp model, Metal biên dịch shader nên có thể mất vài chục giây
const PROBE_MS = 120_000;
const rel = p => path.relative(ROOT, p) || p;

function fail(msg, fix) {
  console.error(`\n✗ ${msg}`);
  if (fix) console.error(`  Cách sửa: ${fix}`);
  process.exit(1);
}
const has = (cmd, args = ['--version']) => spawnSync(cmd, args, { stdio: 'ignore' }).status === 0;
function run(cmd, args, what) {
  const r = spawnSync(cmd, args, { stdio: 'inherit' });
  if (r.status !== 0) fail(`${what} thất bại (${cmd} ${args[0]}…).`, 'xem lỗi ở trên; build lại từ đầu thì xoá resources/whisper-dev/src rồi chạy lại.');
}

function sha256(file) {
  return new Promise((resolve, reject) => {
    const h = createHash('sha256');
    createReadStream(file).on('data', d => h.update(d)).on('end', () => resolve(h.digest('hex'))).on('error', reject);
  });
}

/* ---------- 1) Model: tải nếu thiếu, luôn kiểm SHA-256 ---------- */
async function prepareModel() {
  const name = process.env.WHISPER_MODEL || DEFAULT_DEV_MODEL;
  const expected = (process.env.WHISPER_MODEL_SHA256 || MODEL_SHA256[name] || '').toLowerCase();
  if (!expected) fail(`Chưa biết SHA-256 của ${name}.`, `đặt WHISPER_MODEL_SHA256=<sha256> (lấy ở huggingface.co/ggerganov/whisper.cpp, mục của file) hoặc chọn một trong: ${Object.keys(MODEL_SHA256).join(', ')}.`);
  const dir = path.join(DEV_DIR, 'models');
  const file = path.join(dir, name);
  mkdirSync(dir, { recursive: true });
  if (existsSync(file)) {
    if (await sha256(file) === expected) { console.log(`✓ Model ${name} đã có, SHA-256 khớp`); return file; }
    console.log(`! ${rel(file)} sai SHA-256 (tải dở hoặc hỏng), tải lại`);
    rmSync(file);
  }
  const url = `${process.env.MODEL_URL || 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main'}/${name}`;
  console.log(`… Tải ${name} từ ${url}`);
  const part = file + '.part';
  const r = spawnSync('curl', ['-fL', '--retry', '3', '--progress-bar', '-o', part, url], { stdio: 'inherit' });
  if (r.status !== 0) { rmSync(part, { force: true }); fail(`Không tải được ${name}.`, 'kiểm tra mạng và tên model (WHISPER_MODEL), rồi chạy lại.'); }
  const got = await sha256(part);
  if (got !== expected) { rmSync(part, { force: true }); fail(`${name} tải về sai SHA-256 (${got}).`, 'chạy lại; nếu vẫn sai, kiểm tra WHISPER_MODEL_SHA256.'); }
  renameSync(part, file);
  console.log(`✓ Model ${name} đã tải, SHA-256 khớp`);
  return file;
}

/* ---------- 1b) Model VAD (Silero, khoảng 900 KB) cho --vad: tải nếu thiếu, luôn kiểm SHA-256 ---------- */
async function prepareVad() {
  const dir = path.join(DEV_DIR, 'vad');
  const file = path.join(dir, VAD_MODEL);
  mkdirSync(dir, { recursive: true });
  if (existsSync(file)) {
    if (await sha256(file) === VAD_SHA256) { console.log(`✓ Model VAD ${VAD_MODEL} đã có, SHA-256 khớp`); return file; }
    console.log(`! ${rel(file)} sai SHA-256, tải lại`);
    rmSync(file);
  }
  console.log(`… Tải ${VAD_MODEL} từ ${VAD_URL}`);
  const part = file + '.part';
  const r = spawnSync('curl', ['-fL', '--retry', '3', '--progress-bar', '-o', part, VAD_URL], { stdio: 'inherit' });
  if (r.status !== 0) { rmSync(part, { force: true }); fail(`Không tải được ${VAD_MODEL}.`, 'kiểm tra mạng rồi chạy lại.'); }
  const got = await sha256(part);
  if (got !== VAD_SHA256) { rmSync(part, { force: true }); fail(`${VAD_MODEL} tải về sai SHA-256 (${got}).`, 'chạy lại.'); }
  renameSync(part, file);
  console.log(`✓ Model VAD ${VAD_MODEL} đã tải, SHA-256 khớp`);
  return file;
}

/* ---------- 2) Binary: dùng whisper-server có Metal sẵn trên máy, không có thì build ---------- */
function freePort() {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => { const { port } = srv.address(); srv.close(() => resolve(port)); });
  });
}

/** Chạy thử whisper-server với model như app (electron/whisper.ts) tới khi GET / trả lời, rồi tắt.
    Không chờ dòng "listening": server in nó bằng printf ra stdout, qua pipe thì nằm trong bộ đệm tới khi thoát. */
async function probe(bin, model) {
  const port = await freePort();
  let log = ''; let exited = false;
  const proc = spawn(bin, ['-m', model, '--host', '127.0.0.1', '--port', String(port)], { cwd: path.dirname(bin), stdio: ['ignore', 'pipe', 'pipe'] });
  const onData = d => { log += d; };
  proc.stdout.on('data', onData);
  proc.stderr.on('data', onData);
  const gone = new Promise(resolve => {
    proc.on('error', err => { log += err.message; exited = true; resolve(); });
    proc.on('exit', () => { exited = true; resolve(); });
  });
  let listening = false;
  for (const end = Date.now() + PROBE_MS; !exited && Date.now() < end;) {
    try { listening = (await fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(2000) })).ok; } catch { /* chưa mở cổng */ }
    if (listening) break;
    await new Promise(r => setTimeout(r, 300));
  }
  if (!exited) { proc.kill('SIGTERM'); await Promise.race([gone, new Promise(r => setTimeout(r, 3000))]); if (!exited) proc.kill('SIGKILL'); }
  return { listening, metal: metalInfo(log), log };
}

function which(cmd) {
  const r = spawnSync('/usr/bin/which', [cmd], { encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : '';
}

function build(tag) {
  if (!has('xcode-select', ['-p'])) fail('Thiếu Xcode Command Line Tools (trình biên dịch và Metal).', 'xcode-select --install');
  if (!has('git')) fail('Thiếu git.', 'xcode-select --install (git đi kèm Xcode Command Line Tools)');
  if (!has('cmake')) fail('Thiếu cmake.', 'brew install cmake (chưa có Homebrew: xem https://brew.sh)');
  const src = path.join(DEV_DIR, 'src', `whisper.cpp-${tag}`);
  mkdirSync(path.dirname(src), { recursive: true });
  if (!existsSync(path.join(src, '.git'))) run('git', ['clone', '--depth', '1', '--branch', tag, 'https://github.com/ggml-org/whisper.cpp.git', src], 'Tải mã nguồn whisper.cpp');
  // Cùng cấu hình với scripts/fetch-whisper.sh: Metal, shader nhúng vào binary, link tĩnh
  run('cmake', ['-S', src, '-B', path.join(src, 'build'), '-DCMAKE_BUILD_TYPE=Release', '-DBUILD_SHARED_LIBS=OFF', '-DWHISPER_BUILD_EXAMPLES=ON',
    '-DWHISPER_BUILD_TESTS=OFF', '-DWHISPER_SDL2=OFF', '-DGGML_METAL=ON', '-DGGML_METAL_EMBED_LIBRARY=ON', `-DCMAKE_OSX_ARCHITECTURES=${process.arch === 'arm64' ? 'arm64' : 'x86_64'}`,
    `-DCMAKE_OSX_DEPLOYMENT_TARGET=${MIN_MACOS}`], 'Cấu hình cmake');
  run('cmake', ['--build', path.join(src, 'build'), '--config', 'Release', '--target', 'whisper-server', '-j', String(cpus().length || 4)], 'Build whisper-server');
  const out = path.join(DEV_DIR, 'bin', 'whisper-server');
  mkdirSync(path.dirname(out), { recursive: true });
  copyFileSync(path.join(src, 'build', 'bin', 'whisper-server'), out);
  chmodSync(out, 0o755);
  console.log(`✓ Đã build whisper-server ${tag} → ${rel(out)}`);
  return out;
}

async function prepareBinary(model) {
  const devBin = path.join(DEV_DIR, 'bin', 'whisper-server');
  const candidates = [
    [devBin, 'bản build dev'],
    [BUNDLE_BIN, 'scripts/fetch-whisper.sh'],
    [which('whisper-server'), 'PATH, ví dụ Homebrew'],
  ].filter(([bin], i, all) => bin && existsSync(bin) && all.findIndex(([b]) => b === bin) === i);
  for (const [bin, source] of candidates) {
    const r = await probe(bin, model);
    if (r.listening && r.metal) return { bin, source, ...r };
    console.log(`! Bỏ qua ${bin} (${source}): ${r.listening ? 'không chạy trên Metal' : 'không khởi động được với model này'}`);
  }
  const tag = whisperTag();
  console.log(`… Build whisper-server ${tag} từ mã nguồn với Metal (vài phút, chỉ lần đầu)`);
  const bin = build(tag);
  const r = await probe(bin, model);
  if (!r.listening) fail('whisper-server vừa build không khởi động được.', `xem log dưới đây:\n${r.log.split('\n').slice(-15).join('\n')}`);
  if (!r.metal) fail('whisper-server vừa build không dùng Metal.', 'kiểm tra máy có GPU Metal (Mac Apple Silicon) và Xcode Command Line Tools đầy đủ, rồi xoá resources/whisper-dev và chạy lại.');
  return { bin, source: `build ${tag}`, ...r };
}

/* ---------- Chạy ---------- */
if (process.platform !== 'darwin') fail('npm run whisper:dev chỉ dành cho macOS (Metal).', 'trên máy khác dùng bash scripts/fetch-whisper.sh, rồi npm run electron:dev.');
const model = await prepareModel();
const vad = await prepareVad();
const found = await prepareBinary(model);
const state = { bin: found.bin, source: found.source, model, vad, backend: 'Metal', device: found.metal.device, checkedAt: new Date().toISOString() };
writeFileSync(STATE_FILE, JSON.stringify(state, null, 2) + '\n');
console.log(`✓ whisper-server: ${found.bin} (${found.source})`);
console.log(`✓ Backend: Metal${state.device ? ` (${state.device})` : ''}`);
console.log(`\nSẵn sàng. npm run electron:dev sẽ dùng whisper này (ghi ở ${rel(STATE_FILE)}).`);
