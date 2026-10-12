// Model tách người nói (sherpa-onnx) cho bản đóng gói, npm run dist:mac gọi trước electron-builder:
//   node scripts/fetch-diarize.mjs   tải nếu thiếu, luôn kiểm SHA-256, vào resources/diarize (không commit)
// electron-builder.yml chép resources/diarize vào Contents/Resources/diarize; electron/diarize.ts đọc từ đó.
// Chạy lại không tải lại: file đã khớp SHA-256 thì giữ nguyên. Sai SHA-256 hay không tải được thì dừng (exit 1).
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const ROOT = path.resolve(import.meta.dirname, '..');
export const DIARIZE_DIR = path.join(ROOT, 'resources', 'diarize');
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

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  for (const m of MODELS) {
    try { await fetchModel(m); } catch (e) { fail(e.message, 'kiểm tra mạng rồi chạy lại node scripts/fetch-diarize.mjs.'); }
  }
  if (!existsSync(path.join(ROOT, 'node_modules', 'sherpa-onnx-node'))) {
    console.warn('! Chưa cài sherpa-onnx-node: bản đóng gói sẽ không tách được người nói (công tắc Tách người nói báo lỗi). Cài: npm install sherpa-onnx-node');
  }
  console.log(`\nModel tách người nói sẵn sàng ở ${rel(DIARIZE_DIR)}.`);
}
