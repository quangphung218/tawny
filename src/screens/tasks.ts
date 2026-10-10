import { esc, icon } from '../core/dom';
import { fmtDate } from '../core/format';
import { rec, state, ui } from '../core/state';
import { allActions, openActions } from '../data/query';
import { mascot, sampleBadge } from '../shell/widgets';

/* =====================================================================
   TASKS — việc cần làm gom từ mọi cuộc họp
   ===================================================================== */
export function renderTasks() {
  const all = allActions();
  let list = all;
  const scoped = list;
  if (ui.tasksStatus === 'open') list = list.filter(x => !x.action.done); else if (ui.tasksStatus === 'done') list = list.filter(x => x.action.done);
  const groups = []; list.forEach(x => { let g = groups.find(y => y.note.id === x.note.id); if (!g) { g = { note: x.note, items: [] }; groups.push(g); } g.items.push(x); });
  const stChip = (id, label, count) => `<button class="chip ${ui.tasksStatus === id ? 'is-active' : ''}" data-action="tasks-status" data-value="${id}" aria-pressed="${ui.tasksStatus === id}">${label}<span class="chip-count">${count}</span></button>`;
  const row = ({ note, action, index }) => `<li class="task-row ${action.done ? 'is-done' : ''}">
      <label class="check"><input type="checkbox" data-action="toggle-action" data-note="${note.id}" data-index="${index}" ${action.done ? 'checked' : ''}><span class="box">${icon('check')}</span><span class="check-text"><span class="check-text-main">${esc(action.text)}</span></span></label>
      <span class="task-meta"><button class="btn btn-icon btn-sm btn-ghost" data-action="remove-action" data-note="${note.id}" data-index="${index}" aria-label="Xoá việc: ${esc(action.text)}">${icon('trash', 'icon icon-sm')}</button></span>
    </li>`;
  const emptyText = ui.tasksStatus === 'open' ? ['Không còn việc nào đang mở', 'Mọi việc trong bộ lọc này đã xong.'] : ui.tasksStatus === 'done' ? ['Chưa có việc nào xong', 'Đánh dấu một việc là xong để thấy ở đây.'] : ['Chưa có việc cần làm', 'Tóm tắt một cuộc họp để gom việc vào đây.'];
  // data-view: bộ lọc trạng thái đang xem. Đổi là morph thay cả danh sách ngay, không chuyển động dòng (core/morph.ts)
  return `<section class="screen" aria-labelledby="tasks-title" data-view="${esc(ui.tasksStatus)}">
    <div class="screen-head"><div class="od-stack"><span class="eyebrow">${openActions().length} việc đang mở</span><h1 id="tasks-title">Việc cần làm</h1><p class="muted">Gom từ mọi cuộc họp đã tóm tắt.</p></div>${(() => { const raw = state.notes.filter(n => !n.enhanced && (n.raw.trim() || n.transcript.length)).length; return raw ? `<button class="btn btn-primary" data-action="go-raw">${icon('sparkles')}Tóm tắt ${raw} cuộc họp còn dở</button>` : ''; })()}</div>
    ${!all.length ? tasksEmpty() : `<div class="task-toolbar">
      <div class="filters" role="group" aria-label="Trạng thái" style="margin:0">${stChip('open', 'Đang mở', scoped.filter(x => !x.action.done).length)}${stChip('done', 'Đã xong', scoped.filter(x => x.action.done).length)}${stChip('all', 'Tất cả', scoped.length)}</div>
    </div>
    ${groups.length ? groups.map(g => `<div class="task-group-title"><h2 class="od-fill"><a class="group-link" href="#/note/${g.note.id}">${esc(g.note.title)}</a></h2>${sampleBadge(g.note)}<span class="small muted od-nowrap">${fmtDate(g.note.date)}</span></div><ul class="list stagger">${g.items.map(row).join('')}</ul>`).join('')
      : `<div class="empty">${mascot(ui.tasksStatus === 'open' ? 'done' : 'sleep')}<h3>${emptyText[0]}</h3><p>${emptyText[1]}</p>${ui.tasksStatus !== 'all' ? `<button class="btn" data-action="tasks-status" data-value="all">Xem tất cả việc</button>` : `<a class="btn btn-primary" href="#/notes">Mở ghi chú</a>`}</div>`}`}
  </section>`;
}
/* Chưa từng có việc: câu theo bộ lọc ("Không còn việc nào đang mở") sẽ sai nghĩa, nên ẩn chip và mời tóm tắt. */
function tasksEmpty() {
  const cta = state.notes.length ? `<a class="btn" href="#/notes">${icon('notes')}Mở ghi chú</a>`
    : `<button class="btn" data-action="new-rec" ${rec.active ? 'aria-disabled="true" title="Đang ghi một cuộc họp khác"' : ''}>${icon('mic')}Ghi âm ngay</button>`;
  return `<div class="empty">${mascot('idle')}<h3>Chưa có việc cần làm</h3><p>Mỗi lần tóm tắt một cuộc họp, Cú Nốt rút ra việc cần làm và gom về đây để bạn tick khi xong.</p>${cta}</div>`;
}
