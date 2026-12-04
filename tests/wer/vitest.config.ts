import { defineConfig } from 'vitest/config';

// Benchmark WER (#62): chạy whisper-server thật nên tách khỏi npm test (tests/unit). npm run test:wer
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/wer/**/*.test.ts'],
    testTimeout: 30 * 60_000,
    hookTimeout: 60_000,
  },
});
