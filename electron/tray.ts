import path from 'node:path';
import { app, Menu, nativeImage, Tray, type MenuItemConstructorOptions } from 'electron';
import { APP_NAME, t, type MainKey } from './i18n.js';

/* Icon menubar của macOS: trạng thái ghi, Bắt đầu/Dừng ghi, mở cửa sổ chính, thoát app.
   Renderer báo trạng thái ghi qua tawny:rec-state (setTrayState); bấm Bắt đầu/Dừng thì onAction gửi lại cho cửa sổ chính.
   Ảnh template (tên kết thúc bằng Template, có bản @2x) trong public/tray, sinh bằng npm run icons:build. */

/** Trạng thái ghi renderer gửi qua tawny:rec-state; khớp TrayRecState ở src/platform/bridge.ts */
export interface TrayRecState { active: boolean; paused: boolean; seconds: number; title: string; companion?: TrayCompanion }
/** Cửa sổ nổi (#328) không nhận bàn phím, nên mọi nút của nó có trong menu này */
export interface TrayCompanion { ask: '' | 'card' | 'always' | 'end'; hidden: boolean; last: '' | 'notes' | 'transcript' | 'failed'; next?: string }
/** pause/resume là ý định, không phải lệnh đảo: menu dựng theo trạng thái báo mỗi giây có thể đã cũ (#176) */
export type TrayAction = 'start' | 'stop' | 'pause' | 'resume' | 'mark' | 'show' | 'hide' | 'switch' | 'keep' | 'rec' | 'dismiss' | 'always' | 'open' | 'retry';
export interface TrayItem { label?: string; enabled?: boolean; separator?: true; action?: TrayAction | 'main' | 'quit' }
export interface TrayModel { icon: 'trayTemplate.png' | 'trayRecTemplate.png'; title: string; tooltip: string; items: TrayItem[] }

const IDLE: TrayRecState = { active: false, paused: false, seconds: 0, title: '' };
const pad = (n: number) => String(n).padStart(2, '0');
/** Cùng luật với fmtTimer của renderer (src/core/format.ts; electron/ không import được src/): mm:ss, từ một giờ trở lên
    H:MM:SS (#68: cuộc ghi 1 giờ 2 phút hiện 1:02:05, không phải 62:05) */
export function trayTimer(s: number) {
  const t = Math.max(0, Math.floor(s)); const h = Math.floor(t / 3600); const ms = pad(Math.floor(t % 3600 / 60)) + ':' + pad(t % 60);
  return h ? h + ':' + ms : ms;
}

/** Tiêu đề trong menu (#176): tối đa max ký tự, cắt ở ranh giới từ và thêm "…" để menu giữ độ rộng bình thường.
    Từ đầu tiên đã dài hơn max thì cắt giữa từ. Đếm theo ký tự (code point), không theo đơn vị UTF-16. */
export function shortTitle(text: string, max = 40) {
  const chars = Array.from(text.trim().replace(/\s+/g, ' '));
  if (chars.length <= max) return chars.join('');
  const head = chars.slice(0, max).join('');
  // Ký tự ngay sau chỗ cắt là khoảng trắng hay dấu câu: chỗ cắt đã ở ranh giới từ
  const cut = /[\s,.;:!?)]/u.test(chars[max]) ? head : head.slice(0, Math.max(0, head.lastIndexOf(' ')));
  return (cut.trim() || head).replace(/[\s,.;:–—-]+$/u, '') + '…';
}

/** Mô hình thuần của icon và menu cho một trạng thái ghi, để test không cần Electron */
export function trayModel(s: TrayRecState): TrayModel {
  const title = shortTitle(s.title) || t('tray.untitled');
  const status = s.active ? t(s.paused ? 'tray.paused' : 'tray.recording', { title }) : '';
  const c = s.companion; const item = (key: MainKey, action: TrayAction): TrayItem => ({ label: t(key), action });
  const recording: TrayItem[] = [
    // Cùng nhãn với menu Ghi âm (menu.recPause, menu.recResume)
    s.paused ? item('menu.recResume', 'resume') : item('menu.recPause', 'pause'),
    ...(c ? [item('tray.mark', 'mark')] : []),
    item('tray.stop', 'stop'),
    ...(c?.ask === 'end' && c.next ? [{ label: t('tray.switch', { title: shortTitle(c.next) }), action: 'switch' as const }] : []),
    // Đang tạm dừng thì mục Ghi tiếp ở trên đã có cùng nhãn
    ...(c?.ask === 'end' && !s.paused ? [item('tray.keep', 'keep')] : []),
    ...(c ? [c.hidden ? item('tray.show', 'show') : item('tray.hide', 'hide')] : []),
  ];
  const idle: TrayItem[] = [
    ...(c?.ask === 'card' || c?.ask === 'always' ? [item('tray.rec', 'rec'), item('tray.dismiss', 'dismiss')] : []),
    ...(c?.ask === 'always' ? [item('tray.always', 'always')] : []),
    item('tray.start', 'start'),
    ...(c?.last === 'failed' ? [item('tray.retry', 'retry')] : []),
    ...(c?.last ? [item(c.last === 'notes' ? 'tray.openNotes' : 'tray.openNote', 'open')] : []),
  ];
  return {
    icon: s.active ? 'trayRecTemplate.png' : 'trayTemplate.png',
    title: s.active ? trayTimer(s.seconds) + (s.paused ? ' ⏸' : '') : '',
    tooltip: s.active ? `${APP_NAME} · ${status}` : APP_NAME,
    items: [
      { label: s.active ? status : t('tray.idle'), enabled: false },
      ...(s.active ? recording : idle),
      { label: t('tray.open'), action: 'main' },
      { separator: true },
      { label: t('tray.quit'), action: 'quit' },
    ],
  };
}

