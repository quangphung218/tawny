import { bridge } from '../platform/bridge';

/* Cửa sổ ẩn hay thu nhỏ thì gắn html.is-window-hidden để CSS dừng chuyển động lặp mãi (#70, states.css).
   Bản desktop đặt backgroundThrottling: false (giữ hẹn giờ khi ghi âm ẩn) nên document.visibilityState luôn là visible:
   tiến trình chính báo qua bridge().window. Bản web dùng visibilitychange của trình duyệt. */
export function setWindowShown(shown: boolean) { document.documentElement.classList.toggle('is-window-hidden', !shown); }

let inited = false;
export function initWindowShown() {
  if (inited) return;
  inited = true;
  const api = bridge()?.window;
  if (api) { api.onShown(setWindowShown); return; }
  document.addEventListener('visibilitychange', () => setWindowShown(document.visibilityState === 'visible'));
}
