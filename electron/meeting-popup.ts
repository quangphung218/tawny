import { BrowserWindow, screen, type WebContents } from 'electron';
import { getMainLocale } from './i18n.js';

/* Popup nổi kiểu Granola mời ghi âm khi phát hiện cuộc họp (app họp bật micro, lịch họp tới giờ).
   Cửa sổ panel trên macOS: nổi trên app toàn màn hình, hiện ở mọi Space, showInactive nên không giành focus của Zoom.
   Cửa sổ chính gửi thẻ qua cu-not:popup-show; trang popup (popup.html, src/popup/main.ts) báo chiều cao thật,
   rê chuột và nút bấm qua electron/popup-preload.ts. Tự ẩn sau AUTO_HIDE_MS, tạm dừng khi rê chuột. */

/** Thẻ cửa sổ chính gửi; khớp PopupCard ở src/platform/bridge.ts */
export type PopupCard =
  | { kind: 'app'; app: string; short: string; consent: boolean; theme: 'light' | 'dark' }
  | { kind: 'cal'; title: string; start: string; left: number; consent: boolean; theme: 'light' | 'dark' };
export type PopupAction = 'rec' | 'dismiss' | 'mute';
export interface Rect { x: number; y: number; width: number; height: number }

/** Rộng thêm phần đệm cho bóng lệch của thẻ; cao lấy theo trang popup báo */
export const POPUP_W = 376;
const MIN_H = 80, MAX_H = 400, DEFAULT_H = 132;
export const POPUP_MARGIN = 12;
export const AUTO_HIDE_MS = 15_000;
// Đợi hiệu ứng mờ ra của trang popup rồi mới ẩn cửa sổ
const LEAVE_MS = 180;

/** Góc phải trên vùng làm việc (trừ menubar, Dock), cách mép POPUP_MARGIN */
export function popupBounds(workArea: Rect, size: { width: number; height: number }): Rect {
  const width = Math.round(size.width), height = Math.round(size.height);
  return { x: Math.round(workArea.x + workArea.width - width - POPUP_MARGIN), y: Math.round(workArea.y + POPUP_MARGIN), width, height };
}

/** Chiều cao trang popup báo; sai kiểu thì giữ mặc định, quá giới hạn thì kẹp lại */
export function popupHeight(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return DEFAULT_H;
  return Math.min(MAX_H, Math.max(MIN_H, Math.ceil(raw)));
}

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
/** Thẻ từ renderer: sai kiểu hay thiếu tên app/tiêu đề thì null */
export function parsePopupCard(raw: unknown): PopupCard | null {
  if (!raw || typeof raw !== 'object') return null;
  const c = raw as Record<string, unknown>;
  const base = { consent: c.consent === true, theme: c.theme === 'dark' ? 'dark' as const : 'light' as const };
  if (c.kind === 'app') {
    const app = str(c.app, 80).trim(); if (!app) return null;
    return { kind: 'app', app, short: str(c.short, 80).trim() || app, ...base };
  }
  if (c.kind === 'cal') {
    const title = str(c.title, 120).trim(); if (!title) return null;
    const left = typeof c.left === 'number' && Number.isFinite(c.left) ? Math.max(0, Math.round(c.left)) : 0;
    return { kind: 'cal', title, start: str(c.start, 10), left, ...base };
  }
  return null;
}

export const isPopupAction = (a: unknown): a is PopupAction => a === 'rec' || a === 'dismiss' || a === 'mute';

/** Hẹn giờ tự ẩn: start() đếm lại từ đầu, hover(true) tạm dừng, hover(false) đếm lại đủ ms, stop() huỷ hẳn */
export function autoHideTimer(ms: number, onHide: () => void) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let running = false;
  const clear = () => { if (timer) { clearTimeout(timer); timer = null; } };
  const arm = () => { clear(); timer = setTimeout(() => { timer = null; running = false; onHide(); }, ms); };
  return {
    start() { running = true; arm(); },
    hover(on: boolean) { if (!running) return; if (on) clear(); else arm(); },
    stop() { running = false; clear(); },
    get pending() { return timer !== null; },
  };
}

/* ---------- Cửa sổ ---------- */
let win: BrowserWindow | null = null;
let opts: { url: string; preload: string } | null = null;
let loaded = false;
let card: PopupCard | null = null;
// Đã gửi thẻ, chờ trang báo chiều cao để đặt vị trí rồi mới hiện
let waitingSize = false;
let leaveTimer: ReturnType<typeof setTimeout> | null = null;
// Vùng làm việc của màn hình đang dùng, chọn lúc showPopup để popup không nhảy màn khi trang báo lại chiều cao
let area: Rect | null = null;
const timer = autoHideTimer(AUTO_HIDE_MS, () => hidePopup());

