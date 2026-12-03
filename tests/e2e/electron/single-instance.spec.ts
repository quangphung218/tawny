import { spawn, type ChildProcess } from 'node:child_process';
import { createRequire } from 'node:module';
import { expect, test } from '@playwright/test';
import { launchApp, ROOT, STORE_KEY, type Launched } from './launch';

/* #81: chỉ một instance cho mỗi userData. Instance thứ hai chạy trên localStorage trống (instance đầu giữ khoá userData), hiện
   màn chào lần đầu và mất mọi thứ làm ở đó. Mở lần hai thì bản mới thoát, cửa sổ của bản đang chạy hiện lại (kể cả khi đang ẩn). */

const ELECTRON = createRequire(import.meta.url)('electron') as unknown as string;

let run: Launched;
let second: ChildProcess | null = null;

test.beforeAll(async () => {
  test.setTimeout(180_000);
  run = await launchApp();
});
test.afterAll(async () => {
  if (second && second.exitCode === null) second.kill('SIGKILL');
  await run?.close();
});

const mainWindows = () => run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()
  .filter(w => w.webContents.getURL().includes('/index.html')).map(w => ({ visible: w.isVisible(), focused: w.isFocused() })));

test('mở lần hai cùng userData khi cửa sổ đang ẩn: bản thứ hai thoát, cửa sổ cũ hiện lại, dữ liệu giữ nguyên', async () => {
  const before = await run.page.evaluate(k => localStorage.getItem(k), STORE_KEY);
  await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/index.html'))!.hide());
  expect(await mainWindows()).toEqual([{ visible: false, focused: false }]);

  second = spawn(ELECTRON, ['--use-mock-keychain', ROOT], {
    cwd: ROOT, stdio: 'ignore',
    env: { ...process.env, CU_NOT_USER_DATA: run.userData, VITE_DEV_SERVER_URL: '', CU_NOT_WHISPER_BIN: 'off' },
  });
  const exit = new Promise<number | null>(r => second!.once('exit', code => r(code)));
  // Không có khoá một instance thì bản thứ hai mở cửa sổ riêng và chạy mãi: quá 15 giây là đỏ
  const code = await Promise.race([exit, new Promise<'chạy tiếp'>(r => setTimeout(() => r('chạy tiếp'), 15_000))]);
  expect(code, 'bản thứ hai phải tự thoát').toBe(0);

  await expect.poll(async () => (await mainWindows()).map(w => w.visible), { timeout: 5_000 }).toEqual([true]);
  expect(await run.page.evaluate(k => localStorage.getItem(k), STORE_KEY)).toBe(before);
  await expect(run.page.locator('#onboard-root')).toBeEmpty();
});
