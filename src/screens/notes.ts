import { esc, icon } from '../core/dom';
import { rec, state, ui } from '../core/state';
import { folderCount, folders } from '../data/folders';
import { dateGroup, noteSearchText, sortedNotes } from '../data/query';
import { mascot, noteRow } from '../shell/widgets';

/* =====================================================================
   NOTES LIST
   ===================================================================== */
export function renderNotes() {
  const q = ui.searchQuery.trim().toLowerCase();
  let list = sortedNotes();
  if (ui.notesFolder !== 'all') list = list.filter(n => n.folder === ui.notesFolder);
  if (ui.notesFilter === 'raw') list = list.filter(n => !n.enhanced && (n.raw || n.transcript.length));
  if (ui.notesFilter === 'enhanced') list = list.filter(n => n.enhanced);
  if (ui.notesFilter === 'actions') list = list.filter(n => n.enhanced && n.enhanced.actions.some(a => !a.done));
  if (q) list = list.filter(n => noteSearchText(n).includes(q));
  const groups = []; list.forEach(n => { const g = dateGroup(n.date); let grp = groups.find(x => x.label === g); if (!grp) { grp = { label: g, items: [] }; groups.push(grp); } grp.items.push(n); });
  const chip = (id, label, count?) => `<button class="chip ${ui.notesFilter === id ? 'is-active' : ''}" data-action="notes-filter" data-value="${id}" aria-pressed="${ui.notesFilter === id}">${label}${count != null ? `<span class="chip-count">${count}</span>` : ''}</button>`;
  const folderBtn = (id, name, color) => `<button class="folder-item ${ui.notesFolder === id ? 'is-active' : ''}" data-action="notes-folder" data-value="${id}" aria-pressed="${ui.notesFolder === id}">${color ? `<span class="dot" style="background:${color}"></span>` : icon('notes', 'icon icon-sm')}<span class="od-fill od-truncate">${esc(name)}</span><span class="small muted">${id === 'all' ? state.notes.length : folderCount(id)}</span></button>`;
  // data-view: thư mục, bộ lọc, từ khoá đang xem. Đổi là morph thay cả danh sách ngay, không chuyển động dòng (core/morph.ts)
  return `<section class="screen" aria-labelledby="notes-title" data-view="${esc(ui.notesFolder)}|${esc(ui.notesFilter)}|${esc(q)}">
    <div class="screen-head"><div class="od-stack"><span class="eyebrow">${state.notes.length} ghi chú</span><h1 id="notes-title">Ghi chú</h1></div><a class="btn btn-primary" href="#/new">${icon('plus')}Ghi chú mới</a></div>
    ${!state.notes.length ? notesEmpty() : `<div class="notes-layout">
      <nav class="od-stack folder-nav" aria-label="Thư mục" style="--od-gap:4px"><span class="side-label">Thư mục</span>${folderBtn('all', 'Tất cả', null)}${folders().map(f => folderBtn(f.id, f.name, f.color)).join('')}${folders().length ? '' : '<p class="folder-hint">Tạo thư mục ở thanh bên để gom ghi chú.</p>'}</nav>
      <div>
        <div class="search"><label class="sr-only" for="notes-search">Tìm ghi chú</label>${icon('search')}<input class="input" id="notes-search" type="search" placeholder="Tìm theo tiêu đề, nội dung, người tham dự…" value="${esc(ui.searchQuery)}" data-action="notes-search"></div>
        <div class="filters" role="group" aria-label="Bộ lọc">${chip('all', 'Tất cả')}${chip('raw', 'Chưa tóm tắt', state.notes.filter(n => !n.enhanced && (n.raw || n.transcript.length)).length)}${chip('enhanced', 'Đã tóm tắt', state.notes.filter(n => n.enhanced).length)}${chip('actions', 'Có việc mở', state.notes.filter(n => n.enhanced && n.enhanced.actions.some(a => !a.done)).length)}</div>
        ${groups.length ? groups.map(g => `<h2 class="group-label">${g.label}</h2><div class="list stagger">${g.items.map(noteRow).join('')}</div>`).join('')
          : `<div class="empty">${mascot('sleep')}<h3>Không tìm thấy ghi chú nào</h3><p>${q ? `Không có ghi chú nào khớp với “${esc(ui.searchQuery)}”.` : 'Bộ lọc hiện tại không có ghi chú nào.'} Thử từ khoá khác hoặc xoá bộ lọc.</p><button class="btn" data-action="notes-clear">${icon('x')}Xoá bộ lọc</button></div>`}
      </div>
    </div>`}
  </section>`;
}
/* Kho trống: không có gì để tìm hay lọc nên ẩn ô tìm, chip và thư mục, mời tạo ghi chú đầu tiên. */
function notesEmpty() {
  return `<div class="empty">${mascot('idle')}<h3>Chưa có ghi chú nào</h3><p>Mỗi cuộc họp bạn ghi âm hoặc gõ ghi chú sẽ được lưu ở đây, nhóm theo ngày.</p><div class="od-cluster" style="--od-gap:8px;justify-content:center"><a class="btn" href="#/new">${icon('plus')}Ghi chú mới</a><button class="btn" data-action="new-rec" ${rec.active ? 'aria-disabled="true" title="Đang ghi một cuộc họp khác"' : ''}>${icon('mic')}Ghi âm ngay</button></div></div>`;
}
