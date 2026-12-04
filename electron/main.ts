import { existsSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  app, BrowserWindow, desktopCapturer, dialog, ipcMain, Menu, net, powerMonitor, protocol, safeStorage, session, shell, systemPreferences,
  type MenuItemConstructorOptions,
} from 'electron';
import { connect, keyHint } from './ai-connect.js';
import { readStoredKey, unreadableIds } from './secret-read.js';
import { setupCalendar } from './calendar.js';
import { cloudChat, parseChatRequest } from './cloud-chat.js';
import { listModels } from './cloud-models.js';
import { killDiarizeNow, setupDiarize } from './diarize.js';
import { APP_NAME, onMainLocaleChange, setMainLocale, t } from './i18n.js';
import { devEnv, stripSwitches } from './launch-guard.js';
import { killMeetingDetectNow, setupMeetingDetect } from './meeting-detect.js';
import { killSystemAudioNow, setupSystemAudio } from './system-audio.js';
import { killWhisperNow, startWhisper, stopWhisper, whisperEndpoint, whisperLogFile, whisperRunning } from './whisper.js';
import { destroyPopup, hidePopup, isPopupAction, isPopupSender, popupHover, popupResize, refreshPopup, setupMeetingPopup, showPopup } from './meeting-popup.js';
import { onShortcutPress, setupShortcut } from './shortcut.js';
import { createTray, refreshTray, setTrayState, trayRecording, type TrayAction } from './tray.js';
import { setupUpdater } from './updater.js';
import { claimSingleInstance, crashNotice, crashTracker, isAppUrl as isAppPageUrl, legacyUserData, secondInstanceAction, shouldHideOnClose, stopJobsOf } from './window-life.js';
import { wipeUserData } from './wipe.js';

/* Vỏ desktop của Cú Nốt (docs/spec/quyen-va-chinh-sach.md mục 3, ban-giao-dev.md mục 9) */

// Bản đóng gói: gỡ switch Chromium do tiến trình khác truyền vào (--remote-debugging-port, --gpu-launcher…) trước khi
// Chromium mở cổng DevTools hay tiến trình GPU (electron/launch-guard.ts, #78)
stripSwitches(process.argv, app.commandLine, app.isPackaged);

const SCHEME = 'app';
const HOST = 'cu-not';
const APP_ORIGIN = `${SCHEME}://${HOST}`;
// Có biến này (npm run electron:dev) thì nạp Vite dev server, giữ DevTools và tải lại. Bản đóng gói bỏ qua.
const DEV_URL = devEnv('VITE_DEV_SERVER_URL');
const IS_MAC = process.platform === 'darwin';
// Bản web build ra dist/ (vite build), nằm cạnh dist-electron/ trong gói app.
const WEB_ROOT = path.join(app.getAppPath(), 'dist');
// Icon cho cửa sổ và Dock khi chạy từ mã nguồn (npm run icons:build). Bản đóng gói dùng build/icon.icns trong .app.
const ICON = path.join(app.getAppPath(), 'build', 'icon.png');

const CSP = [
  "default-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self'",
  // Phát lại file ghi âm lưu trong IndexedDB qua URL.createObjectURL.
  "media-src 'self' blob:",
  "connect-src 'self' http://localhost:* http://127.0.0.1:*",
].join('; ');

