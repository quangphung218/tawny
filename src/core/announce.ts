import { $ } from './dom';

/* ---------- TRÌNH ĐỌC MÀN HÌNH: vùng thông báo ---------- */
let srTimer = null;
export function announce(msg: string) {
  const r = $('#sr-live'); if (!r) return;
  r.textContent = ''; clearTimeout(srTimer); srTimer = setTimeout(() => { r.textContent = msg; }, 40);
}
