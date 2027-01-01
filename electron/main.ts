import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  app, BrowserWindow, desktopCapturer, dialog, ipcMain, Menu, net, powerMonitor, protocol, safeStorage, screen as displays, session, shell, systemPreferences,
} from 'electron';
import { connect, keyHint } from './ai-connect.js';
import { readStoredKey, unreadableIds } from './secret-read.js';
import { setupCalendar } from './calendar.js';
import { setupReminders } from './reminders.js';
import { cloudChat, parseChatRequest } from './cloud-chat.js';
import { listModels } from './cloud-models.js';
import { killAgentsNow, resetAgentStore, setupAgents } from './agents.js';
import { flushMdFolder, resetMdFolder, setupMdFolder } from './md-folder.js';
import { resetInbox, setupInbox, stopInbox } from './inbox.js';
import { closeSharePdf, setupSharePdf } from './share-pdf.js';
import { isSendId, setupSend, type Sender } from './send.js';
import { diarizeRoot, killDiarizeNow, setupDiarize } from './diarize.js';
import { killDecodeNow, setupAudioDecode } from './audio-decode.js';
import { killOcrNow, setupOcr } from './ocr.js';
import { allowRequest } from './permission.js';
import { setupDiarizeModels, stopDiarizeDownload } from './diarize-models.js';
import { appMenuTemplate, contextMenuTemplate } from './app-menu.js';
import { APP_NAME, getMainLocale, onMainLocaleChange, setMainLocale, t } from './i18n.js';
import { devEnv, stripSwitches } from './launch-guard.js';
import { killMeetingDetectNow, setupMeetingDetect } from './meeting-detect.js';
import { killSystemAudioNow, setupSystemAudio } from './system-audio.js';
import { killTranslateNow, quitTranslate, setupTranslate, stopTranslate, translateRec, translateRunning } from './translate.js';
import { setupWhisperModels, translateModelFile, wipeModelChoice } from './whisper-download.js';
import { killLiveWhisperNow, liveWhisperRunning, stopLiveWhisper, useLiveWhisper } from './whisper-live.js';
import { stopLeftServers } from './server-pids.js';
import { killWhisperNow, prepareWhisper, stopWhisper, useWhisper, warmWhisper, whisperEndpoint, whisperLogFile, whisperRunning } from './whisper.js';
import { destroyPopup, forgetPopupPlace, hidePopup, isPopupAction, isPopupSender, popupCardShown, popupDrag, popupHold, popupHover, popupLines, popupLive, popupResize, refreshPopup, setupMeetingPopup, showPopup, warmPopup, type PopupAction } from './meeting-popup.js';
import { clearNotifyBadge, closeMeetingNotice, setupNotify, showMeetingNotice } from './notify.js';
import { queueOpenFile, setupOpenFiles } from './open-files.js';
import { answerDisplayMedia, createCaptureChoice, setupCapturePicker } from './capture-source.js';
import { captureShot, CARD_DISMISS_ACCELERATOR, createShotShortcut, onShortcutPress, setupShortcut, type ShortcutController } from './shortcut.js';
import { createTray, refreshTray, setTrayState, trayPaused, trayRecording, type TrayAction } from './tray.js';
import { installsAtQuit, setupUpdater } from './updater.js';
import { ownGroups } from './child-groups.js';
import { startQuitGuard } from './quit-guard.js';
import { claimSingleInstance, crashNotice, crashTracker, createQuitDeadline, isAppUrl as isAppPageUrl, secondInstanceAction, shouldHideOnClose, stopJobsOf } from './window-life.js';
import { eraseVoices, hearSpeakers, setupVoices } from './voices.js';
import { wipeUserData } from './wipe.js';
import { CSP } from './csp.js';
import { createCompactor, readRescue } from './storage-compact.js';
import { createNotesStore } from './notes-store.js';
import { closeQuestion, forgetUnsaved, hasUnsaved, isSaving, setupDisk } from './disk.js';

/* Vỏ desktop của Tawny (docs/spec/quyen-va-chinh-sach.md mục 3, ban-giao-dev.md mục 9) */

// Bản đóng gói: gỡ switch Chromium do tiến trình khác truyền vào (--remote-debugging-port, --gpu-launcher…) trước khi
// Chromium mở cổng DevTools hay tiến trình GPU (electron/launch-guard.ts, #78)
stripSwitches(process.argv, app.commandLine, app.isPackaged);

const SCHEME = 'app';
const HOST = 'tawny';
const APP_ORIGIN = `${SCHEME}://${HOST}`;
// Có biến này (npm run electron:dev) thì nạp Vite dev server, giữ DevTools và tải lại. Bản đóng gói bỏ qua.
const DEV_URL = devEnv('VITE_DEV_SERVER_URL');
const IS_MAC = process.platform === 'darwin';
// Bản web build ra dist/ (vite build), nằm cạnh dist-electron/ trong gói app.
const WEB_ROOT = path.join(app.getAppPath(), 'dist');
// Icon cho cửa sổ và Dock khi chạy từ mã nguồn (npm run icons:build). Bản đóng gói dùng build/icon.icns trong .app.
const ICON = path.join(app.getAppPath(), 'build', 'icon.png');

// Test e2e dùng thư mục dữ liệu riêng để không đụng dữ liệu thật trên máy. Bản đóng gói bỏ qua (dùng --user-data-dir).
// Không đặt thì userData là thư mục mặc định của Electron theo productName: ~/Library/Application Support/Tawny,
// %APPDATA%\Tawny, ~/.config/Tawny.
const USER_DATA = devEnv('TAWNY_USER_DATA');
if (USER_DATA) app.setPath('userData', USER_DATA);

// Một instance cho mỗi userData (#81): bản thứ hai chạy trên localStorage trống và mất mọi thứ làm ở đó.
// Mở lần hai thì thoát, instance đang chạy hiện lại cửa sổ (kể cả khi đang ẩn ở menubar).
const primary = claimSingleInstance(app, () => {
  if (secondInstanceAction(!!mainWindow) === 'wait') return;
  showMainWindow();
  if (IS_MAC) app.focus({ steal: true });
});

