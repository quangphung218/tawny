import type { ShortcutSettings } from '../data/types';

/* Phím tắt toàn cục bắt đầu/dừng ghi (bản desktop): cấu hình lưu, đổi tổ hợp phím sang accelerator của Electron, kiểm hợp lệ.
   Thuần, không đụng state: data/migrate.ts dùng lúc load(). */

/** ⌘⌥⇧R. Phải khớp DEFAULT_ACCELERATOR của electron/shortcut.ts; ⌘⇧R cũ trùng phím tải lại trang của trình duyệt (#83) */
export const DEFAULT_SHORTCUT = 'CommandOrControl+Alt+Shift+R';
/** Mặc định trước #83: data/migrate.ts v9 đổi sang DEFAULT_SHORTCUT, phím người dùng tự đặt thì giữ */
export const OLD_DEFAULT_SHORTCUT = 'CommandOrControl+Shift+R';
export function defaultShortcut(): ShortcutSettings { return { enabled: true, accelerator: DEFAULT_SHORTCUT }; }

/** Dữ liệu thiếu hoặc hỏng thì về mặc định từng trường; giữ giá trị hợp lệ người dùng đã chọn */
export function completeShortcut(v: any): ShortcutSettings {
  const d = defaultShortcut(); if (!v || typeof v !== 'object') return d;
  const accelerator = typeof v.accelerator === 'string' && validateAccelerator(v.accelerator) === null ? v.accelerator : d.accelerator;
  return { enabled: typeof v.enabled === 'boolean' ? v.enabled : d.enabled, accelerator };
}

const MODS = new Set(['CommandOrControl', 'Control', 'Command', 'Super', 'Alt', 'Shift']);
const MAIN_MODS = new Set(['CommandOrControl', 'Control', 'Command', 'Super', 'Alt']);
const NAMED_KEYS = new Set(['Space', 'Tab', 'Return', 'Backspace', 'Delete', 'Insert', 'Home', 'End', 'PageUp', 'PageDown', 'Up', 'Down', 'Left', 'Right']);
const isKey = (k: string) => /^[A-Z0-9]$/.test(k) || /^F([1-9]|1\d|2[0-4])$/.test(k) || NAMED_KEYS.has(k);

/** null nếu hợp lệ, không thì câu tiếng Việt báo lỗi. Cần ít nhất một phím bổ trợ (ngoài Shift) và đúng một phím chính. */
export function validateAccelerator(accel: string): string | null {
  const parts = (accel || '').split('+');
  const keys = parts.filter(p => !MODS.has(p));
  if (keys.length === 0) return 'Cần thêm một phím chính (chữ, số hoặc F1–F24) ngoài các phím bổ trợ.';
  if (keys.length > 1 || !isKey(keys[0])) return 'Tổ hợp này chưa dùng được. Hãy chọn một chữ, số hoặc phím F1–F24 kèm phím bổ trợ.';
  const mods = parts.filter(p => MODS.has(p));
  if (new Set(mods).size !== mods.length) return 'Tổ hợp phím bị lặp phím bổ trợ.';
  if (!mods.some(m => MAIN_MODS.has(m))) return 'Cần giữ Ctrl, Alt hoặc ⌘ cùng với phím chính (chỉ Shift thì dễ trùng khi gõ chữ).';
  return null;
}

const CODE_KEYS: Record<string, string> = {
  Space: 'Space', Tab: 'Tab', Enter: 'Return', NumpadEnter: 'Return', Backspace: 'Backspace', Delete: 'Delete', Insert: 'Insert',
  Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right',
};
/** Tên phím chính theo e.code (không phụ thuộc bố cục bàn phím), null nếu không dùng được */
export function mainKeyOf(code: string): string | null {
  let m = /^Key([A-Z])$/.exec(code) || /^Digit([0-9])$/.exec(code); if (m) return m[1];
  m = /^F(\d{1,2})$/.exec(code); if (m) return +m[1] >= 1 && +m[1] <= 24 ? code : null;
  return CODE_KEYS[code] || null;
}

export type CaptureResult = { kind: 'wait' } | { kind: 'cancel' } | { kind: 'invalid'; error: string } | { kind: 'ok'; accelerator: string };
type KeyInfo = { code: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean };
/** Một lần bấm phím lúc ghi tổ hợp: chỉ bấm phím bổ trợ thì chờ tiếp, Esc không kèm bổ trợ thì huỷ.
    Mac: ⌘ → CommandOrControl, Ctrl → Control. Khác: Ctrl → CommandOrControl, Win → Super. */
export function captureAccelerator(e: KeyInfo, isMac: boolean): CaptureResult {
  if (/^(Control|Shift|Alt|Meta|OS)(Left|Right)$/.test(e.code)) return { kind: 'wait' };
  const mods: string[] = [];
  if (isMac ? e.metaKey : e.ctrlKey) mods.push('CommandOrControl');
  if (isMac ? e.ctrlKey : e.metaKey) mods.push(isMac ? 'Control' : 'Super');
  if (e.altKey) mods.push('Alt');
  if (e.shiftKey) mods.push('Shift');
  if (e.code === 'Escape' && !mods.length) return { kind: 'cancel' };
  const key = mainKeyOf(e.code);
  if (!key) return { kind: 'invalid', error: 'Phím này chưa dùng được làm phím tắt. Hãy chọn chữ, số hoặc F1–F24.' };
  const accelerator = [...mods, key].join('+');
  const error = validateAccelerator(accelerator);
  return error ? { kind: 'invalid', error } : { kind: 'ok', accelerator };
}

/** Chữ hiện cho người dùng, ví dụ 'CommandOrControl+Shift+R' → ['⌘', '⇧', 'R'] (Mac) hoặc ['Ctrl', 'Shift', 'R'] */
export function acceleratorKeys(accel: string, isMac: boolean): string[] {
  const mac: Record<string, string> = { CommandOrControl: '⌘', Command: '⌘', Control: '⌃', Super: '⌘', Alt: '⌥', Shift: '⇧', Return: '↩', Backspace: '⌫', Delete: '⌦', Up: '↑', Down: '↓', Left: '←', Right: '→' };
  const other: Record<string, string> = { CommandOrControl: 'Ctrl', Command: 'Win', Control: 'Ctrl', Super: 'Win', Return: 'Enter', Up: '↑', Down: '↓', Left: '←', Right: '→' };
  const order = ['CommandOrControl', 'Command', 'Control', 'Super', 'Alt', 'Shift'];
  const parts = accel.split('+');
  const mods = order.filter(m => parts.includes(m)), key = parts.filter(p => !MODS.has(p));
  return [...mods, ...key].map(p => (isMac ? mac : other)[p] || p);
}
