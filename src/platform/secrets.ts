import { t } from '../i18n';
import { bridge } from './bridge';

/* =====================================================================
   API key theo nhà cung cấp.
   Desktop: mã hoá bằng Electron safeStorage (Keychain trên macOS), lưu trong userData, không nằm trong localStorage.
   Web: như prototype, key nằm trong settings.ai.profiles[id].key (lưu cùng dữ liệu ở localStorage).
   ===================================================================== */
type Profiles = Record<string, any>;

let inKeychain: boolean | null = null;
/** true khi key được cất ở Keychain (bản desktop có safeStorage) */
export function keysInKeychain(): boolean {
  if (inKeychain === null) { const s = bridge()?.secrets; inKeychain = !!s && s.available(); }
  return inKeychain;
}
/** Chỉ dùng trong test: đọc lại window.tawny */
export function resetSecretsForTest() { inKeychain = null; }

/** Key nằm trong hồ sơ: bản web, hoặc desktop chưa mã hoá được. Key trong Keychain không đọc được từ renderer. */
export function getWebKey(profiles: Profiles, id: string): string {
  return (profiles[id] && profiles[id].key) || '';
}

const hintOf = (key: string) => (key ? '••••' + (key.length >= 8 ? key.slice(-4) : '') : '');

function keychainState(id: string): { has: boolean; hint: string; unreadable?: boolean } {
  return keysInKeychain() ? bridge()!.secrets!.has(id) : { has: false, hint: '' };
}

/** Key đã lưu trong Keychain mà không giải mã được nữa (khoá safeStorage đổi, electron/secret-read.ts):
    người dùng cần nhập lại. Lưu key mới thì main ghi đè mục cũ, cờ này hết (main không trả has và unreadable cùng lúc). */
export function keyUnreadable(id: string): boolean {
  return !!keychainState(id).unreadable;
}
/** Id mọi key không giải mã được, để báo một lần lúc mở app (src/desktop/key-notice.ts) */
export function unreadableKeys(): string[] {
  if (!keysInKeychain()) return [];
  try { return bridge()!.secrets!.unreadable?.() || []; } catch { return []; }
}

export function hasKey(profiles: Profiles, id: string): boolean {
  return keychainState(id).has || !!getWebKey(profiles, id);
}

/** '••••' + 4 ký tự cuối của key đang lưu (khớp electron/main.ts), rỗng nếu chưa có key. Dùng cho placeholder. */
export function keyMask(profiles: Profiles, id: string): string {
  const k = keychainState(id);
  return k.has ? k.hint : hintOf(getWebKey(profiles, id));
}

/** Key đang lưu thành chữ đọc được (trình đọc màn hình không đọc chuỗi ••••): 'Đã lưu key kết thúc bằng 1234', rỗng nếu chưa có key */
export function keyHint(profiles: Profiles, id: string): string {
  const mask = keyMask(profiles, id);
  if (!mask) return '';
  const tail = mask.replace(/^•+/, '');
  return tail ? t('platform.keySavedEnding', { tail }) : t('platform.keySaved');
}

export function setKey(profiles: Profiles, id: string, value: string) {
  if (keysInKeychain()) {
    if (!value) { deleteKey(profiles, id); return; }
    if (bridge()!.secrets!.set(id, value)) { if (profiles[id]) delete profiles[id].key; return; }
  }
  // Web, hoặc desktop không mã hoá được: giữ như cũ
  profiles[id] = { ...(profiles[id] || {}), key: value };
}

/** Trả false khi key vẫn còn trên đĩa (không ghi được secrets.json) */
export function deleteKey(profiles: Profiles, id: string): boolean {
  const gone = !keysInKeychain() || (bridge()!.secrets!.delete(id) as unknown) !== false;
  if (profiles[id]) delete profiles[id].key;
  return gone;
}
