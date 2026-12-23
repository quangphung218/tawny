import { defineConfig } from 'vitest/config';

export default defineConfig({
  build: {
    target: 'esnext',
    // Giữ nguyên quy tắc CSS của prototype, không để bước minify viết lại.
    cssMinify: false,
    // popup.html: popup nổi mời ghi âm của bản desktop (electron/meeting-popup.ts)
    rollupOptions: { input: { main: 'index.html', popup: 'popup.html' } },
    // Hai trang đều chèn polyfill thì Vite tách thành chunk chung, thêm modulepreload vào dist/index.html.
    // Chromium (Electron) và trình duyệt hiện nay đã hỗ trợ modulepreload.
    modulePreload: { polyfill: false },
  },
  test: {
    environment: 'jsdom',
    include: ['tests/unit/**/*.test.ts'],
    // Test vẽ cả app mất 0,5–1 giây khi máy rảnh; máy chạy nhiều việc cùng lúc thì vượt mức mặc định 5 giây dù kết quả đúng.
    // Tiêu chí tốc độ nằm ở assert của từng test, không ở mức này.
    testTimeout: 20_000,
  },
});
