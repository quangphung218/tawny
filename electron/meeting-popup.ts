import { BrowserWindow, screen, type WebContents } from 'electron';
import { getMainLocale } from './i18n.js';
import { type Corner, type DisplayInfo, findDisplay, nearestCorner, PAD, panelHeight, type Place, placeOf, readPlace, type Rect, SHEET_W, windowBounds, writePlace } from './popup-place.js';

/* Cửa sổ nổi đi cùng cuộc họp (#288, #328): hỏi ghi, lời thoại trực tiếp lúc đang ghi, câu hỏi kết thúc, rồi kết quả biên bản.
   Một cửa sổ trong suốt cỡ cố định; trang popup (popup.html, src/popup/main.ts) vẽ một tờ giấy bên trong và đổi cỡ tờ giấy đó.
   Cửa sổ panel trên macOS: nổi trên app toàn màn hình, hiện ở mọi Space, không nhận focus bàn phím kể cả khi bấm nút
   (focusable: false). Chuột đi xuyên qua phần trong suốt: trang báo lúc con trỏ ở trên tờ giấy.
   Cửa sổ chính gửi nội dung qua tawny:popup-show, popup-live, popup-lines. Vị trí: electron/popup-place.ts.
   Thẻ hỏi ghi tự ẩn sau AUTO_HIDE_MS, kết quả sau RESULT_MS; rê chuột thì dừng đếm. Bàn phím: onCard cho main.ts biết lúc nào thẻ
   hỏi ghi đang hiện để mở phím tắt toàn cục. */

type Theme = 'light' | 'dark';
/** Nội dung cửa sổ chính gửi; khớp PopupView, PopupLive, PopupLine ở src/platform/bridge.ts */
export type PopupView =
  | { kind: 'card'; app: string; title: string; always: boolean; theme: Theme }
  | { kind: 'bar'; title: string; live: boolean; other: string; quiet: boolean; remind: boolean; end: string; next?: string; note?: string; warn: string; disk?: 'low' | 'fail'; theme: Theme }
  | { kind: 'after'; state: AfterState; title: string; line: string; kept: '' | 'audio' | 'all'; step: number; why?: StopState; theme: Theme };
type StopState = 'lost-mic' | 'lost-both' | 'stop-error' | 'stop-max' | 'stop-silence' | 'stop-calendar' | 'stop-sleep';
type AfterState = 'busy' | 'notes' | 'transcript' | 'saved' | 'failed' | 'unsaved' | StopState;
export interface PopupLive { seconds: number; paused: boolean; mic: number; sys: number; who: '' | 'me' | 'them' | 'both'; writing: boolean }
export interface PopupLine { id: number; text: string; t: number; voice: '' | 'me' | 'them'; who: string; tr: string; wait?: boolean; note?: string }
export type PopupAction = 'rec' | 'dismiss' | 'always' | 'stop' | 'switch' | 'keep' | 'mark' | 'hide' | 'warn-close' | 'open' | 'later' | 'retry' | 'timeout' | 'fallback';

