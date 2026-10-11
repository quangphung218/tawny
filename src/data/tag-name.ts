/* Chuẩn hoá tên nhãn, không phụ thuộc state: migration (data/migrate.ts) chạy trong lúc core/state đang khởi tạo,
   nên không được import data/tags.ts (vòng import). Nơi khác dùng qua data/tags.ts. */

export const TAG_MAX = 20;

/** Bỏ khoảng trắng hai đầu, gộp khoảng trắng giữa, viết thường, cắt còn TAG_MAX ký tự. */
export function normalizeTag(s: string): string {
  return String(s ?? '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('vi').slice(0, TAG_MAX).trimEnd();
}
