import { $, esc, icon } from '../core/dom';
import { state, ui } from '../core/state';
import { folderCount, FOLDER_NAME_MAX, folders } from '../data/folders';
import { folderOf, noteById } from '../data/query';
import type { Folder } from '../data/types';
import { openModal } from '../overlays/modal';

/* =====================================================================
   THƯ MỤC: mục Thư mục ở thanh bên và các hộp tạo, đổi tên, chuyển ghi chú (data/folders.ts giữ dữ liệu)
   ===================================================================== */
/** Mục Thư mục ở thanh bên (và menu kéo). onNotes: đang ở màn Ghi chú, thư mục đang lọc được tô. */
export function folderSectionHtml(onNotes: boolean) {
  const list = folders();
  const rows = list.map(f => `<div class="folder-row">
      <button class="folder-item ${ui.notesFolder === f.id && onNotes ? 'is-active' : ''}" data-action="go-folder" data-folder="${f.id}"><span class="dot" style="background:${f.color}"></span><span class="od-fill od-truncate">${esc(f.name)}</span><span class="small muted">${folderCount(f.id)}</span></button>
      <button class="btn btn-icon btn-sm btn-ghost folder-more" data-action="folder-menu" data-folder="${f.id}" aria-label="Tuỳ chọn thư mục ${esc(f.name)}" aria-haspopup="dialog">${icon('dots', 'icon icon-sm')}</button>
    </div>`).join('');
  return `<div class="side-section">
      <span class="side-label">Thư mục</span>
      ${rows || '<p class="folder-hint">Gom ghi chú theo dự án, khách hàng hay chủ đề.</p>'}
      <button class="folder-item folder-add" data-action="folder-new">${icon('plus', 'icon icon-sm')}<span class="od-fill">Thư mục mới</span></button>
    </div>`;
}

/** Hộp tạo (f rỗng) hoặc đổi tên thư mục. noteId: tạo xong thì chuyển ghi chú đó vào luôn (từ hộp Chuyển vào thư mục). */
export function folderForm(f: Folder | null, noteId = '') {
  openModal({ title: f ? 'Đổi tên thư mục' : 'Thư mục mới', body: `<form data-form="folder" data-id="${f ? f.id : ''}" data-note="${esc(noteId)}" novalidate>
      <div class="field" data-field="name"><label for="folder-name">Tên thư mục<span class="req" aria-hidden="true">*</span></label><input class="input" id="folder-name" name="name" maxlength="${FOLDER_NAME_MAX}" value="${f ? esc(f.name) : ''}" placeholder="Ví dụ: Dự án Sao Mai" autocomplete="off"><span class="hint">Tối đa ${FOLDER_NAME_MAX} ký tự. Tên không phân biệt hoa thường.</span><span class="error" id="folder-error">${icon('alert', 'icon icon-sm')}<span data-folder-error></span></span></div>
    </form>`, foot: `<button class="btn" data-action="close-modal">Huỷ</button><button class="btn btn-primary" data-action="folder-save">${f ? 'Lưu' : 'Tạo thư mục'}</button>`,
    onOpen() { const i = $('#folder-name'); if (i) { i.focus(); if (f) i.select(); } } });
}
/** Hiện hoặc xoá lỗi dưới ô tên thư mục; có lỗi thì focus lại ô. */
export function folderFormError(form: HTMLFormElement, err: string) {
  const field = form.querySelector('[data-field="name"]'); const input = form.querySelector<HTMLInputElement>('#folder-name'); const msg = form.querySelector('[data-folder-error]');
  if (field) field.classList.toggle('has-error', !!err);
  if (msg) msg.textContent = err;
  if (input) { if (err) { input.setAttribute('aria-invalid', 'true'); input.setAttribute('aria-describedby', 'folder-error'); input.focus(); input.select(); } else { input.removeAttribute('aria-invalid'); input.removeAttribute('aria-describedby'); } }
}

/** Menu … của một thư mục ở thanh bên: đổi tên, xoá. */
export function folderMenu(id: string) {
  const f = folderOf(id); if (!f) return;
  const n = folderCount(f.id);
  openModal({ title: `Thư mục “${esc(f.name)}”`, body: `<p class="small muted folder-menu-count">${n ? `${n} ghi chú` : 'Chưa có ghi chú nào'}</p><div class="menu-list">
    <button class="btn" data-action="folder-rename" data-folder="${f.id}" aria-haspopup="dialog">${icon('edit')}Đổi tên</button>
    <button class="btn btn-danger" data-action="folder-delete" data-folder="${f.id}" aria-haspopup="dialog">${icon('trash')}Xoá thư mục</button></div>` });
}

/** Hộp Chuyển vào thư mục của một ghi chú: Không thư mục rồi tới từng thư mục, mục đang chọn tô vàng. */
export function folderPicker(noteId: string) {
  const n = noteById(noteId); if (!n) return;
  const list = folders();
  const item = (id: string, inner: string, title: string, sub: string) => { const on = (n.folder || '') === id; return `<button class="option-card export-item folder-pick ${on ? 'is-selected' : ''}" data-action="note-folder-pick" data-note="${n.id}" data-folder="${id}" aria-pressed="${on}"><span class="pi-icon" aria-hidden="true">${inner}</span><span class="od-field od-fill"><strong>${title}</strong><span>${sub}</span></span>${on ? icon('check', 'icon icon-sm') : ''}</button>`; };
  openModal({ title: 'Chuyển vào thư mục', body: `<div class="export-list">
      ${item('', icon('notes', 'icon icon-sm'), 'Không thư mục', `${state.notes.filter(x => !x.folder).length} ghi chú`)}
      ${list.map(f => item(f.id, `<span class="dot" style="background:${f.color}"></span>`, esc(f.name), `${folderCount(f.id)} ghi chú`)).join('')}
    </div>${list.length ? '' : '<p class="small muted folder-pick-hint">Bạn chưa có thư mục nào.</p>'}`,
    foot: `<button class="btn" data-action="folder-new" data-note="${n.id}" aria-haspopup="dialog">${icon('plus', 'icon icon-sm')}Thư mục mới</button><button class="btn btn-primary" data-action="close-modal">Xong</button>` });
}