export const AUTO_HIDE_MS = 10_000;
/** Biên bản hay lời thoại đã sẵn sàng: hiện chừng này. Các trạng thái có STAYS là true thì ở lại tới khi người dùng bấm */
export const RESULT_MS = 20_000;
// Đợi hiệu ứng mờ ra của trang popup rồi mới ẩn cửa sổ
const LEAVE_MS = 180;
/** Số dòng lời thoại gửi sang trang popup cho tấm cao */
export const MAX_LINES = 200;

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
    return { kind: 'card', app, title, always: c.always === true && !!app, theme };
  }
  if (c.kind === 'bar') return { kind: 'bar', title, live: c.live === true, other: str(c.other, 10), quiet: c.quiet === true, remind: c.remind === true, end: str(c.end, 80).trim(), ...(str(c.next, 120).trim() ? { next: str(c.next, 120).trim() } : {}), ...(str(c.note, 80) ? { note: str(c.note, 80) } : {}), warn: c.warn === 'zero' || c.warn === 'quiet' || c.warn === 'lost' ? c.warn : '', ...(c.tr === true ? { tr: true } : {}), ...(c.disk === 'low' || c.disk === 'fail' ? { disk: c.disk } : {}), theme };
  if (c.kind === 'after' && typeof c.state === 'string' && Object.hasOwn(STAYS, c.state)) return { kind: 'after', state: c.state as AfterState, title, line: str(c.line, 400).trim(), kept: c.kept === 'audio' || c.kept === 'all' ? c.kept : '', step: Math.min(2, count(c.step)), ...(typeof c.why === 'string' && Object.hasOwn(STAYS, c.why) ? { why: c.why as StopState } : {}), theme };
  return null;
}
/** Mọi trạng thái sau khi dừng. true: không tự ẩn, vì còn đang chạy, lỗi, chưa lưu được (#405), hay bản ghi tự dừng (#361, #366) */
const STAYS: Record<AfterState, boolean> = {
  busy: true, notes: false, transcript: false, saved: false, failed: true, unsaved: true,
  'lost-mic': true, 'lost-both': true, 'stop-error': true, 'stop-max': true, 'stop-silence': true, 'stop-calendar': true, 'stop-sleep': true,
};
export function parsePopupLive(raw: unknown): PopupLive | null {
  if (!raw || typeof raw !== 'object') return null;
  const c = raw as Record<string, unknown>;
  const who = c.who === 'me' || c.who === 'them' || c.who === 'both' ? c.who : '';
  return { seconds: count(c.seconds), paused: c.paused === true, mic: unit(c.mic), sys: unit(c.sys), who, writing: c.writing === true };
}
/** Lời thoại cho cửa sổ nổi: chỉ MAX_LINES dòng cuối, bỏ dòng sai kiểu */
export function parsePopupLines(raw: unknown): PopupLine[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(-MAX_LINES).flatMap(x => {
    const c = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>; const text = str(c.text, 4000).trim();
    return text ? [{ id: count(c.id), text, t: count(c.t), voice: c.voice === 'me' || c.voice === 'them' ? c.voice : '' as const, who: str(c.who, 80), tr: str(c.tr, 4000).trim(), ...(c.wait === true ? { wait: true } : {}), ...(str(c.note, 80) ? { note: str(c.note, 80) } : {}) }] : [];
  });
}

const ACTIONS = new Set<unknown>(['rec', 'dismiss', 'always', 'stop', 'switch', 'keep', 'mark', 'hide', 'warn-close', 'open', 'later', 'retry'] satisfies PopupAction[]);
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
interface PopupOpts { url: string; preload: string; placeFile: string; onTimeout: (result: boolean) => void; onCard?: (shown: boolean) => void }
let opts: PopupOpts | null = null;
let loaded = false;
let view: PopupView | null = null;
let lines: PopupLine[] = [];
// Đã gửi nội dung, chờ trang vẽ xong rồi mới hiện
let waitingSize = false;
let leaveTimer: ReturnType<typeof setTimeout> | null = null;
/** Góc và màn hình người dùng đã kéo tới; null là chưa kéo lần nào */
let place: Place | null = null;
// Màn hình và góc đang dùng: giữ nguyên khi cửa sổ còn hiện, để nó không nhảy theo con trỏ
let at: { area: Rect; corner: Corner } | null = null;
/** Khung tờ giấy trong cửa sổ, trang báo sau mỗi lần đổi cỡ */
let sheet: Rect = { x: PAD.x, y: PAD.top, width: SHEET_W, height: 132 };
const CRASH_MS = 10_000;
let crashedAt = -Infinity;
let drag: { win: Rect; x: number; y: number } | null = null;
const timedOut = () => { const result = view?.kind === 'after'; hidePopup(); opts?.onTimeout(result); };
const cardTimer = autoHideTimer(AUTO_HIDE_MS, timedOut);
const resultTimer = autoHideTimer(RESULT_MS, timedOut);
const stopTimers = () => { cardTimer.stop(); resultTimer.stop(); };