/** Gọi một lần sau app ready: địa chỉ popup.html và preload; cửa sổ chỉ tạo khi hiện lần đầu */
export function setupMeetingPopup(o: { url: string; preload: string }) { opts = o; }

function ensureWindow() {
  if (win && !win.isDestroyed()) return win;
  if (!opts) return null;
  const IS_MAC = process.platform === 'darwin';
  win = new BrowserWindow({
    width: POPUP_W, height: DEFAULT_H, show: false, frame: false, resizable: false, movable: false,
    minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true,
    transparent: true, backgroundColor: '#00000000', hasShadow: false,
    alwaysOnTop: true,
    ...(IS_MAC ? { type: 'panel' } : {}),
    webPreferences: {
      preload: opts.preload,
      contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true,
      // Popup ẩn sau lưng app họp vẫn đếm hiệu ứng đúng nhịp
      backgroundThrottling: false,
    },
  });
  win.setAlwaysOnTop(true, 'floating');
  // panel đã tự ở mọi Space; skipTransformProcessType để Dock không nháy khi gọi
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
  loaded = false;
  const w = win;
  w.webContents.on('did-finish-load', () => { loaded = true; if (card && waitingSize) send(); });
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  w.webContents.on('will-navigate', e => e.preventDefault());
  w.on('closed', () => { if (win === w) { win = null; loaded = false; waitingSize = false; timer.stop(); } });
  w.loadURL(opts.url);
  return w;
}

/** Màn hình có con trỏ chuột: người họp trên màn phụ vẫn thấy popup */
const activeWorkArea = (): Rect => screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;

// Thẻ kèm ngôn ngữ giao diện: trang popup không có state của app nên lấy ngôn ngữ từ đây
function send() { if (win && !win.isDestroyed() && card) win.webContents.send('cu-not:popup-show', { ...card, locale: getMainLocale() }); }

/** Đổi ngôn ngữ: popup đang có thẻ thì gửi lại thẻ để vẽ lại chữ (trang báo lại chiều cao, khung tự khớp) */
export function refreshPopup() { if (card && loaded) send(); }

/** Hiện thẻ ở góc phải trên màn hình đang dùng mà không lấy focus; đang hiện thì thay nội dung và đếm lại giờ tự ẩn */
export function showPopup(raw: unknown) {
  const c = parsePopupCard(raw); if (!c) return false;
  const w = ensureWindow(); if (!w) return false;
  if (leaveTimer) { clearTimeout(leaveTimer); leaveTimer = null; }
  card = c; waitingSize = true; area = activeWorkArea();
  if (loaded) send();
  return true;
}

/** Trang popup báo chiều cao thật sau khi vẽ: đặt lại khung, lần đầu sau showPopup thì hiện */
export function popupResize(raw: unknown) {
  if (!win || win.isDestroyed()) return;
  const b = popupBounds(area ?? activeWorkArea(), { width: POPUP_W, height: popupHeight(raw) });
  win.setBounds(b);
  if (!waitingSize || !card) return;
  waitingSize = false;
  win.showInactive();
  timer.start();
}

/** Rê chuột vào thẻ thì tạm dừng tự ẩn, rời ra thì đếm lại */
export function popupHover(on: unknown) { timer.hover(on === true); }

/** Ẩn thẻ: trang popup mờ ra rồi mới ẩn cửa sổ */
export function hidePopup() {
  timer.stop(); card = null; waitingSize = false;
  if (!win || win.isDestroyed() || !win.isVisible() || leaveTimer) return;
  win.webContents.send('cu-not:popup-leave');
  const w = win;
  leaveTimer = setTimeout(() => { leaveTimer = null; if (!w.isDestroyed() && !card) w.hide(); }, LEAVE_MS);
}

/** Tin chỉ nhận từ đúng trang popup */
export function isPopupSender(wc: WebContents) { return !!win && !win.isDestroyed() && wc === win.webContents; }

/** Cửa sổ chính đóng hẳn: huỷ popup để app thoát được khi đóng cửa sổ cuối (Windows, Linux) */
export function destroyPopup() {
  timer.stop(); card = null; waitingSize = false;
  if (leaveTimer) { clearTimeout(leaveTimer); leaveTimer = null; }
  if (win && !win.isDestroyed()) win.destroy();
  win = null;
}
