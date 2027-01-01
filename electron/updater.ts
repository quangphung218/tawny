import { existsSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { app, ipcMain, net, powerMonitor, shell, type BrowserWindow } from 'electron';
import { appImagePath, devEnv } from './launch-guard.js';
import type { KeyObject } from 'node:crypto';
import { canSelfUpdate, cleanupAfterInstall, downloadZip, extractAndCheck, fetchSignedFeed, githubBase, pickZip, spawnInstall, WORK_DIR, zipUrl, type InstallArgs, type SelfUpdate } from './mac-update.js';
import { publicKeyOf, UPDATE_PUBLIC_KEY } from './update-key.js';
import { createUpdateController, releaseUrl, updateMode, UpdateError, type DownloadReport, type UpdateController, type UpdateState } from './update-policy.js';

/* Cập nhật tự động qua GitHub Releases của repo này (electron-updater, provider github trong electron-builder.yml).
   Quyết định (khi kiểm, tải, khởi động lại) nằm ở electron/update-policy.ts; ở đây chỉ nối với electron-updater, IPC, userData.
   - Chỉ gọi https://github.com/<owner>/<repo>/releases (latest*.yml và file cài), không gửi dữ liệu nào khác, không telemetry.
   - Release còn draft thì electron-updater không thấy; bấm Publish trên GitHub là phát hành.
   - Windows, AppImage: electron-updater tải và kiểm sha512 theo latest*.yml, cài bằng quitAndInstall (hay lúc thoát).
   - macOS: electron-updater chỉ kiểm có bản mới; electron/mac-update.ts tải zip, kiểm và thay bundle lúc thoát (#198), vì
     Squirrel.Mac từ chối app ký ad-hoc. Trước khi tải zip, kiểm chữ ký Ed25519 của latest-mac.yml (electron/update-key.ts).
     App chạy từ DMG hay thư mục không ghi được, hay chữ ký thiếu hoặc sai, thì chỉ báo và mở trang release.
   - Không nhận bản thấp hơn (allowDowngrade false) hay bằng bản đang chạy (isNewer ở update-policy.ts).
   - e2e (chạy từ mã nguồn): TAWNY_UPDATE_FEED (http loopback chứa latest-mac.yml và zip) và TAWNY_UPDATE_TARGET (bundle giả để
     thay). Thiếu một trong hai thì không bật: không bao giờ thay Electron.app trong node_modules. TAWNY_UPDATE_PUBKEY: khoá công
     khai thử (PEM) thay khoá nhúng, để e2e ký feed bằng khoá sinh lúc chạy. Bản đóng gói bỏ qua cả ba (devEnv). */

// Khớp publish trong electron-builder.yml (nút Release page mở trang release ở đây)
export const REPO = { owner: 'quangphung218', repo: 'tawny' };

const settingsFile = () => path.join(app.getPath('userData'), 'updates.json');
/** Mặc định bật; file hỏng hay chưa có thì coi như bật */
export function readAuto(file = settingsFile()) {
  try { return JSON.parse(readFileSync(file, 'utf8'))?.auto !== false; } catch { return true; }
}
function writeAuto(on: boolean) {
  try { const f = settingsFile(); writeFileSync(f + '.tmp', JSON.stringify({ auto: on })); renameSync(f + '.tmp', f); } catch { /* không lưu được thì lần mở sau về mặc định */ }
}

let controller: UpdateController | null = null;
let downloaded = false;
/** AppImage, Windows: electron-updater cài đồng bộ trong sự kiện 'quit' (xoá file AppImage cũ, rồi mv file mới vào chỗ cũ). Không buộc thoát lúc đó */
export const installsAtQuit = () => downloaded;

/** Bản đóng gói có app-update.yml (electron-builder sinh khi có publish). Chạy từ mã nguồn hay e2e thì không có cập nhật. */
function updatable() {
  return app.isPackaged && existsSync(path.join(process.resourcesPath, 'app-update.yml'));
}

/** Feed giả của e2e: chỉ http(s) loopback, và phải có bundle đích giả */
export function testFeed(feed = devEnv('TAWNY_UPDATE_FEED'), target = devEnv('TAWNY_UPDATE_TARGET')): { url: string; target: string } | null {
  if (!feed || !target) return null;
  try {
    const u = new URL(feed);
    if (!/^https?:$/.test(u.protocol) || !['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname)) return null;
  } catch { return null; }
  return { url: feed.replace(/\/?$/, '/'), target };
}

/** Khoá kiểm chữ ký latest-mac.yml: khoá nhúng trong app; chạy từ mã nguồn (dev, e2e) thì TAWNY_UPDATE_PUBKEY (PEM) nếu có.
    Bản đóng gói bỏ qua biến (devEnv). */
export function updateKey(pem = devEnv('TAWNY_UPDATE_PUBKEY')) { return publicKeyOf(pem || UPDATE_PUBLIC_KEY); }

/** Bundle đang chạy (đường dẫn thật) hay bundle giả của e2e: thay được không */
function macSelfUpdate(feed: ReturnType<typeof testFeed>): SelfUpdate {
  let exec = feed ? path.join(feed.target, 'Contents', 'MacOS', 'Tawny') : process.execPath;
  try { exec = path.join(realpathSync(path.dirname(exec)), path.basename(exec)); } catch { /* giữ đường dẫn gốc */ }
  return canSelfUpdate(exec);
}

/** Phần cài của macOS: tải, kiểm, rồi chạy script cài một lần lúc app thoát */
export function createMacInstaller(o: {
  bundle: string; work: string; base: (version: string) => string; allowHttp: boolean;
  fetch: (url: string) => Promise<Response>; quit: () => void; spawn?: (a: InstallArgs) => void; arch?: string;
  extract?: typeof extractAndCheck;
  /** Khoá công khai kiểm chữ ký latest-mac.yml; null (PEM dev hỏng) thì mọi chữ ký đều sai */
  key: KeyObject | null;
}) {
  let staged: { app: string; version: string } | null = null;
  let relaunch = false, spawned = false, shuttingDown = false;
  return {
    /** Tải latest-mac.yml đã ký của version, rồi zip trong đó. Không dùng dữ liệu chưa ký của electron-updater */
    async download(version: string, report: (r: DownloadReport) => void) {
      staged = null;
      const feed = await fetchSignedFeed({ base: o.base(version), fetch: o.fetch, key: o.key, allowHttp: o.allowHttp });
      // File đã ký của bản khác (đặt nhầm vào release này): không cài
      if (feed.version.replace(/^v/, '') !== version.replace(/^v/, '')) throw new UpdateError('verify', `signed latest-mac.yml is ${feed.version}, expected ${version}`);
      const file = pickZip(feed.files, o.arch ?? process.arch);
      if (!file) throw new UpdateError('verify', 'no zip in latest-mac.yml');
      const zip = path.join(o.work, file.url);
      await downloadZip({ url: zipUrl(o.base(version), file.url), dest: zip, file, fetch: o.fetch, allowHttp: o.allowHttp, onPercent: p => report({ percent: p }) });
      report({ verifying: true });
      try {
        const appPath = await (o.extract ?? extractAndCheck)({ zip, stagedDir: path.join(o.work, 'staged'), version });
        staged = { app: appPath, version };
      } finally { rmSync(zip, { force: true }); }
    },
    /** Restart to update: thoát; will-quit chạy script cài, script mở lại app */
    restart() { if (!staged) return; relaunch = true; o.quit(); },
    /** will-quit có thể phát hai lần (listener whisper chặn rồi gọi lại app.quit()): chỉ chạy script một lần. Tắt máy, đăng xuất
        thì không cài: launchd có thể dừng script giữa chừng. */
    onWillQuit() {
      if (!staged || spawned || shuttingDown) return;
      spawned = true;
      (o.spawn ?? spawnInstall)({ pid: process.pid, bundle: o.bundle, staged: staged.app, work: o.work, relaunch, version: staged.version });
    },
    onShutdown() { shuttingDown = true; },
    staged: () => staged,
  };
}

export function setupUpdater(o: { isAppUrl: (url: string) => boolean; recording: () => boolean; unsaved: () => boolean; saving: () => boolean; window: () => BrowserWindow | null }) {
  const feed = testFeed();
  const mac = process.platform === 'darwin' ? macSelfUpdate(feed) : null;
  const mode = updateMode(process.platform, { APPIMAGE: appImagePath() }, !!mac?.ok);
  const send = (s: UpdateState) => { const w = o.window(); if (w && !w.isDestroyed()) w.webContents.send('tawny:updates-state', s); };
  const disabled = (): UpdateState => ({ auto: readAuto(), mode, status: 'disabled', current: app.getVersion() });

  ipcMain.handle('tawny:updates', async (e, op: unknown, arg?: unknown) => {
    if (!o.isAppUrl(e.senderFrame?.url || '')) throw new Error('Not allowed');
    const c = controller;
    if (op === 'state') return c ? c.state() : disabled();
    if (!c) return op === 'set-auto' ? (writeAuto(arg === true), disabled()) : disabled();
    if (op === 'set-auto') { c.setAuto(arg === true); return c.state(); }
    if (op === 'check') { await c.check(); return c.state(); }
    if (op === 'restart') return c.restart();
    if (op === 'download') return c.download();
    throw new Error('Unknown updates op');
  });

  if (!feed && !updatable()) return;
  void (async () => {
    // electron-updater là CommonJS, autoUpdater là getter: lấy qua default export. Nạp muộn để dev/e2e không nạp.
    const { autoUpdater } = (await import('electron-updater')).default;
    if (feed) {
      // e2e: đọc latest-mac.yml từ feed loopback, kể cả khi chạy từ mã nguồn
      autoUpdater.forceDevUpdateConfig = true;
      autoUpdater.setFeedURL({ provider: 'generic', url: feed.url });
    }
    const macInstall = mac?.ok ? createMacInstaller({
      bundle: mac.bundle,
      work: path.join(app.getPath('userData'), WORK_DIR),
      base: v => feed ? feed.url : githubBase(REPO.owner, REPO.repo, v),
      allowHttp: !!feed,
      fetch: url => net.fetch(url, { redirect: 'follow' }),
      quit: () => app.quit(),
      key: updateKey(),
    }) : null;
    // Lần cài trước: bản này đã chạy lên (script bỏ bản cũ), hay script đã trả bản cũ về
    const after = mac?.ok ? cleanupAfterInstall({ work: path.join(app.getPath('userData'), WORK_DIR), bundle: mac.bundle, version: app.getVersion() }) : {};
    autoUpdater.autoDownload = false;
    // macOS không dùng Squirrel.Mac (từ chối bản ký ad-hoc): script của mac-update.ts cài lúc thoát
    autoUpdater.autoInstallOnAppQuit = mode === 'install' && !macInstall;
    autoUpdater.allowDowngrade = false;
    autoUpdater.allowPrerelease = false;
    // Không ghi log riêng: lỗi mạng im lặng, lần sau thử lại
    autoUpdater.logger = null;
    // Lỗi không bắt sẽ thành unhandled 'error' event
    autoUpdater.on('error', () => { /* xử lý ở check/download */ });
    if (macInstall) {
      app.on('will-quit', () => macInstall.onWillQuit());
      powerMonitor.on('shutdown', () => macInstall.onShutdown());
    }
    controller = createUpdateController({
      mode,
      current: app.getVersion(),
      rolledBack: after.rolledBack,
      async check() {
        const r = await autoUpdater.checkForUpdates();
        return r?.updateInfo?.version ? { version: r.updateInfo.version } : null;
      },
      async download(version, report) {
        if (macInstall) { await macInstall.download(version, report); return; }
        // Windows, AppImage: electron-updater báo % qua download-progress
        const onProgress = (p: { percent?: number }) => { if (typeof p?.percent === 'number') report({ percent: p.percent }); };
        autoUpdater.on('download-progress', onProgress);
        try { await autoUpdater.downloadUpdate(); downloaded = true; } finally { autoUpdater.removeListener('download-progress', onProgress); }
      },
      // isSilent false: NSIS hiện tiến trình cài; isForceRunAfter true: mở lại app sau khi cài
      install: () => macInstall ? macInstall.restart() : autoUpdater.quitAndInstall(false, true),
      openUrl: url => { void shell.openExternal(url); },
      releaseUrl: v => releaseUrl(REPO.owner, REPO.repo, v),
      recording: o.recording,
      unsaved: o.unsaved,
      saving: o.saving,
      readAuto: () => readAuto(),
      writeAuto,
      emit: send,
    });
    controller.start();
  })().catch(() => { /* không nạp được electron-updater: bản này không có cập nhật */ });
}