// Test e2e dùng thư mục dữ liệu riêng để không đụng dữ liệu thật trên máy. Bản đóng gói bỏ qua (dùng --user-data-dir).
const USER_DATA = devEnv('CU_NOT_USER_DATA');
// Spec Electron của dữ liệu cũ (tests/e2e/electron/legacy-user-data.spec.ts) trỏ appData sang thư mục tạm
const APP_DATA = devEnv('CU_NOT_APP_DATA');
if (APP_DATA) app.setPath('appData', APP_DATA);
if (USER_DATA) app.setPath('userData', USER_DATA);
// --user-data-dir (scripts/check-packaged-launch.mjs mở bản đóng gói với thư mục tạm): giữ thư mục đó, không tìm dữ liệu cũ
else if (!app.commandLine.hasSwitch('user-data-dir')) {
  // Đổi tên Cú Nốt → Tawny: lần đầu mở Tawny trên máy đã có dữ liệu Cú Nốt thì dùng thẳng thư mục cũ (không chép).
  // Áp cả khi chạy từ mã nguồn: electron:dev trước đây dùng chung thư mục "hootnote" với bản đóng gói, tạo thư mục Tawny
  // lúc dev thì bản đóng gói sau đó sẽ không còn thấy dữ liệu cũ. Phải chạy trước claimSingleInstance (khoá theo userData).
  // Không gọi app.getPath('userData') trước dòng này: lời gọi đó tạo thư mục mới (xem UserDataContext.current).
  const appData = app.getPath('appData');
  const current = path.join(appData, app.getName());
  const legacy = legacyUserData({ platform: process.platform, appData, current, exists: existsSync });
  if (legacy) app.setPath('userData', legacy);
  else if (APP_DATA) app.setPath('userData', current);
}

// Một instance cho mỗi userData (#81): bản thứ hai chạy trên localStorage trống và mất mọi thứ làm ở đó.
// Mở lần hai thì thoát, instance đang chạy hiện lại cửa sổ (kể cả khi đang ẩn ở menubar).
const primary = claimSingleInstance(app, () => {
  if (secondInstanceAction(!!mainWindow) === 'wait') return;
  showMainWindow();
  if (IS_MAC) app.focus({ steal: true });
});

// Origin cố định app://cu-not để localStorage/IndexedDB giữ nguyên giữa các bản build.
protocol.registerSchemesAsPrivileged([
  { scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true } },
]);

// Trang popup.html không qua được: popup chỉ có IPC riêng, kiểm theo webContents (setupPopup)
const isAppUrl = (url: string) => isAppPageUrl(url, { scheme: SCHEME, host: HOST, devUrl: DEV_URL });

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
  // Nguồn "Micro và âm thanh tab": lấy âm thanh hệ thống bằng loopback. Đường dự phòng khi không có cunot-helper (system-audio.ts).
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

/* ---------- Gọi server AI trên máy (Ollama, LM Studio, whisper.cpp) thay cho fetch của renderer ----------
   net.fetch ở tiến trình chính không gửi Origin app://cu-not nên Ollama không cần OLLAMA_ORIGINS, LM Studio không cần bật CORS. */
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1']);
interface HttpRequest { url: string; method: string; headers: [string, string][]; body?: Uint8Array }
// Chỉ cho gọi http(s) tới chính máy này: mọi endpoint chạy thật trong Model AI đều là localhost/127.0.0.1.
function isLocalUrl(raw: string) {
  try { const u = new URL(raw); return (u.protocol === 'http:' || u.protocol === 'https:') && LOCAL_HOSTS.has(u.hostname); } catch { return false; }
}

function setupHttp() {
  const jobs = new Map<string, AbortController>();
  ipcMain.handle('cu-not:http', async (e, id: number, req: HttpRequest) => {
    if (!isAppUrl(e.senderFrame?.url || '')) throw new Error('Not allowed');
    if (!req || typeof req.url !== 'string' || !isLocalUrl(req.url)) throw new Error('Only servers on this machine can be called (localhost, 127.0.0.1)');
    const key = `${e.sender.id}:${id}`;
    const ctrl = new AbortController(); jobs.set(key, ctrl);
    const send = (ev: unknown) => { if (!e.sender.isDestroyed()) e.sender.send('cu-not:http-body', id, ev); };
    let res: Response;
    try {
      // Không theo chuyển hướng: tránh bị dẫn ra máy khác.
      res = await net.fetch(req.url, { method: req.method, headers: req.headers, body: req.body, signal: ctrl.signal, redirect: 'error' });
    } catch (err) {
      jobs.delete(key);
      throw err;
    }
    (async () => {
      try {
        if (res.body) { const reader = res.body.getReader(); for (;;) { const { done, value } = await reader.read(); if (done) break; send({ chunk: value }); } }
        send({ done: true });
      } catch (err) {
        send({ error: String((err as Error)?.message || err) });
      } finally { jobs.delete(key); }
    })();
    return { status: res.status, statusText: res.statusText, headers: [...res.headers] };
  });
  ipcMain.on('cu-not:http-abort', (e, id: number) => { jobs.get(`${e.sender.id}:${id}`)?.abort(); });
  // Renderer crash rồi nạp lại: webContents giữ id, renderer mới đếm id lại từ 0, stream cũ không được gửi lẫn vào request mới
  app.on('render-process-gone', (_e, wc) => stopJobsOf(jobs, wc.id, c => c.abort()));
}

