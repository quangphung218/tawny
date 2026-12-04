import { esc } from '../core/dom';
import { noteById } from '../data/query';
import { docPicker, exportDoc, flushDocInput, onDocInput, printDoc, removeDoc, runDoc } from '../docs/view';
import { t } from '../i18n';
import { confirmModal } from '../overlays/modal';

/* ---------- Sự kiện của Viết tài liệu (#57) ----------
   Bộ lắng nghe riêng, đăng ký sau bộ chung (events/index.ts): nút dùng data-action như mọi nút khác; click.ts không biết
   các action này nên bỏ qua. */
export function onContentClick(e: MouseEvent) {
  const btn = (e.target as HTMLElement).closest('[data-action]') as HTMLElement | null; if (!btn) return;
  if (btn.getAttribute('aria-disabled') === 'true') return;
  const a = btn.dataset.action; const n = btn.dataset.note ? noteById(btn.dataset.note) : null;
  switch (a) {
    case 'doc-open': if (n) docPicker(n.id); break;
    case 'doc-write': if (n) void runDoc(n.id, btn.dataset.id || ''); break;
    case 'doc-regen': if (n && n.doc) void runDoc(n.id, n.doc.tpl, [Number(btn.dataset.index)]); break;
    case 'doc-export': if (n && n.doc) { flushDocInput(); exportDoc(n); } break;
    case 'doc-print': if (n && n.doc) { flushDocInput(); printDoc(n); } break;
    case 'doc-remove': if (n && n.doc) confirmModal({ title: t('docs.remove'), text: esc(n.doc.name), okLabel: t('docs.remove'), danger: true, onOk() { removeDoc(n); } }); break;
  }
}

export function onContentInput(e: Event) {
  const el = e.target as HTMLElement;
  if (el.dataset && el.dataset.docSec !== undefined) onDocInput(el);
}
/** Rời ô của một mục: lưu ngay phần đang sửa */
export function onContentFocusOut(e: FocusEvent) { const el = e.target as HTMLElement; if (el.dataset && el.dataset.docSec !== undefined) flushDocInput(); }

export function installContentEvents() {
  document.addEventListener('click', onContentClick);
  document.addEventListener('input', onContentInput);
  document.addEventListener('focusout', onContentFocusOut);
}
