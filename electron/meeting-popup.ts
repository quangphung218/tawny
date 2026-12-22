import { BrowserWindow, screen, type WebContents } from 'electron';
import { getMainLocale } from './i18n.js';

/* Cửa sổ nổi khi vào họp (#288): thẻ mời ghi (app họp bật micro, cuộc họp trong lịch bắt đầu), rồi thanh ghi gọn ở đúng chỗ đó.
   Cửa sổ panel trên macOS: nổi trên app toàn màn hình, hiện ở mọi Space, không nhận focus bàn phím kể cả khi bấm nút
   (focusable: false), không có trong ảnh chụp và chia sẻ màn hình (setContentProtection).
   Cửa sổ chính gửi nội dung qua tawny:popup-show; trang popup (popup.html, src/popup/main.ts) báo chiều cao thật,
   rê chuột và nút bấm qua electron/popup-preload.ts. Thẻ tự ẩn sau AUTO_HIDE_MS, tạm dừng khi rê chuột; thanh ghi gọn không tự ẩn. */

/** Nội dung cửa sổ chính gửi; khớp PopupView, PopupLive ở src/platform/bridge.ts */
export type PopupView =
  | { kind: 'card'; app: string; title: string; start: string; people: number; always: boolean; theme: 'light' | 'dark' }
  | { kind: 'bar'; title: string; other: string; quiet: boolean; remind: boolean; end: string; theme: 'light' | 'dark' };
export interface PopupLive { seconds: number; paused: boolean; mic: number; sys: number }
export type PopupAction = 'rec' | 'dismiss' | 'always' | 'ask' | 'stop' | 'keep' | 'timeout' | 'fallback';
export interface Rect { x: number; y: number; width: number; height: number }

/** Rộng thêm phần đệm cho bóng lệch của thẻ; cao lấy theo trang popup báo */
export const POPUP_W = 402;
const MIN_H = 60, MAX_H = 400, DEFAULT_H = 170;
/** Không chạm 25% dưới màn hình: chỗ app họp đặt nút điều khiển */
const MAX_BOTTOM = 0.75;
export const POPUP_MARGIN = 12;
export const AUTO_HIDE_MS = 10_000;
// Đợi hiệu ứng mờ ra của trang popup rồi mới ẩn cửa sổ
const LEAVE_MS = 180;

/** Góc phải trên vùng làm việc (trừ menubar, Dock), cách mép POPUP_MARGIN, nằm trọn trong MAX_BOTTOM phía trên */
export function popupBounds(workArea: Rect, size: { width: number; height: number }): Rect {
  const width = Math.round(size.width);
  const height = Math.min(Math.round(size.height), Math.floor(workArea.height * MAX_BOTTOM) - POPUP_MARGIN);
  return { x: Math.round(workArea.x + workArea.width - width - POPUP_MARGIN), y: Math.round(workArea.y + POPUP_MARGIN), width, height };
}

/** Chiều cao trang popup báo; sai kiểu thì giữ mặc định, quá giới hạn thì kẹp lại */
export function popupHeight(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return DEFAULT_H;
  return Math.min(MAX_H, Math.max(MIN_H, Math.ceil(raw)));
}

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
const unit = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);
const count = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.floor(v)) : 0);
/** Nội dung từ renderer: sai kiểu, hay thẻ thiếu cả tên app lẫn tên cuộc họp, thì null */
export function parsePopupView(raw: unknown): PopupView | null {
  if (!raw || typeof raw !== 'object') return null;
  const c = raw as Record<string, unknown>;
  const theme = c.theme === 'dark' ? 'dark' as const : 'light' as const;
  const title = str(c.title, 120).trim();
  if (c.kind === 'card') {
    const app = str(c.app, 80).trim(); if (!app && !title) return null;
    return { kind: 'card', app, title, start: str(c.start, 10), people: count(c.people), always: c.always === true && !!app, theme };
  }
  if (c.kind === 'bar') return { kind: 'bar', title, other: str(c.other, 10), quiet: c.quiet === true, remind: c.remind === true, end: str(c.end, 80).trim(), theme };
  return null;
}
export function parsePopupLive(raw: unknown): PopupLive | null {
  if (!raw || typeof raw !== 'object') return null;
  const c = raw as Record<string, unknown>;
  return { seconds: count(c.seconds), paused: c.paused === true, mic: unit(c.mic), sys: unit(c.sys) };
}

