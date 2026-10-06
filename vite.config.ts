import { defineConfig } from 'vitest/config';

export default defineConfig({
  build: {
    target: 'esnext',
    // Giữ nguyên quy tắc CSS của prototype, không để bước minify viết lại.
    cssMinify: false,
  },
  test: {
    environment: 'jsdom',
    include: ['tests/unit/**/*.test.ts'],
  },
});
