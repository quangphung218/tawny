import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { launchApp, type Launched } from './launch';

/* Key lưu khi khoá safeStorage còn là khoá cũ (electron/secret-read.ts): mục trong secrets.json được mã hoá bằng khoá Keychain
   đã mất, khoá hiện tại không giải mã được. Ở đây ghi một mục "v10" + 32 byte (định dạng safeStorage trên macOS) mà Keychain giả
   của Chromium không giải mã được, như máy vừa đặt lại Keychain. App phải báo nhập lại key, không hiện như chưa từng có key. */

let run: Launched | null = null;
let userData = '';
test.afterEach(async () => { await run?.close(); run = null; rmSync(userData, { recursive: true, force: true }); });

test('secrets.json có key không giải mã được: thông báo lúc mở app nêu nhà cung cấp, link tới AI models', async () => {
  test.setTimeout(120_000);
  userData = mkdtempSync(path.join(tmpdir(), 'tawny-keys-'));
  const old = Buffer.concat([Buffer.from('v10'), Buffer.alloc(32, 7)]).toString('base64');
  writeFileSync(path.join(userData, 'secrets.json'), JSON.stringify({ anthropic: old }));
  run = await launchApp({ env: { TAWNY_USER_DATA: userData } });
  const { app, page } = run;

  // Đúng là không giải mã được với khoá hiện tại (không thì spec này không thử được gì)
  const threw = await app.evaluate(({ safeStorage }, b64) => { try { safeStorage.decryptString(Buffer.from(b64, 'base64')); return false; } catch { return true; } }, old);
  expect(threw).toBe(true);

  const notice = page.locator('#toast-root .toast-error');
  await expect(notice).toContainText('couldn’t read the API keys saved before the update (Anthropic)');
  await expect(notice.locator('a[href="#/ai"]')).toHaveText('AI models');
});
