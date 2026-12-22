import { app, globalShortcut, ipcMain } from 'electron';
import { kindOf, pickVideo } from './capture-source.js';
import { t } from './i18n.js';

/* Phím tắt toàn cục bắt đầu/dừng ghi (chỉ desktop). Đăng ký bằng globalShortcut ở tiến trình chính; khi bấm thì onToggle
   gửi tawny:shortcut-toggle cho cửa sổ chính, renderer tự quyết bắt đầu hay dừng (src/desktop/shortcut.ts).
   IPC: tawny:shortcut-get → ShortcutState; tawny:shortcut-set (accelerator | null) → ShortcutResult. Khớp src/platform/bridge.ts.
   Lúc khởi động không đăng ký phím nào: renderer gửi phím đã lưu (applySavedShortcut), người đã tắt thì không lúc nào có phím (#83). */

/** ⌘⌥⇧R / Ctrl+Alt+Shift+R. Không dùng ⌘⇧R: trình duyệt dùng để tải lại trang, VS Code dùng cho Refactor (#83).
    Phải khớp DEFAULT_SHORTCUT của src/config/shortcut.ts */
export const DEFAULT_ACCELERATOR = 'CommandOrControl+Alt+Shift+R';
/** Mặc định trước #83; src/data/migrate.ts đổi sang mặc định mới */
export const OLD_DEFAULT_ACCELERATOR = 'CommandOrControl+Shift+R';
export interface ShortcutState { accelerator: string | null; registered: boolean }
export type ShortcutResult = { ok: true; accelerator: string | null } | { ok: false; error: string; accelerator: string | null };

