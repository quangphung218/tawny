import { defineConfig } from '@playwright/test';
import base from './playwright.config';

// Bộ review P28 (tests/e2e/review): tách khỏi npm run test:e2e vì p28-shots và p28-electron ghi vào docs/reports/p28/evidence.
// Giữ webServer của config gốc (build rồi preview) cho bản web và dist/ của Electron.
export default defineConfig(base, {
  testDir: 'tests/e2e/review',
  testIgnore: [],
});
