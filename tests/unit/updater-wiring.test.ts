// @vitest-environment node
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/* Nối dây cập nhật ở tiến trình chính (review #111): electron/updater.ts đặt cờ cho electron-updater và chặn khởi động lại
   khi đang ghi; electron/main.ts truyền trạng thái ghi thật (trayRecording) vào updater và phím tắt toàn cục.
   electron và electron-updater đều giả; bản đóng gói giả bằng app.isPackaged và app-update.yml trong thư mục tạm. */

const h = vi.hoisted(() => ({
  handlers: new Map<string, (e: unknown, op: unknown, arg?: unknown) => unknown>(),
  userData: '',
  au: null as null | Record<string, any>,
}));
vi.mock('electron', () => ({
  app: { isPackaged: true, getVersion: () => '0.1.0', getPath: () => h.userData },
  ipcMain: { handle: (ch: string, fn: (e: unknown, op: unknown, arg?: unknown) => unknown) => { h.handlers.set(ch, fn); } },
  shell: { openExternal: vi.fn() },
}));
vi.mock('electron-updater', () => ({ default: { get autoUpdater() { return h.au; } } }));

const ROOT = path.resolve(import.meta.dirname, '../..');
const realPlatform = process.platform;
const realResources = (process as any).resourcesPath;
let dir: string;

function fakeAutoUpdater() {
  return {
    autoDownload: true, autoInstallOnAppQuit: false, allowDowngrade: true, allowPrerelease: true, logger: console as unknown,
    on: vi.fn(),
    checkForUpdates: vi.fn(async () => ({ updateInfo: { version: '0.2.0' } })),
    downloadUpdate: vi.fn(async () => {}),
    quitAndInstall: vi.fn(),
  };
}

/** Gọi setupUpdater như main.ts, chờ phần nạp electron-updater chạy xong, trả hàm gọi IPC tawny:updates */
async function start(recording: () => boolean) {
  const { setupUpdater } = await import('../../electron/updater');
  setupUpdater({ isAppUrl: () => true, recording, window: () => null });
  await vi.waitFor(() => expect(h.au!.on).toHaveBeenCalled());
  const handler = h.handlers.get('tawny:updates')!;
  return (op: string, arg?: unknown) => handler({ senderFrame: { url: 'app://tawny/' } }, op, arg);
}

beforeEach(() => {
  vi.resetModules();
  h.handlers.clear();
  h.au = fakeAutoUpdater();
  dir = mkdtempSync(path.join(tmpdir(), 'tawny-updater-test-'));
  h.userData = dir;
  writeFileSync(path.join(dir, 'app-update.yml'), 'provider: github\n');
  (process as any).resourcesPath = dir;
  // Windows: chế độ install (tải nền, hỏi khởi động lại), là chế độ có nút Restart to update
  Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });
});
afterEach(() => {
  Object.defineProperty(process, 'platform', { value: realPlatform, configurable: true });
  (process as any).resourcesPath = realResources;
  rmSync(dir, { recursive: true, force: true });
});

describe('setupUpdater: cờ của electron-updater', () => {
  it('không tự tải (autoDownload false), không nhận bản thấp hơn (allowDowngrade false), không nhận prerelease', async () => {
    await start(() => false);
    expect(h.au).toMatchObject({ autoDownload: false, allowDowngrade: false, allowPrerelease: false, autoInstallOnAppQuit: true, logger: null });
  });
  it('tải chỉ khi controller gọi (sau khi kiểm thấy bản mới hơn)', async () => {
    const ipc = await start(() => false);
    expect(h.au!.downloadUpdate).not.toHaveBeenCalled();
    expect(await ipc('check')).toMatchObject({ status: 'ready', version: '0.2.0', mode: 'install' });
    expect(h.au!.downloadUpdate).toHaveBeenCalledTimes(1);
  });
});

describe('setupUpdater: Restart to update', () => {
  it('đang ghi âm: restart trả recording, không gọi quitAndInstall', async () => {
    let recording = true;
    const ipc = await start(() => recording);
    await ipc('check');
    expect(await ipc('restart')).toBe('recording');
    expect(h.au!.quitAndInstall).not.toHaveBeenCalled();
    // Dừng ghi rồi bấm lại: cài, mở lại app sau khi cài
    recording = false;
    expect(await ipc('restart')).toBe('restarting');
    expect(h.au!.quitAndInstall).toHaveBeenCalledWith(false, true);
  });
});

describe('electron/main.ts truyền trạng thái ghi thật', () => {
  const main = readFileSync(path.join(ROOT, 'electron/main.ts'), 'utf8');
  /** Phần cấp ngoài cùng của object trong lời gọi fn({ ... }) đầu tiên: bỏ chữ nằm trong ngoặc lồng, để recording của
      một object con không bị tính là của lời gọi */
  function callArg(src: string, fn: string): string {
    const at = src.indexOf(`${fn}({`);
    expect(at, `${fn}({ không có trong main.ts`).toBeGreaterThan(-1);
    let depth = 0; let out = '';
    for (let i = at + fn.length + 1; i < src.length; i++) {
      const ch = src[i];
      if (ch === '{' || ch === '(' || ch === '[') depth++;
      if (depth === 1) out += ch;
      if ((ch === '}' || ch === ')' || ch === ']') && --depth === 0) return out + ch;
    }
    throw new Error(`không đóng ngoặc ${fn}`);
  }
  it.each(['setupUpdater', 'onShortcutPress'])('%s nhận recording: trayRecording', fn => {
    expect(callArg(main, fn)).toMatch(/\brecording:\s*trayRecording\s*[,}]/);
  });
  it('bộ đọc nguồn nhận cách viết xuống dòng, object lồng', () => {
    const ok = /\brecording:\s*trayRecording\s*[,}]/;
    expect(callArg('setupUpdater({\n  isAppUrl,\n  window: () => { return w; },\n  recording: trayRecording\n});', 'setupUpdater')).toMatch(ok);
    expect(callArg('onShortcutPress({ send: () => { x({ recording: trayRecording }); }, recording: trayRecording })', 'onShortcutPress')).toMatch(ok);
  });
  it('bộ đọc nguồn bắt khi recording bị thay bằng hàm khác', () => {
    expect(callArg('setupUpdater({ isAppUrl, recording: () => false, window: () => w });', 'setupUpdater')).not.toMatch(/\brecording:\s*trayRecording\s*[,}]/);
    expect(callArg('setupUpdater({ isAppUrl, window: () => w });', 'setupUpdater')).not.toMatch(/\brecording:\s*trayRecording\s*[,}]/);
    expect(callArg('onShortcutPress({ send: () => { x({ recording: trayRecording }); }, recording: () => true })', 'onShortcutPress')).not.toMatch(/\brecording:\s*trayRecording\s*[,}]/);
  });
});
