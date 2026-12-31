import { $, esc, icon, MOD_LABEL } from '../core/dom';
import { fmtTimer } from '../core/format';
import { morph } from '../core/morph';
import { rec, state, ui } from '../core/state';
import { inToday, noteById, openActionCount } from '../data/query';
import { trashed } from '../data/trash';
import { proc } from '../processing';
import { route } from '../router';
import { folderSectionHtml } from '../screens/folders';
import { avatar, mountMascots } from './widgets';
import { autoShotAvailable, autoShotButtonHtml } from '../media/auto-shot';
import { diskWarnHtml } from '../recording/disk-warn';
import { micWarnHtml } from '../recording/mic-warn';
import { otherWarnHtml, recbarLevelsHtml, recbarSoloHtml } from '../recording/sources';
import { stageOn } from '../recording/live-stage';
import { isMeeting } from '../screens/note-strip';
import { APP_NAME, t } from '../i18n';

/* =====================================================================
   SIDEBAR + DRAWER
   ===================================================================== */
export function sidebarHtml() {
  const r = route(); const cur = n => (r.name === n || (n === 'notes' && (r.name === 'note' || r.name === 'trash')) ? 'aria-current="page"' : '');
  const todayCount = state.notes.filter(inToday).length;
  const openCount = openActionCount();
  // Đang mở đúng ghi chú đang ghi thì thanh ghi âm của ghi chú đã có mốc giờ: bỏ ô "Đang ghi" trùng ở thanh bên (#187)
  const onRecNote = r.name === 'note' && r.arg.split('?')[0] === rec.noteId;
  const recNote = rec.active && !onRecNote ? noteById(rec.noteId) : null;
  return `
    <a class="brand" href="#/home"><span class="mascot-slot" data-mascot="${rec.active ? 'listening' : 'idle'}"></span><span class="od-field"><strong class="brand-name">${APP_NAME}</strong><span class="brand-tag">${t('shell.brandTag')}</span></span></a>
    <div class="od-stack" style="--od-gap:8px">
      <a class="btn btn-primary" href="#/new">${icon('plus')}<span>${t('shell.top.newNote')}</span></a>
      <button class="search-trigger" data-action="open-palette">${icon('search', 'icon icon-sm')}<span>${t('shell.top.search')}</span><span class="kbd">${MOD_LABEL} K</span></button>
    </div>
    ${recNote ? `<a class="rec-pill" href="#/note/${esc(recNote.id)}"><span class="rec-dot"></span><span class="od-field od-fill"><strong class="od-truncate small">${rec.paused ? t('shell.rec.paused') : t('shell.rec.recording')}: ${esc(recNote.title)}</strong><span class="small" data-rec-timer>${fmtTimer(rec.seconds)}</span></span></a>` : ''}
    <nav class="nav" aria-label="${t('shell.nav.screens')}">
      <a class="nav-item" href="#/home" ${cur('home')}>${icon('home')}<span>${t('shell.nav.home')}</span>${todayCount ? `<span class="nav-count">${todayCount}</span>` : ''}</a>
      <a class="nav-item" href="#/notes" ${cur('notes')}>${icon('notes')}<span>${t('shell.nav.notes')}</span><span class="nav-count">${state.notes.length}</span></a>
      <a class="nav-item" href="#/tasks" ${cur('tasks')}>${icon('tasks')}<span>${t('shell.nav.tasks')}</span>${openCount ? `<span class="nav-count">${openCount}</span>` : ''}</a>
    </nav>
    ${folderSectionHtml(r.name === 'notes' && !(ui.notesFilter === 'trash' && trashed().length))}
    <div class="side-foot">
      <a class="nav-item side-settings" href="#/settings" ${cur('settings')}>${icon('settings')}<span class="od-fill">${t('shell.nav.settings')}</span><span aria-hidden="true">${avatar('me')}</span></a>
    </div>`;
}
/** Ghi chú cuộc họp đang mở (#351): giữ dải biểu tượng của màn đang ghi, để bố cục không dời khi dừng ghi */
const noteRail = () => { const r = route(); return r.name === 'note' && !stageOn() && isMeeting(noteById(r.arg.split('?')[0])); };
/** Đang ghi ghi chú đang mở (#329), hay đang xem ghi chú cuộc họp (#351): thanh bên còn một dải biểu tượng */
function railHtml() {
  const link = (href: string, ic: string, label: string, cls = '', cur = false) => `<a class="rail-btn ${esc(cls)}" href="${esc(href)}" aria-label="${esc(label)}" title="${esc(label)}"${cur ? ' aria-current="page"' : ''}>${icon(ic)}</a>`;
  return `${link('#/new', 'plus', t('shell.top.newNote'), 'is-new')}
    <button type="button" class="rail-btn" data-action="open-palette" aria-label="${t('shell.top.search')}" title="${t('shell.top.search')} (${MOD_LABEL} K)">${icon('search')}</button>
    <nav class="rail-nav" aria-label="${t('shell.nav.screens')}">${link('#/home', 'home', t('shell.nav.home'))}${link('#/notes', 'notes', t('shell.nav.notes'), '', true)}${link('#/tasks', 'tasks', t('shell.nav.tasks'))}</nav>
    ${link('#/settings', 'settings', t('shell.nav.settings'), 'is-foot')}`;
}
export function renderBottomNav() {
  const r = route(); const cur = n => (r.name === n || (n === 'notes' && (r.name === 'note' || r.name === 'trash')) ? 'aria-current="page"' : '');
  const items = [['home', 'home', t('shell.nav.home')], ['notes', 'notes', t('shell.nav.notes')], ['tasks', 'tasks', t('shell.nav.tasksShort')], ['settings', 'settings', t('shell.nav.settings')]];
  morph($('#bottom-nav'), items.map(([n, ic, l]) => `<a class="bn-item" href="#/${esc(n)}" ${cur(n)}>${icon(ic)}<span>${l}</span></a>`).join(''));
}
export function renderRecbar() {
  const root = $('#recbar-root'); const r = route();
  const onNote = r.name === 'note' && r.arg.split('?')[0] === rec.noteId;
  const n = rec.active ? noteById(rec.noteId) : null;
  /* Sau khi dừng ghi: tạo lời thoại và tóm tắt chạy nền, tiến độ hiện ngay trên thanh này */
  const pn = !rec.active && proc.noteId ? noteById(proc.noteId) : null;
  const onPn = !!pn && r.name === 'note' && r.arg.split('?')[0] === pn.id;
  // Đang viết biên bản của ghi chú cuộc họp đang mở: tiến độ và nút Huỷ nằm trong tờ biên bản (screens/editor.ts sumStateHtml, #351)
  if (pn && state.settings.onboarded && !(onPn && proc.kind === 'sum' && !pn.enhanced && isMeeting(pn))) {
    document.body.classList.add('has-recbar');
    morph(root, `<div class="recbar is-proc" role="region" aria-label="${t('shell.proc.region')}">
      <span class="proc-spin" aria-hidden="true"></span>
      <span class="rb-title od-fill"><strong class="od-truncate">${esc(proc.stage)} · ${esc(pn.title)}</strong><span><span id="proc-detail">${esc(proc.detail)}</span> · <span id="proc-time" class="od-nowrap">${fmtTimer(Math.round((Date.now() - proc.t0) / 1000))}</span></span></span>
      ${onPn ? '' : `<a class="btn btn-sm" href="#/note/${esc(pn.id)}" aria-label="${t('shell.proc.openNote', { title: esc(pn.title) })}">${icon('edit', 'icon icon-sm')}<span class="rb-label">${t('shell.proc.openNoteShort')}</span></a>`}
      ${proc.ctrl ? `<button class="btn btn-sm" data-action="proc-cancel">${icon('x', 'icon icon-sm')}<span>${t('common.cancel')}</span><span class="sr-only"> ${esc(proc.stage.toLowerCase())}</span></button>` : ''}
    </div>`);
    return;
  }
  const show = !!n && !onNote && state.settings.onboarded;
  document.body.classList.toggle('has-recbar', show);
  if (!show) { morph(root, ''); return; }
  morph(root, `${recWarnsHtml()}<div class="recbar ${rec.paused ? 'is-paused' : ''}" role="region" aria-label="${t('shell.recbar.region')}">
    <span class="rec-dot" aria-hidden="true"></span>${rec.mode === 'real' ? recbarLevelsHtml() : ''}
    <span class="rb-title od-fill"><strong class="od-truncate">${rec.paused ? t('shell.rec.paused') : t('shell.rec.recording')} · ${esc(n.title)}</strong><span><span data-rec-timer>${fmtTimer(rec.seconds)}</span>${recbarSoloHtml()}</span></span>
    ${autoShotAvailable() ? autoShotButtonHtml(n.id) : ''}
    <button class="btn btn-icon btn-sm" data-action="rec-toggle-pause" aria-label="${rec.paused ? t('shell.recbar.resume') : t('shell.recbar.pause')}">${icon(rec.paused ? 'play' : 'pause', 'icon icon-sm')}</button>
    <button class="btn btn-icon btn-sm" data-action="rec-mark" aria-label="${t('shell.recbar.mark')}">${icon('star', 'icon icon-sm')}</button>
    <a class="btn btn-sm" href="#/note/${esc(n.id)}" aria-label="${t('shell.recbar.backEditor')}">${icon('edit', 'icon icon-sm')}<span class="rb-label">${t('common.back')}</span></a>
    <button class="btn btn-sm btn-danger" data-action="rec-stop" aria-label="${t('shell.recbar.stopRec')}">${icon('stop', 'icon icon-sm')}<span class="rb-label">${t('shell.recbar.stop')}</span></button>
  </div>`);
}
/** Trên thanh nổi chỉ một cảnh báo một lúc, trừ khi đã mất micro (#361) mà người khác cũng im lặng: lúc đó không còn ghi được gì.
    Cảnh báo chưa lưu được (#405) luôn có mặt */
function recWarnsHtml() {
  const mic = micWarnHtml('bar'); const other = otherWarnHtml('bar');
  const all = [diskWarnHtml('bar'), ...(rec.micGone ? [mic, other] : [mic || other])].filter(Boolean);
  return all.length > 1 ? `<div class="rec-warns">${all.join('')}</div>` : all.join('');
}
export function renderSidebar() { const rail = noteRail(); document.documentElement.classList.toggle('is-note-rail', rail); morph($('#sidebar'), rail || stageOn() ? railHtml() : sidebarHtml()); mountMascots($('#sidebar')); if ($('#drawer-root').classList.contains('is-open')) { morph($('#drawer'), sidebarHtml()); mountMascots($('#drawer')); } mountMascots($('.topbar')); }