// File âm thanh thả lên Dock hay "Mở bằng → Tawny" (#75): macOS gửi open-file cả trước khi app ready, nên đăng ký ngay
app.on('open-file', (e, file) => { e.preventDefault(); queueOpenFile(file); });

// Origin cố định app://tawny để localStorage/IndexedDB giữ nguyên giữa các bản build.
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
const screenAccess = () => (IS_MAC ? systemPreferences.getMediaAccessStatus('screen') : 'granted');
/** Màn hình hay cửa sổ đã chọn cho Chụp/Quay màn hình và phím chụp, nhớ trong một bản ghi (#125) */
const captureChoice = createCaptureChoice();
const micStatus = () => (IS_MAC ? systemPreferences.getMediaAccessStatus('microphone') : 'granted');
async function askMic() {
  if (!IS_MAC) return true;
  if (micStatus() === 'granted') return true;
  // Hộp xin quyền của macOS chỉ hiện khi trạng thái là not-determined, các trạng thái khác trả về ngay.
  return systemPreferences.askForMediaAccess('microphone');
}

function setupPermissions() {
  const ses = session.defaultSession;
  // Chỉ cho micro và quay màn hình, từ chối mọi quyền khác (electron/permission.ts).
  ses.setPermissionRequestHandler(async (_wc, permission, callback, details) => { callback(await allowRequest(permission, details, { isAppUrl, askMic })); });
  // navigator.permissions.query: chưa hỏi thì coi như được, để getUserMedia gọi tới hộp xin quyền của hệ điều hành.
  ses.setPermissionCheckHandler((_wc, permission, origin) => {
    if (permission !== 'media' || !isAppUrl(origin)) return false;
    const st = micStatus();
    return st !== 'denied' && st !== 'restricted';
  });
  // getDisplayMedia của app (electron/capture-source.ts answerDisplayMedia). Có âm thanh: nguồn "Micro và âm thanh của máy" lấy
  // âm thanh hệ thống bằng loopback, đường dự phòng khi không có tawny-helper (system-audio.ts). Chỉ hình: Chụp, Quay màn hình
  // dùng nguồn người dùng vừa chọn ở hộp chọn (#125).
  ses.setDisplayMediaRequestHandler(async (request, callback) => {
    if (!isAppUrl(request.securityOrigin || request.frame?.url || '')) { callback({}); return; }
    try {
      callback(await answerDisplayMedia(request, types => desktopCapturer.getSources({ types, thumbnailSize: { width: 0, height: 0 } }), captureChoice.get(), captureChoice.take));
    } catch {
      callback({});
    }
  });
  setupCapturePicker({
    isAppUrl,
    screenAccess: screenAccess,
    sources: () => desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 320, height: 200 } }),
    windowIds: async () => (await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 0, height: 0 } })).map(s => s.id),
    ownIds: () => BrowserWindow.getAllWindows().map(w => w.getMediaSourceId()),
  }, captureChoice);
  ipcMain.handle('tawny:ask-microphone', e => (isAppUrl(e.senderFrame?.url || '') ? askMic() : false));
  // Bước micro ở onboarding (#65): mở đúng mục quyền micro của hệ điều hành. Đường dẫn cố định, renderer không truyền gì vào.
  ipcMain.handle('tawny:open-mic-settings', async e => {
    const url = MIC_SETTINGS_URL[process.platform as 'darwin' | 'win32'];
    if (!isAppUrl(e.senderFrame?.url || '') || !url) return false;
    await shell.openExternal(url); return true;
  });
  // Micro gửi im lặng khi đang ghi (#67): mở mục Âm thanh (thiết bị vào, mức micro). Cũng đường dẫn cố định.
  ipcMain.handle('tawny:open-sound-settings', async e => {
    const url = SOUND_SETTINGS_URL[process.platform as 'darwin' | 'win32'];
    if (!isAppUrl(e.senderFrame?.url || '') || !url) return false;
    await shell.openExternal(url); return true;
  });
  // Quyền thu âm thanh hệ thống (#284): mở mục Ghi màn hình và âm thanh hệ thống. Cũng đường dẫn cố định, chỉ macOS.
  ipcMain.handle('tawny:open-sysaudio-settings', async e => {
    if (!isAppUrl(e.senderFrame?.url || '') || !IS_MAC) return false;
    await shell.openExternal(SYSAUDIO_SETTINGS_URL); return true;
  });
  // Trạng thái quyền micro thật: navigator.permissions báo granted cả khi macOS chưa hỏi (setPermissionCheckHandler ở trên)
  ipcMain.handle('tawny:mic-access', e => (isAppUrl(e.senderFrame?.url || '') ? micStatus() : 'unknown'));
}
export const SYSAUDIO_SETTINGS_URL = 'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture';
const MIC_SETTINGS_URL: Partial<Record<NodeJS.Platform, string>> = {
  darwin: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone',
  win32: 'ms-settings:privacy-microphone',
};
export const SOUND_SETTINGS_URL: Partial<Record<NodeJS.Platform, string>> = {
  darwin: 'x-apple.systempreferences:com.apple.Sound-Settings.extension',
  win32: 'ms-settings:sound',
};

/* ---------- Gọi server AI trên máy (Ollama, LM Studio, whisper.cpp) thay cho fetch của renderer ----------
   net.fetch ở tiến trình chính không gửi Origin app://tawny nên Ollama không cần OLLAMA_ORIGINS, LM Studio không cần bật CORS. */
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1']);
interface HttpRequest { url: string; method: string; headers: [string, string][]; body?: Uint8Array }
// Chỉ cho gọi http(s) tới chính máy này: mọi endpoint chạy thật trong Model AI đều là localhost/127.0.0.1.
function isLocalUrl(raw: string) {
  try { const u = new URL(raw); return (u.protocol === 'http:' || u.protocol === 'https:') && LOCAL_HOSTS.has(u.hostname); } catch { return false; }
}

