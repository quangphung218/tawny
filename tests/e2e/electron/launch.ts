import { execSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { _electron as electron, type ElectronApplication, type Page } from '@playwright/test';

/* Mở vỏ Electron (electron/main.ts) cho test e2e. dist/ do webServer trong playwright.config.ts build sẵn; ở đây chỉ biên dịch electron/. */
export const STORE_KEY = 'hat-ghi-chu-proto-v1';
export const ROOT = path.resolve(import.meta.dirname, '../../..');

/** Biên dịch electron/ ra thư mục tạm rồi đổi tên từng file vào dist-electron/: các file spec chạy song song không đọc phải file đang ghi dở. */
function compileElectron() {
  const out = mkdtempSync(path.join(ROOT, 'dist-electron.tmp-'));
  try {
    execSync(`npx tsc -p electron --outDir "${out}"`, { cwd: ROOT, stdio: 'inherit' });
    mkdirSync(path.join(ROOT, 'dist-electron'), { recursive: true });
    for (const f of readdirSync(out)) renameSync(path.join(out, f), path.join(ROOT, 'dist-electron', f));
  } finally { rmSync(out, { recursive: true, force: true }); }
}

export interface Launched { app: ElectronApplication; page: Page; userData: string; close(): Promise<void> }

/** Mở app với thư mục dữ liệu riêng, bỏ qua onboarding. Dùng Keychain giả của Chromium để không đụng Keychain thật. */
export async function launchApp(): Promise<Launched> {
  compileElectron();
  const userData = mkdtempSync(path.join(tmpdir(), 'cu-not-e2e-'));
  const app = await electron.launch({ args: ['--use-mock-keychain', ROOT], cwd: ROOT, env: { ...process.env, CU_NOT_USER_DATA: userData, VITE_DEV_SERVER_URL: '' } });
  const page = await app.firstWindow();
  await page.waitForFunction(k => !!localStorage.getItem(k), STORE_KEY);
  await page.evaluate(k => {
    const s = JSON.parse(localStorage.getItem(k) as string);
    s.settings.onboarded = true;
    localStorage.setItem(k, JSON.stringify(s));
  }, STORE_KEY);
  await page.reload();
  return { app, page, userData, async close() { await app.close(); rmSync(userData, { recursive: true, force: true }); } };
}
