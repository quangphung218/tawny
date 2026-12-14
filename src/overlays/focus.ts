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
/* Cách nhập gần nhất (#225). Esc là một phím, nên sau Esc Chromium coi focus do script đặt là focus bằng phím và vẽ vòng
   trên nút mở, dù người dùng mở lớp phủ bằng chuột. Vì vậy app tự nhớ: bấm chuột thì "chuột"; Tab, mũi tên, Enter, Space,
   Home, End, PageUp, PageDown thì "phím". Esc, chữ và tổ hợp ⌘ không đổi cách nhập. Mặc định là phím: chưa rõ thì vẫn hiện vòng. */
const NAV_KEYS = new Set(['Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter', ' ', 'Home', 'End', 'PageUp', 'PageDown']);
let pointer = false;
document.addEventListener('pointerdown', () => { pointer = true; }, true);
document.addEventListener('keydown', e => { if (NAV_KEYS.has(e.key)) pointer = false; }, true);
/** true: lần nhập gần nhất là phím điều hướng (vòng focus nên hiện). Lớp phủ đọc giá trị này lúc mở và giữ đến lúc đóng. */
export const usingKeyboard = () => !pointer;
/** Ô nhập chữ: ô gõ chữ, textarea, contenteditable. Các ô này có handler focusout lưu chữ (nhãn, thư mục, tiêu đề, dòng lời thoại). */
const TEXT_ENTRY = 'textarea, [contenteditable]:not([contenteditable="false"]), input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="range"]):not([type="color"]):not([type="file"])';
/** Focus không cuộn trang; vòng focus chỉ hiện khi `ring` (FocusOptions.focusVisible, Chromium của Electron 44 có hỗ trợ).
    Phần tử đang giữ focus mà vừa nhận phím (Esc) thì Chromium đã bật :focus-visible, focus() lần nữa không tắt được: blur trước.
    Không bao giờ blur ô nhập chữ đang giữ focus: focusout của nó lưu chữ gõ dở (ô nhãn lưu "sa" thành nhãn và đóng ô, #227).
    Ô nhập chữ luôn hiện vòng khi có focus, nên giữ nguyên là đúng. */
export function focusWith(el: HTMLElement, ring: boolean) {
  if (document.activeElement === el) {
    if (el.matches(TEXT_ENTRY)) return;
    if (!ring) el.blur();
  }
  el.focus({ preventScroll: true, focusVisible: ring } as FocusOptions);
}
/* Ô chọn tự vẽ (core/select.ts, giữ nguyên văn prototype nên không sửa ở đó): Esc đóng danh sách, focus vẫn ở ô và Chromium
   bật vòng vì Esc là phím. Danh sách mở bằng chuột (chưa dùng phím điều hướng) thì sau khi đóng focus lại ô không kèm vòng. */
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape' || !pointer) return;
  const box = (e.target as Element)?.closest?.<HTMLElement>('.sel-box[aria-expanded="true"]'); if (!box) return;
  setTimeout(() => { if (pointer && document.activeElement === box && box.getAttribute('aria-expanded') !== 'true') focusWith(box, false); });
}, true);
/** Trả focus về nút đã mở lớp phủ. `openedByKeyboard`: cách nhập lúc mở; vòng hiện nếu mở bằng phím hoặc người dùng đã dùng phím sau đó. */
export function focusBack(el, openedByKeyboard = false) {
  const ring = openedByKeyboard || usingKeyboard();
  if (el && el.isConnected && el.focus && !el.closest('[inert]')) { focusWith(el, ring); return; }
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
  if (next) { e.preventDefault(); focusWith(next, true); }
}, true);
