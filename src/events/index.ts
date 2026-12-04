import { $$ } from '../core/dom';
import { scrollPos } from '../core/scroll';
import { ui } from '../core/state';
import { installSaveFlush } from '../data/save';
import { onClick, onDblClick } from './click';
import { installContentEvents } from './content';
import { onChange, onFocusOut, onInput, onSubmit, onToggle } from './forms';
import { onFolderEditKey, onShortcutKey, onTabKey, onTagEditKey, onTemplateKey, onTranscriptKey } from './keys';

/** Đăng ký mọi bộ lắng nghe của app, đúng thứ tự gốc trong prototype. Gọi một lần lúc khởi động. */
export function installEvents() {
  document.addEventListener('focusin', e => { const card = e.target && (e.target as any).closest ? (e.target as any).closest('[data-tpl-card]') : null; if (card && ui.tplFocus !== card.dataset.id) { ui.tplFocus = card.dataset.id; $$('[data-tpl-card]').forEach(c => c.setAttribute('tabindex', c === card ? '0' : '-1')); } });
  // Chromium không cuộn hàng ngang khi focus vào mục chỉ khuất một phần; chỉ cuộn khi focus bằng bàn phím để cú bấm chuột không bị trượt khỏi mục.
  document.addEventListener('focusin', e => { const el = e.target as HTMLElement; if (el.parentElement && el.parentElement.classList.contains('od-rail') && el.matches(':focus-visible')) el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); });
  document.addEventListener('toggle', onToggle, true);
  document.addEventListener('click', onClick);
  document.addEventListener('dblclick', onDblClick);
  document.addEventListener('change', onChange);
  document.addEventListener('input', onInput);
  document.addEventListener('focusout', onFocusOut);
  document.addEventListener('submit', onSubmit);
  document.addEventListener('keydown', onTranscriptKey);
  document.addEventListener('keydown', onTemplateKey);
  document.addEventListener('keydown', onTabKey);
  document.addEventListener('keydown', onFolderEditKey); // trước onShortcutKey: Esc trong ô tên thư mục không đóng menu kéo
  document.addEventListener('keydown', onTagEditKey); // trước onShortcutKey: Esc trong ô nhãn không đóng thông báo
  document.addEventListener('keydown', onShortcutKey);
  window.addEventListener('beforeunload', () => { if (ui.current) { ui.scroll[ui.current] = scrollPos(); } });
  installContentEvents(); // sau bộ chung: Viết tài liệu, ảnh và sơ đồ (#57, #58)
  installSaveFlush();
}
