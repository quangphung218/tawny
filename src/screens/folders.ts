import { $, $$, esc, icon } from '../core/dom';
import { ui } from '../core/state';
import { toast } from '../core/toast';
import { createFolder, deleteFolder, folderCount, FOLDER_NAME_MAX, folderNameError, folders, moveNote, renameFolder, undeleteFolder } from '../data/folders';
import { folderOf, noteById } from '../data/query';
import { t } from '../i18n';
import { save } from '../data/save';
import type { Note } from '../data/types';
import { closeMenu, type MenuItem, openMenu, relayoutMenu } from '../overlays/menu';
import { render } from '../router';

/* =====================================================================
   THƯ MỤC: mục Thư mục ở thanh bên, menu … của thư mục, đổi tên / tạo mới ngay tại chỗ, menu con Chuyển vào thư mục
   (data/folders.ts giữ dữ liệu, overlays/menu.ts vẽ menu sổ). Không còn hộp thoại nào cho các thao tác này (T113).
   ===================================================================== */
/** Ô đang sửa ở thanh bên: id thư mục đang đổi tên, hoặc '' khi đang tạo mới; error: lỗi đang hiện dưới ô. */
interface FolderEdit { id: string; error?: string }
const editing = (): FolderEdit | null => ui.folderEdit || null;

/** Mục Thư mục ở thanh bên (và menu kéo). onNotes: đang ở màn Ghi chú, thư mục đang lọc được tô. */
export function folderSectionHtml(onNotes: boolean) {
  const list = folders(); const edit = editing();
  const rows = list.map(f => edit && edit.id === f.id ? editRowHtml(f.id, f.name, f.color, edit.error) : `<div class="folder-row">
      <button class="folder-item ${ui.notesFolder === f.id && onNotes ? 'is-active' : ''}"${ui.notesFolder === f.id && onNotes ? ' aria-current="true"' : ''} data-action="go-folder" data-folder="${esc(f.id)}" title="${t('folders.renameHint')}"><span class="dot" style="background:${esc(f.color)}"></span><span class="od-fill od-truncate">${esc(f.name)}</span><span class="small muted">${folderCount(f.id)}</span></button>
      <button class="btn btn-icon btn-sm btn-ghost folder-more" data-action="folder-menu" data-folder="${esc(f.id)}" aria-label="${t('folders.moreLabel', { name: esc(f.name) })}" aria-haspopup="menu">${icon('dots', 'icon icon-sm')}</button>
    </div>`).join('');
  const adding = !!edit && edit.id === '';
  return `<div class="side-section">
      <span class="side-label">${t('folders.section')}</span>
      ${rows || (adding ? '' : `<p class="folder-hint">${t('folders.empty')}</p>`)}
      ${adding ? editRowHtml('', '', '', edit!.error) : `<button class="folder-item folder-add" data-action="folder-new">${icon('plus', 'icon icon-sm')}<span class="od-fill">${t('folders.newFolder')}</span></button>`}
    </div>`;
}
/* Hàng đang sửa: ô nhập thế chỗ tên, lỗi ngay dưới ô (role=alert để trình đọc màn hình đọc khi lỗi hiện) */
function editRowHtml(id: string, name: string, color: string, error = '') {
  return `<div class="folder-row folder-row-edit"><div class="folder-edit-box">${color ? `<span class="dot" style="background:${esc(color)}"></span>` : icon('folder', 'icon icon-sm')}<input class="folder-inline-input" type="text" data-folder-edit="${esc(id)}" value="${esc(name)}" maxlength="${FOLDER_NAME_MAX}" placeholder="${t('folders.placeholder')}" aria-label="${id ? t('folders.renameLabel') : t('folders.newLabel')}" autocomplete="off" spellcheck="false"${error ? ' aria-invalid="true"' : ''}></div><span class="folder-inline-error" role="alert" data-folder-error>${errorHtml(error)}</span></div>`;
}
const errorHtml = (err: string) => (err ? `${icon('alert', 'icon icon-sm')}<span>${esc(err)}</span>` : '');

