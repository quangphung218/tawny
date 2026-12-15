import { execFile, type ChildProcess } from 'node:child_process';
import { ipcMain } from 'electron';
import { findHelper } from './system-audio.js';

/* Đọc chữ trong ảnh chụp màn hình trên máy qua tawny-helper ocr (native/tawny-helper/Ocr.swift, Vision, #265).
   Ảnh đi thẳng vào stdin của helper, không ghi file tạm. Mỗi lúc chỉ chạy một helper: một cuộc họp có thể có vài chục ảnh,
   và lúc đó whisper có thể đang chép lời. */

const TIMEOUT_MS = 20000;
/** Ảnh lưu đã thu về tối đa 2560 px (src/media/store.ts); lớn hơn mức này thì không phải ảnh của app */
export const OCR_MAX_BYTES = 64 * 1024 * 1024;

/** unsupported: không có helper, hoặc helper cũ không có lệnh ocr. error: không đọc được ảnh này, quá giờ. */
export type OcrResult = { ok: true; text: string } | { ok: false; kind: 'unsupported' | 'error' };

let running: ChildProcess | null = null;
let queue: Promise<unknown> = Promise.resolve();

function run(bin: string, image: Uint8Array, timeout: number): Promise<OcrResult> {
  return new Promise(resolve => {
    try {
      const child = execFile(bin, ['ocr'], { timeout, windowsHide: true, maxBuffer: 8 * 1024 * 1024 }, (err, stdout) => {
        running = null;
        let r: any = null; try { r = JSON.parse(String(stdout).split('\n')[0]); } catch { /* không phải JSON */ }
        if (r?.ok === true && typeof r.text === 'string') resolve({ ok: true, text: r.text });
        // Helper cũ thoát 64 (không biết lệnh); file không chạy được thì code là chuỗi (ENOENT, EACCES)
        else resolve({ ok: false, kind: err && (err.code === 64 || typeof err.code === 'string') ? 'unsupported' : 'error' });
      });
      running = child;
      child.stdin?.on('error', () => { /* helper thoát trước khi đọc hết ảnh: kết quả lấy ở callback */ });
      child.stdin?.end(image);
    } catch { running = null; resolve({ ok: false, kind: 'unsupported' }); }
  });
}

/** Đọc chữ một ảnh; gọi chồng nhau thì xếp hàng. */
export function readImageText(bin: string | null, image: Uint8Array, timeout = TIMEOUT_MS): Promise<OcrResult> {
  if (!bin) return Promise.resolve({ ok: false, kind: 'unsupported' });
  const next = queue.then(() => run(bin, image, timeout));
  queue = next;
  return next;
}

/** App thoát: dừng helper đang đọc ảnh */
export function killOcrNow() { running?.kill('SIGTERM'); }

export function setupOcr(isAppUrl: (url: string) => boolean) {
  ipcMain.handle('tawny:ocr', (e, image: unknown) => {
    if (!isAppUrl(e.senderFrame?.url || '')) throw new Error('Not allowed');
    if (!(image instanceof Uint8Array) || !image.byteLength || image.byteLength > OCR_MAX_BYTES) throw new Error('bad image');
    return readImageText(findHelper(), image);
  });
}
