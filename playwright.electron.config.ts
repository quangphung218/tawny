import { defineConfig } from '@playwright/test';
import base from './playwright.config';
import seconds from './tests/e2e/durations.json' with { type: 'json' };
import { linuxSpecs, MACOS_GREP, shardMatch, specFiles } from './tests/e2e/groups';

// Chỉ spec Electron. E2E_GROUP=macos: phần chỉ chạy được trên macOS (danh sách MACOS trong tests/e2e/groups.ts). E2E_GROUP=linux: phần
// còn lại, chia shard bằng E2E_SHARD. Không đặt E2E_GROUP: đủ bộ (máy dev, push lên main).
const group = process.env.E2E_GROUP || 'all';
if (!['all', 'linux', 'macos'].includes(group)) throw new Error(`E2E_GROUP="${group}": expected linux, macos or nothing`);

export default defineConfig(base, {
  testMatch: shardMatch(group === 'linux' ? linuxSpecs() : specFiles('electron'), seconds.electron),
  ...(group === 'macos' ? { grep: MACOS_GREP } : {}),
  ...(group === 'linux' ? { grepInvert: MACOS_GREP } : {}),
});
