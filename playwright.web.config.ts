import { defineConfig } from '@playwright/test';
import base from './playwright.config';
import seconds from './tests/e2e/durations.json' with { type: 'json' };
import { shardMatch, specFiles } from './tests/e2e/groups';

// Chỉ spec web (CI job e2e-web): mọi spec trừ tests/e2e/electron. E2E_SHARD="2/3" chọn shard, xem tests/e2e/groups.ts.
export default defineConfig(base, {
  testMatch: shardMatch(specFiles('web'), seconds.web),
});
