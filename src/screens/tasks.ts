import { esc, icon } from '../core/dom';
import { fmtDate } from '../core/format';
import { rec, state, ui } from '../core/state';
import { allActions } from '../data/query';
import type { ActionItem, Note } from '../data/types';
import { mascot } from '../shell/widgets';
import { t } from '../i18n';
import { isKey, remindersOn, sendable } from '../reminders/link';
import { rem, remHint, remindersAvailable, stuck } from '../reminders/sync';

/* =====================================================================
   TASKS — việc cần làm gom từ mọi cuộc họp
   ===================================================================== */
/** Số việc vẽ mỗi trang ở màn Việc cần làm (#138); Xem thêm vẽ thêm từng trang, như màn Ghi chú (#72). */
export const TASKS_PAGE = 100;
/** Đã tạo xong lời nhắc (reminderSync) thì có dấu; có khoá mà chưa tạo thì đang chờ gửi; chưa gửi (việc cũ, lời nhắc đã bị xoá) thì có
    nút gửi. id: xem taskIds */
function reminderHtml({ note, action, index }, id: string) {
  if (!remindersAvailable() || !remindersOn() || !sendable(note, action)) return '';
  const mark = (text: string, ic: string) => `<span class="task-reminder" title="${esc(text)}">${icon(ic, 'icon icon-sm')}<span class="sr-only">${text}</span></span>`;
  const linked = isKey(action.reminderId) && !action.reminderGone;
  if (linked && action.reminderSync) return mark(t('reminders.linked'), 'link');
  if (action.done) return '';
  return linked ? mark(t('reminders.waiting'), 'clock') : `<button class="btn btn-icon btn-sm btn-ghost" id="send-${esc(id)}" data-action="send-reminder" data-note="${esc(note.id)}" data-index="${esc(index)}" title="${t('reminders.send')}" aria-label="${t('reminders.sendTask', { text: esc(action.text) })}">${icon('send', 'icon icon-sm')}</button>`;
}
/** id cho nút của một dòng, theo chữ của việc (như khoá dòng ở core/morph.ts) chứ không theo vị trí: vẽ lại không dùng node của nút này
    cho nút khác. Trùng chữ thì đánh số. */