function setupHttp() {
  const jobs = new Map<string, AbortController>();
  ipcMain.handle('tawny:http', async (e, id: number, req: HttpRequest) => {
    if (!isAppUrl(e.senderFrame?.url || '')) throw new Error('Not allowed');
    if (!req || typeof req.url !== 'string' || !isLocalUrl(req.url)) throw new Error('Only servers on this machine can be called (localhost, 127.0.0.1)');
    const key = `${e.sender.id}:${id}`;
    const ctrl = new AbortController(); jobs.set(key, ctrl);
    const send = (ev: unknown) => { if (!e.sender.isDestroyed()) e.sender.send('tawny:http-body', id, ev); };
    let res: Response;
    // whisper-server đóng gói chạy theo nhu cầu (#88): chạy nếu chưa chạy, giữ tới khi đọc xong thân trả về
    let whisper: Awaited<ReturnType<typeof useWhisper>> = null;
    try {
      whisper = (await useWhisper(req.url)) ?? (await useLiveWhisper(req.url));
      // Không theo chuyển hướng: tránh bị dẫn ra máy khác.
      res = await net.fetch(req.url, { method: req.method, headers: req.headers, body: req.body, signal: ctrl.signal, redirect: 'error' });
    } catch (err) {
      jobs.delete(key);
      whisper?.release();
      throw err;
    }
    (async () => {
      try {
        if (res.body) { const reader = res.body.getReader(); for (;;) { const { done, value } = await reader.read(); if (done) break; send({ chunk: value }); } }
        send({ done: true });
      } catch (err) {
        send({ error: String((err as Error)?.message || err) });
      } finally { jobs.delete(key); whisper?.release(); }
    })();
    return { status: res.status, statusText: res.statusText, headers: [...res.headers] };
  });
  ipcMain.on('tawny:http-abort', (e, id: number) => { jobs.get(`${e.sender.id}:${id}`)?.abort(); });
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
  const s = readSecrets(); const was = s[id]; s[id] = safeStorage.encryptString(key).toString('base64');
  try { writeSecrets(); } catch (e) { if (was === undefined) delete s[id]; else s[id] = was; throw e; }
}

