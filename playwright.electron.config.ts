import { defineConfig } from '@playwright/test';
import base from './playwright.config';
import seconds from './tests/e2e/durations.json' with { type: 'json' };
import { electronGroup, shardMatch } from './tests/e2e/groups';

// Chỉ spec Electron. E2E_GROUP chọn nhóm (linux, macos-front, macos-rest; không đặt là đủ bộ), E2E_SHARD="2/3" chọn shard. Xem tests/e2e/groups.ts.
const { files, ...filter } = electronGroup();
export default defineConfig(base, { testMatch: shardMatch(files, seconds.electron), globalSetup: './tests/e2e/electron/hold-port.ts', ...filter });
