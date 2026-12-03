import { execSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { _electron as electron, type ElectronApplication, type Page } from '@playwright/test';

/* Mở vỏ Electron (electron/main.ts) cho test e2e. dist/ do webServer trong playwright.config.ts build sẵn; ở đây chỉ biên dịch electron/. */
export const STORE_KEY = 'hat-ghi-chu-proto-v1';
export const ROOT = path.resolve(import.meta.dirname, '../../..');

/** Đổi tên từng file (không đổi tên cả thư mục: thư mục con như i18n/ đã có ở đích thì rename báo ENOTEMPTY) */
function moveFiles(from: string, to: string) {
  mkdirSync(to, { recursive: true });
  for (const e of readdirSync(from, { withFileTypes: true })) {
    if (e.isDirectory()) moveFiles(path.join(from, e.name), path.join(to, e.name));
    else renameSync(path.join(from, e.name), path.join(to, e.name));
  }
}

/** Biên dịch electron/ ra thư mục tạm rồi đổi tên từng file vào dist-electron/: các file spec chạy song song không đọc phải file đang ghi dở. */
export function compileElectron() {
  const out = mkdtempSync(path.join(ROOT, 'dist-electron.tmp-'));
  try {
    execSync(`npx tsc -p electron --outDir "${out}"`, { cwd: ROOT, stdio: 'inherit' });
    moveFiles(out, path.join(ROOT, 'dist-electron'));
  } finally { rmSync(out, { recursive: true, force: true }); }
}

export interface Launched { app: ElectronApplication; page: Page; userData: string; close(): Promise<void> }

export interface LaunchOpts {
  /** Biến môi trường thêm cho tiến trình chính, ví dụ CU_NOT_WHISPER_BIN trỏ tới whisper-server giả */
  env?: Record<string, string>;
  /** Tham số Chromium thêm, ví dụ micro giả */
  args?: string[];
  /** Đóng băng giờ của renderer từ lần tải lại sau onboarding: dữ liệu mẫu có lịch họp trong ngày nên thẻ Sắp họp hiện hay không tuỳ giờ chạy test */
  now?: Date;
}

/** Hôm nay theo giờ máy, lúc hh:mm: dữ liệu mẫu tạo theo ngày thật lúc mở app nên chỉ đổi giờ, giữ ngày */
export function todayAt(hh: number, mm: number): Date { const d = new Date(); d.setHours(hh, mm, 0, 0); return d; }

/** Mở app với thư mục dữ liệu riêng, bỏ qua onboarding. Dùng Keychain giả của Chromium để không đụng Keychain thật.
    Mặc định không chạy whisper-server (CU_NOT_WHISPER_BIN=off), kể cả khi máy đã có resources/whisper từ fetch-whisper.sh. */
export async function launchApp(opts: LaunchOpts = {}): Promise<Launched> {
  compileElectron();
  const userData = mkdtempSync(path.join(tmpdir(), 'cu-not-e2e-'));
  const env = { ...process.env, CU_NOT_USER_DATA: userData, VITE_DEV_SERVER_URL: '', CU_NOT_WHISPER_BIN: 'off', ...opts.env };
  const app = await electron.launch({ args: ['--use-mock-keychain', ...(opts.args || []), ROOT], cwd: ROOT, env });
  const page = await app.firstWindow();
  await page.waitForFunction(k => !!localStorage.getItem(k), STORE_KEY);
  await page.evaluate(k => {
    const s = JSON.parse(localStorage.getItem(k) as string);
    s.settings.onboarded = true;
    localStorage.setItem(k, JSON.stringify(s));
  }, STORE_KEY);
  if (opts.now) await app.context().clock.setFixedTime(opts.now);
  await page.reload();
  return { app, page, userData, async close() { await app.close(); rmSync(userData, { recursive: true, force: true }); } };
}
