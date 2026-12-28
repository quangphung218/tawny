import { enhance } from '../ai/summary';
import { $, $$, esc, IS_MAC } from '../core/dom';
import { rec, state, ui } from '../core/state';
import { toast } from '../core/toast';
import { noteById, templateOf } from '../data/query';
import { anyNote } from '../data/trash';
import { det, dismissDetect } from '../detect';
import { closeDrawer } from '../overlays/drawer';
import { t } from '../i18n';
import { focusBack, overlayState } from '../overlays/focus';
import { closeModal } from '../overlays/modal';
import { closePalette, openPalette, pal, renderPaletteList, runPalette } from '../overlays/palette';
import { recStart, recStop } from '../recording/capture';
import { addMark } from '../recording/live';
import { askLater, leaveReading, stage } from '../recording/live-stage';
import { go, render, route } from '../router';
import { focusTLine, jumpPane } from '../screens/editor';
import { cancelFolderEdit, commitFolderEdit, menuNewFolderCancel, menuNewFolderCommit } from '../screens/folders';
import { shortcutsModal } from '../screens/settings';
import { cancelTagEdit, commitTagEdit, tagEditArrowDown } from '../screens/tags';
import { focusTplCard, tplCols } from '../screens/templates';
import { ensureLine } from '../transcript/window';
import { cancelEdit, closeFindBar, commitEdit, findStep, openFindBar, replaceAll, replaceOne, startEdit } from '../transcript/edit';

/* Lời thoại: mũi tên lên/xuống đi từng đoạn, Home/End về đầu/cuối, Enter hoặc Space nghe lại đoạn đang đứng */
export function onTranscriptKey(e) {
  const line = e.target && e.target.closest ? e.target.closest('#transcript-list .t-line[data-t]') : null; if (!line || e.target !== line) return;
  // Lời thoại dài chỉ render một cửa sổ dòng (transcript/window.ts): đi theo chỉ số trên dữ liệu, đưa dòng đích vào cửa sổ rồi mới focus
  const n = anyNote(line.parentElement.dataset.note); const i = +line.dataset.i; if (!n || !(i >= 0)) return;
  const last = n.transcript.length - 1;
  const j = e.key === 'ArrowDown' ? Math.min(i + 1, last) : e.key === 'ArrowUp' ? Math.max(i - 1, 0) : e.key === 'Home' ? 0 : e.key === 'End' ? last : null;
  if (j !== null) { e.preventDefault(); focusTLine(ensureLine(n, j).line, true); }
  // Enter sửa chữ của dòng, Space nghe lại, S đổi người nói (#153)
  else if (e.key === 'Enter' && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) { e.preventDefault(); startEdit(n.id, i); }
  else if (e.key === ' ') { const b = line.querySelector('[data-action="seek"]'); if (b) { e.preventDefault(); b.click(); } }
  else if (e.key.toLowerCase() === 's' && !e.altKey && !e.ctrlKey && !e.metaKey) { const b = line.querySelector('[data-action="t-speaker"]'); if (b) { e.preventDefault(); e.stopImmediatePropagation(); b.click(); } }
}
/* Ô sửa dòng lời thoại (#153): Enter lưu, Esc huỷ. Đăng ký trước onShortcutKey và chặn các bộ sau, để Esc không đóng thông báo
   hay hỏi đáp và Enter không chỉ blur. Đang gõ dấu (IME đang ghép chữ) thì để trình duyệt xử lý. */
