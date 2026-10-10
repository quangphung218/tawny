import { defineConfig } from '@playwright/test';
import base from './playwright.config';

// Như mất mạng: mọi request ra ngoài máy đi qua proxy chết (cổng 9), localhost đi thẳng.
export default defineConfig(base, {
  use: {
    proxy: { server: 'http://127.0.0.1:9', bypass: 'localhost,127.0.0.1' },
  },
});
