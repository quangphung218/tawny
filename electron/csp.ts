/* Content-Security-Policy của cửa sổ chính (app://tawny, electron/main.ts serveApp).
   Script chỉ từ 'self': không có 'unsafe-inline' hay hash. Đoạn đặt theme trước khi vẽ là file riêng public/theme-init.js (#171):
   hash phải đổi mỗi lần sửa một ký tự của đoạn inline và lệch âm thầm giữa index.html với chuỗi này; file 'self' thì không. */
export const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self'",
  // Phát lại file ghi âm lưu trong IndexedDB qua URL.createObjectURL.
  "media-src 'self' blob:",
  // Ảnh trong ghi chú (#58) lưu trong IndexedDB, hiện qua URL.createObjectURL.
  "img-src 'self' blob: data:",
  "connect-src 'self' http://localhost:* http://127.0.0.1:*",
].join('; ');
