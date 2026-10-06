import { existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  app, BrowserWindow, desktopCapturer, dialog, ipcMain, Menu, net, protocol, session, shell, systemPreferences,
  type MenuItemConstructorOptions,
} from 'electron';

/* Vỏ desktop của Cú Nốt (docs/spec/quyen-va-chinh-sach.md mục 3, ban-giao-dev.md mục 9) */

const SCHEME = 'app';
const HOST = 'cu-not';
const APP_ORIGIN = `${SCHEME}://${HOST}`;
// Có biến này (npm run electron:dev) thì nạp Vite dev server, giữ DevTools và tải lại.
const DEV_URL = process.env.VITE_DEV_SERVER_URL;
const IS_MAC = process.platform === 'darwin';
// Bản web build ra dist/ (vite build), nằm cạnh dist-electron/ trong gói app.
const WEB_ROOT = path.join(app.getAppPath(), 'dist');

const CSP = [
  "default-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self'",
  // Phát lại file ghi âm lưu trong IndexedDB qua URL.createObjectURL.
  "media-src 'self' blob:",
  "connect-src 'self' http://localhost:* http://127.0.0.1:*",
].join('; ');

// Test e2e dùng thư mục dữ liệu riêng để không đụng dữ liệu thật trên máy.
if (process.env.CU_NOT_USER_DATA) app.setPath('userData', process.env.CU_NOT_USER_DATA);

// Origin cố định app://cu-not để localStorage/IndexedDB giữ nguyên giữa các bản build.
protocol.registerSchemesAsPrivileged([
  { scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true } },
]);

const isAppUrl = (url: string) => {
  try { return DEV_URL ? new URL(url).origin === new URL(DEV_URL).origin : new URL(url).origin === APP_ORIGIN; } catch { return false; }
};

function serveApp() {
  protocol.handle(SCHEME, async req => {
    const url = new URL(req.url);
    if (url.host !== HOST) return new Response('Not found', { status: 404 });
    let file = path.normalize(path.join(WEB_ROOT, decodeURIComponent(url.pathname)));
    if (file !== WEB_ROOT && !file.startsWith(WEB_ROOT + path.sep)) return new Response('Forbidden', { status: 403 });
    // Router dùng hash, mọi đường dẫn không phải file đều trả index.html.
    if (!existsSync(file) || statSync(file).isDirectory()) file = path.join(WEB_ROOT, 'index.html');
    const res = await net.fetch(pathToFileURL(file).toString());
    const headers = new Headers(res.headers);
    headers.set('Content-Security-Policy', CSP);
    return new Response(res.body, { status: res.status, headers });
  });
}

/* ---------- Quyền ---------- */
const micStatus = () => (IS_MAC ? systemPreferences.getMediaAccessStatus('microphone') : 'granted');
async function askMic() {
  if (!IS_MAC) return true;
  if (micStatus() === 'granted') return true;
  // Hộp xin quyền của macOS chỉ hiện khi trạng thái là not-determined, các trạng thái khác trả về ngay.
  return systemPreferences.askForMediaAccess('microphone');
}

function setupPermissions() {
  const ses = session.defaultSession;
  // Chỉ cho micro ('media'), từ chối mọi quyền khác (camera, thông báo, vị trí…).
  ses.setPermissionRequestHandler(async (_wc, permission, callback, details) => {
    const media = details as Electron.MediaAccessPermissionRequest;
    if (permission !== 'media' || !isAppUrl(details.requestingUrl) || (media.mediaTypes || []).includes('video')) { callback(false); return; }
    callback(await askMic());
  });
  // navigator.permissions.query: chưa hỏi thì coi như được, để getUserMedia gọi tới hộp xin quyền của hệ điều hành.
  ses.setPermissionCheckHandler((_wc, permission, origin) => {
    if (permission !== 'media' || !isAppUrl(origin)) return false;
    const st = micStatus();
    return st !== 'denied' && st !== 'restricted';
  });
  // Nguồn "Micro và âm thanh tab": lấy âm thanh hệ thống bằng loopback.
  ses.setDisplayMediaRequestHandler(async (request, callback) => {
    if (!isAppUrl(request.securityOrigin || request.frame?.url || '')) { callback({}); return; }
    try {
      const [screen] = await desktopCapturer.getSources({ types: ['screen'] });
      callback(screen ? { video: screen, audio: 'loopback' } : {});
    } catch {
      callback({});
    }
  });
  ipcMain.handle('cu-not:ask-microphone', e => (isAppUrl(e.senderFrame?.url || '') ? askMic() : false));
}

/* ---------- Menu riêng: bản build không có Reload/Force Reload (⌘R, F5 không tải lại giữa lúc ghi) ---------- */
function setupMenu() {
  const template: MenuItemConstructorOptions[] = [];
  if (IS_MAC) template.push({ role: 'appMenu', submenu: [{ role: 'about' }, { type: 'separator' }, { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, { type: 'separator' }, { role: 'quit' }] });
  else template.push({ role: 'fileMenu', submenu: [{ role: 'quit' }] });
  template.push({ role: 'editMenu', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'pasteAndMatchStyle' }, { role: 'delete' }, { role: 'selectAll' }] });
  template.push({
    label: 'View',
    submenu: [
      ...(DEV_URL ? [{ role: 'reload' }, { role: 'forceReload' }, { role: 'toggleDevTools' }, { type: 'separator' }] as MenuItemConstructorOptions[] : []),
      { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' },
    ],
  });
  template.push({ role: 'windowMenu' });
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

/* ---------- Cửa sổ ---------- */
function createWindow() {
  const win = new BrowserWindow({
    width: 1280, height: 820, minWidth: 360, minHeight: 560, title: 'Cú Nốt', show: false,
    webPreferences: {
      preload: path.join(import.meta.dirname, 'preload.js'),
      contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true,
    },
  });
  win.once('ready-to-show', () => win.show());

  // Không mở cửa sổ mới, không điều hướng ra ngoài app. Link http(s) mở bằng trình duyệt.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url) && !isAppUrl(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => { if (!isAppUrl(url)) e.preventDefault(); });

  // Đóng cửa sổ khi đang ghi (app chặn beforeunload): hỏi lại bằng hộp xác nhận của hệ điều hành (GA-24).
  win.webContents.on('will-prevent-unload', e => {
    const choice = dialog.showMessageBoxSync(win, {
      type: 'warning', buttons: ['Ở lại', 'Vẫn đóng'], defaultId: 0, cancelId: 0,
      message: 'Cú Nốt đang ghi âm', detail: 'Đóng cửa sổ bây giờ thì việc ghi âm sẽ dừng.',
    });
    if (choice === 1) e.preventDefault(); // bỏ qua beforeunload, cho đóng
  });

  if (DEV_URL) win.loadURL(DEV_URL);
  else win.loadURL(`${APP_ORIGIN}/index.html`);
  return win;
}

app.whenReady().then(() => {
  serveApp();
  setupPermissions();
  setupMenu();
  createWindow();
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow(); });
});
app.on('window-all-closed', () => { if (!IS_MAC) app.quit(); });