// Nơi gửi biên bản (#155, electron/send.ts): webhook Slack và token Notion nằm cùng file, renderer không hỏi được qua 'tawny:secret'
let sender: Sender | null = null;
/** Ném lỗi khi không ghi được file: mục đó vẫn còn trên đĩa nên trong bộ nhớ cũng phải còn */
const dropKey = (id: string) => { const s = readSecrets(); const was = s[id]; if (was === undefined) return; delete s[id]; try { writeSecrets(); } catch (e) { s[id] = was; throw e; } };
function setupSecrets() {
  sender = setupSend({ isAppUrl, secrets: { available: () => safeStorage.isEncryptionAvailable(), ids: () => Object.keys(readSecrets()), read: keyState, save: saveKey, drop: dropKey } });
  // Gọi đồng bộ (sendSync): màn Model AI cần biết đã có key hay chưa ngay lúc vẽ.
  // 'set'/'delete' còn dùng cho chuyển dữ liệu cũ (data/migrate.ts) và Xoá toàn bộ dữ liệu; không có op đọc key.
  ipcMain.on('tawny:secret', (e, op: string, id?: string, value?: string) => {
    try {
      if (!isAppUrl(e.senderFrame?.url || '')) { e.returnValue = null; return; }
      const ok = safeStorage.isEncryptionAvailable();
      if (op === 'available') { e.returnValue = ok; return; }
      // Key đã lưu mà không giải mã được (đổi tên app, electron/secret-read.ts): renderer báo nhập lại lúc mở app
      if (op === 'unreadable') { e.returnValue = unreadableIds(readSecrets(), ok, decryptKey).filter(x => !isSendId(x)); return; }
      if (!ok || typeof id !== 'string' || !id || isSendId(id)) { e.returnValue = op === 'has' ? { has: false, hint: '' } : false; return; }
      if (op === 'has') { const k = keyState(id); e.returnValue = { has: !!k.key, hint: keyHint(k.key), ...(k.unreadable ? { unreadable: true } : {}) }; return; }
      if (op === 'set' && typeof value === 'string') { saveKey(id, value); e.returnValue = true; return; }
      if (op === 'delete') { dropKey(id); e.returnValue = true; return; }
      e.returnValue = false;
    } catch {
      e.returnValue = op === 'has' ? { has: false, hint: '' } : op === 'unreadable' ? [] : false;
    }
  });

  // Lưu gộp khi gõ (#71, QA-001): renderer vừa ghi localStorage, ghi xuống đĩa ngay thay vì chờ Chromium tự ghi sau vài giây
  ipcMain.on('tawny:flush-storage', e => {
    if (!isAppUrl(e.senderFrame?.url || '')) return;
    e.sender.session.flushStorageData();
  });

  setupDisk({ dir: app.getPath('userData'), session: session.defaultSession, allowed: isAppUrl });

  // Viết lại Local Storage sau khi xoá ghi chú / xoá lời thoại (#136, electron/storage-compact.ts, src/data/compact.ts)
  const compactor = createCompactor({
    userData: app.getPath('userData'),
    clearLocalStorage: () => session.defaultSession.clearStorageData({ storages: ['localstorage'] }),
    flush: () => session.defaultSession.flushStorageData(),
  });
  // Kho ghi chú dạng file (#160, electron/notes-store.ts). Mọi lần ghi đồng bộ trong handler: lô của renderer, Xoá toàn bộ, lần lưu
  // cuối lúc đóng trang (sendSync) không xen nhau và theo đúng thứ tự renderer gửi.
  const notes = createNotesStore(app.getPath('userData'));
  ipcMain.on('tawny:notes-load', e => { e.returnValue = isAppUrl(e.senderFrame?.url || '') ? notes.load() : { kind: 'error', message: 'Not allowed' }; });
  ipcMain.handle('tawny:notes-write', (e, b: unknown) => {
    if (!isAppUrl(e.senderFrame?.url || '')) throw new Error('Not allowed');
    quitDeadline.saving(() => notes.write(b)); return true;
  });
  ipcMain.on('tawny:notes-write-sync', (e, b: unknown) => {
    if (!isAppUrl(e.senderFrame?.url || '')) { e.returnValue = false; return; }
    try { quitDeadline.saving(() => notes.write(b)); e.returnValue = true; } catch { e.returnValue = false; }
  });
  ipcMain.on('tawny:notes-import', (e, list: unknown, raw: unknown, trash: unknown) => {
    if (!isAppUrl(e.senderFrame?.url || '')) { e.returnValue = false; return; }
    try { notes.importAll(list, raw, trash); e.returnValue = true; } catch { e.returnValue = false; }
  });
  ipcMain.on('tawny:notes-premigrate-is', (e, raw: unknown) => { e.returnValue = isAppUrl(e.senderFrame?.url || '') && notes.premigrateIs(raw); });
  ipcMain.on('tawny:notes-drop-premigrate', e => {
    if (!isAppUrl(e.senderFrame?.url || '')) { e.returnValue = false; return; }
    try { notes.dropPremigrate(); e.returnValue = true; } catch { e.returnValue = false; }
  });
  ipcMain.on('tawny:storage-rescue', e => { e.returnValue = isAppUrl(e.senderFrame?.url || '') ? readRescue(app.getPath('userData')) : null; });
  ipcMain.handle('tawny:compact-storage', async (e, snap: unknown) => {
    if (!isAppUrl(e.senderFrame?.url || '')) throw new Error('Not allowed');
    await compactor.begin(snap);
    return true;
  });
  ipcMain.handle('tawny:compact-done', e => {
    if (!isAppUrl(e.senderFrame?.url || '')) throw new Error('Not allowed');
    compactor.end();
    return true;
  });
  // Thoát giữa lúc viết lại: chờ renderer ghi lại các khoá (cửa sổ còn mở ở before-quit), tối đa 5 giây; quá thì lần mở sau dùng file rescue
  let compactWaited = false;
  app.on('before-quit', e => {
    if (compactWaited || !compactor.busy()) return;
    e.preventDefault();
    void compactor.idle(5000).then(() => { compactWaited = true; app.quit(); });
  });

  // Xoá toàn bộ dữ liệu (#93): renderer đã xoá key qua 'delete' ở trên, rồi gọi đây để xoá kho lưu của trang khỏi đĩa
  // (electron/wipe.ts). Xong thì renderer ghi trạng thái trống (không có dữ liệu mẫu).
  ipcMain.handle('tawny:wipe', async e => {
    if (!isAppUrl(e.senderFrame?.url || '')) throw new Error('Not allowed');
    // Trước mọi bước có thể lỗi: huỷ lần gửi, lần nối đang chờ phản hồi rồi bỏ webhook và token (#155)
    // Lỗi ở đây không chặn các bước xoá sau; renderer nhận false và báo chưa xoá hết trên đĩa
    const gone = sender?.reset() !== false;
    // Thư mục nhập tự động (#157): dừng trước khi xoá kho, để không file nào được nhập vào kho vừa xoá
    await resetInbox();
    await wipeUserData({
      clearStorageData: o => session.defaultSession.clearStorageData(o as Electron.ClearStorageDataOptions),
      clearCache: () => session.defaultSession.clearCache(),
      stopJobs: () => { killDiarizeNow(); stopDiarizeDownload(); wipeModelChoice(); killAgentsNow(); void stopTranslate(); },
      wipeNotes: () => notes.wipe(),
      wipeVoices: eraseVoices,
      userData: app.getPath('userData'),
    });
    // Lệnh agent tự thêm, thư mục đã chọn, cờ đã cảnh báo (electron/agents.ts)
    resetAgentStore();
    // Chỉ mục thư mục Markdown (#165): chứa tiêu đề ghi chú. File trong thư mục do renderer quyết (md-folder 'wipe') trước bước này
    resetMdFolder();
    await forgetPopupPlace();
    return gone;
  });

  // Kết nối nhà cung cấp đám mây: gọi API ở đây, quy tắc lưu key nằm ở ai-connect.ts.
  ipcMain.handle('tawny:ai-connect', async (e, provider: unknown, newKey?: unknown) => {
    if (!isAppUrl(e.senderFrame?.url || '')) throw new Error('Not allowed');
    return connect(provider, newKey, {
      listModels: (id, key) => listModels(id, key, (url, init) => net.fetch(url, init)),
      readKey: storedKey,
      saveKey,
      canEncrypt: () => safeStorage.isEncryptionAvailable(),
    });
  });

  // Tóm tắt và hỏi đáp qua nhà cung cấp đám mây: gọi API ở đây bằng key đã lưu (hoặc key renderer giữ khi máy không mã hoá được).
  // Từng mẩu văn bản gửi về qua tawny:ai-chat-text; kết quả không bao giờ chứa key.
  const chats = new Map<string, AbortController>();
  ipcMain.handle('tawny:ai-chat', async (e, id: number, raw: unknown, fresh?: unknown) => {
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
        onText: piece => { if (!e.sender.isDestroyed()) e.sender.send('tawny:ai-chat-text', id, piece); },
        // Máy chủ quá tải, đang chờ gọi lại: renderer hiện "Đang thử lại…" ở hộp tiến trình
        onRetry: ({ attempt, max }) => { if (!e.sender.isDestroyed()) e.sender.send('tawny:ai-chat-retry', id, attempt, max); },
      });
    } finally { chats.delete(job); }
  });
  ipcMain.on('tawny:ai-chat-abort', (e, id: number) => { chats.get(`${e.sender.id}:${id}`)?.abort(); });
  app.on('render-process-gone', (_e, wc) => stopJobsOf(chats, wc.id, c => c.abort()));
}

/* ---------- Menu ứng dụng (electron/app-menu.ts): bản build không có Reload/Force Reload (⌘R, F5 không tải lại giữa lúc ghi) ---------- */
const GUIDE_URL = { vi: 'https://github.com/quangphung218/tawny/blob/main/docs/huong-dan-su-dung.md', en: 'https://github.com/quangphung218/tawny/blob/main/docs/user-guide.md' };
let menuKey = '';
// Cửa sổ chính đang mở một ghi chú (#177): renderer báo qua tawny:menu-context lúc khởi động và mỗi lần đổi màn
let menuNote = false;
function setupMenu() {
  const rec = { active: trayRecording(), paused: trayPaused() };
  // Đồng hồ ghi báo mỗi giây: chỉ dựng lại khi trạng thái, ghi chú đang mở hay ngôn ngữ đổi
  const key = JSON.stringify([rec, menuNote, getMainLocale()]); if (key === menuKey) return; menuKey = key;
  Menu.setApplicationMenu(Menu.buildFromTemplate(appMenuTemplate({
    mac: IS_MAC, dev: !!DEV_URL, rec, note: menuNote, t,
    run: a => {
      // Lệnh cần cửa sổ (ghi âm, Cài đặt…): cửa sổ đang ẩn thì hiện trước
      showMainWindow();
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('tawny:menu-action', a);
    },
    openGuide: () => { void shell.openExternal(GUIDE_URL[getMainLocale()]); },
  })));
}

