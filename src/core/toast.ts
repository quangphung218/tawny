import { focusBack } from '../overlays/focus';
import { t } from '../i18n';
import { $, IS_MAC, icon } from './dom';

/* ---------- TOAST ---------- */
/** Trả hàm gỡ thông báo ngay, cho lúc Hoàn tác không còn tác dụng.
    onExpire: gọi một lần khi thông báo rời màn mà không bấm Hoàn tác (hết giờ, nút Đóng, phím Esc). */
export function toast(msg: string, type = 'success', ms = 3200, undo?: () => void, onExpire?: () => void): () => void {
  const root = $('#toast-root'); const el = document.createElement('div');
  let undone = false;
  // Theo dõi lúc node bị gỡ thay vì móc vào từng lối đóng: phím Esc (events/keys) gỡ thông báo ở chỗ khác
  if (onExpire) new MutationObserver((_, mo) => { if (el.isConnected) return; mo.disconnect(); if (!undone) onExpire(); }).observe(root, { childList: true });
  el.className = 'toast toast-' + type; el.setAttribute('role', 'status');
  const ic = type === 'success' ? 'check' : type === 'error' ? 'alert' : 'info';
  el.innerHTML = `${icon(ic)}<span>${msg}</span>${undo ? `<button class="btn btn-sm" type="button" data-toast-undo aria-keyshortcuts="${IS_MAC ? 'Meta+Z' : 'Control+Z'}" title="${t('common.undoShortcut', { keys: `${IS_MAC ? '⌘' : 'Ctrl'} Z` })}">${icon('undo', 'icon icon-sm')}${t('common.undo')}</button><button class="btn btn-icon btn-sm btn-ghost" type="button" data-toast-close aria-label="${t('common.closeNotice')}">${icon('x', 'icon icon-sm')}</button>` : ''}`; root.appendChild(el);
  const leave = () => { if (!el.isConnected) return; el.classList.add('is-leaving'); setTimeout(() => el.remove(), 160); };
  if (undo) {
    el.dataset.undo = '1';
    el.querySelector('[data-toast-undo]').addEventListener('click', () => { undone = true; el.remove(); undo(); });
    el.querySelector('[data-toast-close]').addEventListener('click', () => { const hadFocus = el.contains(document.activeElement); leave(); if (hadFocus) focusBack(null); });
  }
  const drop = () => el.remove();
  // Đang chờ hộp thoại đóng (overlays/toast-place.ts): hiện ra rồi mới đếm đủ giờ
  let waited = false;
  const over = () => { if (el.classList.contains('is-waiting')) { waited = true; setTimeout(over, 300); } else if (waited) { waited = false; setTimeout(over, ms); } else leave(); };
  if (!undo) { setTimeout(over, ms); return drop; }
  /* Thông báo có Hoàn tác: hiện UNDO_TOAST_MS, tạm dừng đếm khi chuột đang nằm trên hoặc focus đang ở trong thông báo */
  let left = UNDO_TOAST_MS, started = Date.now(), timer = setTimeout(leave, left);
  const pause = () => { if (!timer) return; clearTimeout(timer); timer = null; left -= Date.now() - started; };
  const resume = () => { if (timer || !el.isConnected || el.matches(':hover') || el.contains(document.activeElement)) return; started = Date.now(); timer = setTimeout(leave, Math.max(left, 1500)); };
  el.addEventListener('mouseenter', pause); el.addEventListener('focusin', pause);
  el.addEventListener('mouseleave', resume); el.addEventListener('focusout', () => setTimeout(resume, 0));
  return drop;
}
export const UNDO_TOAST_MS = 10000;
