import { state } from '../core/state';
import { isAvatarData } from './avatar-data';
import { save } from './save';

export { AVATAR_MAX_DATA, isAvatarData } from './avatar-data';

/* ---------- Ảnh đại diện của người dùng ----------
   Ảnh chọn ở Cài đặt › Tài khoản được thu về tối đa AVATAR_PX mỗi cạnh bằng canvas rồi lưu thành data URL nhỏ trong
   settings.avatar (localStorage, cùng chỗ với cài đặt khác). Không gửi đi đâu; chuỗi rỗng là chưa có ảnh (hiện chữ viết tắt). */
export const AVATAR_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
export const AVATAR_MAX_BYTES = 5 * 1024 * 1024;
export const AVATAR_PX = 256;

export class AvatarError extends Error {}

/** Kiểm loại file và dung lượng trước khi đọc ảnh; lỗi ném AvatarError với câu tiếng Việt cho toast */
export function validateAvatarFile<T extends { type: string; size: number }>(file: T | null | undefined): asserts file is T {
  if (!file) throw new AvatarError('Bạn chưa chọn ảnh.');
  if (!AVATAR_TYPES.includes(file.type)) throw new AvatarError('Chỉ dùng được ảnh PNG, JPG hoặc WebP.');
  if (!file.size) throw new AvatarError('File ảnh trống, hãy chọn ảnh khác.');
  if (file.size > AVATAR_MAX_BYTES) throw new AvatarError('Ảnh lớn hơn 5 MB, hãy chọn ảnh nhỏ hơn.');
}

/** Kích thước sau khi thu nhỏ giữ tỉ lệ, cạnh dài nhất không quá max; ảnh nhỏ hơn giữ nguyên */
export function fitSize(w: number, h: number, max = AVATAR_PX) {
  const k = Math.min(1, max / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

/** Đọc ảnh, thu về ≤ AVATAR_PX bằng canvas, trả data URL (webp, trình duyệt không mã hoá được webp thì png) */
export async function resizeAvatar(file: Blob, max = AVATAR_PX): Promise<string> {
  let img: ImageBitmap;
  try { img = await createImageBitmap(file); } catch { throw new AvatarError('Không đọc được ảnh này, hãy chọn ảnh khác.'); }
  try {
    if (!img.width || !img.height) throw new AvatarError('Không đọc được ảnh này, hãy chọn ảnh khác.');
    const { w, h } = fitSize(img.width, img.height, max);
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    if (!ctx) throw new AvatarError('Máy này chưa xử lý được ảnh, hãy thử lại.');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, w, h);
    let url = c.toDataURL('image/webp', 0.85);
    if (!url.startsWith('data:image/webp')) url = c.toDataURL('image/png');
    if (!isAvatarData(url)) throw new AvatarError('Không xử lý được ảnh này, hãy chọn ảnh khác.');
    return url;
  } finally { if (img.close) img.close(); }
}

/** Kiểm rồi thu nhỏ file người dùng chọn: dùng cho ảnh xem trước */
export async function prepareAvatar(file: File | null | undefined) { validateAvatarFile(file); return resizeAvatar(file); }

export function getAvatar(): string { const v = state.settings.avatar; return isAvatarData(v) ? v : ''; }
export function saveAvatar(url: string) {
  if (!isAvatarData(url)) throw new AvatarError('Ảnh không hợp lệ, hãy chọn lại.');
  state.settings.avatar = url; save();
}
export function removeAvatar() { state.settings.avatar = ''; save(); }