/** Gọi một lần sau app ready: địa chỉ popup.html, preload, file nhớ vị trí; onTimeout: thẻ hay kết quả vừa tự ẩn;
    onCard: thẻ hỏi ghi vừa hiện hay vừa hết. Cửa sổ chỉ tạo khi cần lần đầu */
export function setupMeetingPopup(o: PopupOpts) {
  opts = o;
  void readPlace(o.placeFile).then(p => { if (p && !place) { place = p; locate(); } });
  // Cắm, rút màn hình hay đổi độ phân giải: màn hình đã nhớ có lại thì về đó, mất thì sang màn hình khác
  for (const ev of ['display-added', 'display-removed', 'display-metrics-changed'] as const) screen.on(ev as 'display-added', () => { at = null; locate(); });
}
/** Xoá toàn bộ dữ liệu: bỏ cả vị trí đã nhớ */
export async function forgetPopupPlace() { place = null; await keepPlace(); }
// Ghi lần lượt: lần ghi đang dở không được tạo lại file vừa xoá
let placeJob: Promise<void> = Promise.resolve();
function keepPlace() { const p = place; const f = opts?.placeFile; if (f) placeJob = placeJob.then(() => writePlace(f, p)); return placeJob; }
/** Thẻ hỏi ghi đang chờ trả lời */
export const popupCardShown = () => cardShown;
let cardShown = false;
function setCardShown(on: boolean) { if (cardShown === on) return; cardShown = on; opts?.onCard?.(on); }

/** Tạo cửa sổ ẩn và nạp trang trước (main.ts gọi khi cửa sổ chính mất focus lúc đang ghi), để lần hiện đầu không phải chờ nạp trang */
export function warmPopup() { ensureWindow(); }
function ensureWindow() {
  if (win && !win.isDestroyed()) return win;
  if (!opts) return null;
  const IS_MAC = process.platform === 'darwin';
  win = new BrowserWindow({
    width: SHEET_W + 2 * PAD.x, height: PAD.top + 154 + PAD.bottom, show: false, frame: false, resizable: false, movable: false,
    minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true,
    transparent: true, backgroundColor: '#00000000', hasShadow: false,
    alwaysOnTop: true,
    // Bấm nút không lấy focus bàn phím của app họp; bấm lần đầu có tác dụng ngay dù cửa sổ không active
    focusable: false, acceptFirstMouse: true,
    ...(IS_MAC ? { type: 'panel' } : {}),
    webPreferences: {
      preload: opts.preload,
      contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true,
      // Cửa sổ sau lưng app họp vẫn đếm hiệu ứng đúng nhịp
      backgroundThrottling: false,
    },
  });
  win.setAlwaysOnTop(true, 'floating');
  // Cố gắng bỏ cửa sổ khỏi ảnh chụp và chia sẻ màn hình. App dùng ScreenCaptureKit vẫn có thể thấy: không hứa điều này ở đâu cả
  win.setContentProtection(true);
  // panel đã tự ở mọi Space; skipTransformProcessType để Dock không nháy khi gọi
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
  loaded = false; drag = null;
  const w = win;
  passThrough(true); locate();
  w.webContents.on('did-finish-load', () => { loaded = true; if (view && waitingSize) send(); });
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  w.webContents.on('will-navigate', e => e.preventDefault());
  // Trang popup crash: tạo cửa sổ mới và hiện lại nội dung đang có (kết quả biên bản không gửi thông báo macOS lần nữa).
  // Crash lần nữa trong CRASH_MS thì thôi, không lặp mãi
  w.webContents.on('render-process-gone', () => {
    const v = view; const again = Date.now() - crashedAt > CRASH_MS; crashedAt = Date.now();
    stopTimers(); if (win === w) win = null;
    setImmediate(() => { if (!w.isDestroyed()) w.destroy(); if (v && again && view === v) showPopup(v); });
  });
  w.on('closed', () => { if (win === w) { win = null; loaded = false; waitingSize = false; stopTimers(); } });
  w.loadURL(opts.url);
  return w;
}