/** Giữ ở cấp module để Tray không bị thu gom (tài liệu Tray của Electron) */
let tray: Tray | null = null;
let current: TrayRecState = IDLE;
let opts: { iconDir: string; onAction: (a: TrayAction) => void; showMain: () => void } | null = null;

// nativeImage tự lấy bản @2x nằm cạnh và coi ảnh tên ...Template là ảnh template
const icon = (file: string) => nativeImage.createFromPath(path.join(opts!.iconDir, file));
let shownIcon = '';
let shownMenu = '';
function apply() {
  if (!tray || !opts) return;
  const m = trayModel(current);
  tray.setTitle(m.title, { fontType: 'monospacedDigit' });
  tray.setToolTip(m.tooltip);
  // Đồng hồ chạy mỗi giây: chỉ thay ảnh và menu khi chúng đổi, để menu đang mở không bị dựng lại
  if (m.icon !== shownIcon) { shownIcon = m.icon; tray.setImage(icon(m.icon)); }
  const key = JSON.stringify(m.items); if (key === shownMenu) return; shownMenu = key;
  const o = opts;
  tray.setContextMenu(Menu.buildFromTemplate(m.items.map((it): MenuItemConstructorOptions => {
    if (it.separator) return { type: 'separator' };
    const click = it.action === 'quit' ? () => app.quit() : it.action === 'main' ? o.showMain : it.action ? () => o.onAction(it.action as TrayAction) : undefined;
    return { label: it.label, enabled: it.enabled ?? true, click };
  })));
}

/** Tạo icon menubar sau app ready; chỉ macOS. Gọi lại thì không tạo thêm */
export function createTray(o: { iconDir: string; onAction: (a: TrayAction) => void; showMain: () => void }) {
  if (process.platform !== 'darwin' || tray) return;
  opts = o;
  shownIcon = trayModel(current).icon;
  tray = new Tray(icon(shownIcon));
  apply();
}

/** Đổi ngôn ngữ: dựng lại tooltip và menu dù trạng thái ghi không đổi */
export function refreshTray() { shownMenu = ''; apply(); }

/** Renderer đang ghi (theo trạng thái cuối cùng đã báo) */
export const trayRecording = () => current.active;
/** Bản ghi đang tạm dừng (menu Ghi âm) */
export const trayPaused = () => current.active && current.paused;

const oneOf = <T extends string>(v: unknown, all: readonly T[]): T | '' => (all.includes(v as T) ? v as T : '');
const parseCompanion = (c: Record<string, unknown>): TrayCompanion => ({ ask: oneOf(c.ask, ['card', 'always', 'end']), hidden: c.hidden === true, last: oneOf(c.last, ['notes', 'transcript', 'failed']), ...(typeof c.next === 'string' && c.next.trim() ? { next: c.next.slice(0, 120) } : {}) });

/** Renderer báo trạng thái ghi; dữ liệu sai kiểu thì coi như không ghi */
export function setTrayState(raw: unknown) {
  const s = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const next: TrayRecState = {
    active: s.active === true,
    paused: s.paused === true,
    seconds: typeof s.seconds === 'number' && Number.isFinite(s.seconds) ? s.seconds : 0,
    title: typeof s.title === 'string' ? s.title.slice(0, 80) : '',
    ...(s.companion && typeof s.companion === 'object' ? { companion: parseCompanion(s.companion as Record<string, unknown>) } : {}),
  };
  if (JSON.stringify(next) === JSON.stringify(current)) return;
  current = next;
  apply();
}
