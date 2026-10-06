import { $, icon } from '../core/dom';
import { focusBack, syncInert } from './focus';

export interface ModalOptions {
  title: string; body: string; foot?: string; size?: string;
  onOpen?: (root: HTMLElement) => void; onClose?: () => void; describe?: boolean;
}

/* ---------- MODAL ---------- */
let lastFocus = null;
let modalOnClose = null;
export function openModal({ title, body, foot = '', size = '', onOpen, onClose, describe = false }: ModalOptions) {
  closeModal(true);
  modalOnClose = onClose || null;
  lastFocus = document.activeElement;
  const root = $('#modal-root');
  root.innerHTML = `<div class="scrim" data-scrim>
    <div class="modal ${size}" role="dialog" aria-modal="true" aria-labelledby="modal-title"${describe ? ' aria-describedby="modal-desc"' : ''}>
      <div class="modal-head"><h2 id="modal-title">${title}</h2><button class="btn btn-icon btn-ghost" data-action="close-modal" aria-label="Đóng">${icon('x')}</button></div>
      <div class="modal-body" id="modal-desc">${body}</div>
      ${foot ? `<div class="modal-foot">${foot}</div>` : ''}
    </div></div>`;
  document.body.style.overflow = 'hidden';
  syncInert();
  const first = root.querySelector('input, textarea, select, button:not([data-action="close-modal"])') || root.querySelector('button');
  if (first) first.focus();
  if (onOpen) onOpen(root);
}
export function closeModal(immediate?: boolean) {
  const root = $('#modal-root'); const scrim = root.firstElementChild; if (!scrim) return;
  if (modalOnClose) { const f = modalOnClose; modalOnClose = null; f(); }
  document.body.style.overflow = '';
  if (immediate) root.innerHTML = ''; else { scrim.classList.add('is-leaving'); setTimeout(() => { root.innerHTML = ''; }, 150); }
  syncInert();
  const back = lastFocus; lastFocus = null; focusBack(back);
}
export function confirmModal({ title, text, okLabel = 'Xác nhận', danger = false, onOk }: { title: string; text: string; okLabel?: string; danger?: boolean; onOk: () => void }) {
  openModal({ title, describe: true, body: `<p>${text}</p>`, foot: `<button class="btn" data-action="close-modal">Huỷ</button><button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-action="confirm-ok">${okLabel}</button>`,
    onOpen(root) { root.querySelector('[data-action="confirm-ok"]').addEventListener('click', () => { closeModal(); onOk(); }); } });
}
