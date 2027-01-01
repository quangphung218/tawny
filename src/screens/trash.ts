import { esc, icon, $ } from '../core/dom';
import { fmtDate } from '../core/format';
import { ui } from '../core/state';
import { attendeesOf } from '../data/attendees';
import { folderOf, whoName } from '../data/query';
import { highlight, noteHit, type SearchQuery } from '../data/search';
import { daysLeft, trashed, trashedById, TRASH_DAYS, TRASH_SOON } from '../data/trash';
import type { TrashedNote } from '../data/types';
import { docHtml, docTabButton } from '../docs/view';
import { t } from '../i18n';
import { previewHtml } from '../media/view';
import { avatars, mascot, searchHitHtml } from '../shell/widgets';
import { analysisHtml, enhancedHtml, noteMinutes, transcriptPaneHtml } from './editor';

/* =====================================================================
   Thùng rác (#316): danh sách ở màn Ghi chú (bộ lọc Thùng rác) và trang đọc một ghi chú trong thùng rác (#/trash/<id>).
   Hành động nằm ở events/trash.ts.
   ===================================================================== */
const leftBadge = (n: TrashedNote, text = '') => { const d = daysLeft(n); return `<span class="badge ${d <= TRASH_SOON ? 'badge-soon' : 'badge-later'} trash-left"><span>${text}${t('notes.trash.left', { count: d })}</span></span>`; };
const acts = (n: TrashedNote) => `<span class="trash-acts"><button class="btn btn-sm" data-action="trash-restore" data-note="${esc(n.id)}" aria-label="${t('notes.trash.restoreLabel', { title: esc(n.title) })}">${t('notes.trash.restore')}</button><button class="btn btn-sm btn-ghost" data-action="trash-delete" data-note="${esc(n.id)}" aria-haspopup="dialog" aria-label="${t('notes.trash.deleteLabel', { title: esc(n.title) })}">${t('notes.trash.deleteNow')}</button></span>`;

/** Bộ lọc Thùng rác, đứng cuối hàng; thùng rác trống thì không có */
export function trashChip() {
  const count = trashed().length; if (!count) return '';
  const on = ui.notesFilter === 'trash';
  return `<button class="chip ${on ? 'is-active' : ''}" data-action="notes-filter" data-value="trash" aria-pressed="${ui.notesFilter === 'trash'}">${icon('trash', 'icon icon-sm')}${t('notes.trash.filter')}<span class="chip-count">${count}</span></button>`;
}
/** Hàng lọc cuộn ngang ở cửa sổ hẹp: đưa bộ lọc Thùng rác đang chọn vào chỗ thấy được */
export function showTrashChip() {
  if (ui.notesFilter === 'trash') $('#view [data-action="notes-filter"][data-value="trash"]')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
}
/** Dòng trên danh sách: tự xoá sau 30 ngày, Dọn thùng rác */
export const trashPolicy = () => `<div class="small muted rec-policy trash-policy">${icon('clock', 'icon icon-sm')}<span class="od-fill">${t('notes.trash.policy', { count: TRASH_DAYS })}</span><button class="btn btn-sm btn-ghost" data-action="trash-empty" aria-haspopup="dialog">${t('notes.trash.empty')}</button></div>`;

export function trashRow(n: TrashedNote, sq: SearchQuery | null) {
  const f = folderOf(n.folder); const hit = sq ? noteHit(n, sq) : null;
  return `<div class="list-row trash-row">
    <span class="row-icon" style="background:${esc(f ? f.color : '#EAE5F1')}" aria-hidden="true">${icon(n.calendar ? 'calendar' : 'notes', 'icon icon-sm')}</span>
    <span class="od-field od-fill"><strong><a class="trash-link" href="#/trash/${esc(n.id)}">${hit && hit.field === 'title' ? highlight(n.title, sq) : esc(n.title || t('editor.titlePlaceholder'))}</a></strong><span>${fmtDate(n.date)}${n.start ? ' · ' + esc(n.start) : ''}</span>${hit && hit.field !== 'title' ? searchHitHtml(hit) : ''}</span>
    ${leftBadge(n)}${acts(n)}
  </div>`;
}

/** Nút được giữ khi đọc ghi chú trong thùng rác. Mọi nút khác của trang ghi chú bị bỏ, kể cả nút thêm sau này. */
const READ_ACTIONS = new Set(['seek', 'seek-line', 'strip-seek', 'copy-transcript', 't-tr-view']);
/** Phần tử chỉ có nghĩa khi sửa hay chép lời được */
const EDIT_ONLY = '.enh-hint:not(.ver-old), .enh-stale, [data-lang-wait], #transcript-body .listen-state > :not(.mascot)';
/** HTML của trang ghi chú, bỏ mọi chỗ sửa: nút, ô soạn, ô tick */
export function readOnly(html: string): string {
  const box = document.createElement('template'); box.innerHTML = html;
  const all = (sel: string) => box.content.querySelectorAll<HTMLElement>(sel);
  all('#transcript-body .listen-state').forEach(el => el.insertAdjacentHTML('beforeend', `<strong class="mascot">${t('editor.t.none')}</strong>`));
  all(EDIT_ONLY).forEach(el => el.remove());
  all('.listen-state > strong.mascot').forEach(el => el.removeAttribute('class'));
  all('input[type="checkbox"]').forEach(el => { el.setAttribute('disabled', ''); el.removeAttribute('data-action'); });
  all('[data-action]').forEach(el => { if (!READ_ACTIONS.has(el.dataset.action!)) el.remove(); });
  all('[contenteditable]').forEach(el => { for (const a of ['contenteditable', 'role', 'aria-multiline', 'aria-label', 'data-enh', 'data-doc-sec']) el.removeAttribute(a); });
  return box.innerHTML;
}

