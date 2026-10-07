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
/** Chỉ dùng trong test: đọc lại window.cuNot */
export function resetSecretsForTest() { inKeychain = null; }

export function getKey(profiles: Profiles, id: string): string {
  if (keysInKeychain()) { const k = bridge()!.secrets!.get(id); if (k) return k; }
  // Web, hoặc key chưa mã hoá được nên còn giữ trong hồ sơ
  return (profiles[id] && profiles[id].key) || '';
}

export function setKey(profiles: Profiles, id: string, value: string) {
  if (keysInKeychain()) {
    if (!value) { deleteKey(profiles, id); return; }
    if (bridge()!.secrets!.set(id, value)) { if (profiles[id]) delete profiles[id].key; return; }
  }
  // Web, hoặc desktop không mã hoá được: giữ như cũ
  profiles[id] = { ...(profiles[id] || {}), key: value };
}

export function deleteKey(profiles: Profiles, id: string) {
  if (keysInKeychain()) bridge()!.secrets!.delete(id);
  if (profiles[id]) delete profiles[id].key;
}
