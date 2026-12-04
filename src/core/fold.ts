/* ---------- Gấp chữ tiếng Việt để tìm không dấu (#74) ----------
   "Phỏng vấn" → "phong van", "Đồng bộ" → "dong bo". Viết thường, tách dấu (NFD), bỏ mọi dấu kết hợp (\p{M}), đ → d.
   Chuỗi vào dạng NFC hay NFD đều ra cùng kết quả. */
export function foldVi(s: string): string {
  return String(s).toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd');
}

/** Từ khoá có dấu (kể cả đ/Đ) thì tìm đúng dấu; không dấu thì tìm theo chữ đã gấp. */
export function hasDiacritics(s: string): boolean {
  return /[\p{M}đĐ]/u.test(String(s).normalize('NFD'));
}
