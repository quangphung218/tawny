import { todayISO } from '../core/clock';
import { $, esc, icon, MOD_LABEL } from '../core/dom';
import { fmtTimer } from '../core/format';
import { morph } from '../core/morph';
import { rec, state, ui } from '../core/state';
import { resolvedTheme } from '../core/theme';
import { myName, noteById, openActionCount } from '../data/query';
import { proc } from '../processing';
import { route } from '../router';
import { folderSectionHtml } from '../screens/folders';
import { avatar, mountMascots } from './widgets';
import { micWarnHtml } from '../recording/mic-warn';
import { APP_NAME, t } from '../i18n';

/* =====================================================================
   SIDEBAR + DRAWER
   ===================================================================== */
export function sidebarHtml() {
  const r = route(); const cur = n => (r.name === n || (n === 'notes' && r.name === 'note') ? 'aria-current="page"' : '');
  const today = todayISO(); const todayCount = state.notes.filter(n => n.date === today).length;
  const openCount = openActionCount();
  // Đang mở đúng ghi chú đang ghi thì thanh ghi âm của ghi chú đã có mốc giờ: bỏ ô "Đang ghi" trùng ở thanh bên (#187)
  const onRecNote = r.name === 'note' && r.arg.split('?')[0] === rec.noteId;
  const recNote = rec.active && !onRecNote ? noteById(rec.noteId) : null;
  const dark = resolvedTheme() === 'dark';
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
      <a class="nav-item" href="#/recordings" ${cur('recordings')}>${icon('mic')}<span>${t('shell.nav.recordings')}</span>${state.notes.filter(n => n.audio).length ? `<span class="nav-count">${state.notes.filter(n => n.audio).length}</span>` : ''}</a>
      <a class="nav-item" href="#/tasks" ${cur('tasks')}>${icon('tasks')}<span>${t('shell.nav.tasks')}</span>${openCount ? `<span class="nav-count">${openCount}</span>` : ''}</a>
      <a class="nav-item" href="#/templates" ${cur('templates')}>${icon('template')}<span>${t('shell.nav.templates')}</span></a>
      <a class="nav-item" href="#/ai" ${cur('ai')}>${icon('sparkles')}<span>${t('common.aiModels')}</span></a>
      <a class="nav-item" href="#/settings" ${cur('settings')}>${icon('settings')}<span>${t('shell.nav.settings')}</span></a>
    </nav>
    ${folderSectionHtml(r.name === 'notes')}
    <div class="side-foot">
      <div class="od-row" style="--od-gap:8px">
        <button class="btn btn-sm od-fill theme-toggle" data-action="toggle-theme" aria-label="${dark ? t('shell.theme.toLight') : t('shell.theme.toDark')}">${icon(dark ? 'sun' : 'moon', 'icon icon-sm')}<span>${dark ? t('shell.theme.light') : t('shell.theme.dark')}</span></button>
        <button class="btn btn-sm btn-icon" data-action="open-shortcuts" aria-label="${t('shell.shortcuts')}" aria-keyshortcuts="?">${icon('keyboard', 'icon icon-sm')}</button>
      </div>
      <a class="user-chip" href="#/settings">${avatar('me')}<span class="od-field od-fill"><strong class="od-truncate">${esc(myName())}</strong><span>${t('shell.account')}</span></span>${icon('chevron', 'icon icon-sm')}</a>
    </div>`;
}
export function renderBottomNav() {
  const r = route(); const cur = n => (r.name === n || (n === 'notes' && r.name === 'note') ? 'aria-current="page"' : '');
  const items = [['home', 'home', t('shell.nav.home')], ['notes', 'notes', t('shell.nav.notes')], ['recordings', 'mic', t('shell.nav.recordings')], ['tasks', 'tasks', t('shell.nav.tasksShort')], ['settings', 'settings', t('shell.nav.settings')]];
  morph($('#bottom-nav'), items.map(([n, ic, l]) => `<a class="bn-item" href="#/${esc(n)}" ${cur(n)}>${icon(ic)}<span>${l}</span></a>`).join(''));
}
export function renderRecbar() {
  const root = $('#recbar-root'); const r = route();
  const onNote = r.name === 'note' && r.arg.split('?')[0] === rec.noteId;
  const n = rec.active ? noteById(rec.noteId) : null;
  /* Sau khi dừng ghi: tạo lời thoại và tóm tắt chạy nền, tiến độ hiện ngay trên thanh này */
  const pn = !rec.active && proc.noteId ? noteById(proc.noteId) : null;
  if (pn && state.settings.onboarded) {
    const onPn = r.name === 'note' && r.arg.split('?')[0] === pn.id;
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
  morph(root, `${micWarnHtml('bar')}<div class="recbar ${rec.paused ? 'is-paused' : ''}" role="region" aria-label="${t('shell.recbar.region')}">
    <span class="rec-dot" aria-hidden="true"></span>${rec.mode === 'real' ? '<span class="lvl" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>' : ''}
    <span class="rb-title od-fill"><strong class="od-truncate">${rec.paused ? t('shell.rec.paused') : t('shell.rec.recording')} · ${esc(n.title)}</strong><span data-rec-timer>${fmtTimer(rec.seconds)}</span></span>
    <button class="btn btn-icon btn-sm" data-action="rec-toggle-pause" aria-label="${rec.paused ? t('shell.recbar.resume') : t('shell.recbar.pause')}">${icon(rec.paused ? 'play' : 'pause', 'icon icon-sm')}</button>
    <button class="btn btn-icon btn-sm" data-action="rec-mark" aria-label="${t('shell.recbar.mark')}">${icon('star', 'icon icon-sm')}</button>
    <a class="btn btn-sm" href="#/note/${esc(n.id)}" aria-label="${t('shell.recbar.backEditor')}">${icon('edit', 'icon icon-sm')}<span class="rb-label">${t('common.back')}</span></a>
    <button class="btn btn-sm btn-danger" data-action="rec-stop" aria-label="${t('shell.recbar.stopRec')}">${icon('stop', 'icon icon-sm')}<span class="rb-label">${t('shell.recbar.stop')}</span></button>
  </div>`);
}
export function renderSidebar() { morph($('#sidebar'), sidebarHtml()); mountMascots($('#sidebar')); if ($('#drawer-root').classList.contains('is-open')) { morph($('#drawer'), sidebarHtml()); mountMascots($('#drawer')); } mountMascots($('.topbar')); }
