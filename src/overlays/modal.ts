import { $, esc, icon } from '../core/dom';
import { morph } from '../core/morph';
import { t } from '../i18n';
import { focusBack, syncInert } from './focus';

export interface ModalOptions {
  title: string; body: string; foot?: string; size?: string;
  onOpen?: (root: HTMLElement) => void; onClose?: () => void; describe?: boolean;
}

/* ---------- MODAL ---------- */
let lastFocus = null;
let modalOnClose = null;
let leaveTimer = 0;
const firstControl = (root: HTMLElement): HTMLElement | null => root.querySelector('input, textarea, select, button:not([data-action="close-modal"])') || root.querySelector('button');
export function openModal({ title, body, foot = '', size = '', onOpen, onClose, describe = false }: ModalOptions) {
  const root = $('#modal-root'); const cur = root.firstElementChild;
  const html = `<div class="scrim" data-scrim>
    <div class="modal ${esc(size)}" role="dialog" aria-modal="true" aria-labelledby="modal-title"${describe ? ' aria-describedby="modal-desc"' : ''}>
      <div class="modal-head"><h2 id="modal-title">${title}</h2><button class="btn btn-icon btn-ghost" data-action="close-modal" aria-label="${t('common.close')}">${icon('x')}</button></div>
      <div class="modal-body" id="modal-desc">${body}</div>
      ${foot ? `<div class="modal-foot">${foot}</div>` : ''}
    </div></div>`;
  // Hộp đang mở (tiến trình → lỗi, đang chạy → so sánh, cập nhật lại chính nó): đổi tại chỗ, scrim và khung hộp giữ node nên hiệu ứng mở không chạy lại
  if (cur && !cur.classList.contains('is-leaving')) {
    if (modalOnClose) { const f = modalOnClose; modalOnClose = null; f(); }
    modalOnClose = onClose || null;
    const was = $('#modal-title', root)?.innerHTML; const ae = document.activeElement;
    morph(root, html);
    const same = $('#modal-title', root).innerHTML === was;
    // Cùng hộp: giữ focus và chỗ đang cuộn. Hộp khác: như vừa mở, focus ô đầu, cuộn về đầu.
    if (!same) { const b = $('.modal-body', root); if (b) b.scrollTop = 0; }
    if (!same || !ae || !ae.isConnected || !root.contains(ae)) { const first = firstControl(root); if (first) first.focus(); }
    syncInert();
    if (onOpen) onOpen(root);
    return;
  }
  closeModal(true);
  modalOnClose = onClose || null;
  lastFocus = document.activeElement;
  root.innerHTML = html;
  document.body.style.overflow = 'hidden';
  syncInert();
  const first = firstControl(root);
  if (first) first.focus();
  if (onOpen) onOpen(root);
}
export function closeModal(immediate?: boolean) {
  const root = $('#modal-root'); const scrim = root.firstElementChild; if (!scrim) return;
  // Hộp đang mờ đi mà bị đóng ngay (mở hộp khác): gỡ luôn, để hẹn giờ cũ không xoá mất hộp mới
  clearTimeout(leaveTimer);
  if (scrim.classList.contains('is-leaving')) { root.innerHTML = ''; return; }
  if (modalOnClose) { const f = modalOnClose; modalOnClose = null; f(); }
  document.body.style.overflow = '';
  if (immediate) root.innerHTML = ''; else { scrim.classList.add('is-leaving'); leaveTimer = window.setTimeout(() => { root.innerHTML = ''; }, 150); }
  syncInert();
  const back = lastFocus; lastFocus = null; focusBack(back);
}
/** onOk nhận gốc của hộp (đã đóng): đọc ô chọn trong text, ví dụ "Xoá cả bản Markdown" của Xoá toàn bộ dữ liệu (#165) */
export function confirmModal({ title, text, okLabel = t('overlays.confirm'), danger = false, onOk }: { title: string; text: string; okLabel?: string; danger?: boolean; onOk: (root: HTMLElement) => void }) {
  openModal({ title, describe: true, body: `<p>${text}</p>`, foot: `<button class="btn" data-action="close-modal">${t('common.cancel')}</button><button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-action="confirm-ok">${okLabel}</button>`,
    // Gán onclick (không addEventListener): nút có thể là node còn giữ từ hộp trước khi đổi tại chỗ, phải thay hẳn hành động cũ
    onOpen(root) { root.querySelector<HTMLElement>('[data-action="confirm-ok"]').onclick = () => { closeModal(); onOk(root); }; } });
}