export function onTranscriptEditKey(e) {
  const el = e.target; if (!el || !el.dataset || el.dataset.tedit === undefined) return;
  if (e.isComposing || e.keyCode === 229) return;
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.stopImmediatePropagation(); commitEdit(); }
  else if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); cancelEdit(); }
  else if (e.key === 'Enter') { e.preventDefault(); e.stopImmediatePropagation(); } // một dòng: không xuống dòng
}
/* Thanh tìm và thay (#153): Enter ở ô Tìm sang chỗ khớp sau (Shift: trước), Enter ở ô Thay bằng thay chỗ đang chọn, Esc đóng thanh */
export function onFindKey(e) {
  const el = e.target; if (!el || !el.dataset || !el.dataset.tfind) return;
  if (e.isComposing || e.keyCode === 229) return;
  if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); closeFindBar(); }
  else if (e.key === 'Enter' && el.dataset.tfind === 'q') { e.preventDefault(); e.stopImmediatePropagation(); findStep(e.shiftKey ? -1 : 1); }
  else if (e.key === 'Enter' && el.dataset.tfind === 'rep') { e.preventDefault(); e.stopImmediatePropagation(); if (IS_MAC ? e.metaKey : e.ctrlKey) replaceAll(); else replaceOne(); }
}
/* Thẻ mẫu: mũi tên đi giữa các thẻ, Enter sửa, Delete/Backspace xoá */
export function onTemplateKey(e) {
  const card = e.target && e.target.closest ? e.target.closest('[data-tpl-card]') : null; if (!card || e.target !== card || e.altKey || e.ctrlKey || e.metaKey) return;
  const cards = $$('[data-tpl-card]'); const i = cards.indexOf(card); if (i < 0) return;
  const cols = tplCols(cards); let j = null;
  if (e.key === 'ArrowRight') j = Math.min(i + 1, cards.length - 1);
  else if (e.key === 'ArrowLeft') j = Math.max(i - 1, 0);
  else if (e.key === 'ArrowDown') j = i + cols < cards.length ? i + cols : i;
  else if (e.key === 'ArrowUp') j = i - cols >= 0 ? i - cols : i;
  else if (e.key === 'Home') j = 0; else if (e.key === 'End') j = cards.length - 1;
  else if (e.key === 'Enter') { const b = card.querySelector('[data-action="tpl-edit"]'); if (b) { e.preventDefault(); b.click(); } return; }
  else if (e.key === 'Delete' || e.key === 'Backspace') {
    e.preventDefault();
    const b = card.querySelector('[data-action="tpl-delete"]');
    if (b) b.click(); else { const tp = templateOf(card.dataset.id); toast(t('events.tpl.builtin', { name: esc(tp ? tp.name : t('events.tpl.thisOne')) }), 'info', 2500); }
    return;
  }
  if (j === null) return;
  e.preventDefault(); focusTplCard(cards[j]);
}
/* Tab trong panel: mũi tên trái/phải (hoặc lên/xuống), Home, End để chuyển tab; chuyển tới đâu mở tab đó */
export function onTabKey(e) {
  const t = e.target && e.target.closest ? e.target.closest('[role="tab"]') : null; if (!t) return;
  const list = t.closest('[role="tablist"]'); if (!list) return;
  const tabs = $$('[role="tab"]:not([aria-disabled="true"])', list); const i = tabs.indexOf(t); if (i < 0 || !tabs.length) return;
  let j = null;
  if (e.key === 'ArrowRight' || e.key === 'ArrowDown') j = (i + 1) % tabs.length;
  else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') j = (i - 1 + tabs.length) % tabs.length;
  else if (e.key === 'Home') j = 0; else if (e.key === 'End') j = tabs.length - 1;
  if (j === null) return;
  e.preventDefault(); tabs[j].focus(); tabs[j].click();
}
/* Ô tên thư mục sửa tại chỗ (thanh bên) hoặc trong menu con Chuyển vào thư mục: Enter lưu, Esc huỷ.
   Đăng ký trước onShortcutKey và chặn hẳn để Esc không đóng menu kéo hay thông báo đang hiện. */
export function onFolderEditKey(e) {
  const el = e.target; if (!el || !el.dataset || (e.key !== 'Enter' && e.key !== 'Escape')) return;
  const inSidebar = el.dataset.folderEdit !== undefined; const inMenu = el.dataset.folderMenuNew !== undefined;
  if (!inSidebar && !inMenu) return;
  e.preventDefault(); e.stopImmediatePropagation();
  if (e.key === 'Enter') { if (inSidebar) commitFolderEdit(el); else menuNewFolderCommit(el); }
  else if (inSidebar) cancelFolderEdit(); else menuNewFolderCancel(el);
}
/* Ô nhập nhãn tại chỗ ở trình soạn: Enter thêm nhãn (ô vẫn mở), Esc đóng ô, ArrowDown vào menu gợi ý.
   Đăng ký trước onShortcutKey và chặn hẳn để Esc không đóng thông báo đang hiện. Đang gõ dấu (IME) thì Enter thuộc về bộ gõ. */