const MODIFIERS: Record<string, string> = {
  command: 'Command', cmd: 'Command', control: 'Control', ctrl: 'Control', commandorcontrol: 'CommandOrControl', cmdorctrl: 'CommandOrControl',
  alt: 'Alt', option: 'Alt', altgr: 'AltGr', shift: 'Shift', super: 'Super', meta: 'Super',
};
const NAMED_KEYS = new Set([
  'plus', 'space', 'tab', 'capslock', 'numlock', 'scrolllock', 'backspace', 'delete', 'insert', 'return', 'enter', 'up', 'down', 'left', 'right',
  'home', 'end', 'pageup', 'pagedown', 'escape', 'esc', 'volumeup', 'volumedown', 'volumemute', 'medianexttrack', 'mediaprevioustrack',
  'mediastop', 'mediaplaypause', 'printscreen', 'numdec', 'numadd', 'numsub', 'nummult', 'numdiv',
]);
const isKey = (k: string) => /^[a-z0-9]$/i.test(k) || /^f([1-9]|1\d|2[0-4])$/i.test(k) || /^num[0-9]$/i.test(k) || NAMED_KEYS.has(k.toLowerCase()) || /^[`\-=\[\]\\;',./]$/.test(k);
const isFnKey = (k: string) => /^f([1-9]|1\d|2[0-4])$/i.test(k);

/** Dạng chuẩn để so hai phím có cùng nghĩa (Ctrl = Control, thứ tự phím bổ trợ không quan trọng); null nếu không hợp lệ */
export function canonicalAccelerator(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const parts = raw.trim().split('+').map(p => p.trim());
  // 'Ctrl+Plus' hợp lệ; 'Ctrl++' thì phần tử cuối rỗng
  if (parts.length < 2 && !isFnKey(parts[0] || '')) return null;
  if (parts.some(p => !p)) return null;
  const key = parts[parts.length - 1];
  if (MODIFIERS[key.toLowerCase()] || !isKey(key)) return null;
  const mods = new Set<string>();
  for (const m of parts.slice(0, -1)) {
    const c = MODIFIERS[m.toLowerCase()];
    if (!c || mods.has(c)) return null;
    mods.add(c);
  }
  // Phím chữ/số trơn không có phím bổ trợ sẽ chặn việc gõ ở mọi app; chỉ F1–F24 được đứng một mình
  if (!mods.size && !isFnKey(key)) return null;
  return [...mods].sort().concat(key.length === 1 ? key.toUpperCase() : key[0].toUpperCase() + key.slice(1).toLowerCase()).join('+');
}

/** Kiểm tra cú pháp accelerator. Trả chính chuỗi đã cắt khoảng trắng để đăng ký */
export function validateAccelerator(raw: unknown): { ok: true; accelerator: string } | { ok: false; error: string } {
  if (!canonicalAccelerator(raw)) return { ok: false, error: t('shortcut.invalid') };
  return { ok: true, accelerator: (raw as string).trim() };
}

export interface ShortcutController {
  state(): ShortcutState;
  /** accelerator null = tắt. Lỗi thì giữ nguyên phím đang dùng */
  set(raw: unknown): ShortcutResult;
  dispose(): void;
}

/** Bấm lặp (giữ phím) trong khoảng này chỉ tính một lần */
const REPEAT_MS = 400;

export function createShortcutController(onToggle: () => void, initial: string | null = DEFAULT_ACCELERATOR): ShortcutController {
  let current: string | null = null;
  let lastFire = 0;
  const handler = () => {
    const now = Date.now();
    if (now - lastFire < REPEAT_MS) return;
    lastFire = now;
    onToggle();
  };
  const tryRegister = (acc: string): string | null => {
    try {
      if (globalShortcut.register(acc, handler)) return null;
    } catch { /* rơi xuống thông báo lỗi bên dưới */ }
    return t('shortcut.taken', { acc });
  };
  const keepNote = () => ' ' + (current ? t('shortcut.keeping', { acc: current }) : t('shortcut.off'));
  const unregisterCurrent = () => {
    if (!current) return;
    try { globalShortcut.unregister(current); } catch { /* đã gỡ */ }
    current = null;
  };
  const ctl: ShortcutController = {
    state: () => ({ accelerator: current, registered: !!current && globalShortcut.isRegistered(current) }),
    set(raw) {
      if (raw === null) { unregisterCurrent(); return { ok: true, accelerator: null }; }
      const v = validateAccelerator(raw);
      if (v.ok === false) return { ok: false, error: v.error + keepNote(), accelerator: current };
      // Cùng phím với đang dùng (kể cả viết khác): không đăng ký lại, tránh register trả false vì chính mình đã giữ
      if (current && canonicalAccelerator(current) === canonicalAccelerator(v.accelerator) && globalShortcut.isRegistered(current)) return { ok: true, accelerator: current };
      const err = tryRegister(v.accelerator);
      if (err) {
        // register có thể đã đăng ký dở trước khi ném lỗi: gỡ phím mới, không đụng phím cũ
        try { if (globalShortcut.isRegistered(v.accelerator)) globalShortcut.unregister(v.accelerator); } catch { /* bỏ qua */ }
        return { ok: false, error: err + keepNote(), accelerator: current };
      }
      const old = current;
      current = v.accelerator;
      if (old) { try { globalShortcut.unregister(old); } catch { /* bỏ qua */ } }
      return { ok: true, accelerator: current };
    },
    dispose: unregisterCurrent,
  };
  if (initial) ctl.set(initial);
  return ctl;
}

export interface ShortcutPressDeps {
  /** Thẻ nổi khi vào họp đang hiện: phím này là nút Ghi lại của thẻ, trả true nếu đã gửi (#288) */
  card?(): boolean;
  /** Đang ghi theo trạng thái renderer gửi cho menubar (electron/tray.ts) */
  recording(): boolean;
  showWindow(): void;
  send(): void;
}
/** Một lần bấm phím: sắp bắt đầu ghi thì hiện cửa sổ trước, để người dùng thấy đếm ngược, hộp xin quyền micro và lời nhắc báo
    mọi người đang ghi; không ghi lặng lẽ trong cửa sổ ẩn (#83). Đang ghi thì dừng ngầm, không kéo cửa sổ lên. */
export function onShortcutPress(d: ShortcutPressDeps) {
  if (d.card?.()) return;
  if (!d.recording()) d.showWindow();
  d.send();
}

/** Mở IPC cho cửa sổ chính, gỡ phím khi app thoát. Chưa đăng ký phím nào cho tới khi renderer gửi phím đã lưu */
export function setupShortcut(isAppUrl: (url: string) => boolean, onToggle: () => void): ShortcutController {
  const ctl = createShortcutController(onToggle, null);
  ipcMain.handle('tawny:shortcut-get', (e): ShortcutState => (isAppUrl(e.senderFrame?.url || '') ? ctl.state() : { accelerator: null, registered: false }));
  ipcMain.handle('tawny:shortcut-set', (e, raw: unknown): ShortcutResult => {
    if (!isAppUrl(e.senderFrame?.url || '')) return { ok: false, error: t('shortcut.notAllowed'), accelerator: ctl.state().accelerator };
    return ctl.set(raw);
  });
  app.on('will-quit', ctl.dispose);
  return ctl;
}

/* ---------- Phím chụp màn hình toàn cục (#58), chỉ khi đang ghi ----------
   Đăng ký ở cạnh bắt đầu ghi và gỡ ở cạnh dừng ghi theo trạng thái tray (tawny:rec-state tới mỗi giây vì đồng hồ đổi, chỉ
   cạnh false→true / true→false mới đổi phím). Trùng phím bắt đầu/dừng ghi người dùng đặt thì không đăng ký (phím ghi được ưu tiên).
   Bấm thì tiến trình chính chụp nguồn đã chọn ở hộp chọn trong bản ghi này (#125), chưa chọn thì màn hình chính, bằng desktopCapturer (không cần cử chỉ người dùng như getDisplayMedia)
   rồi gửi PNG cho renderer qua tawny:shot-taken; renderer lưu vào ghi chú đang ghi (src/media/view.ts onDesktopShot). */
export const SHOT_ACCELERATOR = 'CommandOrControl+Alt+Shift+S';
/** Đóng thẻ nổi khi vào họp bằng bàn phím (#288): thẻ không nhận focus. Đăng ký như phím chụp, chỉ trong lúc thẻ hiện */
export const CARD_DISMISS_ACCELERATOR = 'CommandOrControl+Alt+Shift+X';
export interface ShotShortcut {
  /** Trạng thái ghi vừa báo và phím ghi đang dùng */
  sync(recording: boolean, recordAccelerator: string | null): void;
  registered(): boolean;
  dispose(): void;
}
export function createShotShortcut(onPress: () => void, acc = SHOT_ACCELERATOR): ShotShortcut {
  let recording = false; let held = false; let lastFire = 0;
  const handler = () => { const now = Date.now(); if (now - lastFire < REPEAT_MS) return; lastFire = now; onPress(); };
  const release = () => { if (!held) return; try { globalShortcut.unregister(acc); } catch { /* đã gỡ */ } held = false; };
  return {
    sync(on, recordAcc) {
      if (on === recording) return;
      recording = on;
      if (!on) { release(); return; }
      if (recordAcc && canonicalAccelerator(recordAcc) === canonicalAccelerator(acc)) return;
      try { held = globalShortcut.register(acc, handler); } catch { held = false; }
    },
    registered: () => held,
    dispose: release,
  };
}

export type ShotResult = { ok: true; png: Uint8Array } | { ok: false; error: 'permission' | 'capture' };
export interface ShotDeps {
  /** macOS: getMediaAccessStatus('screen'); nền khác 'granted' */
  screenAccess(): string;
  /** Cỡ điểm ảnh thật của màn hình chính */
  primarySize(): { width: number; height: number };
  /** Nguồn đã chọn ở hộp chọn trong bản ghi này (#125, electron/capture-source.ts), hoặc null */
  chosen?(): string | null;
  /** withWindows: có lấy cả cửa sổ (chỉ khi nguồn đã chọn là cửa sổ, để không chụp ảnh mọi cửa sổ ở cỡ màn hình) */
  sources(size: { width: number; height: number }, withWindows: boolean): Promise<{ id: string; thumbnail: { isEmpty(): boolean; toPNG(): Uint8Array } }[]>;
}
/** Chụp nguồn đã chọn trong bản ghi này; chưa chọn hay nguồn không còn (cửa sổ đã đóng) thì chụp màn hình chính.
    macOS chưa cấp quyền Ghi màn hình thì desktopCapturer chỉ trả hình nền: báo lỗi quyền, không chụp. */
export async function captureShot(d: ShotDeps): Promise<ShotResult> {
  if (d.screenAccess() !== 'granted') return { ok: false, error: 'permission' };
  try {
    const chosen = d.chosen?.() ?? null;
    const src = pickVideo(await d.sources(d.primarySize(), !!chosen && kindOf(chosen) === 'window'), chosen);
    if (!src || src.thumbnail.isEmpty()) return { ok: false, error: 'capture' };
    return { ok: true, png: new Uint8Array(src.thumbnail.toPNG()) };
  } catch { return { ok: false, error: 'capture' }; }
}