/** Menu chuột phải: ô nhập có Cắt/Sao chép/Dán và gợi ý chính tả; chữ đang chọn ngoài ô nhập có Sao chép (#90) */
function setupContextMenu(win: BrowserWindow) {
  win.webContents.on('context-menu', (_e, p) => {
    const items = contextMenuTemplate(p, win.webContents, t);
    if (items.length) Menu.buildFromTemplate(items).popup({ window: win });
  });
}

/* ---------- Cửa sổ ---------- */
let mainWindow: BrowserWindow | null = null;
// Bật trong before-quit (⌘Q, Thoát, app.quit() của Playwright): cửa sổ đóng thật thay vì ẩn
let quitting = false;
/* Thoát luôn xong trong QUIT_LIMIT_MS (#137, electron/window-life.ts createQuitDeadline): renderer không trả lời beforeunload hay một
   bước will-quit không xong thì ghi bước đang dừng vào userData/logs/quit.log rồi buộc thoát. Hạn đủ cho các bước chờ có sẵn:
   viết lại Local Storage (tối đa 5 giây) và tắt whisper-server (SIGTERM, 2 giây rồi SIGKILL). */
const QUIT_LIMIT_MS = 10_000;
/** Luồng chính đứng thì hạn trên không chạy: script ngoài app buộc thoát sau số giây này (electron/quit-guard.ts). Dài hơn hạn trên để app.exit kịp xong */
const QUIT_GUARD_S = 12;
const quitLogFile = () => path.join(app.getPath('userData'), 'logs', 'quit.log');
const quitDeadline = createQuitDeadline({
  ms: QUIT_LIMIT_MS,
  log(stage, ms) {
    const line = `${new Date().toISOString()} quit stalled ${ms} ms at: ${stage}; forcing exit`;
    console.error(`[tawny] ${line}`);
    mkdirSync(path.dirname(quitLogFile()), { recursive: true });
    appendFileSync(quitLogFile(), line + '\n');
  },
  flush: () => session.defaultSession.flushStorageData(),
  exit: () => app.exit(0),
  guard: stage => startQuitGuard({ seconds: QUIT_GUARD_S, log: quitLogFile(), stage, groups: ownGroups() }),
});
app.on('before-quit', () => { quitting = true; quitDeadline.arm('before-quit'); });
let willQuit = false;
app.on('will-quit', () => { willQuit = true; quitDeadline.stage('will-quit'); });
/** Đang đóng cửa sổ chính trước các cửa sổ khác: đóng xong thì gọi lại app.quit() */
let quitAfterMain = false;
/** app.quit() đóng mọi cửa sổ, và cửa sổ không có beforeunload (cửa sổ nổi, cửa sổ in PDF) đóng trước cửa sổ chính. GPU process không trả lời thì
    app đứng ngay ở cửa sổ đó, khi cửa sổ chính chưa lưu lần cuối và chưa hỏi Ở lại (#137). Vì vậy đóng cửa sổ chính trước.
    Đăng ký sau các listener before-quit khác: listener trước đã chặn (đang viết lại Local Storage) thì cửa sổ chính phải còn mở. */
