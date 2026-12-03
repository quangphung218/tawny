import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { app, ipcMain, shell, type BrowserWindow } from 'electron';
import { appImagePath } from './launch-guard.js';
import { createUpdateController, releaseUrl, updateMode, type UpdateController, type UpdateState } from './update-policy.js';

/* Cập nhật tự động qua GitHub Releases của repo này (electron-updater, provider github trong electron-builder.yml).
   Quyết định (khi kiểm, tải, khởi động lại) nằm ở electron/update-policy.ts; ở đây chỉ nối với electron-updater, IPC, userData.
   - Chỉ gọi https://github.com/<owner>/<repo>/releases (latest*.yml và file cài), không gửi dữ liệu nào khác, không telemetry.
   - Release còn draft thì electron-updater không thấy; bấm Publish trên GitHub là phát hành.
   - electron-updater kiểm sha512 của file tải về theo latest*.yml; không nhận bản thấp hơn (allowDowngrade false) hay bằng
     bản đang chạy (isNewer ở update-policy.ts).
   - macOS chỉ báo có bản mới: Squirrel.Mac từ chối app ký ad-hoc. Lý do và cách bật cập nhật thật ở update-policy.ts. */

// Khớp publish trong electron-builder.yml (nút Download mở trang release ở đây)
export const REPO = { owner: 'quangphung218', repo: 'hootnote' };

const settingsFile = () => path.join(app.getPath('userData'), 'updates.json');
/** Mặc định bật; file hỏng hay chưa có thì coi như bật */
export function readAuto(file = settingsFile()) {
  try { return JSON.parse(readFileSync(file, 'utf8'))?.auto !== false; } catch { return true; }
}
function writeAuto(on: boolean) {
  try { const f = settingsFile(); writeFileSync(f + '.tmp', JSON.stringify({ auto: on })); renameSync(f + '.tmp', f); } catch { /* không lưu được thì lần mở sau về mặc định */ }
}

let controller: UpdateController | null = null;

/** Bản đóng gói có app-update.yml (electron-builder sinh khi có publish). Chạy từ mã nguồn hay e2e thì không có cập nhật. */
function updatable() {
  return app.isPackaged && existsSync(path.join(process.resourcesPath, 'app-update.yml'));
}

export function setupUpdater(o: { isAppUrl: (url: string) => boolean; recording: () => boolean; window: () => BrowserWindow | null }) {
  const mode = updateMode(process.platform, { APPIMAGE: appImagePath() });
  const send = (s: UpdateState) => { const w = o.window(); if (w && !w.isDestroyed()) w.webContents.send('cu-not:updates-state', s); };
  const disabled = (): UpdateState => ({ auto: readAuto(), mode, status: 'disabled', current: app.getVersion() });

  ipcMain.handle('cu-not:updates', async (e, op: unknown, arg?: unknown) => {
    if (!o.isAppUrl(e.senderFrame?.url || '')) throw new Error('Không được phép');
    const c = controller;
    if (op === 'state') return c ? c.state() : disabled();
    if (!c) return op === 'set-auto' ? (writeAuto(arg === true), disabled()) : disabled();
    if (op === 'set-auto') { c.setAuto(arg === true); return c.state(); }
    if (op === 'check') { await c.check(); return c.state(); }
    if (op === 'restart') return c.restart();
    if (op === 'download') return c.download();
    throw new Error('Lệnh cập nhật không hợp lệ');
  });

  if (!updatable()) return;
  void (async () => {
    // electron-updater là CommonJS, autoUpdater là getter: lấy qua default export. Nạp muộn để dev/e2e không nạp.
    const { autoUpdater } = (await import('electron-updater')).default;
    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = mode === 'install';
    autoUpdater.allowDowngrade = false;
    autoUpdater.allowPrerelease = false;
    // Không ghi log riêng: lỗi mạng im lặng, lần sau thử lại
    autoUpdater.logger = null;
    // Lỗi không bắt sẽ thành unhandled 'error' event
    autoUpdater.on('error', () => { /* xử lý ở check/download */ });
    controller = createUpdateController({
      mode,
      current: app.getVersion(),
      async check() {
        const r = await autoUpdater.checkForUpdates();
        return r?.updateInfo?.version ? { version: r.updateInfo.version } : null;
      },
      async download() { await autoUpdater.downloadUpdate(); },
      // isSilent false: NSIS hiện tiến trình cài; isForceRunAfter true: mở lại app sau khi cài
      install: () => autoUpdater.quitAndInstall(false, true),
      openUrl: url => { void shell.openExternal(url); },
      releaseUrl: v => releaseUrl(REPO.owner, REPO.repo, v),
      recording: o.recording,
      readAuto: () => readAuto(),
      writeAuto,
      emit: send,
    });
    controller.start();
  })().catch(() => { /* không nạp được electron-updater: bản này không có cập nhật */ });
}