/* ---------- API key: mã hoá bằng safeStorage (Keychain trên macOS), lưu ở userData/secrets.json ---------- */
const secretsFile = () => path.join(app.getPath('userData'), 'secrets.json');
let secrets: Record<string, string> | null = null;
function readSecrets() {
  if (!secrets) { try { secrets = JSON.parse(readFileSync(secretsFile(), 'utf8')) || {}; } catch { secrets = {}; } }
  return secrets!;
}
function writeSecrets() {
  const file = secretsFile(); const tmp = file + '.tmp';
  writeFileSync(tmp, JSON.stringify(secrets), { mode: 0o600 });
  renameSync(tmp, file);
}

const decryptKey = (data: Buffer) => safeStorage.decryptString(data);
const keyState = (id: string) => readStoredKey(readSecrets()[id], safeStorage.isEncryptionAvailable(), decryptKey);
function storedKey(id: string) { return keyState(id).key; }
function saveKey(id: string, key: string) {
  readSecrets()[id] = safeStorage.encryptString(key).toString('base64');
  writeSecrets();
}

function setupSecrets() {
  // Gọi đồng bộ (sendSync): màn Model AI cần biết đã có key hay chưa ngay lúc vẽ.
  // 'set'/'delete' còn dùng cho chuyển dữ liệu cũ (data/migrate.ts) và Xoá toàn bộ dữ liệu; không có op đọc key.
  ipcMain.on('cu-not:secret', (e, op: string, id?: string, value?: string) => {
    try {
      if (!isAppUrl(e.senderFrame?.url || '')) { e.returnValue = null; return; }
      const ok = safeStorage.isEncryptionAvailable();
      if (op === 'available') { e.returnValue = ok; return; }
      // Key đã lưu mà không giải mã được (đổi tên app, electron/secret-read.ts): renderer báo nhập lại lúc mở app
      if (op === 'unreadable') { e.returnValue = unreadableIds(readSecrets(), ok, decryptKey); return; }
      if (!ok || typeof id !== 'string' || !id) { e.returnValue = op === 'has' ? { has: false, hint: '' } : false; return; }
      const s = readSecrets();
      if (op === 'has') { const k = keyState(id); e.returnValue = { has: !!k.key, hint: keyHint(k.key), ...(k.unreadable ? { unreadable: true } : {}) }; return; }
      if (op === 'set' && typeof value === 'string') { saveKey(id, value); e.returnValue = true; return; }
      if (op === 'delete') { if (id in s) { delete s[id]; writeSecrets(); } e.returnValue = true; return; }
      e.returnValue = false;
    } catch {
      e.returnValue = op === 'has' ? { has: false, hint: '' } : op === 'unreadable' ? [] : false;
    }
  });

  // Lưu gộp khi gõ (#71, QA-001): renderer vừa ghi localStorage, ghi xuống đĩa ngay thay vì chờ Chromium tự ghi sau vài giây
  ipcMain.on('cu-not:flush-storage', e => {
    if (!isAppUrl(e.senderFrame?.url || '')) return;
    e.sender.session.flushStorageData();
  });

  // Xoá toàn bộ dữ liệu (#93): renderer đã xoá key qua 'delete' ở trên, rồi gọi đây để xoá kho lưu của trang khỏi đĩa
  // (electron/wipe.ts). Xong thì renderer ghi trạng thái trống (không có dữ liệu mẫu).
  ipcMain.handle('cu-not:wipe', async e => {
    if (!isAppUrl(e.senderFrame?.url || '')) throw new Error('Not allowed');
    await wipeUserData({
      clearStorageData: o => session.defaultSession.clearStorageData(o as Electron.ClearStorageDataOptions),
      clearCache: () => session.defaultSession.clearCache(),
      stopJobs: killDiarizeNow,
      userData: app.getPath('userData'),
    });
    return true;
  });

  // Kết nối nhà cung cấp đám mây: gọi API ở đây, quy tắc lưu key nằm ở ai-connect.ts.
  ipcMain.handle('cu-not:ai-connect', async (e, provider: unknown, newKey?: unknown) => {
    if (!isAppUrl(e.senderFrame?.url || '')) throw new Error('Not allowed');
    return connect(provider, newKey, {
      listModels: (id, key) => listModels(id, key, (url, init) => net.fetch(url, init)),
      readKey: storedKey,
      saveKey,
      canEncrypt: () => safeStorage.isEncryptionAvailable(),
    });
  });

  // Tóm tắt và hỏi đáp qua nhà cung cấp đám mây: gọi API ở đây bằng key đã lưu (hoặc key renderer giữ khi máy không mã hoá được).
  // Từng mẩu văn bản gửi về qua cu-not:ai-chat-text; kết quả không bao giờ chứa key.
  const chats = new Map<string, AbortController>();
  ipcMain.handle('cu-not:ai-chat', async (e, id: number, raw: unknown, fresh?: unknown) => {
    if (!isAppUrl(e.senderFrame?.url || '')) throw new Error('Not allowed');
    const req = parseChatRequest(raw);
    if (!req) return { ok: false, kind: 'unsupported' };
    const key = (typeof fresh === 'string' && fresh.trim()) || storedKey(req.provider);
    if (!key) return { ok: false, kind: 'nokey' };
    const job = `${e.sender.id}:${id}`;
    const ctrl = new AbortController(); chats.set(job, ctrl);
    try {
      return await cloudChat(req, key, (url, init) => net.fetch(url, init), {
        signal: ctrl.signal,
        onText: piece => { if (!e.sender.isDestroyed()) e.sender.send('cu-not:ai-chat-text', id, piece); },
        // Máy chủ quá tải, đang chờ gọi lại: renderer hiện "Đang thử lại…" ở hộp tiến trình
        onRetry: ({ attempt, max }) => { if (!e.sender.isDestroyed()) e.sender.send('cu-not:ai-chat-retry', id, attempt, max); },
      });
    } finally { chats.delete(job); }
  });
  ipcMain.on('cu-not:ai-chat-abort', (e, id: number) => { chats.get(`${e.sender.id}:${id}`)?.abort(); });
  app.on('render-process-gone', (_e, wc) => stopJobsOf(chats, wc.id, c => c.abort()));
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
let mainWindow: BrowserWindow | null = null;
// Bật trong before-quit (⌘Q, Thoát, app.quit() của Playwright): cửa sổ đóng thật thay vì ẩn
let quitting = false;
app.on('before-quit', () => { quitting = true; });

/** Hiện lại cửa sổ chính đang ẩn (Dock, menubar); chưa có cửa sổ thì tạo mới. */
export function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) { mainWindow = createWindow(); return; }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1280, height: 820, minWidth: 360, minHeight: 560, title: APP_NAME, show: false,
    icon: existsSync(ICON) ? ICON : undefined,
    webPreferences: {
      preload: path.join(import.meta.dirname, 'preload.js'),
      contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true,
      // Cửa sổ ẩn vẫn ghi âm và đếm giờ tự dừng: không để Chromium hãm hẹn giờ
      backgroundThrottling: false,
    },
  });
  win.once('ready-to-show', () => win.show());

  // Bấm đóng (nút đỏ, ⌘W) chỉ ẩn cửa sổ: renderer sống tiếp để ghi âm và phát hiện app họp không bị huỷ
  win.on('close', e => {
    if (!shouldHideOnClose({ quitting, platform: process.platform })) return;
    e.preventDefault();
    // Ẩn cửa sổ toàn màn hình thì macOS để lại màn đen: thoát toàn màn hình trước
    if (win.isFullScreen()) { win.once('leave-full-screen', () => win.hide()); win.setFullScreen(false); }
    else win.hide();
  });
  win.on('closed', () => { if (mainWindow === win) { mainWindow = null; destroyPopup(); } });

  // Không mở cửa sổ mới, không điều hướng ra ngoài app. Link http(s) mở bằng trình duyệt.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url) && !isAppUrl(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => { if (!isAppUrl(url)) e.preventDefault(); });

  // Thoát app khi đang ghi (app chặn beforeunload): hỏi lại bằng hộp xác nhận của hệ điều hành (GA-24).
  win.webContents.on('will-prevent-unload', e => {
    // Thoát từ menubar khi cửa sổ đang ẩn: hộp gắn vào cửa sổ ẩn có thể không hiện và app treo, nên hiện cửa sổ trước
    if (!win.isVisible()) {
      win.show(); win.focus();
      if (IS_MAC) app.focus({ steal: true });
    }
    const choice = dialog.showMessageBoxSync(win, {
      type: 'warning', buttons: [t('closeRec.stay'), t('closeRec.close')], defaultId: 0, cancelId: 0,
      message: t('closeRec.message'), detail: t('closeRec.detail'),
    });
    if (choice === 1) e.preventDefault(); // bỏ qua beforeunload, cho đóng
    else quitting = false; // Ở lại: huỷ thoát, lần bấm đóng sau lại chỉ ẩn
  });

  // Renderer crash (hết bộ nhớ, lỗi GPU) hay treo: tải lại và báo người dùng, không để trang trắng (#87)
  win.webContents.on('render-process-gone', (_e, d) => onRendererGone(win, d));
  win.on('unresponsive', () => { void askWhenUnresponsive(win); });
  win.on('responsive', () => hangAsk?.abort());

  if (DEV_URL) win.loadURL(DEV_URL);
  else win.loadURL(`${APP_ORIGIN}/index.html`);
  return win;
}

