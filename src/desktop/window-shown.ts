import { bridge } from '../platform/bridge';

/* Cửa sổ ẩn hay thu nhỏ thì gắn html.is-window-hidden để CSS dừng chuyển động lặp mãi (#70, states.css).
   Bản desktop đặt backgroundThrottling: false (giữ hẹn giờ khi ghi âm ẩn) nên document.visibilityState luôn là visible:
   tiến trình chính báo qua bridge().window. Bản web dùng visibilitychange của trình duyệt. */
export function setWindowShown(shown: boolean) {
  document.documentElement.classList.toggle('is-window-hidden', !shown);
  for (const fn of listeners) fn(shown);
}
/** Cửa sổ đang ẩn hay thu nhỏ (theo lần báo gần nhất của setWindowShown). */
export const windowHidden = () => document.documentElement.classList.contains('is-window-hidden');
/* Vòng vẽ bằng JavaScript (requestAnimationFrame) không dừng theo CSS: backgroundThrottling: false giữ rAF chạy 60 khung/giây
   khi cửa sổ ẩn. Nơi có vòng vẽ đăng ký ở đây để dừng khi ẩn và chạy lại khi hiện (#140, recording/capture.ts). */
const listeners: ((shown: boolean) => void)[] = [];
export function onWindowShown(fn: (shown: boolean) => void) { listeners.push(fn); }

let inited = false;
export function initWindowShown() {
  if (inited) return;
  inited = true;
  const api = bridge()?.window;
  if (api) { api.onShown(setWindowShown); return; }
  document.addEventListener('visibilitychange', () => setWindowShown(document.visibilityState === 'visible'));
}