/* Thanh bên và menu kéo cùng vẽ mục Thư mục: focus vào bản đang hiện (jsdom không đo được thì lấy bản đầu) */
function focusVisible(sel: string) { const els = $$(sel) as HTMLElement[]; const el = els.find(x => x.getClientRects().length) || els[0]; if (el) el.focus({ preventScroll: true }); return !!el; }
const focusFolderMore = (id: string) => focusVisible(`[data-action="folder-menu"][data-folder="${CSS.escape(id)}"]`);
/** Focus vào ô đang sửa và chọn sẵn chữ. */
export function focusFolderInput() { const els = $$('[data-folder-edit]') as HTMLInputElement[]; const i = els.find(x => x.getClientRects().length) || els[0]; if (i) { i.focus({ preventScroll: true }); i.select(); } }

/** Bắt đầu đổi tên (id) hoặc tạo mới ('') ngay tại chỗ ở thanh bên. */
export function startFolderEdit(id: string) {
  if (id && !folderOf(id)) return;
  ui.folderEdit = { id };
  render(); focusFolderInput();
}
/** Enter hoặc rời ô: lưu tên. viaBlur: rời ô thì tên lỗi không giữ ô lại mà huỷ (tên trùng có báo), và không giật focus. */
export function commitFolderEdit(input: HTMLInputElement, viaBlur = false) {
  const edit = editing(); if (!edit || input.dataset.folderEdit !== edit.id) return;
  const name = input.value; const err = folderNameError(name, edit.id);
  if (err) {
    if (!viaBlur) { showInlineError(input, err); return; }
    cancelFolderEdit(false);
    if (name.trim()) toast(esc(err), 'error', 3000);
    return;
  }
  ui.folderEdit = null;
  if (edit.id) {
    const f = folderOf(edit.id); if (!f) { render(); return; }
    const changed = f.name !== name.trim();
    if (changed) { renameFolder(f, name); save(); }
    render();
    if (changed) toast(t('folders.renamed', { name: esc(f.name) }));
    if (!viaBlur) focusFolderMore(f.id);
    return;
  }
  const nf = createFolder(name); save(); render();
  toast(t('folders.created', { name: esc(nf.name) }));
  if (!viaBlur) focusFolderMore(nf.id);
}
/** Esc hoặc rời ô khi tên lỗi: bỏ sửa, tên cũ giữ nguyên. focus: về nút … (đổi tên) hay nút Thư mục mới (tạo). */
export function cancelFolderEdit(focus = true) {
  const edit = editing(); if (!edit) return;
  ui.folderEdit = null; render();
  if (!focus) return;
  if (!edit.id || !focusFolderMore(edit.id)) focusVisible('[data-action="folder-new"]');
}
function showInlineError(input: HTMLInputElement, err: string) {
  const edit = editing(); if (edit) edit.error = err;
  input.setAttribute('aria-invalid', 'true');
  const box = input.closest('.folder-row-edit, .menu-inline'); const m = box && box.querySelector('[data-folder-error]'); if (m) m.innerHTML = errorHtml(err);
  if (box && box.classList.contains('menu-inline')) relayoutMenu(); // menu cao thêm dòng lỗi
  input.focus({ preventScroll: true }); input.select();
}
/** Gõ tiếp sau khi báo lỗi: bỏ lỗi để ô không đỏ mãi. */
export function clearInlineError(input: HTMLInputElement) {
  if (input.getAttribute('aria-invalid') !== 'true') return;
  const edit = editing(); if (edit && input.dataset.folderEdit === edit.id) edit.error = '';
  input.removeAttribute('aria-invalid');
  const box = input.closest('.folder-row-edit, .menu-inline'); const m = box && box.querySelector('[data-folder-error]'); if (m) m.textContent = '';
  if (box && box.classList.contains('menu-inline')) relayoutMenu();
}