function taskIds() {
  const seen = new Map<string, number>();
  return (note: string, text: string) => {
    let h = 5381; for (let i = 0; i < text.length; i++) h = (h * 33 ^ text.charCodeAt(i)) >>> 0;
    const base = `${note}-${h.toString(36)}`; const nth = (seen.get(base) || 0) + 1; seen.set(base, nth);
    return `${base}-${nth}`;
  };
}
/** Ô tick và chữ của một việc: màn này và trang của một người (screens/person.ts) */
export function taskCheck(note: Note, action: ActionItem, index: number) {
  return `<label class="check"><input type="checkbox" data-action="toggle-action" data-note="${esc(note.id)}" data-index="${esc(index)}" ${action.done ? 'checked' : ''}><span class="box">${icon('check')}</span><span class="check-text"><span class="check-text-main">${esc(action.text)}</span></span></label>`;
}
/** Đồng bộ đang không chạy được mà có việc chờ gửi: nói lý do, kèm đường tới Cài đặt */
function stuckHtml() {
  const s = stuck();
  return s ? `<div class="notes-more" id="reminders-stuck" role="status"><span class="small muted">${remHint(s)}</span><a class="btn btn-sm" href="#/settings#detect">${t('reminders.openSettings')}</a></div>` : '';
}
export function renderTasks() {
  const taskId = taskIds();
  const all = allActions();
  let list = all;
  const scoped = list;
  const openCount = scoped.filter(x => !x.action.done).length;
  if (ui.tasksStatus === 'open') list = list.filter(x => !x.action.done); else if (ui.tasksStatus === 'done') list = list.filter(x => x.action.done);
  // Theo trang: đổi bộ lọc thì về trang đầu; tick hay xoá một việc (vẽ lại cùng bộ lọc) thì giữ số trang
  if (!ui.tasksPage || ui.tasksPage.view !== ui.tasksStatus) ui.tasksPage = { view: ui.tasksStatus, n: TASKS_PAGE };
  const total = list.length; list = list.slice(0, ui.tasksPage.n); const more = total - list.length;
  const groups = []; const byNote = new Map(); list.forEach(x => { let g = byNote.get(x.note.id); if (!g) { g = { note: x.note, items: [] }; byNote.set(x.note.id, g); groups.push(g); } g.items.push(x); });
  const moreBtn = more > 0 ? `<div class="notes-more"><span class="small muted" id="tasks-shown">${t('tasks.shown', { shown: list.length, total })}</span><button class="btn" data-action="tasks-more" aria-describedby="tasks-shown">${t('tasks.more', { count: Math.min(more, TASKS_PAGE) })}</button></div>` : '';
  const stChip = (id, label, count) => `<button class="chip ${ui.tasksStatus === id ? 'is-active' : ''}" data-action="tasks-status" data-value="${esc(id)}" aria-pressed="${ui.tasksStatus === id}">${label}<span class="chip-count">${count}</span></button>`;
  const row = ({ note, action, index }) => { const id = taskId(note.id, String(action.text)); return `<li class="task-row ${action.done ? 'is-done' : ''}">
      ${taskCheck(note, action, index)}
      <span class="task-meta">${reminderHtml({ note, action, index }, id)}<button class="btn btn-icon btn-sm btn-ghost" id="remove-${esc(id)}" data-action="remove-action" data-note="${esc(note.id)}" data-index="${esc(index)}" aria-label="${t('tasks.remove', { text: esc(action.text) })}">${icon('trash', 'icon icon-sm')}</button></span>
    </li>`; };
  const emptyText = ui.tasksStatus === 'open' ? [t('tasks.empty.openTitle'), t('tasks.empty.openBody')] : ui.tasksStatus === 'done' ? [t('tasks.empty.doneTitle'), t('tasks.empty.doneBody')] : [t('tasks.empty.allTitle'), t('tasks.empty.allBody')];
  // data-view: bộ lọc trạng thái đang xem. Đổi là morph thay cả danh sách ngay, không chuyển động dòng (core/morph.ts)
  return `<section class="screen" aria-labelledby="tasks-title" data-view="${esc(ui.tasksStatus)}">
    <div class="screen-head"><div class="od-stack"><span class="eyebrow">${t('tasks.eyebrow', { count: openCount })}</span><h1 id="tasks-title">${t('tasks.title')}</h1><p class="muted">${t('tasks.subtitle')}</p></div>${(() => { const raw = state.notes.filter(n => !n.enhanced && (n.raw.trim() || n.transcript.length)).length; return raw ? `<button class="btn btn-primary" data-action="go-raw">${icon('sparkles')}${t('tasks.summarizePending', { count: raw })}</button>` : ''; })()}</div>
    ${!all.length ? tasksEmpty() : `<div class="task-toolbar">
      <div class="filters" role="group" aria-label="${t('tasks.status')}" style="margin:0">${stChip('open', t('tasks.status.open'), openCount)}${stChip('done', t('tasks.status.done'), scoped.length - openCount)}${stChip('all', t('tasks.status.all'), scoped.length)}</div>
    </div>
    ${stuckHtml()}${remindersAvailable() && remindersOn() && rem.stale.length ? `<div class="notes-more"><span class="small muted">${t('reminders.stale', { count: rem.stale.length })}</span><button class="btn btn-sm" data-action="reminders-stale">${t('reminders.staleOk')}</button></div>` : ''}
    ${groups.length ? groups.map(g => `<div class="task-group-title"><h2 class="od-fill"><a class="group-link" href="#/note/${esc(g.note.id)}">${esc(g.note.title)}</a></h2><span class="small muted od-nowrap">${fmtDate(g.note.date)}</span></div><ul class="list stagger">${g.items.map(row).join('')}</ul>`).join('') + moreBtn
      : `<div class="empty">${mascot(ui.tasksStatus === 'open' ? 'done' : 'sleep')}<h2>${emptyText[0]}</h2><p>${emptyText[1]}</p>${ui.tasksStatus !== 'all' ? `<button class="btn" data-action="tasks-status" data-value="all">${t('tasks.showAll')}</button>` : `<a class="btn btn-primary" href="#/notes">${t('tasks.openNotes')}</a>`}</div>`}`}
  </section>`;
}
/* Chưa từng có việc: câu theo bộ lọc ("Không còn việc nào đang mở") sẽ sai nghĩa, nên ẩn chip và mời tóm tắt. */
function tasksEmpty() {
  const cta = state.notes.length ? `<a class="btn" href="#/notes">${icon('notes')}${t('tasks.openNotes')}</a>`
    : `<button class="btn" data-action="new-rec" ${rec.active ? `aria-disabled="true" title="${t('tasks.otherActive')}"` : ''}>${icon('mic')}${t('tasks.recordNow')}</button>`;
  return `<div class="empty">${mascot('idle')}<h2>${t('tasks.empty.allTitle')}</h2><p>${t('tasks.none.body')}</p>${cta}</div>`;
}
