import { defineConfig } from '@playwright/test';
import base from './playwright.config';

// Chỉ spec web (CI job e2e-web, chạy trên Linux): bỏ thêm tests/e2e/electron, phần đó cần macOS và chạy ở job e2e-electron.
export default defineConfig(base, {
  testIgnore: [...(base.testIgnore as string[]), '**/electron/**'],
});
