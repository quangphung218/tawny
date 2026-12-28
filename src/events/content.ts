import { allNotes } from '../data/trash';
import { esc } from '../core/dom';
import { state } from '../core/state';
import { toast } from '../core/toast';
import { noteById } from '../data/query';
import { save } from '../data/save';
import { anyNote } from '../data/trash';
import type { MeetLang } from '../data/types';
import { dropTerm, openTerms, openTMenu, setTrView } from '../screens/transcript-tr';
import { stopNoteTranslate, translateNote } from '../transcript/translate-note';
import { onAgentClick } from '../agents/view';
import { docPicker, exportDoc, flushDocInput, onDocInput, printDoc, removeDoc, runDoc } from '../docs/view';
import { t } from '../i18n';
import { exportNoteZip } from '../media/export';
import { toggleAutoShot } from '../media/auto-shot';
import { clearMedia, dropShots } from '../media/store';
import { addImages, captureScreen, confirmDeleteShot, confirmClearAuto, onRawChanged, pickImages, toggleClip } from '../media/view';
import { drawDiagram } from '../ai/diagram';
import { confirmModal } from '../overlays/modal';
import { render } from '../router';
import { recCaptureMenu } from '../screens/editor';
import { setRecLang } from '../recording/capture';
import { toggleTranslate } from '../recording/live-translate';

/* ---------- Sự kiện của Viết tài liệu (#57) và ảnh, sơ đồ trong ghi chú (#58) ----------
   Bộ lắng nghe riêng, đăng ký sau bộ chung (events/index.ts): nút dùng data-action như mọi nút khác; click.ts không biết
   các action này nên bỏ qua. */
export function onContentClick(e: MouseEvent) {
  const btn = (e.target as HTMLElement).closest('[data-action]') as HTMLElement | null; if (!btn) return;
  if (btn.getAttribute('aria-disabled') === 'true') return;
  // Agent trên máy (#55, src/agents/view.ts)
  if (onAgentClick(btn)) return;
  const a = btn.dataset.action; const n = btn.dataset.note ? noteById(btn.dataset.note) : null;
  switch (a) {
    case 'doc-open': if (n) docPicker(n.id); break;
    case 'doc-write': if (n) void runDoc(n.id, btn.dataset.id || ''); break;
    case 'doc-regen': if (n && n.doc) void runDoc(n.id, n.doc.tpl, [Number(btn.dataset.index)]); break;
    case 'doc-export': if (n && n.doc) { flushDocInput(); exportDoc(n); } break;
    case 'doc-print': if (n && n.doc) { flushDocInput(); void printDoc(n); } break;
    case 'doc-remove': if (n && n.doc) confirmModal({ title: t('docs.remove'), text: esc(n.doc.name), okLabel: t('docs.remove'), danger: true, onOk() { removeDoc(n); } }); break;
    case 'media-insert': if (n) pickImages(n.id); break;
    case 'rec-capture-menu': if (n) recCaptureMenu(n.id, btn); break;
    case 'rec-translate': toggleTranslate(); break;
    case 'rec-lang': if (n) setRecLang(n, btn.dataset.track as 'me' | 'them', btn.dataset.lang as MeetLang); break;
    case 't-menu': if (n) openTMenu(n, btn); break;
    case 't-tr-start': if (n) translateNote(n); break;
    case 't-tr-stop': if (n) stopNoteTranslate(n); break;
    case 't-tr-view': { const x = anyNote(btn.dataset.note || ''); if (x) setTrView(x, btn.dataset.value || ''); break; }
    case 'terms-open': if (n) openTerms(n); break;
    case 'term-remove': if (n) dropTerm(n, btn.dataset.value || ''); break;
    case 'media-shot': if (n) void captureScreen(n.id); break;
    case 'media-clip': if (n) void toggleClip(n.id); break;
    case 'media-auto': if (n) void toggleAutoShot(n.id); break;
    case 'shot-del': if (n) confirmDeleteShot(n, btn.dataset.id || ''); break;
    case 'shots-auto-clear': if (n) confirmClearAuto(n); break;
    case 'media-diagram': if (n) void drawDiagram(n.id); break;
    case 'export-zip': if (n) { void exportNoteZip(n); toast(t('media.export.zipDownloading')); } break;
    case 'media-clear': confirmModal({ title: t('media.clear.title'), text: t('media.clear.text'), okLabel: t('media.clear.ok'), danger: true, onOk() { allNotes().forEach(dropShots); save(); void clearMedia().then(() => { render(); toast(t('media.clear.done'), 'info'); }); } }); break;
  }
}

export function onContentInput(e: Event) {
  const el = e.target as HTMLElement;
  if (el.dataset && el.dataset.docSec !== undefined) { onDocInput(el); return; }
  if (el.id === 'notes-area') { const n = noteById(el.dataset.note || ''); if (n) onRawChanged(n); }
}

/* Dán (⌘V) và kéo thả ảnh vào ô ghi chú tay: lưu ảnh PNG/JPEG, chèn link tại con trỏ. Clipboard có chữ thì dán chữ như thường, bỏ qua ảnh đi kèm.
   Chỉ nhận file ảnh (image/*): file khác (ghi âm) để bộ thả file của cửa sổ (recording/drop.ts) nhập như cũ. Đã nhận ảnh thì
   preventDefault: bộ đó thấy defaultPrevented thì chỉ ẩn vùng thả, không nhập ảnh như file ghi âm. Ảnh GIF, WebP… báo chỉ nhận
   PNG, JPEG (media/view.ts addImages). */
function imageFiles(dt: DataTransfer | null): File[] {
  if (!dt) return [];
  const files = dt.files && dt.files.length ? [...dt.files] : [...(dt.items || [])].filter(it => it.kind === 'file').map(it => it.getAsFile()).filter(Boolean) as File[];
  return files.filter(f => /^image\//.test(f.type));
}
export function onContentPaste(e: ClipboardEvent) {
  const area = e.target as HTMLTextAreaElement; if (!area || area.id !== 'notes-area') return;
  // Clipboard có chữ (ô bảng copy từ Excel, Numbers, Word kèm ảnh PNG): để trình duyệt dán chữ, không thay bằng ảnh
  if ((e.clipboardData?.getData('text/plain') || '').trim()) return;
  const files = imageFiles(e.clipboardData); if (!files.length) return;
  const n = noteById(area.dataset.note || ''); if (!n) return;
  e.preventDefault(); void addImages(n, files, area);
}
export function onContentDrop(e: DragEvent) {
  const area = (e.target as HTMLElement)?.closest?.('#notes-area') as HTMLTextAreaElement | null; if (!area) return;
  const files = imageFiles(e.dataTransfer); if (!files.length) return;
  const n = noteById(area.dataset.note || ''); if (!n) return;
  e.preventDefault(); area.focus(); void addImages(n, files, area);
}
/** Rời tab Tài liệu hay ô của một mục: lưu ngay phần đang sửa */
export function onContentFocusOut(e: FocusEvent) { const el = e.target as HTMLElement; if (el.dataset && el.dataset.docSec !== undefined) flushDocInput(); }

export function installContentEvents() {
  document.addEventListener('click', onContentClick);
  document.addEventListener('input', onContentInput);
  document.addEventListener('paste', onContentPaste);
  document.addEventListener('drop', onContentDrop);
  document.addEventListener('focusout', onContentFocusOut);
}