export function onTagEditKey(e) {
  const el = e.target; if (!el || !el.dataset || el.dataset.tagEdit === undefined || e.isComposing) return;
  if (e.key === 'Enter') { e.preventDefault(); e.stopImmediatePropagation(); commitTagEdit(el); }
  else if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); cancelTagEdit(); }
  else if (e.key === 'ArrowDown') { e.preventDefault(); tagEditArrowDown(el); }
}
/* Phím tắt của app (docs/spec/ban-giao-dev.md mục 8) */
let gTimer: ReturnType<typeof setTimeout>; // hẹn giờ tắt chord G, huỷ khi bấm G lần nữa
export function onShortcutKey(e) {
  const tag = (e.target.tagName || '').toLowerCase(); const typing = tag === 'input' || tag === 'textarea' || tag === 'select' || e.target.isContentEditable;
  const mod = IS_MAC ? e.metaKey : e.ctrlKey; const anyMod = e.metaKey || e.ctrlKey;
  if ($('#palette-root').firstElementChild) {
    if (e.key === 'Escape') { e.preventDefault(); closePalette(); return; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (!pal.items.length) return; pal.idx = (pal.idx + (e.key === 'ArrowDown' ? 1 : -1) + pal.items.length) % pal.items.length; renderPaletteList(); return; }
    if (e.key === 'Enter' && e.target.id === 'palette-input') { e.preventDefault(); runPalette(pal.idx); return; }
    if (e.key === 'Tab') { e.preventDefault(); $('#palette-input').focus(); return; }
    if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); closePalette(); }
    return;
  }
  if (e.key === 'Escape') { if ($('#modal-root').firstElementChild) { closeModal(); e.preventDefault(); } else if ($('#drawer-root').classList.contains('is-open')) closeDrawer(); else if ($$('.toast[data-undo]:not(.is-leaving)').length) { const t = $$('.toast[data-undo]:not(.is-leaving)').pop(); const hadFocus = t.contains(document.activeElement); t.classList.add('is-leaving'); setTimeout(() => t.remove(), 160); if (hadFocus) focusBack(null); } else if (det.card && $('#detect-root').contains(document.activeElement)) dismissDetect(); else if (ui.chatOpen && route().name === 'note') { ui.chatOpen = false; render(); } else if (stage.reading) { e.preventDefault(); leaveReading(); } return; }
  if (e.target.isContentEditable && e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.target.blur(); return; }
  // Tiêu đề ghi chú là textarea để tự xuống dòng khi khung hẹp (#236), nhưng nội dung vẫn một dòng: Enter và Shift+Enter không
  // xuống dòng, rời ô như bấm ra ngoài. ⌘/Ctrl+Enter vẫn là phím Tóm tắt (bên dưới). Bộ gõ đang soạn chữ (IME) thì để bộ gõ nhận Enter.
  if (e.key === 'Enter' && e.target.tagName === 'TEXTAREA' && e.target.dataset.bind === 'title' && !(e.isComposing || e.keyCode === 229)) {
    e.preventDefault(); if (!anyMod) { e.target.blur(); return; }
  }
  /* Đang mở hộp thoại, menu kéo hoặc đếm ngược: mọi phím tắt của app tạm nghỉ, chỉ còn Esc (ở trên) và Tab (vòng focus) */
  { const ov = overlayState(); if (ov.modal || ov.drawer || ov.cd) { ui.gChord = false; return; } }
  if (mod && e.key === 'Enter' && route().name === 'note') { e.preventDefault(); const id = route().arg.split('?')[0]; if (!id) return;
    // Không dựa vào nút Tóm tắt: ghi chú đã tóm tắt để Tóm tắt lại trong menu ⋯, lúc đang ghi không có nút (#186).
    // Phím tắt vẫn báo lý do (TT-01): enhance() tự báo khi chưa có nội dung; đang ghi ghi chú này thì báo dừng ghi trước
    if (rec.active && rec.noteId === id) toast(t('events.enhance.stopFirst'), 'error'); else enhance(id);
    return; }
  if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') { e.preventDefault(); if (state.settings.onboarded) openPalette(); return; }
  if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'j' && route().name === 'note' && !$('#app').hasAttribute('inert')) { e.preventDefault(); jumpPane(); return; }
  // Ctrl/⌘ + F ở màn ghi chú có lời thoại: mở thanh tìm và thay của lời thoại (#153). Bản desktop đi qua menu Edit › Find (desktop/app-menu.ts)
  if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'f' && route().name === 'note' && !$('#app').hasAttribute('inert')) {
    const n = noteById(route().arg.split('?')[0]); if (n && n.transcript.length) { e.preventDefault(); openFindBar(n.id); }
    return;
  }
  /* Ctrl/⌘ + Z: hoàn tác lần xoá gần nhất còn trên thanh thông báo. Khi đang gõ chữ thì nhường cho hoàn tác chữ của trình duyệt */
  if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'z' && !typing && !$('#app').hasAttribute('inert')) {
    const t = $$('.toast[data-undo]').filter(x => !x.classList.contains('is-leaving')).pop();
    if (t) { e.preventDefault(); t.querySelector('[data-toast-undo]').click(); }
    return;
  }
  if (typing || anyMod || e.altKey || !state.settings.onboarded) return;
  if (ui.gChord) { ui.gChord = false; const k = e.key.toLowerCase(); const map = { h: 'home', n: 'notes', t: 'tasks', r: 'recordings', a: 'ai' }; if (map[k]) { e.preventDefault(); go(map[k]); } return; }
  if (e.key === '?') { e.preventDefault(); shortcutsModal(); return; }
  if (e.key.toLowerCase() === 'm' && rec.active) { e.preventDefault(); addMark(); return; }
  if (e.key.toLowerCase() === 'n') { e.preventDefault(); go('new'); return; }
  if (e.key.toLowerCase() === 'r' && route().name === 'note') { e.preventDefault(); const id = route().arg.split('?')[0]; if (rec.active && rec.noteId === id) recStop('user'); else recStart(id); return; }
  if (e.key.toLowerCase() === 'c' && route().name === 'note') { e.preventDefault(); if (askLater()) return; ui.chatOpen = !ui.chatOpen; if (ui.chatOpen) ui.editorPane = 'side'; render(); const i = $('#chat-input'); if (i) i.focus(); return; }
  if (e.key.toLowerCase() === 'g') { ui.gChord = true; clearTimeout(gTimer); gTimer = setTimeout(() => ui.gChord = false, 800); return; }
}
