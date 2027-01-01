/* Nạp trước tiến trình chính bằng `-r` khi spec chạy trên Linux với tawny-helper giả (launch.ts linuxHooks).
   preload.ts chỉ mở các API của tawny-helper (sysAudio, calendar, reminders, ocr…) khi process.platform là darwin, vì helper thật chỉ có trên macOS.
   Helper giả (fake-helper.mjs) chạy được ở mọi nền tảng, nên mac-bridge-preload.cjs đổi process.platform của preload thành darwin trước khi
   preload của app chạy. Tiến trình chính giữ nền tảng thật. Trên macOS không dùng file này: job e2e-electron-macos của main chạy app nguyên vẹn. */
const path = require('node:path');
const { app, session } = require('electron');

// 'ready' phát trước khi app.whenReady() của electron/main.ts chạy tiếp, tức trước khi app mở cửa sổ
app.once('ready', () => {
  session.defaultSession.registerPreloadScript({ type: 'frame', id: 'mac-bridge', filePath: path.join(__dirname, 'mac-bridge-preload.cjs') });
});