/** Chuột đi xuyên qua cửa sổ hay không. Linux không có forward (trang sẽ không biết con trỏ quay lại) nên cắt hình cửa sổ theo tờ giấy */
function passThrough(on: boolean) {
  if (!win || win.isDestroyed()) return;
  if (process.platform === 'linux') { win.setShape([{ x: Math.max(0, sheet.x - PAD.x), y: Math.max(0, sheet.y - PAD.top), width: sheet.width + 2 * PAD.x, height: sheet.height + PAD.top + PAD.bottom }]); return; }
  if (on) win.setIgnoreMouseEvents(true, { forward: true }); else win.setIgnoreMouseEvents(false);
}

/** Màn hình và góc: chỗ đã nhớ; chưa nhớ hay màn hình đó không còn thì màn hình có con trỏ chuột (người họp trên màn phụ vẫn thấy) */
function pick(): { area: Rect; corner: Corner } {
  const saved = place && findDisplay(screen.getAllDisplays() as DisplayInfo[], place);
  return { area: (saved || screen.getDisplayNearestPoint(screen.getCursorScreenPoint())).workArea, corner: place?.corner ?? 'tr' };
}
function locate() {
  if (!win || win.isDestroyed() || drag) return;
  if (!at || !win.isVisible()) at = pick();
  win.setBounds(windowBounds(at.area, at.corner)); sendPlace();
}
function sendPlace() { if (loaded && at && win && !win.isDestroyed()) win.webContents.send('tawny:popup-place', { corner: at.corner, panelH: panelHeight(at.area, at.corner) }); }

// Nội dung kèm ngôn ngữ giao diện: trang popup không có state của app nên lấy ngôn ngữ từ đây
function send() {
  if (!win || win.isDestroyed() || !view) return;
  sendPlace(); win.webContents.send('tawny:popup-show', { ...view, locale: getMainLocale() });
  win.webContents.send('tawny:popup-lines', lines);
}

/** Đổi ngôn ngữ: cửa sổ đang có nội dung thì gửi lại để vẽ lại chữ */
export function refreshPopup() { if (view && loaded) send(); }

/** Hiện mà không lấy focus; đang hiện thì thay nội dung tại chỗ. Thẻ hỏi ghi và kết quả thì đếm giờ tự ẩn */
export function showPopup(raw: unknown) {
  const v = parsePopupView(raw); if (!v) return false;
  const w = ensureWindow(); if (!w) return false;
  if (leaveTimer) { clearTimeout(leaveTimer); leaveTimer = null; }
  const was = view; view = v; waitingSize = true;
  if (!w.isVisible()) locate();
  // Cùng một kết quả gửi lại (đổi theme): không đếm lại từ đầu
  const same = was?.kind === 'after' && v.kind === 'after' && was.state === v.state && resultTimer.pending;
  if (!same) stopTimers();
  setCardShown(v.kind === 'card');
  if (loaded) send();
  return true;
}

/** Trang báo khung tờ giấy sau khi vẽ; lần đầu sau showPopup thì hiện cửa sổ và bắt đầu đếm giờ tự ẩn */
export function popupResize(raw: unknown) {
  if (!win || win.isDestroyed()) return;
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const n = (v: unknown, max: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(Math.min(max, Math.max(0, v))) : d);
  sheet = { x: n(r.x, 2000, sheet.x), y: n(r.y, 4000, sheet.y), width: n(r.width, SHEET_W, sheet.width), height: n(r.height, 2000, sheet.height) };
  if (process.platform === 'linux') passThrough(true);
  if (!waitingSize || !view) return;
  waitingSize = false;
  if (!win.isVisible()) win.showInactive();
  if (view.kind === 'card') cardTimer.start();
  else if (view.kind === 'after' && !STAYS[view.state] && !resultTimer.pending) resultTimer.start();
}

