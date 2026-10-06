import { $, $$ } from '../core/dom';

/* Lớp phủ (hộp thoại, bảng lệnh, menu kéo, đếm ngược): phần nền bị khoá bằng inert,
   phím Tab chỉ chạy vòng trong lớp phủ trên cùng, đóng thì trả focus về nút đã mở. */
export const INERT_ROOTS = ['#app', '#bottom-nav', '#recbar-root', '#onboard-root', '#detect-root'];
export function overlayState() {
  const m = $('#modal-root').firstElementChild;
  return { modal: !!(m && !m.classList.contains('is-leaving')), pal: !!$('#palette-root').firstElementChild, drawer: $('#drawer-root').classList.contains('is-open'), cd: !!document.querySelector('.countdown') };
}
export function syncInert() {
  const o = overlayState(); const any = o.modal || o.pal || o.drawer || o.cd;
  INERT_ROOTS.forEach(sel => { const el = $(sel); if (el) el.toggleAttribute('inert', any); });
  $('#drawer-root').toggleAttribute('inert', o.drawer && (o.modal || o.pal || o.cd));
  $('#modal-root').toggleAttribute('inert', o.modal && (o.pal || o.cd));
}
export function focusables(root) {
  return $$('a[href], button, input, select, textarea, [tabindex], [contenteditable="true"]', root)
    .filter(el => !el.disabled && el.getAttribute('tabindex') !== '-1' && !el.closest('[hidden], [inert]') && el.getClientRects().length);
}
export function focusBack(el) {
  if (el && el.isConnected && el.focus && !el.closest('[inert]')) { el.focus({ preventScroll: true }); return; }
  const v = $('#view'); if (v && !v.closest('[inert]')) v.focus({ preventScroll: true });
}
document.addEventListener('keydown', e => {
  if (e.key !== 'Tab') return;
  const o = overlayState(); if (o.pal) return; // bảng lệnh tự giữ focus trong ô tìm
  const top = o.cd ? document.querySelector('.countdown') : o.modal ? $('#modal-root') : o.drawer ? $('#drawer') : null;
  if (!top) return;
  const list = focusables(top); if (!list.length) { e.preventDefault(); return; }
  const i = list.indexOf(document.activeElement); let next = null;
  if (e.shiftKey) { if (i <= 0) next = list[list.length - 1]; }
  else if (i === -1 || i === list.length - 1) next = list[0];
  if (next) { e.preventDefault(); next.focus(); }
}, true);
