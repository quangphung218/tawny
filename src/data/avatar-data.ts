/* Kiểm chuỗi ảnh đại diện (settings.avatar). Tách khỏi avatar.ts để migrate.ts dùng được mà không import vòng
   qua core/state → store → migrate. */
/** Ảnh 256px nén webp/jpeg chỉ vài chục KB; quá mức này coi như hỏng để không làm đầy localStorage */
export const AVATAR_MAX_DATA = 400 * 1024;
const DATA_URL = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/;

/** Chuỗi có phải data URL ảnh hợp lệ để lưu và gắn vào <img> */
export function isAvatarData(v: unknown): v is string { return typeof v === 'string' && v.length <= AVATAR_MAX_DATA && DATA_URL.test(v); }
