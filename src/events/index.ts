import { onEdgeDown, onStageFocus, onStageKey, onStageScroll, onStageWheel } from '../recording/live-stage';
import { $$ } from '../core/dom';
import { scrollPos } from '../core/scroll';
import { usingKeyboard } from '../overlays/focus';
import { ui } from '../core/state';
import { installSaveFlush } from '../data/save';
import { onClick, onDblClick } from './click';
import { installContentEvents } from './content';
import { onChange, onFocusOut, onInput, onSubmit, onToggle } from './forms';
import { onFindKey, onFolderEditKey, onShortcutKey, onTabKey, onTagEditKey, onTemplateKey, onTranscriptEditKey, onTranscriptKey } from './keys';

/** Đăng ký mọi bộ lắng nghe của app, đúng thứ tự gốc trong prototype. Gọi một lần lúc khởi động. */
export function installEvents() {
  document.addEventListener('focusin', e => { const card = e.target && (e.target as any).closest ? (e.target as any).closest('[data-tpl-card]') : null; if (card && ui.tplFocus !== card.dataset.id) { ui.tplFocus = card.dataset.id; $$('[data-tpl-card]').forEach(c => c.setAttribute('tabindex', c === card ? '0' : '-1')); } });
  // Chromium không cuộn hàng ngang khi focus vào mục chỉ khuất một phần; chỉ cuộn khi focus bằng bàn phím để cú bấm chuột không bị trượt khỏi mục.
  // Mọi hàng cuộn ngang (.od-rail, thanh mục Cài đặt và bộ lọc ở cửa sổ hẹp, hàng tab ghi chú), không chỉ .od-rail (#243).
  const sideways = (p: HTMLElement | null) => !!p && p.scrollWidth > p.clientWidth && /auto|scroll/.test(getComputedStyle(p).overflowX);
  // Tab tới một ô chữ nhiều dòng của biên bản: Chromium chỉ cuộn tới dòng có con trỏ, các dòng dưới còn nằm sau thẻ báo họp
  document.addEventListener('focusin', e => { const el = e.target as HTMLElement; if (usingKeyboard() && el.matches('.enhanced [contenteditable="true"]')) el.scrollIntoView({ block: 'nearest' }); });
  document.addEventListener('focusin', e => { const el = e.target as HTMLElement; if (sideways(el.parentElement) && el.matches(':focus-visible')) el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); });
  document.addEventListener('toggle', onToggle, true);
  document.addEventListener('click', onClick);
  document.addEventListener('dblclick', onDblClick);
  document.addEventListener('change', onChange);
  document.addEventListener('input', onInput);
  document.addEventListener('focusout', onFocusOut);
  document.addEventListener('submit', onSubmit);
  document.addEventListener('keydown', onStageKey); // trước onTranscriptKey: End khi đọc lại là về câu đang nói (#329)
  document.addEventListener('scroll', onStageScroll, true); document.addEventListener('wheel', onStageWheel, { passive: true }); document.addEventListener('pointerdown', onEdgeDown); document.addEventListener('focusin', onStageFocus);
  document.addEventListener('keydown', onTranscriptKey);
  document.addEventListener('keydown', onTranscriptEditKey); // trước onShortcutKey: Esc trong ô sửa dòng chỉ huỷ sửa (#153)
  document.addEventListener('keydown', onFindKey); // trước onShortcutKey: Esc trong thanh tìm chỉ đóng thanh
  document.addEventListener('keydown', onTemplateKey);
  document.addEventListener('keydown', onTabKey);
  document.addEventListener('keydown', onFolderEditKey); // trước onShortcutKey: Esc trong ô tên thư mục không đóng menu kéo
  document.addEventListener('keydown', onTagEditKey); // trước onShortcutKey: Esc trong ô nhãn không đóng thông báo
  document.addEventListener('keydown', onShortcutKey);
  window.addEventListener('beforeunload', () => { if (ui.current) { ui.scroll[ui.current] = scrollPos(); } });
  installContentEvents(); // sau bộ chung: Viết tài liệu, ảnh và sơ đồ (#57, #58)
  installSaveFlush();
}