/** Kéo tờ giấy: cửa sổ đi theo con trỏ, thả thì vào góc gần nhất của màn hình đang ở và nhớ góc đó */
export function popupDrag(raw: unknown) {
  if (!win || win.isDestroyed() || !raw || typeof raw !== 'object') return;
  const { phase, x, y } = raw as { phase?: unknown; x?: unknown; y?: unknown };
  if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) return;
  if (phase === 'start') { drag = { win: win.getBounds(), x, y }; return; }
  if (!drag) return;
  const b = { ...drag.win, x: Math.round(drag.win.x + x - drag.x), y: Math.round(drag.win.y + y - drag.y) };
  if (phase === 'move') { win.setBounds(b); return; }
  if (phase !== 'end') return;
  drag = null;
  const s: Rect = { x: b.x + sheet.x, y: b.y + sheet.y, width: sheet.width, height: sheet.height };
  const d = screen.getDisplayMatching(s) as DisplayInfo;
  at = { area: d.workArea, corner: nearestCorner(d.workArea, s) };
  place = placeOf(d, at.corner); void keepPlace();
  locate();
}

/** Đồng hồ, mức âm và người đang nói */
export function popupLive(raw: unknown) {
  const v = parsePopupLive(raw);
  if (v && loaded && view?.kind === 'bar' && win && !win.isDestroyed()) win.webContents.send('tawny:popup-live', v);
}
/** Lời thoại đã chép; giữ lại để gửi khi trang nạp xong */
export function popupLines(raw: unknown) {
  lines = parsePopupLines(raw);
  if (loaded && win && !win.isDestroyed()) win.webContents.send('tawny:popup-lines', lines);
}

/** Đã bấm Ghi lại hay Luôn ghi: giữ thẻ đứng yên tới khi nội dung đang ghi thay vào hoặc cửa sổ chính báo ẩn */
export function popupHold() { stopTimers(); setCardShown(false); }

/** Con trỏ vào tờ giấy: cửa sổ nhận chuột và dừng đếm giờ tự ẩn; ra ngoài thì chuột đi xuyên qua và đếm lại */
export function popupHover(on: unknown) { cardTimer.hover(on === true); resultTimer.hover(on === true); passThrough(on !== true); }

/** Ẩn: trang popup mờ ra rồi mới ẩn cửa sổ */
export function hidePopup() {
  stopTimers(); view = null; lines = []; waitingSize = false; drag = null; setCardShown(false);
  if (!win || win.isDestroyed() || !win.isVisible() || leaveTimer) return;
  win.webContents.send('tawny:popup-leave');
  const w = win;
  leaveTimer = setTimeout(() => { leaveTimer = null; if (!w.isDestroyed() && !view) { w.hide(); passThrough(true); } }, LEAVE_MS);
}

/** Tin chỉ nhận từ đúng trang popup */
export function isPopupSender(wc: WebContents) { return !!win && !win.isDestroyed() && wc === win.webContents; }

/** Cửa sổ chính đóng hẳn: huỷ popup để app thoát được khi đóng cửa sổ cuối (Windows, Linux). destroying: gọi ngay trước khi Chromium huỷ cửa sổ */
export function destroyPopup(destroying?: () => void) {
  stopTimers(); view = null; lines = []; waitingSize = false; setCardShown(false);
  if (leaveTimer) { clearTimeout(leaveTimer); leaveTimer = null; }
  if (win && !win.isDestroyed()) { destroying?.(); win.destroy(); }
  win = null;
}
