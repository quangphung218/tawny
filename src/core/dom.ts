/* ---------- HELPERS ---------- */
export const $ = (s: string, r: ParentNode = document): any => r.querySelector(s);
export const $$ = (s: string, r: ParentNode = document): any[] => Array.from(r.querySelectorAll(s));
/* Phím bổ trợ: macOS dùng ⌘, máy khác dùng Ctrl. Trên macOS không nhận Ctrl + chữ, vì Ctrl+K, Ctrl+J… là phím sửa chữ của hệ điều hành trong ô nhập */
export const IS_MAC = /Mac|iPhone|iPad|iPod/.test(navigator.platform || '');
export const MOD_LABEL = IS_MAC ? '⌘' : 'Ctrl';
export function esc(s: unknown) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
export function icon(name: string, cls = 'icon') { return `<svg class="${esc(cls)}" aria-hidden="true"><use href="#i-${esc(name)}"/></svg>`; }
