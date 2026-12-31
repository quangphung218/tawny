/* Môi trường chung cho test đơn vị chạm tới giao diện. Import file này TRƯỚC mọi module trong src/:
   core/state gọi load() ngay lúc import nên localStorage phải có sẵn. */
import { readFileSync } from 'node:fs';
import { vi } from 'vitest';

// Node 22+ có localStorage riêng (cần --localstorage-file), đè lên bản của jsdom. Dùng kho tạm trong bộ nhớ.
export const mem = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null),
  setItem: (k: string, v: string) => { mem.set(k, String(v)); },
  removeItem: (k: string) => { mem.delete(k); },
  clear: () => mem.clear(),
});

/** Phần <body> của index.html (bỏ thẻ script), để các hàm vẽ màn tìm thấy #view, #modal-root, #toast-root… */
const BODY = readFileSync('index.html', 'utf8').split(/<body[^>]*>/)[1].split('</body>')[0].replace(/<script[\s\S]*?<\/script>/g, '');
export function mountApp() { document.body.innerHTML = BODY; document.body.style.overflow = ''; }
mountApp();

// jsdom chưa có matchMedia (core/theme gọi lúc import): luôn trả chế độ sáng.
vi.stubGlobal('matchMedia', (q: string) => ({ matches: false, media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false }));

// jsdom chưa có window.scrollTo và CSS.escape (router dùng khi giữ vị trí cuộn và focus).
vi.stubGlobal('scrollTo', () => {});
// jsdom chưa có URL.createObjectURL (trình phát nghe lại file ghi âm).
if (!URL.createObjectURL) Object.assign(URL, { createObjectURL: () => 'blob:test', revokeObjectURL: () => {} });
// Blob của jsdom chưa có arrayBuffer() (toWav16k đọc file ghi âm trước khi gửi whisper.cpp).
if (!Blob.prototype.arrayBuffer) Blob.prototype.arrayBuffer = function () { return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result as ArrayBuffer); r.onerror = () => rej(r.error); r.readAsArrayBuffer(this); }); };
if (!(globalThis as any).CSS) vi.stubGlobal('CSS', { escape: (s: string) => String(s).replace(/["\\]/g, '\\$&') });

// jsdom không vẽ khung hình: vòng đo mức âm chỉ chạy một nhịp.
vi.stubGlobal('requestAnimationFrame', () => 0);
vi.stubGlobal('cancelAnimationFrame', () => {});

/** Đóng băng giờ ở 2026-10-02 13:45. Chỉ giả các hàm hẹn giờ và Date, để Promise và sự kiện của jsdom chạy như thường.
    uptime: giả cả performance.now(), cho code đo khoảng thời gian. Không bật mặc định: test đo tốc độ cần đồng hồ thật. */
export const FROZEN = new Date('2026-10-02T13:45:00');
export function freezeTime(uptime = false) {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', ...(uptime ? ['performance' as const] : [])] });
  vi.setSystemTime(FROZEN);
}

export const modalTitle = () => document.querySelector('#modal-title')?.textContent ?? null;
export const toasts = () => [...document.querySelectorAll('#toast-root .toast')].map(t => t.textContent || '');