/* ---------- Renderer crash hay treo (#87) ---------- */
const crashes = crashTracker();
// Trang nạp lại sau crash đọc một lần qua cu-not:crash-notice (preload), rồi báo bằng toast
const notice = crashNotice();
// Người dùng đã chọn Tải lại ở hộp "không phản hồi": lần crash do forcefullyCrashRenderer tải lại luôn, không hỏi thêm
let reloadChosen = false;
let hangAsk: AbortController | null = null;

function onRendererGone(win: BrowserWindow, d: Electron.RenderProcessGoneDetails) {
  if (d.reason === 'clean-exit' || quitting || win.isDestroyed()) return;
  hangAsk?.abort();
  const recording = trayRecording();
  console.error(`[cu-not] renderer gone (${d.reason}, code ${d.exitCode})${recording ? ' while recording' : ''}`);
  // Renderer đã mất: icon menubar và phím tắt không còn coi là đang ghi
  setTrayState({ active: false });
  notice.set({ recording });
  // Đang ghi mà cửa sổ ẩn: hiện cửa sổ để người dùng thấy báo lỗi và hộp Khôi phục
  if (recording && !win.isVisible()) win.show();
  const chosen = reloadChosen; reloadChosen = false;
  if (chosen || crashes.record() === 'reload') { win.reload(); return; }
  if (!win.isVisible()) win.show();
  win.focus();
  void dialog.showMessageBox(win, {
    type: 'error', buttons: [t('crash.reload'), t('crash.quit')], defaultId: 0, cancelId: 0,
    message: t('crash.message'),
    detail: t('crash.detail'),
  }).then(({ response }) => {
    if (win.isDestroyed()) return;
    if (response === 1) { app.quit(); return; }
    crashes.reset();
    win.reload();
  });
}

