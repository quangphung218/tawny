import { $, esc, icon } from '../core/dom';
import { morph } from '../core/morph';
import { t } from '../i18n';
import { focusBack, focusWith, syncInert, usingKeyboard } from './focus';

export interface ModalOptions {
  title: string; body: string; foot?: string; size?: string;
  onOpen?: (root: HTMLElement) => void; onClose?: () => void; describe?: boolean;
  /** Selector của nút nhận focus khi mở (hộp xác nhận nguy hiểm: nút Huỷ). Không đặt: ô nhập đầu, không có thì chính hộp. */
  focus?: string;
}

/* ---------- MODAL ---------- */
let lastFocus = null;
let openedByKeyboard = true;
let modalOnClose = null;
let leaveTimer = 0;
/* Focus khi mở (#225): nút `focus` đã chỉ định (Huỷ của hộp nguy hiểm), rồi ô nhập đầu tiên, không có thì chính khung hộp
   (tabindex="-1", không vẽ vòng). Không bao giờ focus nút chính hay nút xoá: Enter, Space không được chạy hành động ngay khi hộp vừa mở. */
function focusFirst(root: HTMLElement, want: string, kb: boolean) {
  const btn = want ? root.querySelector<HTMLElement>(want) : null;
  if (btn) { focusWith(btn, kb); return; }
  const field = root.querySelector<HTMLElement>('input, textarea, select');
  if (field) { field.focus(); return; }
  const box = root.querySelector<HTMLElement>('.modal'); if (box) focusWith(box, false);
}
export function openModal({ title, body, foot = '', size = '', onOpen, onClose, describe = false, focus = '' }: ModalOptions) {
  const root = $('#modal-root'); const cur = root.firstElementChild;
  const html = `<div class="scrim" data-scrim>
    <div class="modal ${esc(size)}" tabindex="-1" role="dialog" aria-modal="true" aria-labelledby="modal-title"${describe ? ' aria-describedby="modal-desc"' : ''}>
      <div class="modal-head"><h2 id="modal-title">${title}</h2><button class="btn btn-icon btn-ghost" data-action="close-modal" aria-label="${t('common.close')}">${icon('x')}</button></div>
      <div class="modal-body" id="modal-desc">${body}</div>
      ${foot ? `<div class="modal-foot">${foot}</div>` : ''}
    </div></div>`;
  // Hộp đang mở (tiến trình → lỗi, đang chạy → so sánh, cập nhật lại chính nó): đổi tại chỗ, scrim và khung hộp giữ node nên hiệu ứng mở không chạy lại
  if (cur && !cur.classList.contains('is-leaving')) {
    if (modalOnClose) { const f = modalOnClose; modalOnClose = null; f(); }
    modalOnClose = onClose || null;
    const was = $('#modal-title', root)?.innerHTML; const ae = document.activeElement;
    const h = document.createElement('h2'); h.innerHTML = title; const same = h.innerHTML === was;
    morph(root, html, { typed: same });
    // Cùng hộp: giữ focus, chữ đang gõ và chỗ đang cuộn. Hộp khác: như vừa mở, focus ô đầu, cuộn về đầu.
    if (!same) { const b = $('.modal-body', root); if (b) b.scrollTop = 0; }
    if (!same || !ae || !ae.isConnected || !root.contains(ae)) focusFirst(root, focus, usingKeyboard());
    syncInert();
    if (onOpen) onOpen(root);
    return;
  }
  closeModal(true);
  modalOnClose = onClose || null;
  lastFocus = document.activeElement; openedByKeyboard = usingKeyboard();
  root.innerHTML = html;
  document.body.style.overflow = 'hidden';
  syncInert();
  focusFirst(root, focus, openedByKeyboard);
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
  const back = lastFocus; lastFocus = null; focusBack(back, openedByKeyboard);
  closedListeners.forEach(f => f());
}
/* Gọi sau mỗi lần đóng hộp (Huỷ, Esc, nút X, bấm ra ngoài, nút đóng rồi làm tiếp). Hộp đổi tại chỗ sang hộp khác thì không gọi:
   vẫn còn một hộp đang mở. recording/draft.ts dùng để xoá ghi chú nháp của Ghi âm ngay khi luồng ghi dừng (#232). */
const closedListeners: Array<() => void> = [];
export function onModalClosed(f: () => void) { closedListeners.push(f); }
/** onOk nhận gốc của hộp (đã đóng): đọc ô chọn trong text, ví dụ "Xoá cả bản Markdown" của Xoá toàn bộ dữ liệu (#165) */
/** danger: nút xác nhận màu đỏ và focus ban đầu ở nút Huỷ (#225), để Enter hay Space ngay sau khi mở không xoá gì. */
export function confirmModal({ title, text, okLabel = t('overlays.confirm'), danger = false, onOk }: { title: string; text: string; okLabel?: string; danger?: boolean; onOk: (root: HTMLElement) => void }) {
  openModal({ title, describe: true, focus: danger ? '.modal-foot [data-action="close-modal"]' : '', body: `<p>${text}</p>`, foot: `<button class="btn" data-action="close-modal">${t('common.cancel')}</button><button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-action="confirm-ok">${okLabel}</button>`,
    // Gán onclick (không addEventListener): nút có thể là node còn giữ từ hộp trước khi đổi tại chỗ, phải thay hẳn hành động cũ
    onOpen(root) { root.querySelector<HTMLElement>('[data-action="confirm-ok"]').onclick = () => { closeModal(); onOk(root); }; } });
}