function closeMainFirst(e: Electron.Event) {
  if (e.defaultPrevented || !mainWindow || mainWindow.isDestroyed() || BrowserWindow.getAllWindows().length < 2) return;
  e.preventDefault(); quitAfterMain = true;
  mainWindow.close();
}
app.on('quit', () => quitDeadline.quit(installsAtQuit()));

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
  // Người dùng đã nhìn cửa sổ: xoá số thông báo trên Dock (electron/notify.ts)
  win.on('focus', clearNotifyBadge);
  // backgroundThrottling: false giữ document.visibilityState = visible cả khi cửa sổ ẩn: báo renderer để dừng chuyển động lặp mãi (#70)
  const sendShown = () => { if (!win.webContents.isDestroyed()) win.webContents.send('tawny:window-shown', win.isVisible() && !win.isMinimized()); };
  for (const ev of ['show', 'hide', 'minimize', 'restore'] as const) win.on(ev as 'show', sendShown);
  win.webContents.on('did-finish-load', sendShown);
  // Cửa sổ nổi (#328) hiện lời thoại khi cửa sổ này mất focus hay ẩn. Đang ghi thì nạp trang popup trước, để hiện kịp
  const sendFront = (s: 'front' | 'blur' | 'hidden') => { if (s !== 'front' && trayRecording()) warmPopup(); if (!win.webContents.isDestroyed()) win.webContents.send('tawny:window-front', s); };
  const front = () => sendFront(!win.isVisible() || win.isMinimized() ? 'hidden' : win.isFocused() ? 'front' : 'blur');
  win.on('focus', () => sendFront('front'));
  // macOS: hộp thoại hệ thống hay cửa sổ in của chính Tawny cũng làm cửa sổ này mất focus, nên chờ tin cả app rời phía trước
  const left = () => { if (!win.isDestroyed()) sendFront(win.isVisible() && !win.isMinimized() ? 'blur' : 'hidden'); };
  if (IS_MAC) { app.on('did-resign-active', left); win.on('closed', () => app.off('did-resign-active', left)); } else win.on('blur', left);
  // macOS phát 'hide' cả khi cửa sổ chỉ bị che kín, rồi không phát nữa lúc ẩn thật: đọc trạng thái ở đây, và nút đóng tự báo (dưới)
  for (const ev of ['show', 'restore', 'hide', 'minimize'] as const) win.on(ev as 'show', front);
  win.webContents.on('did-finish-load', front);

  // Bấm đóng (nút đỏ, ⌘W) chỉ ẩn cửa sổ: renderer sống tiếp để ghi âm và phát hiện app họp không bị huỷ
  win.on('close', e => {
    if (!shouldHideOnClose({ quitting, platform: process.platform })) { quitDeadline.stage('closing main window (beforeunload)'); return; }
    e.preventDefault();
    // Ẩn cửa sổ toàn màn hình thì macOS để lại màn đen: thoát toàn màn hình trước
    const hide = () => { win.hide(); front(); };
    if (win.isFullScreen()) { win.once('leave-full-screen', hide); win.setFullScreen(false); }
    else hide();
  });
  /* quit.log phân biệt JavaScript của app với lời gọi của Chromium lúc đóng cửa sổ: "main window closed" là app đứng trong một listener closed;
     "destroying another window" và "main window closed (listeners done)" là đứng trong Chromium (GPU process không trả lời, #137).
     Microtask chạy sau mọi listener closed, kể cả listener gắn sau dòng này, và trước khi Chromium huỷ cửa sổ. */
  win.on('closed', () => {
    quitDeadline.stage('main window closed');
    queueMicrotask(() => { if (!willQuit) quitDeadline.stage('main window closed (listeners done)'); });
    if (mainWindow === win) {
      mainWindow = null;
      const destroying = () => quitDeadline.stage('destroying another window');
      destroyPopup(destroying); closeSharePdf(destroying);
      quitDeadline.stage('main window closed');
    }
    if (quitAfterMain) { quitAfterMain = false; app.quit(); }
  });

  // Không mở cửa sổ mới, không điều hướng ra ngoài app. Link http(s) mở bằng trình duyệt.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url) && !isAppUrl(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => { if (!isAppUrl(url)) e.preventDefault(); });
  setupContextMenu(win);

  // Thoát app khi đang ghi hay còn thứ chưa lưu được (#405; app chặn beforeunload): hỏi lại bằng hộp xác nhận của hệ điều hành (GA-24).
  win.webContents.on('will-prevent-unload', e => {
    // Hộp hỏi chờ người dùng bao lâu cũng được: dừng hạn chót. Hộp này cũng hiện khi tải lại trang hay đóng cửa sổ ngoài macOS:
    // chỉ đếm lại khi đang thoát thật
    const wasQuitting = quitting;
    quitDeadline.disarm();
    // Thoát từ menubar khi cửa sổ đang ẩn: hộp gắn vào cửa sổ ẩn có thể không hiện và app treo, nên hiện cửa sổ trước
    if (!win.isVisible()) {
      win.show(); win.focus();
      if (IS_MAC) app.focus({ steal: true });
    }
    const ask = closeQuestion(trayRecording());
    const choice = dialog.showMessageBoxSync(win, {
      type: 'warning', buttons: [t('closeRec.stay'), t('closeRec.close')], defaultId: 0, cancelId: 0,
      message: t(ask.message), detail: ask.detail.map(k => t(k)).join(' '),
    });
    if (choice === 1) { e.preventDefault(); if (wasQuitting) quitDeadline.arm('closing main window (after quit question)'); } // bỏ qua beforeunload, cho đóng
    else quitting = quitAfterMain = false; // Ở lại: huỷ thoát, lần bấm đóng sau lại chỉ ẩn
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
// Trang nạp lại sau crash đọc một lần qua tawny:crash-notice (preload), rồi báo bằng toast
const notice = crashNotice();
// Người dùng đã chọn Tải lại ở hộp "không phản hồi": lần crash do forcefullyCrashRenderer tải lại luôn, không hỏi thêm
let reloadChosen = false;
let hangAsk: AbortController | null = null;

function onRendererGone(win: BrowserWindow, d: Electron.RenderProcessGoneDetails) {
  if (d.reason === 'clean-exit' || quitting || win.isDestroyed()) return;
  hangAsk?.abort();
  const recording = trayRecording();
  console.error(`[tawny] renderer gone (${d.reason}, code ${d.exitCode})${recording ? ' while recording' : ''}`);
  // Renderer đã mất: icon menubar và phím tắt không còn coi là đang ghi; không còn ghi chú nào đang mở (#177)
  forgetUnsaved(); setTrayState({ active: false }); translateRec(false); void stopTranslate(); syncShotShortcut(); menuNote = false; setupMenu();
  // Cửa sổ nổi không tự ẩn lúc đang ghi (#288): bản ghi của trang này đã dừng
  closeMeetingNotice(); hidePopup();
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
  // Gọi đồng bộ lúc preload chạy, như tawny:whisper: null nếu lần nạp này không phải sau crash
  ipcMain.on('tawny:crash-notice', e => { e.returnValue = isAppUrl(e.senderFrame?.url || '') ? notice.take() : null; });
}

/* ---------- whisper.cpp đóng gói: chọn cổng trước khi mở cửa sổ để preload có sẵn địa chỉ; server chạy khi có request (#88) ---------- */
function setupWhisper() {
  // Gọi đồng bộ (sendSync) lúc preload chạy: rỗng nếu app không có whisper.cpp. log là đường dẫn thật trong userData.
  ipcMain.on('tawny:whisper', e => { e.returnValue = isAppUrl(e.senderFrame?.url || '') && whisperEndpoint() ? { endpoint: whisperEndpoint(), log: whisperLogFile() } : null; });
  // Chạy sẵn server trước /inference để renderer báo "Đang nạp model…" trong lúc chờ
  ipcMain.handle('tawny:whisper-start', e => (isAppUrl(e.senderFrame?.url || '') ? warmWhisper() : false));
  // Thoát app thì tắt server, chờ nó thoát hẳn rồi mới thoát tiếp
  let stopped = false;
  app.on('will-quit', e => {
    if (stopped || !(whisperRunning() || liveWhisperRunning() || translateRunning())) { killWhisperNow(); killLiveWhisperNow(); killTranslateNow(); return; }
    e.preventDefault();
    Promise.all([stopWhisper(), stopLiveWhisper(), quitTranslate()]).finally(() => { stopped = true; setImmediate(() => app.quit()); });
  });
  process.on('exit', () => { killWhisperNow(); killLiveWhisperNow(); killTranslateNow(); });
  // Server còn chạy từ lần app bị tắt đột ngột (#400): dừng trước khi chọn cổng
  return stopLeftServers().then(prepareWhisper).catch(() => '');
}

// Instance thứ hai: đang thoát, không mở cửa sổ, tray hay phím tắt
if (primary) app.whenReady().then(async () => {
  // Chạy bằng electron:dev thì Dock hiện icon của Electron, thay bằng icon Tawny.
  if (DEV_URL && IS_MAC && existsSync(ICON)) app.dock?.setIcon(ICON);
  serveApp();
  setupPermissions();
  setupHttp();
  setupSecrets();
  setupMenu();
  setupCrashNotice();
  // Cập nhật qua GitHub Releases (electron/updater.ts): kiểm sau 30 giây rồi mỗi 6 giờ; đang ghi âm thì không khởi động lại
  setupUpdater({ isAppUrl, recording: trayRecording, unsaved: hasUnsaved, saving: isSaving, window: () => mainWindow });
  // Âm thanh của máy qua tawny-helper; app thoát thì tắt helper
  setupSystemAudio(isAppUrl);
  app.on('will-quit', killSystemAudioNow);
  process.on('exit', killSystemAudioNow);
  // Lịch trên máy Mac qua tawny-helper events
  setupCalendar(isAppUrl);
  setupReminders(isAppUrl);
  // App họp đang dùng micro qua tawny-helper mic-users --watch
  setupMeetingDetect(isAppUrl);
  app.on('will-quit', killMeetingDetectNow);
  process.on('exit', killMeetingDetectNow);
  // Tách người nói bằng binary sherpa-onnx (tiến trình con); app thoát thì dừng việc đang chạy, xoá file tạm
  setupVoices(isAppUrl);
  setupDiarize(isAppUrl, hearSpeakers);
  app.on('will-quit', killDiarizeNow);
  process.on('exit', killDiarizeNow);
  // Giải mã file nhập theo luồng qua tawny-helper decode (#224); app thoát thì tắt helper, xoá file tạm (đồng bộ).
  // Không dọn ở before-quit: lần thoát còn huỷ được sau đó (hộp "đang ghi, vẫn thoát?", chọn Ở lại) và job phải chạy tiếp.
  // will-quit chỉ chạy khi mọi cửa sổ đã đóng, renderer không còn gọi decode-end
  setupAudioDecode(isAppUrl);
  app.on('will-quit', killDecodeNow);
  process.on('exit', killDecodeNow);
  // Đọc chữ trong ảnh chụp qua tawny-helper ocr (#265)
  setupOcr(isAppUrl);
  app.on('will-quit', killOcrNow);
  process.on('exit', killOcrNow);
  // Agent CLI trên máy (#55): dò CLI lúc mục Agent cần lần đầu, không lúc mở app; app thoát thì dừng agent đang chạy
  setupAgents(isAppUrl);
  setupMdFolder(isAppUrl);
  setupSharePdf(isAppUrl);
  // Thoát giữa lần ghi thư mục Markdown (#216): lưu chỉ mục, xoá file tạm (đồng bộ, vài ms; trong hạn QUIT_LIMIT_MS)
  app.on('before-quit', flushMdFolder);
  // Lần nữa ở will-quit (#291): file tạm có open() còn chờ trong threadpool lúc before-quit chỉ hiện ra sau đó
  app.on('will-quit', flushMdFolder);
  // Thư mục nhập tự động (#157): theo dõi thư mục người dùng chọn, đưa file ghi âm mới cho renderer
  setupInbox({ isAppUrl, window: () => mainWindow });
  app.on('before-quit', closeMainFirst);
  app.on('will-quit', stopInbox);
  await setupWhisper();
  // Dịch trực tiếp (#287): llama-server chỉ chạy lúc ghi có bật dịch
  await setupTranslate(isAppUrl, translateModelFile);
  setupWhisperModels(isAppUrl);
  // Model tách người nói tải theo nhu cầu (#56); lượt tải dở người dùng đã bấm thì tải tiếp
  setupDiarizeModels(isAppUrl, diarizeRoot);
  // Báo xử lý nền xong khi cửa sổ ẩn (#76); file mở từ Finder/Dock (#75). Đăng ký trước khi tạo cửa sổ: trang báo sẵn sàng ngay lúc nạp
  setupNotify({ isAppUrl, window: () => mainWindow, show: showMainWindow });
  setupOpenFiles({ isAppUrl, show: showMainWindow });
  mainWindow = createWindow();
  // Bấm icon trên Dock: hiện lại cửa sổ đang ẩn, không tạo cửa sổ thứ hai
  app.on('activate', showMainWindow);
  // Máy ngủ/thức: renderer tự dừng ghi khi máy ngủ
  const sendPower = (ev: 'suspend' | 'resume') => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('tawny:power', ev); };
  powerMonitor.on('suspend', () => sendPower('suspend'));
  powerMonitor.on('resume', () => sendPower('resume'));
  setupTray();
  setupPopup();
  setupGlobalShortcut();
  setupLocale();
});

/* ---------- Cửa sổ nổi đi cùng cuộc họp (electron/meeting-popup.ts) ---------- */
const popupAct = (a: PopupAction) => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('tawny:popup-action', a); };
/** Thẻ không nhận focus nên dùng phím tắt toàn cục: phím ghi là Ghi lại, CARD_DISMISS_ACCELERATOR là Bỏ qua */
const cardDismissKey = createShotShortcut(() => { if (popupCardShown()) popupAct('dismiss'); }, CARD_DISMISS_ACCELERATOR);
app.on('will-quit', () => cardDismissKey.dispose());
function recordFromCardKey(): boolean {
  if (!popupCardShown()) return false;
  popupHold(); popupAct('rec'); return true;
}
function setupPopup() {
  const act = popupAct;
  setupMeetingPopup({
    url: DEV_URL ? new URL('popup.html', DEV_URL).toString() : `${APP_ORIGIN}/popup.html`,
    preload: path.join(import.meta.dirname, 'popup-preload.js'),
    placeFile: path.join(app.getPath('userData'), 'popup-place.json'),
    // Kết quả tự ẩn không phải là câu trả lời cho thông báo hỏi ghi đang chờ của cuộc họp sau
    onTimeout: result => act(result ? 'later' : 'timeout'),
    onCard: on => cardDismissKey.sync(on, recordShortcut ? recordShortcut.state().accelerator : null),
  });
  // Chỉ cửa sổ chính được hiện/ẩn popup (isAppUrl đã loại popup.html, so thêm webContents cho chắc)
  const fromMain = (e: Electron.IpcMainEvent) => isAppUrl(e.senderFrame?.url || '') && !isPopupSender(e.sender);
  ipcMain.on('tawny:popup-show', (e, view: unknown) => { if (!fromMain(e)) return; if ((view as { kind?: unknown } | null)?.kind !== 'after') closeMeetingNotice(); showPopup(view); });
  ipcMain.on('tawny:popup-live', (e, v: unknown) => { if (fromMain(e)) popupLive(v); });
  ipcMain.on('tawny:popup-lines', (e, v: unknown) => { if (fromMain(e)) popupLines(v); });
  // null: chỉ gỡ thông báo hỏi ghi, cửa sổ nổi giữ nguyên
  ipcMain.on('tawny:popup-notice', (e, n: unknown) => { if (!fromMain(e)) return; if (n === null) { closeMeetingNotice(); return; } if (popupCardShown()) hidePopup(); showMeetingNotice(n, { act, open: showMainWindow }); });
  ipcMain.on('tawny:popup-main', e => { if (fromMain(e)) showMainWindow(); });
  ipcMain.on('tawny:popup-hide', e => { if (fromMain(e)) hidePopup(); });
  // Tin từ trang popup: chỉ nhận từ đúng webContents của popup
  ipcMain.on('tawny:popup-size', (e, r: unknown) => { if (isPopupSender(e.sender)) popupResize(r); });
  ipcMain.on('tawny:popup-drag', (e, d: unknown) => { if (isPopupSender(e.sender)) popupDrag(d); });
  ipcMain.on('tawny:popup-hover', (e, on: unknown) => { if (isPopupSender(e.sender)) popupHover(on); });
  ipcMain.on('tawny:popup-act', (e, a: unknown) => {
    if (!isPopupSender(e.sender) || !isPopupAction(a)) return;
    // Ghi lại, Luôn ghi: thẻ đứng yên, cửa sổ chính báo khi bắt đầu ghi hoặc khi cần hiện cửa sổ (tawny:popup-main)
    if (a === 'rec' || a === 'always') popupHold();
    if (a === 'open') showMainWindow();
    act(a);
  });
}