async function askWhenUnresponsive(win: BrowserWindow) {
  if (hangAsk || quitting || win.isDestroyed()) return;
  const ask = new AbortController(); hangAsk = ask;
  try {
    const { response } = await dialog.showMessageBox(win, {
      type: 'warning', buttons: [t('hang.wait'), t('hang.reload')], defaultId: 0, cancelId: 0, signal: ask.signal,
      message: t('hang.message'),
      detail: trayRecording() ? t('hang.detailRecording') : t('hang.detail'),
    });
    if (ask.signal.aborted || response !== 1 || win.isDestroyed()) return;
    // Trang treo không tự tải lại được: dừng hẳn renderer, render-process-gone tải lại
    reloadChosen = true;
    win.webContents.forcefullyCrashRenderer();
  } finally { if (hangAsk === ask) hangAsk = null; }
}

function setupCrashNotice() {
  // Gọi đồng bộ lúc preload chạy, như cu-not:whisper: null nếu lần nạp này không phải sau crash
  ipcMain.on('cu-not:crash-notice', e => { e.returnValue = isAppUrl(e.senderFrame?.url || '') ? notice.take() : null; });
}

/* ---------- whisper.cpp đóng gói: chạy trước khi mở cửa sổ để preload có sẵn địa chỉ ---------- */
function setupWhisper() {
  // Gọi đồng bộ (sendSync) lúc preload chạy: rỗng nếu app không có whisper.cpp. log là đường dẫn thật trong userData.
  ipcMain.on('cu-not:whisper', e => { e.returnValue = isAppUrl(e.senderFrame?.url || '') && whisperEndpoint() ? { endpoint: whisperEndpoint(), log: whisperLogFile() } : null; });
  // Thoát app thì tắt server, chờ nó thoát hẳn rồi mới thoát tiếp
  let stopped = false;
  app.on('will-quit', e => {
    if (stopped || !whisperRunning()) { killWhisperNow(); return; }
    e.preventDefault();
    stopWhisper().finally(() => { stopped = true; setImmediate(() => app.quit()); });
  });
  process.on('exit', killWhisperNow);
  return startWhisper().catch(() => '');
}

