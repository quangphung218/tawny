// whisper.cpp cho lúc dev: phần dùng chung giữa npm run whisper:dev (scripts/whisper-dev.mjs),
// npm run electron:dev (electron/dev.mjs) và test. App vẫn tìm whisper như cũ (electron/whisper.ts):
// ở đây chỉ chọn CU_NOT_WHISPER_BIN/CU_NOT_WHISPER_MODEL cho tiến trình Electron chạy từ mã nguồn.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

export const ROOT = path.resolve(import.meta.dirname, '..');
// Ngoài resources/whisper; dist:mac chỉ lấy binary và đúng model WHISPER_MODEL qua scripts/whisper-bundle.mjs
export const DEV_DIR = path.join(ROOT, 'resources', 'whisper-dev');
export const STATE_FILE = path.join(DEV_DIR, 'whisper-dev.json');
export const BUNDLE_BIN = path.join(ROOT, 'resources', 'whisper', 'bin', 'whisper-server');

// Nhỏ (~190 MB) mà vẫn nghe được tiếng Việt; model lớn chỉ tải khi chọn qua WHISPER_MODEL
export const DEFAULT_DEV_MODEL = 'ggml-small-q5_1.bin';
// SHA-256 (LFS) của file trên huggingface.co/ggerganov/whisper.cpp. Model khác: đặt WHISPER_MODEL_SHA256.
export const MODEL_SHA256 = {
  'ggml-tiny.bin': 'be07e048e1e599ad46341c8d2a135645097a538221678b7acdd1b1919c6e1b21',
  'ggml-base.bin': '60ed5bc3dd14eea856493d334349b405782ddcaf0028d4b5df4088345fba2efe',
  'ggml-base-q5_1.bin': '422f1ae452ade6f30a004d7e5c6a43195e4433bc370bf23fac9cc591f01a8898',
  'ggml-small.bin': '1be3a9b2063867b937e64e2ec7483364a79917e157fa98c5d94b5c1fffea987b',
  'ggml-small-q5_1.bin': 'ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb',
  'ggml-medium-q5_0.bin': '19fea4b380c3a618ec4723c3eef2eb785ffba0d0538cf43f8f235e7b3b34220f',
  'ggml-large-v3-turbo-q5_0.bin': '394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2',
  'ggml-large-v3-turbo.bin': '1fc70f774d38eb169993ac391eea357ef47c88757ef72ee5943879b7e8e2bc69',
};

/* Model VAD (Silero) cho whisper-server --vad: bỏ đoạn im lặng trước khi whisper nghe, tránh lời thoại bịa.
   Nằm ở <thư mục whisper>/vad/, không ở models/: app lấy file ggml-*.bin đầu tiên trong models/ làm model whisper.
   SHA-256 (LFS) của file trên huggingface.co/ggml-org/whisper-vad. Tên file trùng VAD_MODEL ở electron/whisper.ts. */
export const VAD_MODEL = 'ggml-silero-v5.1.2.bin';
export const VAD_SHA256 = '29940d98d42b91fbd05ce489f3ecf7c72f0a42f027e4875919a28fb4c04ea2cf';
export const VAD_URL = `https://huggingface.co/ggml-org/whisper-vad/resolve/main/${VAD_MODEL}`;

/** Tag whisper.cpp lấy từ scripts/fetch-whisper.sh để bản dev và bản đóng gói build cùng một phiên bản. */
export function whisperTag(env = process.env) {
  if (env.WHISPER_TAG) return env.WHISPER_TAG;
  const m = readFileSync(path.join(ROOT, 'scripts', 'fetch-whisper.sh'), 'utf8').match(/WHISPER_TAG="\$\{WHISPER_TAG:-([^}]+)\}"/);
  if (!m) throw new Error('Không đọc được WHISPER_TAG trong scripts/fetch-whisper.sh');
  return m[1];
}

/** Log của whisper-server có Metal: "using Metal backend" (v1.7) hoặc "using MTL0 backend" (bản mới hơn). */
export function metalInfo(log) {
  const on = /using (?:Metal|MTL\d*) backend/i.test(log) || /ggml_metal_init: found device/i.test(log);
  if (!on) return null;
  const device = log.match(/(?:found device|GPU name):\s*(.+)/i)?.[1].trim() || '';
  return { device };
}

/** Kết quả npm run whisper:dev còn dùng được không (file có thể đã bị xoá sau lần chạy trước). */
export function readDevWhisper(file = STATE_FILE) {
  let s;
  try { s = JSON.parse(readFileSync(file, 'utf8')); } catch { return null; }
  if (!s || typeof s.bin !== 'string' || typeof s.model !== 'string' || !existsSync(s.bin) || !existsSync(s.model)) return null;
  return s;
}

/**
 * Chọn whisper cho electron:dev. Trả về biến môi trường cần thêm và một dòng mô tả để in ra.
 * Thứ tự: biến môi trường anh tự đặt → kết quả whisper:dev → resources/whisper (fetch-whisper.sh) → không có.
 */
export function devWhisperEnv(env = process.env, { state = readDevWhisper(), bundleBin = BUNDLE_BIN } = {}) {
  if (env.CU_NOT_WHISPER_BIN === 'off') return { env: {}, line: 'whisper.cpp: tắt (CU_NOT_WHISPER_BIN=off)' };
  if (env.CU_NOT_WHISPER_BIN) {
    return { env: {}, line: `whisper.cpp: ${env.CU_NOT_WHISPER_BIN} · model ${env.CU_NOT_WHISPER_MODEL || 'theo resources/whisper/models'} (biến môi trường)` };
  }
  if (state) {
    const backend = state.backend + (state.device ? ` (${state.device})` : '');
    // Kết quả whisper:dev cũ chưa có model VAD thì app chạy server không có --vad
    const vad = typeof state.vad === 'string' && existsSync(state.vad) ? { CU_NOT_WHISPER_VAD: state.vad } : {};
    return {
      env: { CU_NOT_WHISPER_BIN: state.bin, CU_NOT_WHISPER_MODEL: env.CU_NOT_WHISPER_MODEL || state.model, ...vad },
      line: `whisper.cpp: ${state.bin} · model ${path.basename(env.CU_NOT_WHISPER_MODEL || state.model)} · ${backend} (npm run whisper:dev)`,
    };
  }
  if (existsSync(bundleBin)) return { env: {}, line: `whisper.cpp: ${bundleBin} (scripts/fetch-whisper.sh)` };
  return { env: {}, line: 'whisper.cpp: không có, lời thoại thật sẽ không chạy. Chuẩn bị bằng: npm run whisper:dev' };
}
