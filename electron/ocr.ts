import { execFile, spawn, type ChildProcess, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { ipcMain } from 'electron';
import { findHelper } from './system-audio.js';

/* Đọc chữ trong ảnh chụp màn hình trên máy qua tawny-helper ocr (native/tawny-helper/Ocr.swift, Vision, #265).
   Ảnh đi thẳng vào stdin của helper, không ghi file tạm. Mỗi lúc chỉ đọc một ảnh: một cuộc họp có thể có vài chục ảnh,
   và lúc đó whisper có thể đang chép lời.

   Một tiến trình `ocr --serve` đọc nhiều ảnh (#292): nạp model của Vision một lần, không phải mỗi ảnh một lần.
   - Mở khi có ảnh đầu tiên, tắt sau ocrTiming.idle ms không có ảnh và khi thoát app.
   - Helper in dòng sẵn sàng trước khi nhận ảnh. Helper cũ không có --serve thì không in: từ đó mỗi ảnh một tiến trình `ocr`.
   - Tiến trình thoát khi đang đọc một ảnh: ảnh đó đọc lại bằng `ocr`, ảnh sau mở tiến trình --serve mới. Thoát MAX_CRASHES lần
     liên tiếp thì mỗi ảnh một tiến trình.
   - Hạn chờ của một ảnh gồm cả lần đọc lại. Quá hạn thì dừng tiến trình. */

const TIMEOUT_MS = 20000;
/** idle: tắt tiến trình --serve sau chừng này ms không có ảnh (nó giữ khoảng 85 MB). ready: chờ dòng sẵn sàng tối đa; đủ dài vì lần chạy
    đầu của một binary có thể mất vài giây khi máy tải nặng. Test đổi được. */
export const ocrTiming = { idle: 30_000, ready: 10_000 };
const MAX_CRASHES = 2;
const MAX_OUT = 8 * 1024 * 1024;
/** Ảnh lưu đã thu về tối đa 2560 px (src/media/store.ts); lớn hơn mức này thì không phải ảnh của app */
export const OCR_MAX_BYTES = 64 * 1024 * 1024;

/** unsupported: không có helper, hoặc helper cũ không có lệnh ocr. error: không đọc được ảnh này, quá giờ. */
export type OcrResult = { ok: true; text: string } | { ok: false; kind: 'unsupported' | 'error' };

const FAILED: OcrResult = { ok: false, kind: 'error' };
const parse = (line: string): any => { try { return JSON.parse(line); } catch { return null; } };

let running: ChildProcess | null = null;
let queue: Promise<unknown> = Promise.resolve();
/** Tăng khi app thoát: ảnh đang đọc và đang xếp hàng không mở thêm tiến trình nào */
let gen = 0;

interface Server { bin: string; child: ChildProcessWithoutNullStreams; ready: boolean; /** Nhận từng dòng kết quả; null: tiến trình đã kết thúc */ take: ((line: string | null) => void) | null }
let server: Server | null = null;
let idle: ReturnType<typeof setTimeout> | undefined;
let crashes = 0;
/** Helper không dùng được --serve, nhớ tới khi mở lại app */
let oneShot: string | null = null;

/** Mỗi ảnh một tiến trình `ocr` */
function run(bin: string, image: Uint8Array, timeout: number): Promise<OcrResult> {
  return new Promise(resolve => {
    try {
      const child = execFile(bin, ['ocr'], { timeout, windowsHide: true, maxBuffer: MAX_OUT }, (err, stdout) => {
        running = null;
        const r = parse(String(stdout).split('\n')[0]);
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

function stopServer() {
  clearTimeout(idle);
  const s = server; server = null;
  s?.child.kill('SIGTERM');
}

function startServer(bin: string): Server {
  const child = spawn(bin, ['ocr', '--serve'], { windowsHide: true });
  const s: Server = { bin, child, ready: false, take: null };
  const gone = () => { if (server === s) { server = null; clearTimeout(idle); } s.take?.(null); };
  // 'close' tới sau khi đã đọc hết stdout: kết quả in ngay trước lúc thoát vẫn được nhận
  child.on('error', gone); child.on('close', gone);
  // Hết file descriptor (EMFILE): child không có stdio, 'error' tới sau. Gắn listener trước khi chạm stdio
  if (!child.stdout) return s;
  let buf = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (d: string) => {
    buf += d;
    if (buf.length > MAX_OUT) { buf = ''; child.kill('SIGTERM'); return; }
    for (let i = buf.indexOf('\n'); i >= 0; i = buf.indexOf('\n')) { const line = buf.slice(0, i); buf = buf.slice(i + 1); s.take?.(line); }
  });
  child.stderr.resume();
  child.stdin.on('error', () => { /* helper thoát trước khi đọc hết ảnh: 'close' báo */ });
  return s;
}

/** Đọc một ảnh bằng tiến trình --serve. null: tiến trình không trả lời được ảnh này, cần đọc bằng `ocr`. */
function ask(bin: string, image: Uint8Array, timeout: number): Promise<OcrResult | null> {
  return new Promise(resolve => {
    clearTimeout(idle);
    if (server && server.bin !== bin) stopServer();
    let s: Server;
    try { s = server ??= startServer(bin); } catch { oneShot = bin; resolve(null); return; }
    const finish = (r: OcrResult | null, keep = false) => {
      clearTimeout(limit); clearTimeout(wait); s.take = null;
      if (!keep) { if (server === s) stopServer(); } else { idle = setTimeout(stopServer, ocrTiming.idle); idle.unref(); }
      resolve(r);
    };
    const send = () => {
      const head = Buffer.alloc(4); head.writeUInt32BE(image.byteLength);
      s.child.stdin.write(head); s.child.stdin.write(image);
    };
    const old = () => { oneShot = bin; finish(null); };
    s.take = line => {
      if (!s.ready) {
        if (line === null || parse(line)?.serve !== true) { old(); return; }
        s.ready = true; clearTimeout(wait); send(); return;
      }
      if (line === null) { if (++crashes >= MAX_CRASHES) oneShot = bin; finish(null); return; }
      crashes = 0;
      const r = parse(line);
      finish(r?.ok === true && typeof r.text === 'string' ? { ok: true, text: r.text } : FAILED, true);
    };
    const limit = setTimeout(() => finish(FAILED), timeout);
    const wait = s.ready ? undefined : setTimeout(old, ocrTiming.ready);
    if (s.ready) send();
  });
}

async function readOne(bin: string, image: Uint8Array, timeout: number, g: number): Promise<OcrResult> {
  if (g !== gen) return FAILED;
  const t0 = performance.now();
  if (oneShot !== bin) {
    const r = await ask(bin, image, timeout);
    if (r) return r;
    if (g !== gen) return FAILED;
  }
  const left = timeout - (performance.now() - t0);
  return left > 0 ? run(bin, image, Math.ceil(left)) : FAILED;
}

/** Đọc chữ một ảnh; gọi chồng nhau thì xếp hàng. */
export function readImageText(bin: string | null, image: Uint8Array, timeout = TIMEOUT_MS): Promise<OcrResult> {
  if (!bin) return Promise.resolve({ ok: false, kind: 'unsupported' });
  const g = gen;
  const next = queue.then(() => readOne(bin, image, timeout, g));
  queue = next;
  return next;
}

/** App thoát: dừng helper đang đọc ảnh và tiến trình --serve đang chờ ảnh */
export function killOcrNow() { gen++; running?.kill('SIGTERM'); stopServer(); }

export function setupOcr(isAppUrl: (url: string) => boolean) {
  ipcMain.handle('tawny:ocr', (e, image: unknown) => {
    if (!isAppUrl(e.senderFrame?.url || '')) throw new Error('Not allowed');
    if (!(image instanceof Uint8Array) || !image.byteLength || image.byteLength > OCR_MAX_BYTES) throw new Error('bad image');
    return readImageText(findHelper(), image);
  });
}