const ACTIONS = new Set<unknown>(['rec', 'dismiss', 'always', 'ask', 'stop', 'keep'] satisfies PopupAction[]);
/** Nút trên trang popup; 'timeout' do tiến trình chính gửi nên không nhận từ trang */
export const isPopupAction = (a: unknown): a is PopupAction => ACTIONS.has(a);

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
let opts: { url: string; preload: string; onTimeout: () => void } | null = null;
let loaded = false;
let card: PopupView | null = null;
// Đã gửi nội dung, chờ trang báo chiều cao để đặt vị trí rồi mới hiện
let waitingSize = false;
let leaveTimer: ReturnType<typeof setTimeout> | null = null;
// Vùng làm việc của màn hình đang dùng, chọn lúc showPopup để popup không nhảy màn khi trang báo lại chiều cao
let area: Rect | null = null;
const timer = autoHideTimer(AUTO_HIDE_MS, () => { hidePopup(); opts?.onTimeout(); });

/** Gọi một lần sau app ready: địa chỉ popup.html và preload; onTimeout: thẻ vừa tự ẩn. Cửa sổ chỉ tạo khi hiện lần đầu */
export function setupMeetingPopup(o: { url: string; preload: string; onTimeout: () => void }) { opts = o; }

function ensureWindow() {
  if (win && !win.isDestroyed()) return win;
  if (!opts) return null;
  const IS_MAC = process.platform === 'darwin';
  win = new BrowserWindow({
    width: POPUP_W, height: DEFAULT_H, show: false, frame: false, resizable: false, movable: false,
    minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true,
    transparent: true, backgroundColor: '#00000000', hasShadow: false,
    alwaysOnTop: true,
    // Bấm nút không lấy focus bàn phím của app họp; bấm lần đầu có tác dụng ngay dù cửa sổ không active
    focusable: false, acceptFirstMouse: true,
    ...(IS_MAC ? { type: 'panel' } : {}),
    webPreferences: {
      preload: opts.preload,
      contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true,
      // Popup ẩn sau lưng app họp vẫn đếm hiệu ứng đúng nhịp
      backgroundThrottling: false,
    },
  });
  win.setAlwaysOnTop(true, 'floating');
  // Không hiện trong ảnh chụp và chia sẻ màn hình (macOS, Windows; Linux không hỗ trợ)
  win.setContentProtection(true);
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
function send() { if (win && !win.isDestroyed() && card) win.webContents.send('tawny:popup-show', { ...card, locale: getMainLocale() }); }

/** Đổi ngôn ngữ: popup đang có thẻ thì gửi lại thẻ để vẽ lại chữ (trang báo lại chiều cao, khung tự khớp) */
export function refreshPopup() { if (card && loaded) send(); }

/** Hiện ở góc phải trên màn hình đang dùng mà không lấy focus; đang hiện thì thay nội dung. Thẻ thì đếm lại giờ tự ẩn */
export function showPopup(raw: unknown) {
  const c = parsePopupView(raw); if (!c) return false;
  const w = ensureWindow(); if (!w) return false;
  if (leaveTimer) { clearTimeout(leaveTimer); leaveTimer = null; }
  // Đang hiện thì ở lại màn hình đó: thẻ đổi tại chỗ thành thanh ghi, thanh ghi không nhảy theo con trỏ
  card = c; waitingSize = true; area = w.isVisible() ? screen.getDisplayMatching(w.getBounds()).workArea : activeWorkArea();
  if (c.kind === 'bar') timer.stop();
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
  if (card.kind === 'card') timer.start();
}

/** Đồng hồ và mức âm của thanh ghi gọn */
export function popupLive(raw: unknown) {
  const v = parsePopupLive(raw);
  if (v && loaded && card?.kind === 'bar' && win && !win.isDestroyed()) win.webContents.send('tawny:popup-live', v);
}

/** Đã bấm Ghi lại: giữ thẻ đứng yên tới khi thanh ghi gọn thay vào hoặc cửa sổ chính báo ẩn */
export function popupHold() { timer.stop(); }

/** Rê chuột vào thẻ thì tạm dừng tự ẩn, rời ra thì đếm lại */
export function popupHover(on: unknown) { timer.hover(on === true); }

/** Ẩn thẻ: trang popup mờ ra rồi mới ẩn cửa sổ */
export function hidePopup() {
  timer.stop(); card = null; waitingSize = false;
  if (!win || win.isDestroyed() || !win.isVisible() || leaveTimer) return;
  win.webContents.send('tawny:popup-leave');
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