/** Menu … của một thư mục ở thanh bên: Đổi tên, Xoá thư mục. */
export function folderMenu(btn: HTMLElement) {
  const f = folderOf(btn.dataset.folder); if (!f) return;
  openMenu(btn, [
    { label: t('common.rename'), icon: 'edit', action: 'folder-rename', data: { folder: f.id } },
    { label: t('folders.delete'), icon: 'trash', action: 'folder-delete', data: { folder: f.id }, danger: true },
  ], { label: t('folders.menuLabel', { name: f.name }) });
}
/** Xoá thư mục ngay, không hỏi: ghi chú bên trong về không thư mục, Hoàn tác trên thông báo trả lại đúng chỗ và gán cũ. */
export function removeFolder(id: string) {
  const f = folderOf(id); if (!f) return;
  const count = folderCount(f.id);
  const removed = deleteFolder(f.id); if (!removed) return;
  // Đang lọc theo thư mục này thì về danh sách Ghi chú đầy đủ; đang sửa tên nó thì bỏ ô sửa
  if (ui.notesFolder === f.id) ui.notesFolder = 'all';
  if (ui.folderEdit && ui.folderEdit.id === f.id) ui.folderEdit = null;
  save(); render(); focusVisible('[data-action="folder-new"]');
  toast(count ? t('folders.deletedMoved', { name: esc(f.name), count }) : t('folders.deleted', { name: esc(f.name) }), 'info', 5000, () => { undeleteFolder(removed); save(); render(); focusFolderMore(f.id); });
}

/* ---------- Menu con Chuyển vào thư mục (trong menu … của ghi chú) ---------- */
/** Không thư mục rồi tới từng thư mục (mục đang chọn có dấu tick), cuối cùng là Thư mục mới nhập tên ngay trong menu. */
export function noteFolderItems(n: Note): MenuItem[] {
  const cur = n.folder || '';
  return [
    { label: t('folders.noFolder'), icon: 'notes', action: 'note-folder-pick', data: { note: n.id, folder: '' }, checked: cur === '' },
    ...folders().map(f => ({ label: f.name, dot: f.color, action: 'note-folder-pick', data: { note: n.id, folder: f.id }, checked: cur === f.id })),
    { label: t('folders.newFolder'), icon: 'plus', action: 'folder-new', data: { note: n.id }, keep: true, sepBefore: true },
  ];
}
/** Mục Thư mục mới trong menu con đổi thành ô nhập tại chỗ; Enter tạo rồi chuyển ghi chú vào luôn, Esc trả lại mục. */
export function menuNewFolder(btn: HTMLElement) {
  const box = document.createElement('div'); box.className = 'menu-inline';
  box.innerHTML = `<input class="folder-inline-input" type="text" data-folder-menu-new="${esc(btn.dataset.note || '')}" maxlength="${FOLDER_NAME_MAX}" placeholder="${t('folders.newLabel')}" aria-label="${t('folders.newLabel')}" autocomplete="off" spellcheck="false"><span class="folder-inline-error" role="alert" data-folder-error></span>`;
  btn.replaceWith(box);
  (box as any)._item = btn;
  relayoutMenu();
  const input = $('input', box) as HTMLInputElement; input.focus({ preventScroll: true });
}
export function menuNewFolderCommit(input: HTMLInputElement) {
  const name = input.value; const err = folderNameError(name);
  if (err) { showInlineError(input, err); return; }
  const nf = createFolder(name);
  const target = noteById(input.dataset.folderMenuNew || ''); if (target) { moveNote(target, nf.id); target.folderSuggest = null; }
  save(); closeMenu(true); render();
  toast(target ? t('folders.createdMoved', { name: esc(nf.name) }) : t('folders.created', { name: esc(nf.name) }));
}
export function menuNewFolderCancel(input: HTMLInputElement) {
  const box = input.closest('.menu-inline') as any; if (!box) return;
  const item = box._item as HTMLElement | undefined;
  if (item) { box.replaceWith(item); item.focus({ preventScroll: true }); } else box.remove();
  relayoutMenu();
}
