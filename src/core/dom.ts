/* ---------- HELPERS ---------- */
export const $ = (s: string, r: ParentNode = document): any => r.querySelector(s);
export const $$ = (s: string, r: ParentNode = document): any[] => Array.from(r.querySelectorAll(s));
/* Phím bổ trợ: macOS dùng ⌘, máy khác dùng Ctrl. Trên macOS không nhận Ctrl + chữ, vì Ctrl+K, Ctrl+J… là phím sửa chữ của hệ điều hành trong ô nhập */
export const IS_MAC = /Mac|iPhone|iPad|iPod/.test(navigator.platform || '');
export const MOD_LABEL = IS_MAC ? '⌘' : 'Ctrl';
export function esc(s: unknown) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
/** Đổi chữ của el mà không gỡ node nào: el chỉ có một node chữ thì sửa Text.data của node đó. Trong Chromium, gỡ bất kỳ node
    nào trong trang (kể cả gán textContent, vì nó gỡ node chữ cũ) cắt nhóm hoàn tác của ô đang gõ: ⌘Z chỉ xoá phần gõ sau lần gỡ
    (#233). Chỗ cập nhật chữ theo nhịp (đồng hồ ghi, tiến độ, chữ nhận dạng dở) trên màn có ô gõ dùng hàm này. */
export function setText(el: Node, text: string) {
  const f = el.firstChild;
  if (f && f === el.lastChild && f.nodeType === Node.TEXT_NODE) { if ((f as Text).data !== text) (f as Text).data = text; return; }
  if (!f) { if (text) el.appendChild(document.createTextNode(text)); return; }
  if (el.textContent !== text) el.textContent = text;
}
export function icon(name: string, cls = 'icon') { return `<svg class="${esc(cls)}" aria-hidden="true"><use href="#i-${esc(name)}"/></svg>`; }
