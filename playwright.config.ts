import { defineConfig, devices } from '@playwright/test';

const PORT = 4173;

export default defineConfig({
  testDir: 'tests/e2e',
  // Bộ QA (tests/e2e/qa) chạy riêng bằng npm run test:e2e:qa
  testIgnore: ['**/qa/**'],
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  // CI: cả lượt chạy quá 55 phút thì Playwright dừng và báo test đang chạy dở. Job e2e-electron-macos có timeout 65 phút (bị huỷ thì
  // không có báo cáo); đủ bộ Electron trên main chạy 35–38 phút. Các job khác có timeout riêng, ngắn hơn. Local không giới hạn.
  globalTimeout: process.env.CI ? 55 * 60_000 : 0,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    // Bản cài mới theo ngôn ngữ của máy (#318): mọi spec mở app trên máy tiếng Anh, spec cần tiếng Việt tự đặt locale
    locale: 'en-US',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    // Luôn build lại để so đúng bản build hiện tại.
    command: `npm run build && npm run preview -- --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
