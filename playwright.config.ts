import { defineConfig, devices } from '@playwright/test';

const PORT = 4173;

export default defineConfig({
  testDir: 'tests/e2e',
  // Bộ QA (tests/e2e/qa) chạy riêng bằng npm run test:e2e:qa. Bộ review P28 ghi ảnh và số đo vào docs/reports/p28/evidence: chạy riêng bằng npm run test:e2e:review
  testIgnore: ['**/review/**', '**/qa/**'],
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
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