/* ---------- Icon menubar (macOS): trạng thái ghi từ renderer, mục đã bấm gửi lại cửa sổ chính ---------- */
function setupTray() {
  // Menu Ghi âm đổi nhãn theo cùng trạng thái (setupMenu tự bỏ qua khi chỉ đồng hồ đổi)
  ipcMain.on('tawny:rec-state', (e, s: unknown) => { if (isAppUrl(e.senderFrame?.url || '')) { setTrayState(s); translateRec(trayRecording()); syncShotShortcut(); setupMenu(); } });
  // electron:dev không có dist/ mới nhất: lấy thẳng public/tray
  const iconDir = DEV_URL ? path.join(app.getAppPath(), 'public', 'tray') : path.join(WEB_ROOT, 'tray');
  createTray({
    iconDir,
    showMain: showMainWindow,
    onAction(a: TrayAction) {
      // Bắt đầu ghi cần cửa sổ (hộp xin quyền micro, màn ghi chú) nên hiện cửa sổ trước
      if (a === 'start' || a === 'open') showMainWindow();
      if (a === 'rec' || a === 'always') popupHold();
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('tawny:tray-action', a);
    },
  });
}
/* ---------- Ngôn ngữ giao diện (electron/i18n.ts): renderer báo lúc khởi động và mỗi lần đổi ở Cài đặt ---------- */
function setupLocale() {
  // Chỉ cửa sổ chính (isAppUrl đã loại popup.html, so thêm webContents cho chắc), chỉ 'en' | 'vi'
  ipcMain.on('tawny:set-locale', (e, l: unknown) => {
    if (!isAppUrl(e.senderFrame?.url || '') || isPopupSender(e.sender)) return;
    setMainLocale(l);
  });
  // Đổi ngôn ngữ: dựng lại menu menubar, menu ứng dụng và vẽ lại popup họp đang mở
  onMainLocaleChange(() => { refreshTray(); refreshPopup(); setupMenu(); });
  // Ghi chú đang mở (#177): chỉ cửa sổ chính, như tawny:set-locale (popup không đổi được menu)
  ipcMain.on('tawny:menu-context', (e, raw: unknown) => {
    if (!isAppUrl(e.senderFrame?.url || '') || isPopupSender(e.sender)) return;
    menuNote = !!raw && typeof raw === 'object' && (raw as { note?: unknown }).note === true;
    setupMenu();
  });
}

