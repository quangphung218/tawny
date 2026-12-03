import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { _electron as electron, expect, test } from '@playwright/test';
import { compileElectron, ROOT, STORE_KEY } from './launch';

/* Đổi tên Cú Nốt → Tawny (electron/main.ts, window-life.ts legacyUserData) chạy với Electron thật: appData trỏ sang thư mục
   tạm (CU_NOT_APP_DATA), không đặt CU_NOT_USER_DATA, để main.ts tự chọn thư mục dữ liệu như bản người dùng mở.
   Lỗi review 04/12/2026: app.getPath('userData') tạo thư mục Tawny trước khi kiểm, nên thư mục cũ không bao giờ được chọn;
   unit test với fs giả không bắt được. */

test.describe.configure({ mode: 'serial' });
test.beforeAll(() => { test.setTimeout(120_000); compileElectron(); });

async function open(appData: string, args: string[] = []) {
  const env: Record<string, string> = { ...process.env as Record<string, string>, CU_NOT_APP_DATA: appData, VITE_DEV_SERVER_URL: '', CU_NOT_WHISPER_BIN: 'off' };
  delete env.CU_NOT_USER_DATA;
  const app = await electron.launch({ args: ['--use-mock-keychain', ...args, ROOT], cwd: ROOT, env });
  const page = await app.firstWindow();
  await page.waitForFunction(k => !!localStorage.getItem(k), STORE_KEY);
  const userData = await app.evaluate(({ app }) => app.getPath('userData'));
  return { app, page, userData };
}

let appData = '';
// realpath: macOS trả /private/var/… cho thư mục tạm khi Chromium đọc --user-data-dir
test.beforeEach(() => { appData = realpathSync(mkdtempSync(path.join(tmpdir(), 'tawny-appdata-'))); });
test.afterEach(() => { rmSync(appData, { recursive: true, force: true }); });

test('máy đã dùng Cú Nốt (appData có hootnote/): Tawny dùng thẳng thư mục hootnote, không tạo dữ liệu ở thư mục Tawny', async () => {
  const hoot = path.join(appData, 'hootnote');
  mkdirSync(hoot); writeFileSync(path.join(hoot, 'marker.txt'), 'cu-not');
  const { app, userData } = await open(appData);
  try {
    expect(userData).toBe(hoot);
    // Chromium ghi localStorage của trang vào thư mục cũ
    await expect.poll(() => existsSync(path.join(hoot, 'Local Storage')), { timeout: 10_000 }).toBe(true);
    expect(existsSync(path.join(appData, 'Tawny', 'Local Storage'))).toBe(false);
    expect(readFileSync(path.join(hoot, 'marker.txt'), 'utf8')).toBe('cu-not');
  } finally { await app.close(); }
});

test('thư mục Tawny chỉ có cache (lần mở trước tạo sẵn): vẫn dùng hootnote', async () => {
  const hoot = path.join(appData, 'hootnote'); mkdirSync(hoot);
  mkdirSync(path.join(appData, 'Tawny', 'GPUCache'), { recursive: true });
  const { app, userData } = await open(appData);
  try { expect(userData).toBe(hoot); } finally { await app.close(); }
});

test('Tawny đã có dữ liệu (Local Storage): giữ Tawny, không đổi sang hootnote', async () => {
  mkdirSync(path.join(appData, 'hootnote'));
  mkdirSync(path.join(appData, 'Tawny', 'Local Storage'), { recursive: true });
  const { app, userData } = await open(appData);
  try { expect(userData).toBe(path.join(appData, 'Tawny')); } finally { await app.close(); }
});

test('cài mới (không có thư mục cũ): dùng thư mục Tawny', async () => {
  const { app, userData } = await open(appData);
  try {
    expect(userData).toBe(path.join(appData, 'Tawny'));
    expect(existsSync(path.join(appData, 'hootnote'))).toBe(false);
  } finally { await app.close(); }
});

test('mở bằng --user-data-dir (scripts/check-packaged-launch.mjs): giữ thư mục đó, không chuyển sang hootnote', async () => {
  mkdirSync(path.join(appData, 'hootnote'));
  const dir = path.join(appData, 'launch-check');
  const { app, userData } = await open(appData, [`--user-data-dir=${dir}`]);
  try { expect(userData).toBe(dir); } finally { await app.close(); }
});