// Instance thứ hai: đang thoát, không mở cửa sổ, tray hay phím tắt
if (primary) app.whenReady().then(async () => {
  // Chạy bằng electron:dev thì Dock hiện icon của Electron, thay bằng icon Cú Nốt.
  if (DEV_URL && IS_MAC && existsSync(ICON)) app.dock?.setIcon(ICON);
  serveApp();
  setupPermissions();
  setupHttp();
  setupSecrets();
  setupMenu();
  setupCrashNotice();
  // Cập nhật qua GitHub Releases (electron/updater.ts): kiểm sau 30 giây rồi mỗi 6 giờ; đang ghi âm thì không khởi động lại
  setupUpdater({ isAppUrl, recording: trayRecording, window: () => mainWindow });
  // Âm thanh của máy qua cunot-helper; app thoát thì tắt helper
  setupSystemAudio(isAppUrl);
  app.on('will-quit', killSystemAudioNow);
  process.on('exit', killSystemAudioNow);
  // Lịch trên máy Mac qua cunot-helper events
  setupCalendar(isAppUrl);
  // App họp đang dùng micro qua cunot-helper mic-users --watch
  setupMeetingDetect(isAppUrl);
  app.on('will-quit', killMeetingDetectNow);
  process.on('exit', killMeetingDetectNow);
  // Tách người nói bằng binary sherpa-onnx (tiến trình con); app thoát thì dừng việc đang chạy, xoá file tạm
  setupDiarize(isAppUrl);
  app.on('will-quit', killDiarizeNow);
  process.on('exit', killDiarizeNow);
  await setupWhisper();
  mainWindow = createWindow();
  // Bấm icon trên Dock: hiện lại cửa sổ đang ẩn, không tạo cửa sổ thứ hai
  app.on('activate', showMainWindow);
  // Máy ngủ/thức: renderer tự dừng ghi khi máy ngủ
  const sendPower = (ev: 'suspend' | 'resume') => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('cu-not:power', ev); };
  powerMonitor.on('suspend', () => sendPower('suspend'));
  powerMonitor.on('resume', () => sendPower('resume'));
  setupTray();
  setupPopup();
  setupGlobalShortcut();
  setupLocale();
});

