import { todayISO } from '../core/clock';
import { $, esc, icon, MOD_LABEL } from '../core/dom';
import { fmtTimer } from '../core/format';
import { morph } from '../core/morph';
import { rec, state, ui } from '../core/state';
import { resolvedTheme } from '../core/theme';
import { noteById, openActions } from '../data/query';
import { FOLDERS } from '../data/sample';
import { proc } from '../processing';
import { route } from '../router';
import { avatar, mountMascots } from './widgets';

/* =====================================================================
   SIDEBAR + DRAWER
   ===================================================================== */
export function sidebarHtml() {
  const r = route(); const cur = n => (r.name === n || (n === 'notes' && r.name === 'note') ? 'aria-current="page"' : '');
  const today = todayISO(); const todayCount = state.notes.filter(n => n.date === today).length;
  const openCount = openActions().length;
  const recNote = rec.active ? noteById(rec.noteId) : null;
  const dark = resolvedTheme() === 'dark';
  return `
    <a class="brand" href="#/home"><span class="mascot-slot" data-mascot="${rec.active ? 'listening' : 'idle'}"></span><span class="od-field"><strong class="brand-name">Cú Nốt</strong><span class="brand-tag">Ghi chú họp bằng AI</span></span></a>
    <div class="od-stack" style="--od-gap:8px">
      <a class="btn btn-primary" href="#/new">${icon('plus')}<span>Ghi chú mới</span></a>
      <button class="search-trigger" data-action="open-palette">${icon('search', 'icon icon-sm')}<span>Tìm nhanh</span><span class="kbd">${MOD_LABEL} K</span></button>
    </div>
    ${recNote ? `<a class="rec-pill" href="#/note/${recNote.id}"><span class="rec-dot"></span><span class="od-field od-fill"><strong class="od-truncate small">${rec.paused ? 'Tạm dừng' : 'Đang ghi'}: ${esc(recNote.title)}</strong><span class="small" data-rec-timer>${fmtTimer(rec.seconds)}</span></span></a>` : ''}
    <nav class="nav" aria-label="Màn hình">
      <a class="nav-item" href="#/home" ${cur('home')}>${icon('home')}<span>Trang chủ</span>${todayCount ? `<span class="nav-count">${todayCount}</span>` : ''}</a>
      <a class="nav-item" href="#/notes" ${cur('notes')}>${icon('notes')}<span>Ghi chú</span><span class="nav-count">${state.notes.length}</span></a>
      <a class="nav-item" href="#/recordings" ${cur('recordings')}>${icon('mic')}<span>Ghi âm</span>${state.notes.filter(n => n.audio).length ? `<span class="nav-count">${state.notes.filter(n => n.audio).length}</span>` : ''}</a>
      <a class="nav-item" href="#/tasks" ${cur('tasks')}>${icon('tasks')}<span>Việc cần làm</span>${openCount ? `<span class="nav-count">${openCount}</span>` : ''}</a>
      <a class="nav-item" href="#/templates" ${cur('templates')}>${icon('template')}<span>Mẫu ghi chú</span></a>
      <a class="nav-item" href="#/ai" ${cur('ai')}>${icon('sparkles')}<span>Model AI</span></a>
      <a class="nav-item" href="#/settings" ${cur('settings')}>${icon('settings')}<span>Cài đặt</span></a>
    </nav>
    <div class="side-section">
      <span class="side-label">Thư mục</span>
      ${FOLDERS.map(f => `<button class="folder-item ${ui.notesFolder === f.id && r.name === 'notes' ? 'is-active' : ''}" data-action="go-folder" data-folder="${f.id}"><span class="dot" style="background:${f.color}"></span><span class="od-fill od-truncate">${esc(f.name)}</span><span class="small muted">${state.notes.filter(n => n.folder === f.id).length}</span></button>`).join('')}
    </div>
    <div class="side-foot">
      <div class="od-row" style="--od-gap:8px">
        <button class="btn btn-sm od-fill theme-toggle" data-action="toggle-theme" aria-label="${dark ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'}">${icon(dark ? 'sun' : 'moon', 'icon icon-sm')}<span>${dark ? 'Giao diện sáng' : 'Giao diện tối'}</span></button>
        <button class="btn btn-sm btn-icon" data-action="open-shortcuts" aria-label="Xem phím tắt" aria-keyshortcuts="?">${icon('keyboard', 'icon icon-sm')}</button>
      </div>
      <a class="user-chip" href="#/settings">${avatar('me')}<span class="od-field od-fill"><strong class="od-truncate">${esc(state.settings.name)}</strong><span>Cài đặt tài khoản</span></span>${icon('chevron', 'icon icon-sm')}</a>
    </div>`;
}
export function renderBottomNav() {
  const r = route(); const cur = n => (r.name === n || (n === 'notes' && r.name === 'note') ? 'aria-current="page"' : '');
  const items = [['home', 'home', 'Trang chủ'], ['notes', 'notes', 'Ghi chú'], ['recordings', 'mic', 'Ghi âm'], ['tasks', 'tasks', 'Việc'], ['settings', 'settings', 'Cài đặt']];
  morph($('#bottom-nav'), items.map(([n, ic, l]) => `<a class="bn-item" href="#/${n}" ${cur(n)}>${icon(ic)}<span>${l}</span></a>`).join(''));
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
    morph(root, `<div class="recbar is-proc" role="region" aria-label="Đang xử lý bản ghi">
      <span class="proc-spin" aria-hidden="true"></span>
      <span class="rb-title od-fill"><strong class="od-truncate">${esc(proc.stage)} · ${esc(pn.title)}</strong><span><span id="proc-detail">${esc(proc.detail)}</span> · <span id="proc-time" class="od-nowrap">${fmtTimer(Math.round((Date.now() - proc.t0) / 1000))}</span></span></span>
      ${onPn ? '' : `<a class="btn btn-sm" href="#/note/${pn.id}" aria-label="Mở ghi chú ${esc(pn.title)}">${icon('edit', 'icon icon-sm')}<span class="rb-label">Mở ghi chú</span></a>`}
      ${proc.ctrl ? `<button class="btn btn-sm" data-action="proc-cancel">${icon('x', 'icon icon-sm')}<span>Huỷ</span><span class="sr-only"> ${esc(proc.stage.toLowerCase())}</span></button>` : ''}
    </div>`);
    return;
  }
  const show = !!n && !onNote && state.settings.onboarded;
  document.body.classList.toggle('has-recbar', show);
  if (!show) { morph(root, ''); return; }
  morph(root, `<div class="recbar ${rec.paused ? 'is-paused' : ''}" role="region" aria-label="Cuộc họp đang ghi">
    <span class="rec-dot" aria-hidden="true"></span>${rec.mode === 'real' ? '<span class="lvl" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>' : ''}
    <span class="rb-title od-fill"><strong class="od-truncate">${rec.paused ? 'Tạm dừng' : 'Đang ghi'} · ${esc(n.title)}</strong><span data-rec-timer>${fmtTimer(rec.seconds)}</span></span>
    <button class="btn btn-icon btn-sm" data-action="rec-toggle-pause" aria-label="${rec.paused ? 'Tiếp tục ghi' : 'Tạm dừng ghi'}">${icon(rec.paused ? 'play' : 'pause', 'icon icon-sm')}</button>
    <button class="btn btn-icon btn-sm" data-action="rec-mark" aria-label="Đánh dấu khoảnh khắc">${icon('star', 'icon icon-sm')}</button>
    <a class="btn btn-sm" href="#/note/${n.id}" aria-label="Quay lại trình soạn">${icon('edit', 'icon icon-sm')}<span class="rb-label">Quay lại</span></a>
    <button class="btn btn-sm btn-danger" data-action="rec-stop" aria-label="Dừng ghi">${icon('stop', 'icon icon-sm')}<span class="rb-label">Dừng</span></button>
  </div>`);
}
export function renderSidebar() { morph($('#sidebar'), sidebarHtml()); mountMascots($('#sidebar')); if ($('#drawer-root').classList.contains('is-open')) { morph($('#drawer'), sidebarHtml()); mountMascots($('#drawer')); } mountMascots($('.topbar')); }
