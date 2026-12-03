import { esc, icon } from '../core/dom';
import { rec, state, ui } from '../core/state';
import { folderCount, folders } from '../data/folders';
import { dateGroup, noteSearchText, sortedNotes } from '../data/query';
import { allTags } from '../data/tags';
import { mascot, noteRow } from '../shell/widgets';

/* =====================================================================
   NOTES LIST
   ===================================================================== */
/** Số ghi chú vẽ mỗi trang ở màn Ghi chú (#72). */
export const NOTES_PAGE = 100;
export function renderNotes() {
  const q = ui.searchQuery.trim().toLowerCase();
  const tags = allTags();
  // Nhãn đang lọc không còn ở ghi chú nào (bỏ nhãn, xoá ghi chú) thì thôi lọc
  if (ui.notesTag && !tags.some(t => t.name === ui.notesTag)) ui.notesTag = '';
  const tag: string = ui.notesTag;
  let list = sortedNotes();
  if (ui.notesFolder !== 'all') list = list.filter(n => n.folder === ui.notesFolder);
  if (tag) list = list.filter(n => (n.tags || []).includes(tag));
  if (ui.notesFilter === 'raw') list = list.filter(n => !n.enhanced && (n.raw || n.transcript.length));
  if (ui.notesFilter === 'enhanced') list = list.filter(n => n.enhanced);
  if (ui.notesFilter === 'actions') list = list.filter(n => n.enhanced && n.enhanced.actions.some(a => !a.done));
  if (q) list = list.filter(n => noteSearchText(n).includes(q));
  // Theo trang (#72): kho nghìn ghi chú chỉ vẽ NOTES_PAGE dòng đầu, Xem thêm vẽ thêm từng trang. Đổi góc nhìn thì về trang đầu;
  // vào ghi chú rồi quay lại thì giữ số trang để cuộn về đúng chỗ cũ
  const view = `${ui.notesFolder}|${ui.notesFilter}|${tag}|${q}`;
  if (!ui.notesPage || ui.notesPage.view !== view) ui.notesPage = { view, n: NOTES_PAGE };
  const total = list.length; list = list.slice(0, ui.notesPage.n); const more = total - list.length;
  const groups = []; list.forEach(n => { const g = dateGroup(n.date); let grp = groups.find(x => x.label === g); if (!grp) { grp = { label: g, items: [] }; groups.push(grp); } grp.items.push(n); });
  const chip = (id, label, count?) => `<button class="chip ${ui.notesFilter === id ? 'is-active' : ''}" data-action="notes-filter" data-value="${id}" aria-pressed="${ui.notesFilter === id}">${label}${count != null ? `<span class="chip-count">${count}</span>` : ''}</button>`;
  const folderBtn = (id, name, color) => `<button class="folder-item ${ui.notesFolder === id ? 'is-active' : ''}" data-action="notes-folder" data-value="${id}" aria-pressed="${ui.notesFolder === id}">${color ? `<span class="dot" style="background:${color}"></span>` : icon('notes', 'icon icon-sm')}<span class="od-fill od-truncate">${esc(name)}</span><span class="small muted">${id === 'all' ? state.notes.length : folderCount(id)}</span></button>`;
  const tagBtn = (t: { name: string; count: number }) => `<button class="folder-item ${tag === t.name ? 'is-active' : ''}" data-action="notes-tag" data-value="${esc(t.name)}" aria-pressed="${tag === t.name}">${icon('tag', 'icon icon-sm')}<span class="od-fill od-truncate">${esc(t.name)}</span><span class="small muted">${t.count}</span></button>`;
  const tagNav = tags.length ? `<div class="od-stack tag-nav" role="group" aria-label="Nhãn" style="--od-gap:4px"><span class="side-label" aria-hidden="true">Nhãn</span>${tags.map(tagBtn).join('')}</div>` : '';
  // Dưới 1024px cột trái (.folder-nav) ẩn: nhãn hiện thành dải chip cuộn ngang dưới dải lọc. Mỗi khổ chỉ một bản hiện (states.css)
  const tagChip = (t: { name: string; count: number }) => `<button class="chip ${tag === t.name ? 'is-active' : ''}" data-action="notes-tag" data-value="${esc(t.name)}" aria-pressed="${tag === t.name}" title="${esc(t.name)}">${icon('tag', 'icon icon-sm')}<span>${esc(t.name)}</span><span class="chip-count">${t.count}</span></button>`;
  const tagRail = tags.length ? `<div class="od-rail tag-rail" role="group" aria-label="Nhãn">${tags.map(tagChip).join('')}</div>` : '';
  const emptyText = q ? `Không có ghi chú nào${tag ? ` có nhãn “${esc(tag)}”` : ''} khớp với “${esc(ui.searchQuery)}”.`
    : tag ? `Không có ghi chú nào có nhãn “${esc(tag)}” trong bộ lọc hiện tại.` : 'Bộ lọc hiện tại không có ghi chú nào.';
  // data-view: thư mục, bộ lọc, nhãn, từ khoá đang xem, số dòng đang hiện. Đổi là morph thay cả danh sách ngay, không chuyển động dòng (core/morph.ts)
  const moreBtn = more > 0 ? `<div class="notes-more"><span class="small muted" id="notes-shown">Đang hiện ${list.length} trên ${total} ghi chú</span><button class="btn" data-action="notes-more" aria-describedby="notes-shown">Xem thêm ${Math.min(more, NOTES_PAGE)} ghi chú</button></div>` : '';
  return `<section class="screen" aria-labelledby="notes-title" data-view="${esc(view)}|${ui.notesPage.n}">
    <div class="screen-head"><div class="od-stack"><span class="eyebrow">${state.notes.length} ghi chú</span><h1 id="notes-title">Ghi chú</h1></div><a class="btn btn-primary" href="#/new">${icon('plus')}Ghi chú mới</a></div>
    ${!state.notes.length ? notesEmpty() : `<div class="notes-layout">
      <div class="od-stack folder-nav" style="--od-gap:4px"><nav class="od-stack" aria-label="Thư mục" style="--od-gap:4px"><span class="side-label">Thư mục</span>${folderBtn('all', 'Tất cả', null)}${folders().map(f => folderBtn(f.id, f.name, f.color)).join('')}${folders().length ? '' : '<p class="folder-hint">Tạo thư mục ở thanh bên để gom ghi chú.</p>'}</nav>${tagNav}</div>
      <div>
        <div class="search"><label class="sr-only" for="notes-search">Tìm ghi chú</label>${icon('search')}<input class="input" id="notes-search" type="search" placeholder="Tìm theo tiêu đề, nội dung, người tham dự…" value="${esc(ui.searchQuery)}" data-action="notes-search"></div>
        <div class="filters" role="group" aria-label="Bộ lọc">${chip('all', 'Tất cả')}${chip('raw', 'Chưa tóm tắt', state.notes.filter(n => !n.enhanced && (n.raw || n.transcript.length)).length)}${chip('enhanced', 'Đã tóm tắt', state.notes.filter(n => n.enhanced).length)}${chip('actions', 'Có việc mở', state.notes.filter(n => n.enhanced && n.enhanced.actions.some(a => !a.done)).length)}</div>
        ${tagRail}
        ${groups.length ? groups.map(g => `<h2 class="group-label">${g.label}</h2><div class="list stagger">${g.items.map(noteRow).join('')}</div>`).join('') + moreBtn
          : `<div class="empty">${mascot('sleep')}<h3>Không tìm thấy ghi chú nào</h3><p>${emptyText} Thử từ khoá khác hoặc xoá bộ lọc.</p><button class="btn" data-action="notes-clear">${icon('x')}Xoá bộ lọc</button></div>`}
      </div>
    </div>`}
  </section>`;
}
/* Kho trống: không có gì để tìm hay lọc nên ẩn ô tìm, chip và thư mục, mời tạo ghi chú đầu tiên. */
function notesEmpty() {
  return `<div class="empty">${mascot('idle')}<h3>Chưa có ghi chú nào</h3><p>Mỗi cuộc họp bạn ghi âm hoặc gõ ghi chú sẽ được lưu ở đây, nhóm theo ngày.</p><div class="od-cluster" style="--od-gap:8px;justify-content:center"><a class="btn" href="#/new">${icon('plus')}Ghi chú mới</a><button class="btn" data-action="new-rec" ${rec.active ? 'aria-disabled="true" title="Đang ghi một cuộc họp khác"' : ''}>${icon('mic')}Ghi âm ngay</button></div></div>`;
}