/* ---------- Phím chụp màn hình khi đang ghi (#58, electron/shortcut.ts createShotShortcut) ---------- */
const shotShortcut = createShotShortcut(() => { void takeShot(); });
app.on('will-quit', () => shotShortcut.dispose());
/** Gọi sau mỗi lần trạng thái ghi của tray đổi (rec-state, renderer mất) */
function syncShotShortcut() {
  captureChoice.sync(trayRecording());
  shotShortcut.sync(trayRecording(), recordShortcut ? recordShortcut.state().accelerator : null);
}
async function takeShot() {
  if (!trayRecording() || !mainWindow || mainWindow.isDestroyed()) return;
  const r = await captureShot({
    screenAccess,
    primarySize: () => { const d = displays.getPrimaryDisplay(); return { width: Math.round(d.size.width * d.scaleFactor), height: Math.round(d.size.height * d.scaleFactor) }; },
    chosen: captureChoice.get,
    sources: (size, withWindows) => desktopCapturer.getSources({ types: withWindows ? ['screen', 'window'] : ['screen'], thumbnailSize: size }),
  });
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('tawny:shot-taken', r);
}

/* ---------- Phím tắt toàn cục bắt đầu/dừng ghi (electron/shortcut.ts): renderer quyết bắt đầu hay dừng ---------- */
let recordShortcut: ShortcutController | null = null;
function setupGlobalShortcut() {
  recordShortcut = setupShortcut(isAppUrl, () => onShortcutPress({
    card: recordFromCardKey,
    recording: trayRecording,
    showWindow: showMainWindow,
    send: () => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('tawny:shortcut-toggle'); },
  }));
}
app.on('window-all-closed', () => { if (!IS_MAC) app.quit(); });
