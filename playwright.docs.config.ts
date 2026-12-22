import { defineConfig, devices } from '@playwright/test';

/* npm run docs:shots: chụp lại ảnh trong docs/media/ cho README và hướng dẫn sử dụng (#59), rồi ghép GIF demo
   (scripts/docs-demo-gif.mjs). Bản build như e2e, dữ liệu mẫu, giờ cố định, cửa sổ 1280×800, tỉ lệ điểm ảnh 1.
   Cổng riêng (DOCS_PORT, mặc định 4175) để chạy được cùng lúc với npm run test:e2e. */
const PORT = Number(process.env.DOCS_PORT || 4175);

export default defineConfig({
  testDir: 'tests/docs',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: { baseURL: `http://localhost:${PORT}`, viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, timezoneId: 'Asia/Ho_Chi_Minh', locale: 'en-US' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 } }],
  webServer: {
    command: `npm run build && npm run preview -- --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
