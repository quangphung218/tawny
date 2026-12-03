import { defineConfig } from '@playwright/test';

// Bộ QA theo nghiệp vụ (docs/qa/test-plan.md): chỉ chạy app Electron, tách khỏi npm run test:e2e và CI.
// Test đỏ vì lỗi sản phẩm được đánh dấu knownBug('QA-NNN'); summary-reporter tách pass / knownBug / fail lạ.
export default defineConfig({
  testDir: 'tests/e2e/qa',
  globalSetup: './tests/e2e/qa/global-setup.ts',
  // Máy chung 16 GB: tối đa 2 cửa sổ Electron cùng lúc
  workers: 2,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 10_000 },
  reporter: [['list'], ['./tests/e2e/qa/summary-reporter.ts'], ['html', { open: 'never', outputFolder: 'playwright-report-qa' }]],
  outputDir: 'test-results-qa',
  use: { trace: 'retain-on-failure', screenshot: 'off' },
});
