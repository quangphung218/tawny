import { announce } from '../core/announce';
import { $$ } from '../core/dom';

/* ---------- TRÌNH ĐỌC MÀN HÌNH: nối ô nhập với gợi ý và lỗi ---------- */
let fieldSeq = 0;
export function wireField(field) {
  const ctl = field.querySelector('input, select, textarea, [contenteditable="true"]'); if (!ctl) return;
  if (!ctl.id) ctl.id = 'fld-' + (++fieldSeq);
  const hint = field.querySelector(':scope > .hint'); const err = field.querySelector(':scope > .error, :scope .error');
  const ids = [];
  if (hint) { if (!hint.id) hint.id = ctl.id + '-hint'; ids.push(hint.id); }
  if (err) { if (!err.id) err.id = ctl.id + '-err'; ids.push(err.id); }
  if (ids.length) ctl.setAttribute('aria-describedby', ids.join(' '));
  if (field.querySelector('label .req')) ctl.setAttribute('aria-required', 'true');
  syncField(field, true);
}
export function syncField(field, quiet?: boolean) {
  const ctl = field.querySelector('input, select, textarea, [contenteditable="true"]'); if (!ctl) return;
  const on = field.classList.contains('has-error');
  ctl.setAttribute('aria-invalid', on ? 'true' : 'false');
  const was = field.dataset.errOn === '1'; field.dataset.errOn = on ? '1' : '0';
  if (on && !was && !quiet) { const err = field.querySelector('.error'); if (err) announce((err.textContent || '').trim()); }
}
new MutationObserver(muts => {
  muts.forEach(m => {
    if (m.type === 'attributes') { if ((m.target as Element).classList && (m.target as Element).classList.contains('field')) syncField(m.target); return; }
    m.addedNodes.forEach(n => { if (n.nodeType !== 1) return; if ((n as Element).classList.contains('field')) wireField(n); $$('.field', n as Element).forEach(wireField); });
  });
}).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
