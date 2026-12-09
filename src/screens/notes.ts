import { esc, icon } from '../core/dom';
import { rec, state, ui } from '../core/state';
import { folderCount, folders } from '../data/folders';
import { dateGroup, sortedNotes } from '../data/query';
import { noteMatches, searchQuery } from '../data/search';
import { allTags } from '../data/tags';
import { mascot, noteRow } from '../shell/widgets';
import { t } from '../i18n';
import { recCfg } from '../config/recording';
import { askBoxHtml, askInNotes } from './ask';

/* =====================================================================
   NOTES LIST
   ===================================================================== */
/** Số ghi chú vẽ mỗi trang ở màn Ghi chú (#72). */
export const NOTES_PAGE = 100;
/** Ghi chú đang hiện ở màn Ghi chú (thư mục, nhãn, bộ lọc, từ khoá), mọi trang. Danh sách và khung Hỏi nhiều cuộc họp (#64) dùng chung. */
export function notesInView() {
  // Từ khoá không dấu khớp cả chữ có dấu (#74, data/search.ts)
  const q = ui.searchQuery.trim().toLowerCase(); const sq = searchQuery(q);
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
  // Có ghi âm (#189): thay màn Ghi âm cũ
  if (ui.notesFilter === 'audio') list = list.filter(n => n.audio);
  if (sq) list = list.filter(n => noteMatches(n, sq));
  return { list, tags, tag, q, sq };
}
export function renderNotes() {
  const v = notesInView(); const { tags, tag, q, sq } = v; let list = v.list;
  // Theo trang (#72): kho nghìn ghi chú chỉ vẽ NOTES_PAGE dòng đầu, Xem thêm vẽ thêm từng trang. Đổi góc nhìn thì về trang đầu;
  // vào ghi chú rồi quay lại thì giữ số trang để cuộn về đúng chỗ cũ
  const view = `${ui.notesFolder}|${ui.notesFilter}|${tag}|${q}`;
  if (!ui.notesPage || ui.notesPage.view !== view) ui.notesPage = { view, n: NOTES_PAGE };
  const total = list.length; list = list.slice(0, ui.notesPage.n); const more = total - list.length;
  const groups = []; list.forEach(n => { const g = dateGroup(n.date); let grp = groups.find(x => x.label === g); if (!grp) { grp = { label: g, items: [] }; groups.push(grp); } grp.items.push(n); });
  const chip = (id, label, count?) => `<button class="chip ${ui.notesFilter === id ? 'is-active' : ''}" data-action="notes-filter" data-value="${esc(id)}" aria-pressed="${ui.notesFilter === id}">${label}${count != null ? `<span class="chip-count">${count}</span>` : ''}</button>`;
  const folderBtn = (id, name, color) => `<button class="folder-item ${ui.notesFolder === id ? 'is-active' : ''}" data-action="notes-folder" data-value="${esc(id)}" aria-pressed="${ui.notesFolder === id}">${color ? `<span class="dot" style="background:${esc(color)}"></span>` : icon('notes', 'icon icon-sm')}<span class="od-fill od-truncate">${esc(name)}</span><span class="small muted">${id === 'all' ? state.notes.length : folderCount(id)}</span></button>`;
  const tagBtn = (t: { name: string; count: number }) => `<button class="folder-item ${tag === t.name ? 'is-active' : ''}" data-action="notes-tag" data-value="${esc(t.name)}" aria-pressed="${tag === t.name}">${icon('tag', 'icon icon-sm')}<span class="od-fill od-truncate">${esc(t.name)}</span><span class="small muted">${t.count}</span></button>`;
  const tagNav = tags.length ? `<div class="od-stack tag-nav" role="group" aria-label="${t('notes.tags')}" style="--od-gap:4px"><span class="side-label" aria-hidden="true">${t('notes.tags')}</span>${tags.map(tagBtn).join('')}</div>` : '';
  // Dưới 1024px cột trái (.folder-nav) ẩn: nhãn hiện thành dải chip cuộn ngang dưới dải lọc. Mỗi khổ chỉ một bản hiện (states.css)
  const tagChip = (t: { name: string; count: number }) => `<button class="chip ${tag === t.name ? 'is-active' : ''}" data-action="notes-tag" data-value="${esc(t.name)}" aria-pressed="${tag === t.name}" title="${esc(t.name)}">${icon('tag', 'icon icon-sm')}<span>${esc(t.name)}</span><span class="chip-count">${t.count}</span></button>`;
  const tagRail = tags.length ? `<div class="od-rail tag-rail" role="group" aria-label="${t('notes.tags')}">${tags.map(tagChip).join('')}</div>` : '';
  const emptyText = q ? (tag ? t('notes.empty.searchTag', { tag: esc(tag), query: esc(ui.searchQuery) }) : t('notes.empty.search', { query: esc(ui.searchQuery) }))
    : tag ? t('notes.empty.tag', { tag: esc(tag) }) : t('notes.empty.filter');
  // data-view: thư mục, bộ lọc, nhãn, từ khoá đang xem, số dòng đang hiện. Đổi là morph thay cả danh sách ngay, không chuyển động dòng (core/morph.ts)
  const moreBtn = more > 0 ? `<div class="notes-more"><span class="small muted" id="notes-shown">${t('notes.shown', { shown: list.length, total })}</span><button class="btn" data-action="notes-more" aria-describedby="notes-shown">${t('notes.more', { count: Math.min(more, NOTES_PAGE) })}</button></div>` : '';
  return `<section class="screen" aria-labelledby="notes-title" data-view="${esc(view)}|${esc(ui.notesPage.n)}">
    <div class="screen-head"><div class="od-stack"><span class="eyebrow">${t('common.notes', { count: state.notes.length })}</span><h1 id="notes-title">${t('notes.title')}</h1></div><div class="od-cluster" style="--od-gap:8px"><button class="btn" data-action="import-audio">${icon('upload')}${t('recordings.upload')}<span class="sr-only"> (.mp3, .m4a, .wav, .webm, .ogg)</span></button><a class="btn btn-primary" href="#/new">${icon('plus')}${t('notes.newNote')}</a></div></div>
    ${!state.notes.length ? notesEmpty() : `<div class="notes-layout">
      <div class="od-stack folder-nav" style="--od-gap:4px"><nav class="od-stack" aria-label="${t('notes.folders')}" style="--od-gap:4px"><span class="side-label">${t('notes.folders')}</span>${folderBtn('all', t('notes.all'), null)}${folders().map(f => folderBtn(f.id, f.name, f.color)).join('')}${folders().length ? '' : `<p class="folder-hint">${t('notes.folderHint')}</p>`}</nav>${tagNav}</div>
      <div>
        <div class="search"><label class="sr-only" for="notes-search">${t('notes.searchLabel')}</label>${icon('search')}<input class="input" id="notes-search" type="search" placeholder="${t('notes.searchPlaceholder')}" value="${esc(ui.searchQuery)}" data-action="notes-search"></div>
        <div class="filters" role="group" aria-label="${t('notes.filters')}">${chip('all', t('notes.all'))}${chip('raw', t('notes.filter.raw'), state.notes.filter(n => !n.enhanced && (n.raw || n.transcript.length)).length)}${chip('enhanced', t('notes.filter.enhanced'), state.notes.filter(n => n.enhanced).length)}${chip('actions', t('notes.filter.actions'), state.notes.filter(n => n.enhanced && n.enhanced.actions.some(a => !a.done)).length)}${chip('audio', t('notes.filter.audio'), state.notes.filter(n => n.audio).length)}</div>
        ${ui.notesFilter === 'audio' && recCfg().keepDays ? `<p class="small muted rec-policy">${icon('clock', 'icon icon-sm')}<span>${t('recordings.policy', { count: recCfg().keepDays })}</span></p>` : ''}
        ${tagRail}
        ${askInNotes() ? askBoxHtml('notes') : ''}
        ${groups.length ? groups.map(g => `<h2 class="group-label">${g.label}</h2><div class="list stagger">${g.items.map(n => noteRow(n, sq)).join('')}</div>`).join('') + moreBtn
          : ui.notesFilter === 'audio' && !q && !tag && ui.notesFolder === 'all' ? audioEmpty()
          : `<div class="empty">${mascot('sleep')}<h2>${t('notes.noMatch.title')}</h2><p>${emptyText} ${t('notes.noMatch.hint')}</p><button class="btn" data-action="notes-clear">${icon('x')}${t('notes.clearFilters')}</button></div>`}
      </div>
    </div>`}
  </section>`;
}
/* Lọc "Có ghi âm" mà chưa có file nào (#189, thay chỗ trống của màn Ghi âm cũ): mời ghi âm hoặc tải file lên */
function audioEmpty() {
  return `<div class="empty">${mascot('sleep')}<h2>${t('recordings.empty.title')}</h2><p>${t('recordings.empty.body')}</p><div class="od-cluster" style="--od-gap:8px;justify-content:center"><button class="btn" data-action="import-audio">${icon('upload')}${t('recordings.upload')}<span class="sr-only"> (.mp3, .m4a, .wav, .webm, .ogg)</span></button><button class="btn" data-action="new-rec" ${rec.active ? `aria-disabled="true" title="${t('notes.otherActive')}"` : ''}>${icon('mic')}${t('recordings.newRec')}</button></div></div>`;
}
/* Kho trống: không có gì để tìm hay lọc nên ẩn ô tìm, chip và thư mục, mời tạo ghi chú đầu tiên. */
function notesEmpty() {
  return `<div class="empty">${mascot('idle')}<h2>${t('notes.empty.title')}</h2><p>${t('notes.empty.body')}</p><div class="od-cluster" style="--od-gap:8px;justify-content:center"><a class="btn" href="#/new">${icon('plus')}${t('notes.newNote')}</a><button class="btn" data-action="new-rec" ${rec.active ? `aria-disabled="true" title="${t('notes.otherActive')}"` : ''}>${icon('mic')}${t('notes.recordNow')}</button></div></div>`;
}
