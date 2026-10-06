import { $$ } from '../core/dom';
import { scrollPos } from '../core/scroll';
import { ui } from '../core/state';
import { onClick } from './click';
import { onChange, onFocusOut, onInput, onSubmit, onToggle } from './forms';
import { onShortcutKey, onTabKey, onTemplateKey, onTranscriptKey } from './keys';

/** Đăng ký mọi bộ lắng nghe của app, đúng thứ tự gốc trong prototype. Gọi một lần lúc khởi động. */
export function installEvents() {
  document.addEventListener('focusin', e => { const card = e.target && (e.target as any).closest ? (e.target as any).closest('[data-tpl-card]') : null; if (card && ui.tplFocus !== card.dataset.id) { ui.tplFocus = card.dataset.id; $$('[data-tpl-card]').forEach(c => c.setAttribute('tabindex', c === card ? '0' : '-1')); } });
  document.addEventListener('toggle', onToggle, true);
  document.addEventListener('click', onClick);
  document.addEventListener('change', onChange);
  document.addEventListener('input', onInput);
  document.addEventListener('focusout', onFocusOut);
  document.addEventListener('submit', onSubmit);
  document.addEventListener('keydown', onTranscriptKey);
  document.addEventListener('keydown', onTemplateKey);
  document.addEventListener('keydown', onTabKey);
  document.addEventListener('keydown', onShortcutKey);
  window.addEventListener('beforeunload', () => { if (ui.current) { ui.scroll[ui.current] = scrollPos(); } });
}