/** Trang đọc một ghi chú trong thùng rác */
export function renderTrashed(arg: string) {
  const n = trashedById(arg.split('?')[0]);
  // Đã khôi phục, đã xoá hẳn, hay địa chỉ không có id: về danh sách
  if (!n) { ui.notesFilter = 'trash'; location.replace('#/notes'); return undefined; }
  const tab = (ui.noteTab === 'enhanced' && !n.enhanced) || (ui.noteTab === 'doc' && !n.doc) ? 'mine' : ui.noteTab;
  const f = folderOf(n.folder); const ids = attendeesOf(n); const people = ids.map(id => whoName(n, id)).join(', ');
  const when = [fmtDate(n.date), n.start, noteMinutes(n) ? t('common.minutes', { count: noteMinutes(n) }) : ''].filter(Boolean).join(', ');
  const tabBtn = (id: string, ic: string, label: string, extra = '') => `<button class="tab" role="tab" aria-selected="${tab === id}" tabindex="${tab === id ? 0 : -1}" data-action="note-tab" data-value="${esc(id)}" ${extra}>${icon(ic, 'icon icon-sm')}${label}</button>`;
  const names = { mine: t('editor.tab.mine'), enhanced: t('editor.tab.minutes'), analysis: t('editor.tab.analysis'), doc: t('docs.tab') };
  const body = tab === 'enhanced' ? readOnly(enhancedHtml(n)) : tab === 'analysis' ? analysisHtml(n) : tab === 'doc' ? readOnly(docHtml(n))
    : `<div class="notes-area trash-text">${esc(n.raw)}</div>${readOnly(previewHtml(n))}`;
  const pane = (id: string, ic: string, label: string) => `<button type="button" data-action="editor-pane" data-value="${esc(id)}" aria-pressed="${ui.editorPane === id}">${icon(ic, 'icon icon-sm')}${label}</button>`;
  return `<section class="screen" aria-labelledby="note-h1">
    <div class="editor is-trashed">
      <div class="editor-head">
        <div class="note-crumb"><a class="btn btn-sm btn-ghost note-back" href="#/notes" data-action="trash-back">${icon('back', 'icon icon-sm')}${t('notes.trash.filter')}</a></div>
        <h1 class="title-input" id="note-h1">${esc(n.title || t('editor.titlePlaceholder'))}</h1>
        <div class="meta-row small">
          ${avatars(ids, 5, n)}<span class="meta-people" title="${esc(people)}">${t('editor.meta.people', { count: ids.length })}<span class="sr-only">: ${esc(people)}</span></span>
          ${f ? `<span class="meta-folder">${esc(f.name)}</span>` : ''}
          <span class="meta-when">${esc(when)}</span>
          ${(n.tags || []).length ? `<span class="od-cluster" style="--od-gap:6px">${n.tags.map(tg => `<span class="tag">${esc(tg)}</span>`).join('')}</span>` : ''}
        </div>
        <div class="trash-bar">${leftBadge(n, `<span class="trash-where">${t('notes.trash.where')} · </span>`)}${acts(n)}</div>
      </div>
      <div class="pane-switch"><div class="segmented" role="group" aria-label="${t('editor.pane.label')}">${pane('notes', 'edit', t('editor.pane.notes'))}${pane('side', 'mic', t('editor.pane.transcript') + (n.transcript.length ? `<span class="chip-count">${n.transcript.length}</span>` : ''))}</div></div>
      <div class="editor-grid" data-pane="${esc(ui.editorPane)}">
        <div class="pane pane-notes">
          <div class="pane-head pane-head-tabs"><div class="tabs" role="tablist">${tabBtn('mine', 'edit', names.mine)}${tabBtn('enhanced', 'sparkles', names.enhanced + (n.enhanced ? ' <span class="tab-dot" aria-hidden="true"></span>' : ''), n.enhanced ? '' : 'aria-disabled="true"')}${tabBtn('analysis', 'tasks', names.analysis)}${docTabButton(n, tab)}</div></div>
          <h2 class="sr-only" id="note-pane-h">${names[tab as keyof typeof names]}</h2>
          <div class="pane-body" style="padding:0" tabindex="0" role="region" aria-labelledby="note-pane-h">${body}</div>
        </div>
        <div class="pane pane-side" id="side-pane">${readOnly(transcriptPaneHtml(n))}</div>
      </div>
    </div>
  </section>`;
}
/** Tìm trong thùng rác không thấy gì */
export const trashNoMatch = () => `<div class="empty">${mascot('sleep')}<h2>${t('notes.noMatch.title')}</h2><p>${t('notes.empty.search', { query: esc(ui.searchQuery) })}</p></div>`;
