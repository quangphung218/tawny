/* Đọc một API key đã lưu trong userData/secrets.json (electron/main.ts). Tách khỏi main.ts để test không cần Electron.

   unreadable: có mục đã lưu mà không giải mã được. Gặp sau khi đổi tên Cú Nốt → Tawny trên macOS và Linux: safeStorage đặt
   tên khoá trong Keychain/libsecret theo tên app ("hootnote Safe Storage" → "Tawny Safe Storage"), nên key cũ không giải mã
   được nữa (anh chốt 04/12/2026: chấp nhận nhập lại key). Renderer dùng cờ này để báo người dùng nhập lại key ở màn
   AI models, thay vì hiện như chưa từng có key. Mục trong secrets.json để nguyên tới khi người dùng lưu key mới hay xoá. */

export interface StoredKey { key: string; unreadable: boolean }

export function readStoredKey(entry: unknown, canDecrypt: boolean, decrypt: (data: Buffer) => string): StoredKey {
  if (typeof entry !== 'string' || !entry || !canDecrypt) return { key: '', unreadable: false };
  try {
    const key = decrypt(Buffer.from(entry, 'base64'));
    return key ? { key, unreadable: false } : { key: '', unreadable: true };
  } catch {
    return { key: '', unreadable: true };
  }
}

/** Id các key đã lưu mà không giải mã được, theo thứ tự trong file */
export function unreadableIds(stored: Record<string, unknown>, canDecrypt: boolean, decrypt: (data: Buffer) => string): string[] {
  return Object.keys(stored).filter(id => readStoredKey(stored[id], canDecrypt, decrypt).unreadable);
}
