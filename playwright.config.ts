import { defineConfig, devices } from '@playwright/test';

const PORT = 4173;

export default defineConfig({
  testDir: 'tests/e2e',
  // Bộ QA (tests/e2e/qa) chạy riêng bằng npm run test:e2e:qa
  testIgnore: ['**/qa/**'],
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  // CI: cả lượt chạy quá 15 phút thì Playwright dừng và báo test đang chạy dở (job e2e có timeout 20 phút; bị huỷ thì
  // không có báo cáo). Lượt chạy thường 3–9 phút một shard. Local không giới hạn.
  globalTimeout: process.env.CI ? 15 * 60_000 : 0,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: `http://localhost:${PORT}`,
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