/* ---------- Popup nổi mời ghi khi phát hiện cuộc họp (electron/meeting-popup.ts) ---------- */
function setupPopup() {
  setupMeetingPopup({
    url: DEV_URL ? new URL('popup.html', DEV_URL).toString() : `${APP_ORIGIN}/popup.html`,
    preload: path.join(import.meta.dirname, 'popup-preload.js'),
  });
  // Chỉ cửa sổ chính được hiện/ẩn popup (isAppUrl đã loại popup.html, so thêm webContents cho chắc)
  const fromMain = (e: Electron.IpcMainEvent) => isAppUrl(e.senderFrame?.url || '') && !isPopupSender(e.sender);
  ipcMain.on('cu-not:popup-show', (e, card: unknown) => { if (fromMain(e)) showPopup(card); });
  ipcMain.on('cu-not:popup-hide', e => { if (fromMain(e)) hidePopup(); });
  // Tin từ trang popup: chỉ nhận từ đúng webContents của popup
  ipcMain.on('cu-not:popup-size', (e, h: unknown) => { if (isPopupSender(e.sender)) popupResize(h); });
  ipcMain.on('cu-not:popup-hover', (e, on: unknown) => { if (isPopupSender(e.sender)) popupHover(on); });
  ipcMain.on('cu-not:popup-act', (e, a: unknown) => {
    if (!isPopupSender(e.sender) || !isPopupAction(a)) return;
    hidePopup();
    // Ghi âm cần cửa sổ (hộp xin quyền micro, màn ghi chú) nên hiện cửa sổ trước
    if (a === 'rec') showMainWindow();
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('cu-not:popup-action', a);
  });
}

/* ---------- Icon menubar (macOS): trạng thái ghi từ renderer, Bắt đầu/Dừng ghi gửi lại cửa sổ chính ---------- */
function setupTray() {
  ipcMain.on('cu-not:rec-state', (e, s: unknown) => { if (isAppUrl(e.senderFrame?.url || '')) setTrayState(s); });
  // electron:dev không có dist/ mới nhất: lấy thẳng public/tray
  const iconDir = DEV_URL ? path.join(app.getAppPath(), 'public', 'tray') : path.join(WEB_ROOT, 'tray');
  createTray({
    iconDir,
    showMain: showMainWindow,
    onAction(a: TrayAction) {
      // Bắt đầu ghi cần cửa sổ (hộp xin quyền micro, màn ghi chú) nên hiện cửa sổ trước
      if (a === 'start') showMainWindow();
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('cu-not:tray-action', a);
    },
  });
}
/* ---------- Ngôn ngữ giao diện (electron/i18n.ts): renderer báo lúc khởi động và mỗi lần đổi ở Cài đặt ---------- */
function setupLocale() {
  // Chỉ cửa sổ chính (isAppUrl đã loại popup.html, so thêm webContents cho chắc), chỉ 'en' | 'vi'
  ipcMain.on('cu-not:set-locale', (e, l: unknown) => {
    if (!isAppUrl(e.senderFrame?.url || '') || isPopupSender(e.sender)) return;
    setMainLocale(l);
  });
  // Đổi ngôn ngữ: dựng lại menu menubar và vẽ lại popup họp đang mở
  onMainLocaleChange(() => { refreshTray(); refreshPopup(); });
}

/* ---------- Phím tắt toàn cục bắt đầu/dừng ghi (electron/shortcut.ts): renderer quyết bắt đầu hay dừng ---------- */
function setupGlobalShortcut() {
  setupShortcut(isAppUrl, () => onShortcutPress({
    recording: trayRecording,
    showWindow: showMainWindow,
    send: () => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('cu-not:shortcut-toggle'); },
  }));
}
app.on('window-all-closed', () => { if (!IS_MAC) app.quit(); });
