/* =====================================================================
   Cú Nốt — prototype ghi chú cuộc họp bằng AI (mô phỏng, không backend)
   Cấu trúc: DATA (dữ liệu mẫu) → STATE (lưu localStorage) → UI helpers → Router → Screens → Flows
   ===================================================================== */
import { chatReal } from '../ai/chat';
import { ollamaTags, openaiModels } from '../ai/http';
import { enhance, enhancePair, enhanceReal } from '../ai/summary';
import { compareBody, openCompare, useVersion, verMeta, versionData, versionsOf } from '../ai/versions';
import { aiCfg, DEFAULT_PROMPT, LLM_PROVIDERS, STT_PROVIDERS } from '../config/ai';
import { detectCfg } from '../config/detect';
import { isCloud, privCfg } from '../config/privacy';
import { DEFAULT_CONSENT, recCfg } from '../config/recording';
import { announce } from '../core/announce';
import { $, $$, esc, icon, IS_MAC, MOD_LABEL } from '../core/dom';
import { fmtBytes, fmtDate, fmtTimer, pad } from '../core/format';
import { rec, replaceState, state, ui } from '../core/state';
import { toast } from '../core/toast';
import { AudioDB } from '../data/audio-db';
import { DEMO_NOW, TODAY, YESTERDAY } from '../data/demo-time';
import { FOLDERS, PEOPLE } from '../data/sample';
import { save } from '../data/save';
import { fresh, STORE_KEY } from '../data/store';
import { closeDetect, det, DETECT_APPS, detectDismissed, detectRec, detectSim, dismissDetect } from '../detect';
import { closeDrawer, openDrawer } from '../overlays/drawer';
import '../overlays/fields';
import { focusables, focusBack, overlayState } from '../overlays/focus';
import { closeModal, confirmModal, openModal } from '../overlays/modal';
import { closePalette, openPalette, pal, paletteItems, renderPaletteList, runPalette } from '../overlays/palette';
import { proc, procEnd } from '../processing';
import { clearPending, QUALITY, recStart, recStop, recTogglePause, startCapture } from '../recording/capture';
import { browserGuide, getMic, listMics, micErrKind, micOptions, micPermState, perm, permBadge, stopStream } from '../recording/devices';
import { pre, precheckSwitchMic, preStop } from '../recording/precheck';
import { checkRecovery, recoverSave, recovery } from '../recording/recovery';
import { reviewModal, reviewSave } from '../recording/review';
import { go, render, route } from '../router';
import { importAudio, pickAudioFile } from '../transcript/import';
import { SpeechRec, speechLang } from '../transcript/speech';
import { WHISPER_CMD, whisperPing, whisperTranscribe } from '../transcript/whisper';

/* ---------- THEME (sáng / tối / theo hệ thống) ---------- */
const darkMQ = window.matchMedia('(prefers-color-scheme: dark)');
function resolvedTheme() { const t = state.settings.theme || 'system'; return t === 'system' ? (darkMQ.matches ? 'dark' : 'light') : t; }
function applyTheme() { document.documentElement.dataset.theme = resolvedTheme(); }
function toggleTheme() { state.settings.theme = resolvedTheme() === 'dark' ? 'light' : 'dark'; save(); applyTheme(); render(); toast(resolvedTheme() === 'dark' ? 'Đã chuyển sang giao diện tối.' : 'Đã chuyển sang giao diện sáng.', 'info', 1800); }
if (darkMQ.addEventListener) darkMQ.addEventListener('change', () => { if (state.settings.theme === 'system') { applyTheme(); if (state.settings.onboarded) renderSidebar(); } });
applyTheme();

/* ---------- HELPERS ---------- */
function mascot(mode = 'idle', cls = '') { const t = $('#tpl-mascot').content.firstElementChild.cloneNode(true); t.classList.add('mascot--' + mode); if (cls) t.classList.add(cls); return t.outerHTML; }
function avatar(id, size = '') { const p = PEOPLE[id] || { short: '?', color: '#ECE5F2', name: id }; return `<span class="avatar ${size}" style="background:${p.color}" title="${esc(p.name)}" aria-label="${esc(p.name)}">${esc(p.short)}</span>`; }
function avatars(ids, max = 4) { const list = ids.slice(0, max).map(id => avatar(id)).join(''); const more = ids.length > max ? `<span class="avatar" style="background:#EAE5F1">+${ids.length - max}</span>` : ''; return `<span class="avatar-stack">${list}${more}</span>`; }
function personName(id) { return (PEOPLE[id] && PEOPLE[id].name) || id; }
function folderOf(id) { return FOLDERS.find(f => f.id === id); }
function templateOf(id) { return state.templates.find(t => t.id === id); }
function noteById(id) { return state.notes.find(n => n.id === id); }
function uid(prefix) { return prefix + '-' + Math.random().toString(36).slice(2, 8); }
function minutesOf(t) { if (!t) return 0; const [h, m] = t.split(':').map(Number); return h * 60 + m; }
function dateGroup(iso) {
  if (iso === TODAY) return 'Hôm nay'; if (iso === YESTERDAY) return 'Hôm qua';
  const diff = (new Date(TODAY) - new Date(iso)) / 86400000;
  if (diff <= 7) return 'Tuần này'; if (diff <= 30) return 'Tháng này'; return 'Trước đó';
}
function meetingStatus(n) {
  if (!n.calendar || n.date !== TODAY) return n.enhanced ? 'done' : (n.raw || n.transcript.length ? 'raw' : 'empty');
  const now = DEMO_NOW.getHours() * 60 + DEMO_NOW.getMinutes();
  if (rec.active && rec.noteId === n.id) return 'live';
  if (minutesOf(n.end) <= now) return n.enhanced ? 'done' : 'raw';
  if (minutesOf(n.start) - now <= 20) return 'soon';
  return 'later';
}
function statusBadge(n) {
  const s = meetingStatus(n);
  const map = { done: ['badge-done', 'check', 'Đã tóm tắt'], raw: ['badge-raw', 'edit', 'Chưa tóm tắt'], live: ['badge-live', 'mic', 'Đang ghi'], soon: ['badge-soon', 'clock', 'Sắp bắt đầu'], later: ['badge-later', 'calendar', 'Lúc ' + n.start], empty: ['badge-later', 'notes', 'Trống'] };
  const [cls, ic, label] = map[s]; return `<span class="badge ${cls}">${icon(ic, 'icon icon-sm')}${label}</span>`;
}
function sortedNotes() { return [...state.notes].sort((a, b) => (b.date + (b.start || '00:00')).localeCompare(a.date + (a.start || '00:00'))); }
function allActions() { const out = []; sortedNotes().forEach(n => (n.enhanced ? n.enhanced.actions : []).forEach((a, i) => out.push({ note: n, action: a, index: i }))); return out; }
function openActions() { return allActions().filter(x => !x.action.done); }
function greeting() { const h = DEMO_NOW.getHours(); return h < 11 ? 'Chào buổi sáng' : h < 14 ? 'Chào buổi trưa' : h < 18 ? 'Chào buổi chiều' : 'Chào buổi tối'; }

/* =====================================================================
   SIDEBAR + DRAWER
   ===================================================================== */
function sidebarHtml() {
  const r = route(); const cur = n => (r.name === n || (n === 'notes' && r.name === 'note') ? 'aria-current="page"' : '');
  const todayCount = state.notes.filter(n => n.date === TODAY).length;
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
function renderBottomNav() {
  const r = route(); const cur = n => (r.name === n || (n === 'notes' && r.name === 'note') ? 'aria-current="page"' : '');
  const items = [['home', 'home', 'Trang chủ'], ['notes', 'notes', 'Ghi chú'], ['recordings', 'mic', 'Ghi âm'], ['tasks', 'tasks', 'Việc'], ['settings', 'settings', 'Cài đặt']];
  $('#bottom-nav').innerHTML = items.map(([n, ic, l]) => `<a class="bn-item" href="#/${n}" ${cur(n)}>${icon(ic)}<span>${l}</span></a>`).join('');
}
function renderRecbar() {
  const root = $('#recbar-root'); const r = route();
  const onNote = r.name === 'note' && r.arg.split('?')[0] === rec.noteId;
  const n = rec.active ? noteById(rec.noteId) : null;
  /* Sau khi dừng ghi: tạo lời thoại và tóm tắt chạy nền, tiến độ hiện ngay trên thanh này */
  const pn = !rec.active && proc.noteId ? noteById(proc.noteId) : null;
  if (pn && state.settings.onboarded) {
    const onPn = r.name === 'note' && r.arg.split('?')[0] === pn.id;
    document.body.classList.add('has-recbar');
    root.innerHTML = `<div class="recbar is-proc" role="region" aria-label="Đang xử lý bản ghi">
      <span class="proc-spin" aria-hidden="true"></span>
      <span class="rb-title od-fill"><strong class="od-truncate">${esc(proc.stage)} · ${esc(pn.title)}</strong><span><span id="proc-detail">${esc(proc.detail)}</span> · <span id="proc-time" class="od-nowrap">${fmtTimer(Math.round((Date.now() - proc.t0) / 1000))}</span></span></span>
      ${onPn ? '' : `<a class="btn btn-sm" href="#/note/${pn.id}" aria-label="Mở ghi chú ${esc(pn.title)}">${icon('edit', 'icon icon-sm')}<span class="rb-label">Mở ghi chú</span></a>`}
      ${proc.ctrl ? `<button class="btn btn-sm" data-action="proc-cancel">${icon('x', 'icon icon-sm')}<span>Huỷ</span><span class="sr-only"> ${esc(proc.stage.toLowerCase())}</span></button>` : ''}
    </div>`;
    return;
  }
  const show = !!n && !onNote && state.settings.onboarded;
  document.body.classList.toggle('has-recbar', show);
  if (!show) { root.innerHTML = ''; return; }
  root.innerHTML = `<div class="recbar ${rec.paused ? 'is-paused' : ''}" role="region" aria-label="Cuộc họp đang ghi">
    <span class="rec-dot" aria-hidden="true"></span>${rec.mode === 'real' ? '<span class="lvl" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>' : ''}
    <span class="rb-title od-fill"><strong class="od-truncate">${rec.paused ? 'Tạm dừng' : 'Đang ghi'} · ${esc(n.title)}</strong><span data-rec-timer>${fmtTimer(rec.seconds)}</span></span>
    <button class="btn btn-icon btn-sm" data-action="rec-toggle-pause" aria-label="${rec.paused ? 'Tiếp tục ghi' : 'Tạm dừng ghi'}">${icon(rec.paused ? 'play' : 'pause', 'icon icon-sm')}</button>
    <button class="btn btn-icon btn-sm" data-action="rec-mark" aria-label="Đánh dấu khoảnh khắc">${icon('star', 'icon icon-sm')}</button>
    <a class="btn btn-sm" href="#/note/${n.id}" aria-label="Quay lại trình soạn">${icon('edit', 'icon icon-sm')}<span class="rb-label">Quay lại</span></a>
    <button class="btn btn-sm btn-danger" data-action="rec-stop" aria-label="Dừng ghi">${icon('stop', 'icon icon-sm')}<span class="rb-label">Dừng</span></button>
  </div>`;
}
function renderSidebar() { $('#sidebar').innerHTML = sidebarHtml(); mountMascots($('#sidebar')); if ($('#drawer-root').classList.contains('is-open')) { $('#drawer').innerHTML = sidebarHtml(); mountMascots($('#drawer')); } mountMascots($('.topbar')); }
function mountMascots(root) { $$('.mascot-slot', root).forEach(s => { s.innerHTML = mascot(s.dataset.mascot || 'idle'); }); }

/* =====================================================================
   ONBOARDING
   ===================================================================== */
let ob = { step: 0, name: '' };
function renderOnboarding() {
  $('#app').classList.add('hidden'); $('#bottom-nav').classList.add('hidden'); $('#recbar-root').innerHTML = '';
  const root = $('#onboard-root');
  const dots = `<div class="dots" aria-hidden="true">${[0, 1].map(i => `<i class="${i <= ob.step ? 'is-on' : ''}"></i>`).join('')}</div>`;
  let body = '';
  if (ob.step === 0) {
    body = `${mascot('done')}<div class="od-stack" style="text-align:center;--od-gap:8px"><span class="eyebrow">Bước 1 / 2</span><h1>Xin chào, mình là Cú Nốt!</h1><p class="muted" style="max-width:46ch;margin:0 auto">Họp xong là có ghi chú, không phải ngồi chép lại.</p></div>
      <ol class="value-steps" aria-label="Cú Nốt giúp bạn thế nào">${[['mic', 'Ghi âm', 'Bạn chỉ cần nghe và gõ vài ý'], ['sparkles', 'Tóm tắt', 'Có quyết định và việc cần làm sau vài giây'], ['tasks', 'Theo dõi việc', 'Mọi việc gom về một chỗ']].map(([ic, t, d], i) => `<li><span class="vs-icon" aria-hidden="true">${icon(ic)}</span><span class="od-field"><strong>${i + 1}. ${t}</strong><span>${d}</span></span></li>`).join('')}</ol>
      <form class="od-stack" style="--od-gap:16px" data-form="ob-name" novalidate>
        <div class="field"><label for="ob-name">Mình nên gọi bạn là gì? <span class="small muted">(không bắt buộc)</span></label><input class="input" id="ob-name" name="name" value="${esc(ob.name)}" placeholder="Ví dụ: Tuấn Anh" autocomplete="name"></div>
        <div class="od-row" style="justify-content:center"><button type="submit" class="btn btn-primary btn-lg">Tiếp tục ${icon('chevron')}</button></div>
      </form>`;
  } else {
    body = `<div class="od-stack" style="--od-gap:8px"><span class="eyebrow">Bước 2 / 2</span><h2>Dữ liệu của bạn ở đâu</h2><p class="muted">Đọc nhanh 7 điều trước khi bắt đầu ghi âm.</p></div>
      <ol class="policy-list ob-policy" aria-label="Chính sách quyền riêng tư">${policyItems().map(([t, d]) => `<li><strong>${t}</strong><span>${d}</span></li>`).join('')}</ol>
      <div class="field ob-agree ${ob.agreeError ? 'has-error' : ''}" id="ob-agree-field"><label class="check"><input type="checkbox" id="ob-agree" data-action="ob-agree" ${ob.agree ? 'checked' : ''} aria-describedby="ob-agree-err"><span class="box">${icon('check')}</span><span class="check-text"><span class="check-text-main"><strong>Tôi đã đọc và đồng ý</strong> với chính sách quyền riêng tư của Cú Nốt</span><span class="small muted">Xem lại hoặc tải về lúc nào cũng được ở Cài đặt › Quyền riêng tư.</span></span></label>
        <span class="error" id="ob-agree-err">${icon('alert', 'icon icon-sm')}<span>Tích vào ô này để bắt đầu dùng Cú Nốt.</span></span></div>
      <div class="od-row" style="justify-content:space-between"><button type="button" class="btn" data-action="ob-back">${icon('back')}Quay lại</button><button type="button" class="btn btn-primary btn-lg" data-action="ob-finish" ${ob.agree ? '' : 'aria-disabled="true"'}>${icon('sparkles')}Đồng ý và bắt đầu</button></div>`;
  }
  root.innerHTML = `<div class="onboard"><div class="card onboard-card" role="region" aria-label="Thiết lập lần đầu">${dots}${body}</div></div>`;
  const inp = $('#ob-name'); if (inp && ob.step === 0) inp.focus();
}

/* =====================================================================
   HOME
   ===================================================================== */
function renderHome() {
  const today = sortedNotes().filter(n => n.date === TODAY && n.calendar).sort((a, b) => a.start.localeCompare(b.start));
  const recent = sortedNotes().filter(n => n.date !== TODAY).slice(0, 5);
  const acts = openActions();
  const rawCount = state.notes.filter(n => !n.enhanced && (n.raw.trim() || n.transcript.length)).length;
  const weekNotes = state.notes.filter(n => (new Date(TODAY) - new Date(n.date)) / 86400000 <= 7).length;
  const minutes = state.notes.reduce((s, n) => s + (n.duration || 0), 0);
  return `<section class="screen" aria-labelledby="home-title">
    <div class="hero">
      <div class="od-stack" style="--od-gap:12px">
        <span class="eyebrow">${fmtDate(TODAY)} · ${pad(DEMO_NOW.getHours())}:${pad(DEMO_NOW.getMinutes())}</span>
        <h1 id="home-title">${greeting()}, ${esc(state.settings.name)}!</h1>
        <p class="muted" style="max-width:52ch">Hôm nay có ${today.length} cuộc họp trong lịch.</p>
        <div class="od-cluster" style="--od-gap:12px"><button class="btn btn-primary" data-action="new-rec" ${rec.active ? 'aria-disabled="true" title="Đang ghi một cuộc họp khác"' : ''}>${icon('mic')}Ghi âm ngay</button>${rawCount ? `<button class="btn" data-action="go-raw">${icon('sparkles')}Tóm tắt ${rawCount} cuộc họp còn dở</button>` : ''}</div>
      </div>
      ${mascot(rec.active ? 'listening' : 'idle')}
    </div>
    <div class="stats stagger">
      <div class="card card-soft stat-card"><span class="stat-icon" style="background:var(--sky-soft)">${icon('notes')}</span><div class="od-stat"><strong>${weekNotes}</strong><span>ghi chú trong 7 ngày qua</span></div></div>
      <a class="card card-soft stat-card" href="#/tasks" style="text-decoration:none;color:inherit"><span class="stat-icon" style="background:var(--sun-soft)">${icon('tasks')}</span><div class="od-stat"><strong>${acts.length}</strong><span>việc cần làm còn mở</span></div></a>
      <div class="card card-soft stat-card"><span class="stat-icon" style="background:var(--pink-soft)">${icon('mic')}</span><div class="od-stat"><strong class="od-nowrap">${minutes} phút</strong><span>đã ghi âm</span></div></div>
    </div>
    <div class="home-grid">
      <div>
        <div class="section-title"><h2>Hôm nay</h2>${state.settings.calendars.google || state.settings.calendars.outlook ? '' : `<a class="btn btn-sm" href="#/settings#calendar">${icon('calendar', 'icon icon-sm')}Kết nối lịch</a>`}</div>
        <div class="timeline stagger">${today.length ? today.map(meetingCard).join('') : `<div class="empty">${mascot('sleep')}<h3>Hôm nay lịch trống</h3><p>Không có cuộc họp nào trong lịch.</p></div>`}</div>
        <div class="section-title section-gap"><h2>Gần đây</h2><a class="btn btn-sm" href="#/notes">Tất cả ${icon('chevron', 'icon icon-sm')}</a></div>
        <div class="list stagger">${recent.map(noteRow).join('')}</div>
      </div>
      <aside class="side-stack" aria-labelledby="todo-title"><div>
        <div class="section-title"><h2 id="todo-title">Việc cần làm</h2><a class="btn btn-sm" href="#/tasks">Tất cả ${icon('chevron', 'icon icon-sm')}</a></div>
        <div class="card">
          ${acts.length ? `<ul class="action-list">${acts.map(({ note, action, index }) => actionCheck(note, action, index, true)).join('')}</ul>` : `<div class="od-stack" style="align-items:center;text-align:center;--od-gap:8px">${mascot('done')}<strong>Xong hết việc!</strong><span class="muted small">Việc mới sẽ hiện ở đây sau mỗi lần tóm tắt cuộc họp.</span></div>`}
        </div></div>
        <div class="card card-yellow card-soft tip-card"><div class="od-row-top" style="--od-gap:12px">${icon('info')}<div class="od-field"><strong>Mẹo nhanh</strong><span class="small">Nhấn <span class="kbd">${MOD_LABEL} K</span> để tìm mọi thứ, <span class="kbd">N</span> để tạo ghi chú, <span class="kbd">R</span> để ghi âm trong trình soạn, <span class="kbd">?</span> xem mọi phím tắt.</span></div></div></div>
      </aside>
    </div>
  </section>`;
}
function meetingCard(n) {
  const s = meetingStatus(n);
  const cta = s === 'done' ? `<a class="btn btn-sm" href="#/note/${n.id}">Xem ghi chú ${icon('chevron', 'icon icon-sm')}</a>`
    : s === 'raw' ? `<a class="btn btn-sm btn-accent" href="#/note/${n.id}">${icon('sparkles', 'icon icon-sm')}Tóm tắt cuộc họp</a>`
    : s === 'live' ? `<a class="btn btn-sm btn-primary" href="#/note/${n.id}">${icon('mic', 'icon icon-sm')}Quay lại ghi</a>`
    : s === 'soon' ? `<a class="btn btn-sm btn-primary" href="#/note/${n.id}?rec=1">${icon('mic', 'icon icon-sm')}Ghi âm</a>`
    : `<a class="btn btn-sm" href="#/note/${n.id}">${icon('edit', 'icon icon-sm')}Chuẩn bị trước</a>`;
  const left = s === 'soon' ? `<span class="small muted">còn ${minutesOf(n.start) - (DEMO_NOW.getHours() * 60 + DEMO_NOW.getMinutes())} phút</span>` : `<span class="small muted">đến ${n.end}</span>`;
  return `<article class="card ${s === 'soon' ? 'card-yellow' : s === 'live' ? 'card-pink' : ''} meeting-card">
    <div class="meeting-time"><strong class="od-nowrap">${n.start}</strong>${left}</div>
    <div class="meeting-body"><div class="od-row-top" style="justify-content:space-between"><h3 class="od-fill">${esc(n.title)}</h3>${statusBadge(n)}</div>
      <div class="meeting-foot">${avatars(n.attendees)}<span class="od-cluster" style="--od-gap:8px">${n.enhanced ? `<span class="small muted">${n.enhanced.actions.length} việc · ${n.duration} phút</span>` : ''}${cta}</span></div></div>
  </article>`;
}
function noteRow(n) {
  const f = folderOf(n.folder);
  return `<a class="list-row note-row" href="#/note/${n.id}">
    <span class="row-icon" style="background:${f ? f.color : '#EAE5F1'}" aria-hidden="true">${icon(n.calendar ? 'calendar' : 'notes', 'icon icon-sm')}</span>
    <span class="od-field od-fill"><strong class="od-truncate">${esc(n.title)}</strong><span class="od-truncate">${fmtDate(n.date)}${n.start ? ' · ' + n.start : ''} · ${f ? esc(f.name) : 'Không thư mục'} · ${n.attendees.length} người</span></span>
    <span class="od-fixed">${statusBadge(n)}</span>
  </a>`;
}
function actionCheck(note, a, index, withNote) {
  return `<li><label class="check ${a.done ? 'is-done' : ''}"><input type="checkbox" data-action="toggle-action" data-note="${note.id}" data-index="${index}" ${a.done ? 'checked' : ''}><span class="box">${icon('check')}</span><span class="check-text"><span class="check-text-main">${esc(a.text)}</span>${withNote ? `<small>${esc(note.title)}</small>` : ''}</span></label></li>`;
}

/* =====================================================================
   NOTES LIST
   ===================================================================== */
function renderNotes() {
  const q = ui.searchQuery.trim().toLowerCase();
  let list = sortedNotes();
  if (ui.notesFolder !== 'all') list = list.filter(n => n.folder === ui.notesFolder);
  if (ui.notesFilter === 'raw') list = list.filter(n => !n.enhanced && (n.raw || n.transcript.length));
  if (ui.notesFilter === 'enhanced') list = list.filter(n => n.enhanced);
  if (ui.notesFilter === 'actions') list = list.filter(n => n.enhanced && n.enhanced.actions.some(a => !a.done));
  if (q) list = list.filter(n => [n.title, n.raw, n.enhanced && n.enhanced.summary, n.tags.join(' '), n.attendees.map(personName).join(' ')].join(' ').toLowerCase().includes(q));
  const groups = []; list.forEach(n => { const g = dateGroup(n.date); let grp = groups.find(x => x.label === g); if (!grp) { grp = { label: g, items: [] }; groups.push(grp); } grp.items.push(n); });
  const chip = (id, label, count) => `<button class="chip ${ui.notesFilter === id ? 'is-active' : ''}" data-action="notes-filter" data-value="${id}" aria-pressed="${ui.notesFilter === id}">${label}${count != null ? `<span class="chip-count">${count}</span>` : ''}</button>`;
  const folderBtn = (id, name, color) => `<button class="folder-item ${ui.notesFolder === id ? 'is-active' : ''}" data-action="notes-folder" data-value="${id}" aria-pressed="${ui.notesFolder === id}">${color ? `<span class="dot" style="background:${color}"></span>` : icon('notes', 'icon icon-sm')}<span class="od-fill od-truncate">${esc(name)}</span><span class="small muted">${id === 'all' ? state.notes.length : state.notes.filter(n => n.folder === id).length}</span></button>`;
  return `<section class="screen" aria-labelledby="notes-title">
    <div class="screen-head"><div class="od-stack"><span class="eyebrow">${state.notes.length} ghi chú</span><h1 id="notes-title">Ghi chú</h1></div><a class="btn btn-primary" href="#/new">${icon('plus')}Ghi chú mới</a></div>
    <div class="notes-layout">
      <nav class="od-stack folder-nav" aria-label="Thư mục" style="--od-gap:4px"><span class="side-label">Thư mục</span>${folderBtn('all', 'Tất cả', null)}${FOLDERS.map(f => folderBtn(f.id, f.name, f.color)).join('')}</nav>
      <div>
        <div class="search"><label class="sr-only" for="notes-search">Tìm ghi chú</label>${icon('search')}<input class="input" id="notes-search" type="search" placeholder="Tìm theo tiêu đề, nội dung, người tham dự…" value="${esc(ui.searchQuery)}" data-action="notes-search"></div>
        <div class="filters" role="group" aria-label="Bộ lọc">${chip('all', 'Tất cả')}${chip('raw', 'Chưa tóm tắt', state.notes.filter(n => !n.enhanced && (n.raw || n.transcript.length)).length)}${chip('enhanced', 'Đã tóm tắt', state.notes.filter(n => n.enhanced).length)}${chip('actions', 'Có việc mở', state.notes.filter(n => n.enhanced && n.enhanced.actions.some(a => !a.done)).length)}</div>
        ${groups.length ? groups.map(g => `<h2 class="group-label">${g.label}</h2><div class="list stagger">${g.items.map(noteRow).join('')}</div>`).join('')
          : `<div class="empty">${mascot('sleep')}<h3>Không tìm thấy ghi chú nào</h3><p>${q ? `Không có ghi chú nào khớp với “${esc(ui.searchQuery)}”.` : 'Bộ lọc hiện tại không có ghi chú nào.'} Thử từ khoá khác hoặc xoá bộ lọc.</p><button class="btn" data-action="notes-clear">${icon('x')}Xoá bộ lọc</button></div>`}
      </div>
    </div>
  </section>`;
}

/* =====================================================================
   EDITOR
   ===================================================================== */
function createNote() {
  const tpl = templateOf(state.settings.defaultTemplate);
  const n = { id: uid('n'), title: 'Ghi chú mới', date: TODAY, start: pad(DEMO_NOW.getHours()) + ':' + pad(DEMO_NOW.getMinutes()), end: '', calendar: false, attendees: ['me'], folder: 'ca-nhan', tags: [], template: tpl ? tpl.id : 'general', duration: 0, raw: tpl ? tpl.sections.map(s => s + '\n- ').join('\n\n') : '', transcript: [], enhanced: null, fresh: true };
  state.notes.unshift(n); save(); location.replace('#/note/' + n.id); return undefined;
}
function renderEditor(arg) {
  const [id, qs] = arg.split('?'); const n = noteById(id);
  if (!n) { return `<section class="screen"><div class="empty">${mascot('sleep')}<h3>Không tìm thấy ghi chú</h3><p>Ghi chú này có thể đã bị xoá.</p><a class="btn btn-primary" href="#/notes">Về danh sách ghi chú</a></div></section>`; }
  const isRec = rec.active && rec.noteId === n.id;
  const otherRec = rec.active && rec.noteId !== n.id;
  const canEnhance = (n.raw.trim().length > 0 || n.transcript.length > 0) && !isRec;
  const tab = ui.noteTab === 'enhanced' && !n.enhanced ? 'mine' : ui.noteTab;
  const lvl = `<span class="lvl ${rec.mode === 'sample' ? 'is-sim' : ''}" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>`;
  const f = folderOf(n.folder);
  return `<section class="screen" aria-labelledby="note-title-input">
    <div class="editor">
      <div class="editor-head">
        <div class="od-row" style="--od-gap:12px"><a class="btn btn-sm" href="#/notes">${icon('back', 'icon icon-sm')}Ghi chú</a><span class="small muted od-truncate">${f ? esc(f.name) : ''} · ${fmtDate(n.date)}${n.start ? ' · ' + n.start : ''}</span><span class="od-fill"></span>${statusBadge(n)}</div>
        <label class="sr-only" for="note-title-input">Tiêu đề ghi chú</label>
        <input class="title-input" id="note-title-input" value="${esc(n.title)}" data-bind="title" data-note="${n.id}" placeholder="Đặt tiêu đề cho ghi chú">
        <div class="meta-row">
          ${avatars(n.attendees, 5)}<span class="small muted">${n.attendees.map(personName).join(', ')}</span>
          <label class="sr-only" for="folder-select">Thư mục</label>
          <select class="input select-inline" id="folder-select" data-bind="folder" data-note="${n.id}">${FOLDERS.map(x => `<option value="${x.id}" ${x.id === n.folder ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>
          <span class="od-cluster" style="--od-gap:6px">${n.tags.map(t => `<span class="tag">${esc(t)}<button class="tag-remove" data-action="remove-tag" data-note="${n.id}" data-tag="${esc(t)}" aria-label="Bỏ nhãn ${esc(t)}">${icon('x', 'icon icon-sm')}</button></span>`).join('')}<button class="chip" data-action="add-tag" data-note="${n.id}">${icon('tag', 'icon icon-sm')}Thêm nhãn</button></span>
        </div>
      </div>
      <div class="toolbar" role="toolbar" aria-label="Công cụ ghi chú">
        ${isRec ? `<span class="rec-timer ${rec.paused ? 'is-paused' : ''}" aria-live="off"><span class="rec-dot"></span><span data-rec-timer>${fmtTimer(rec.seconds)}</span></span>${lvl}${rec.mode === 'sample' ? '<span class="badge badge-later">Lời thoại mẫu</span>' : ''}
          <button class="btn btn-sm" data-action="rec-toggle-pause">${icon(rec.paused ? 'play' : 'pause', 'icon icon-sm')}<span class="btn-text">${rec.paused ? 'Tiếp tục' : 'Tạm dừng'}</span><span class="sr-only"> ghi</span></button>
          <button class="btn btn-sm" data-action="rec-mark" title="Đánh dấu khoảnh khắc (M)" aria-keyshortcuts="M">${icon('star', 'icon icon-sm')}<span class="btn-text">Đánh dấu</span></button>
          ${/^browser/.test(n.tsource || '') && recCfg().diarize ? `<label class="sr-only" for="spk-select">Người đang nói</label><select class="input select-inline spk-select" id="spk-select" data-action="rec-speaker" title="Người đang nói">${['me', 'spk2', 'spk3'].map(id => `<option value="${id}" ${rec.speaker === id ? 'selected' : ''}>${id === 'me' ? 'Đang nói: Tôi' : 'Đang nói: ' + esc(whoName(n, id))}</option>`).join('')}</select>` : ''}
          <button class="btn btn-sm btn-danger" data-action="rec-stop">${icon('stop', 'icon icon-sm')}<span>Dừng ghi</span></button>`
        : `<button class="btn btn-sm btn-primary" data-action="rec-start" data-note="${n.id}" aria-keyshortcuts="R" ${otherRec ? 'aria-disabled="true" title="Đang ghi một cuộc họp khác"' : ''}>${icon('mic', 'icon icon-sm')}<span>Ghi âm</span></button>`}
        <button class="btn btn-sm" data-action="open-template-picker" data-note="${n.id}">${icon('template', 'icon icon-sm')}<span class="btn-text">Mẫu</span></button>
        <span class="spacer"></span>
        <button class="btn btn-sm" data-action="toggle-chat" data-note="${n.id}" aria-pressed="${ui.chatOpen}" aria-keyshortcuts="C">${icon('chat', 'icon icon-sm')}<span class="btn-text">Hỏi về cuộc họp</span></button>
        <button class="btn btn-sm" data-action="open-share" data-note="${n.id}">${icon('download', 'icon icon-sm')}<span class="btn-text">Xuất file</span></button>
        <button class="btn btn-icon btn-sm" data-action="open-note-menu" data-note="${n.id}" aria-label="Tuỳ chọn khác của ghi chú" aria-haspopup="dialog">${icon('dots', 'icon icon-sm')}</button>
        <button class="btn btn-sm btn-accent" data-action="enhance" data-note="${n.id}" aria-keyshortcuts="${IS_MAC ? 'Meta+Enter' : 'Control+Enter'}" ${canEnhance ? '' : 'aria-disabled="true"'} title="${canEnhance ? `Tóm tắt cuộc họp (${MOD_LABEL} + Enter)` : isRec ? 'Dừng ghi trước khi tóm tắt' : 'Gõ ghi chú hoặc ghi âm trước'}">${icon('sparkles', 'icon icon-sm')}<span>${n.enhanced ? 'Tóm tắt lại' : 'Tóm tắt cuộc họp'}</span>${canEnhance ? '' : `<span class="sr-only">. ${isRec ? 'Dừng ghi trước khi tóm tắt' : 'Gõ ghi chú hoặc ghi âm trước'}</span>`}</button>
      </div>
      <div class="pane-switch"><div class="segmented" role="group" aria-label="Chọn khung hiển thị">
        <button type="button" data-action="editor-pane" data-value="notes" aria-pressed="${ui.editorPane === 'notes'}">${icon('edit', 'icon icon-sm')}Ghi chú</button>
        <button type="button" data-action="editor-pane" data-value="side" aria-pressed="${ui.editorPane === 'side'}">${icon(ui.chatOpen ? 'chat' : 'mic', 'icon icon-sm')}${ui.chatOpen ? 'Hỏi đáp' : 'Lời thoại'}${n.transcript.length && !ui.chatOpen ? `<span class="chip-count">${n.transcript.length}</span>` : ''}</button>
      </div></div>
      <div class="editor-grid" data-pane="${ui.editorPane}">
        <div class="pane pane-notes">
          <div class="pane-head pane-head-tabs"><div class="tabs" role="tablist">
            <button class="tab" role="tab" aria-selected="${tab === 'mine'}" tabindex="${tab === 'mine' ? 0 : -1}" data-action="note-tab" data-value="mine">${icon('edit', 'icon icon-sm')}Ghi chú của tôi</button>
            <button class="tab" role="tab" aria-selected="${tab === 'enhanced'}" tabindex="${tab === 'enhanced' ? 0 : -1}" data-action="note-tab" data-value="enhanced" ${n.enhanced ? '' : 'aria-disabled="true"'}>${icon('sparkles', 'icon icon-sm')}Bản tóm tắt ${n.enhanced ? '<span class="tab-dot" aria-hidden="true"></span>' : ''}</button>
            <button class="tab" role="tab" aria-selected="${tab === 'analysis'}" tabindex="${tab === 'analysis' ? 0 : -1}" data-action="note-tab" data-value="analysis">${icon('tasks', 'icon icon-sm')}Phân tích</button>
          </div></div>
          <div class="pane-body" style="padding:0">${tab === 'enhanced' ? enhancedHtml(n) : tab === 'analysis' ? analysisHtml(n) : `<label class="sr-only" for="notes-area">Ghi chú tay</label><textarea class="notes-area" id="notes-area" data-bind="raw" data-note="${n.id}" placeholder="Gõ vài ý chính trong lúc họp…">${esc(n.raw)}</textarea>`}</div>
        </div>
        ${sidePaneHtml(n)}
      </div>
    </div>
  </section>`;
}
function transcriptPaneHtml(n) {
  const isRec = rec.active && rec.noteId === n.id;
  const lines = n.transcript.map((l, i) => tLine(l, i, n)).join('');
  const body = lines ? `<div class="transcript" id="transcript-list" role="list" aria-label="Lời thoại. Mũi tên lên xuống để đi từng đoạn, Enter để nghe lại đoạn đó">${lines}${isRec && !rec.paused ? `<div class="t-line t-live"><span></span><span class="od-field"><span class="t-typing" aria-label="Đang nghe"><i></i><i></i><i></i></span><span class="t-interim" id="t-interim" aria-live="polite"></span></span></div>` : ''}</div>`
    : isRec ? `<div class="listen-state">${mascot(rec.paused ? 'idle' : 'listening')}<strong>${rec.paused ? 'Đang tạm dừng' : 'Mình đang lắng nghe…'}</strong><span class="small">${n.tsource === 'whisper-pending' ? 'whisper.cpp sẽ tạo lời thoại ngay sau khi dừng ghi.' : 'Lời thoại hiện ở đây ngay khi có người nói.'}</span><span class="t-interim" id="t-interim" aria-live="polite"></span></div>`
    : `<div class="listen-state">${mascot('sleep')}<strong>Chưa có lời thoại</strong><span class="small">Bấm <b>Ghi âm</b> khi cuộc họp bắt đầu.</span>${rec.active ? '' : `<span class="od-cluster" style="--od-gap:8px;justify-content:center"><button class="btn btn-primary btn-sm" data-action="rec-start" data-note="${n.id}">${icon('mic', 'icon icon-sm')}Ghi âm ngay</button><button class="btn btn-sm" data-action="import-audio" data-note="${n.id}">${icon('download', 'icon icon-sm')}Tải file lên</button></span>`}</div>`;
  return `<div class="pane-head"><h3>Lời thoại</h3>${n.transcript.length ? `<span class="small muted od-nowrap t-count">${n.transcript.length} đoạn</span><button class="btn btn-icon btn-sm" data-action="copy-transcript" data-note="${n.id}" aria-label="Sao chép lời thoại">${icon('copy', 'icon icon-sm')}</button>` : ''}</div>${audioStripHtml(n)}${tSourceHtml(n)}${marksHtml(n)}<div class="pane-body" id="transcript-body">${body}</div>`;
}
function enhancedHtml(n) {
  const vs = versionsOf(n); const viewId = (ui.viewVer || {})[n.id] || n.vActive; let vi = vs.findIndex(v => v.id === viewId); if (vi < 0) vi = vs.length - 1;
  const ver = vs[vi]; const e = (ver && versionData(n, ver)) || n.enhanced; const old = ver && ver.id !== n.vActive; const ce = old ? 'false' : 'true'; const sec = (color, title, inner) => `<section class="enh-section"><h4><span class="dot" style="background:${color}"></span>${title}</h4>${inner}</section>`;
  if (!e.times) attachTimes(n, e);
  const bullets = (arr, key) => arr.length ? `<ul class="bullets">${arr.map((x, i) => `<li><span class="enh-item"><span contenteditable="${ce}" data-enh="${key}" data-index="${i}" data-note="${n.id}" spellcheck="false">${esc(x)}</span>${timeBtn(n, e, key, i)}</span></li>`).join('')}</ul>` : `<p class="muted small">Không có mục nào trong cuộc họp này.</p>`;
  const owners = Object.keys(PEOPLE).filter(id => n.attendees.includes(id) || id === 'me');
  return `<div class="enhanced ${old ? 'is-old' : ''}">
    ${ver ? versionBarHtml(n, ver, vi, vs.length) : ''}
    <p class="small muted enh-hint">${old ? 'Bản cũ, chỉ xem.' : 'Bấm vào chữ để sửa.'}${e.by ? '' : ' Kết quả mẫu, chưa dùng model thật.'}${(e.times && TIME_KEYS.some(k => (e.times[k] || []).some(t => t !== null && t !== undefined))) ? ` Bấm mốc thời gian để ${n.audio ? 'nghe lại' : 'xem'} đoạn lời thoại gốc.` : ''}</p>
    ${sec('var(--sun)', 'Tổng quan', `<p contenteditable="${ce}" data-enh="summary" data-note="${n.id}" spellcheck="false">${esc(e.summary)}</p>`)}
    ${sec('var(--c-sky)', 'Điểm chính', bullets(e.points, 'points'))}
    ${sec('var(--accent)', 'Quyết định', bullets(e.decisions, 'decisions'))}
    ${sec('var(--brand)', 'Việc cần làm', `${e.actions.length ? `<ul class="action-list">${e.actions.map((a, i) => `<li class="action-row ${a.done ? 'is-done' : ''}"><label class="check"><input type="checkbox" aria-label="Đánh dấu xong: ${esc(a.text)}" data-action="toggle-action" data-note="${n.id}" data-index="${i}" ${a.done ? 'checked' : ''} ${old ? 'disabled' : ''}><span class="box">${icon('check')}</span></label><span class="check-text"><span class="check-text-main" contenteditable="${ce}" data-enh="actions" data-index="${i}" data-note="${n.id}" spellcheck="false">${esc(a.text)}</span>${timeBtn(n, e, 'actions', i)}</span>${old ? '' : `<button class="btn btn-icon btn-sm btn-ghost" data-action="remove-action" data-note="${n.id}" data-index="${i}" aria-label="Xoá việc: ${esc(a.text)}">${icon('trash', 'icon icon-sm')}</button>`}</li>`).join('')}</ul>` : '<p class="muted small">Chưa có việc cần làm nào.</p>'}${old ? '' : `<div><button class="btn btn-sm" data-action="add-action" data-note="${n.id}">${icon('plus', 'icon icon-sm')}Thêm việc</button></div>`}`)}
    ${sec('var(--c-pink)', 'Câu hỏi còn mở', bullets(e.questions, 'questions'))}
  </div>`;
}
function chatPaneHtml(n) {
  const log = (n.chat || []);
  const suggestions = ['Có việc gì cần làm?', 'Có quyết định nào không?', 'Tóm tắt trong 3 câu', 'Deadline là khi nào?', 'Còn câu hỏi gì chưa trả lời?'];
  return `<div class="pane-head"><h3>Hỏi về cuộc họp</h3><button class="btn btn-icon btn-sm" data-action="toggle-chat" aria-label="Đóng hỏi đáp">${icon('x', 'icon icon-sm')}</button></div>
  <div class="pane-body"><div class="chat-panel">
    <div class="chat-log" id="chat-log" aria-live="polite">
      ${log.length ? log.map(m => `<div class="bubble ${m.role === 'me' ? 'bubble-me' : 'bubble-ai'}">${m.html || esc(m.text)}</div>`).join('') : `<div class="bubble bubble-ai">Chào bạn! Hỏi mình bất cứ gì về <strong>${esc(n.title)}</strong>. Mình trả lời theo ghi chú và lời thoại${n.enhanced ? '' : ' (chưa tóm tắt nên trả lời sẽ ngắn hơn)'}.</div>`}
    </div>
    <div class="od-stack" style="--od-gap:8px">
      <div class="od-rail suggest-rail" aria-label="Gợi ý câu hỏi">${suggestions.map(s => `<button class="chip" data-action="chat-suggest" data-note="${n.id}" data-value="${esc(s)}">${esc(s)}</button>`).join('')}</div>
      <form class="chat-form" data-form="chat" data-note="${n.id}"><label class="sr-only" for="chat-input">Câu hỏi</label><input class="input" id="chat-input" name="q" placeholder="Hỏi về nội dung cuộc họp…" autocomplete="off"><button class="btn btn-icon btn-primary" type="submit" aria-label="Gửi">${icon('send')}</button></form>
    </div>
  </div></div>`;
}

/* =====================================================================
   TASKS — việc cần làm gom từ mọi cuộc họp
   ===================================================================== */
function renderTasks() {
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
  return `<section class="screen" aria-labelledby="tasks-title">
    <div class="screen-head"><div class="od-stack"><span class="eyebrow">${openActions().length} việc đang mở</span><h1 id="tasks-title">Việc cần làm</h1><p class="muted">Gom từ mọi cuộc họp đã tóm tắt.</p></div>${(() => { const raw = state.notes.filter(n => !n.enhanced && (n.raw.trim() || n.transcript.length)).length; return raw ? `<button class="btn btn-primary" data-action="go-raw">${icon('sparkles')}Tóm tắt ${raw} cuộc họp còn dở</button>` : ''; })()}</div>
    <div class="task-toolbar">
      <div class="filters" role="group" aria-label="Trạng thái" style="margin:0">${stChip('open', 'Đang mở', scoped.filter(x => !x.action.done).length)}${stChip('done', 'Đã xong', scoped.filter(x => x.action.done).length)}${stChip('all', 'Tất cả', scoped.length)}</div>
    </div>
    ${groups.length ? groups.map(g => `<div class="task-group-title"><h2 class="od-fill"><a class="group-link" href="#/note/${g.note.id}">${esc(g.note.title)}</a></h2><span class="small muted od-nowrap">${fmtDate(g.note.date)}</span></div><ul class="list stagger">${g.items.map(row).join('')}</ul>`).join('')
      : `<div class="empty">${mascot(ui.tasksStatus === 'open' ? 'done' : 'sleep')}<h3>${emptyText[0]}</h3><p>${emptyText[1]}</p>${ui.tasksStatus !== 'all' ? `<button class="btn" data-action="tasks-status" data-value="all">Xem tất cả việc</button>` : `<a class="btn btn-primary" href="#/notes">Mở ghi chú</a>`}</div>`}
  </section>`;
}

/* =====================================================================
   TEMPLATES
   ===================================================================== */
function renderTemplates() {
  return `<section class="screen" aria-labelledby="tpl-title">
    <div class="screen-head"><div class="od-stack"><span class="eyebrow">${state.templates.length} mẫu</span><h1 id="tpl-title">Mẫu ghi chú</h1><p class="muted">Bộ mục có sẵn để gõ nhanh khi họp.</p></div><button class="btn btn-primary" data-action="tpl-new" aria-haspopup="dialog">${icon('plus')}Tạo mẫu</button></div>
    <div class="template-grid stagger" role="list" aria-label="Mẫu ghi chú. Mũi tên để đi giữa các mẫu, Enter để sửa, Delete để xoá">${state.templates.map(t => `<article class="card template-card ${t.id === state.settings.defaultTemplate ? 'card-yellow' : ''}" role="listitem" data-tpl-card data-id="${t.id}" tabindex="${t.id === tplRovingId() ? '0' : '-1'}" aria-labelledby="tpl-h-${t.id}">
      <div class="od-row-top" style="justify-content:space-between"><div class="od-field od-fill"><h3 id="tpl-h-${t.id}">${esc(t.name)}</h3><span class="small muted">${esc(t.desc || '')}</span></div>${t.id === state.settings.defaultTemplate ? `<span class="badge badge-soon">${icon('star', 'icon icon-sm')}Mặc định</span>` : ''}</div>
      <ul class="sections">${t.sections.map(s => `<li>${esc(s)}</li>`).join('')}</ul>
      <div class="od-cluster" style="--od-gap:8px;margin-top:auto">
        ${t.id !== state.settings.defaultTemplate ? `<button class="btn btn-sm" data-action="tpl-default" data-id="${t.id}">${icon('star', 'icon icon-sm')}Đặt mặc định<span class="sr-only">: ${esc(t.name)}</span></button>` : ''}
        <button class="btn btn-sm" data-action="tpl-edit" data-id="${t.id}" aria-haspopup="dialog">${icon('edit', 'icon icon-sm')}Sửa<span class="sr-only"> mẫu ${esc(t.name)}</span></button>
        ${t.builtin ? '' : `<button class="btn btn-sm btn-ghost" data-action="tpl-delete" data-id="${t.id}">${icon('trash', 'icon icon-sm')}Xoá<span class="sr-only"> mẫu ${esc(t.name)}</span></button>`}
      </div>
    </article>`).join('')}</div>
  </section>`;
}
/* Thẻ mẫu: một thẻ duy nhất nằm trong thứ tự Tab; mũi tên trái/phải đi từng thẻ, lên/xuống đi theo hàng của lưới, Home/End về đầu/cuối, Enter mở Sửa */
function tplRovingId() { const ids = state.templates.map(t => t.id); return ids.includes(ui.tplFocus) ? ui.tplFocus : ids[0]; }
function focusTplCard(card) {
  if (!card) return;
  ui.tplFocus = card.dataset.id;
  $$('[data-tpl-card]').forEach(c => c.setAttribute('tabindex', c === card ? '0' : '-1'));
  card.focus({ preventScroll: true });
  card.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}
document.addEventListener('focusin', e => { const card = e.target && e.target.closest ? e.target.closest('[data-tpl-card]') : null; if (card && ui.tplFocus !== card.dataset.id) { ui.tplFocus = card.dataset.id; $$('[data-tpl-card]').forEach(c => c.setAttribute('tabindex', c === card ? '0' : '-1')); } });
function tplCols(cards) { if (!cards.length) return 1; const top = cards[0].offsetTop; const n = cards.filter(c => c.offsetTop === top).length; return Math.max(1, n); }
function templateForm(t) {
  const isNew = !t;
  t = t || { id: '', name: '', desc: '', sections: [] };
  openModal({ title: isNew ? 'Tạo mẫu mới' : 'Sửa mẫu', body: `<form class="od-stack" style="--od-gap:16px" data-form="template" data-id="${t.id}" novalidate>
      <div class="field" data-field="name"><label for="tpl-name">Tên mẫu<span class="req" aria-hidden="true">*</span></label><input class="input" id="tpl-name" name="name" value="${esc(t.name)}" maxlength="40" placeholder="Ví dụ: Họp khách hàng" required><span class="hint">Tối đa 40 ký tự.</span><span class="error">${icon('alert', 'icon icon-sm')}<span>Bạn chưa đặt tên mẫu.</span></span></div>
      <div class="field"><label for="tpl-desc">Mô tả ngắn</label><input class="input" id="tpl-desc" name="desc" value="${esc(t.desc || '')}" maxlength="60" placeholder="Dùng khi nào?"></div>
      <div class="field" data-field="sections"><label for="tpl-sections">Các mục<span class="req" aria-hidden="true">*</span></label><textarea class="input" id="tpl-sections" name="sections" placeholder="Mỗi dòng là một mục, ví dụ:&#10;Bối cảnh&#10;Quyết định&#10;Việc cần làm" required>${esc(t.sections.join('\n'))}</textarea><span class="hint">Mỗi dòng một mục.</span><span class="error">${icon('alert', 'icon icon-sm')}<span>Cần ít nhất một mục, ví dụ “Nội dung chính”.</span></span></div>
    </form>`, foot: `<button class="btn" data-action="close-modal">Huỷ</button><button class="btn btn-primary" data-action="tpl-save" data-id="${t.id}">${icon('check')}${isNew ? 'Tạo mẫu' : 'Lưu thay đổi'}</button>` });
}
function validateTemplateForm(form) {
  const name = form.name.value.trim(); const sections = form.sections.value.split('\n').map(s => s.trim()).filter(Boolean);
  form.querySelector('[data-field="name"]').classList.toggle('has-error', !name);
  form.querySelector('[data-field="sections"]').classList.toggle('has-error', !sections.length);
  return name && sections.length ? { name, desc: form.desc.value.trim(), sections } : null;
}

/* =====================================================================
   SETTINGS
   ===================================================================== */
function renderSettings() {
  const s = state.settings;
  const sw = (key, label, hint, checked) => `<label class="switch"><input type="checkbox" data-action="setting-toggle" data-key="${key}" ${checked ? 'checked' : ''}><span class="track"></span><span class="sw-text"><strong>${label}</strong><span>${hint}</span></span></label>`;
  const row = (title, hint, control) => `<div class="settings-row"><div class="od-field"><strong>${title}</strong><span>${hint}</span></div><div class="od-fixed">${control}</div></div>`;
  const rc = recCfg();
  const nav = [['account', 'Tài khoản'], ['appearance', 'Giao diện'], ['mic', 'Micro và ghi âm'], ['detect', 'Tự phát hiện'], ['transcript', 'Lời thoại'], ['privacy', 'Quyền riêng tư'], ['calendar', 'Lịch'], ['notes', 'Ghi chú'], ['shortcuts', 'Phím tắt'], ['data', 'Dữ liệu'], ['advanced', 'Nâng cao']];
  const advChanged = !rc.noise || !rc.echo || !rc.agc || !rc.precheck || !rc.countdown || rc.silenceMin !== 10 || rc.maxMin !== 180 || !rc.diarize || privCfg().cloudSpeech !== 'ask';
  const advOpen = ui.advOpen === undefined ? advChanged : ui.advOpen;
  const sel = (id, key, label, opts, cur) => `<label class="sr-only" for="${id}">${label}</label><select class="input select-inline" id="${id}" data-action="setting-select" data-key="${key}">${opts.map(([v, t]) => `<option value="${v}" ${String(cur) === String(v) ? 'selected' : ''}>${t}</option>`).join('')}</select>`;
  const d = detectCfg();
  return `<section class="screen" aria-labelledby="settings-title">
    <div class="screen-head"><div class="od-stack"><span class="eyebrow">Tuỳ chỉnh</span><h1 id="settings-title">Cài đặt</h1></div></div>
    <div class="settings-layout">
      <nav class="settings-nav" aria-label="Mục cài đặt">${nav.map(([id, l]) => `<a class="nav-item" href="#/settings#${id}" data-action="settings-jump" data-target="${id}">${l}</a>`).join('')}</nav>
      <div class="od-stack" style="--od-gap:24px">
        <section class="card settings-section" id="s-account"><h2>${icon('user')}Tài khoản</h2>
          <form class="od-stack" data-form="account" novalidate style="--od-gap:12px"><div class="field" data-field="name"><label for="acc-name">Tên hiển thị<span class="req" aria-hidden="true">*</span></label><input class="input" id="acc-name" name="name" value="${esc(s.name)}" required><span class="error">${icon('alert', 'icon icon-sm')}<span>Bạn chưa nhập tên.</span></span></div><div><button class="btn btn-sm btn-primary" type="submit">${icon('check', 'icon icon-sm')}Lưu tên</button></div></form>
        </section>
        <section class="card settings-section" id="s-appearance"><h2>${icon(resolvedTheme() === 'dark' ? 'moon' : 'sun')}Giao diện</h2>
          ${row('Chế độ màu', 'Sáng, tối hoặc theo máy', `<label class="sr-only" for="theme-select">Chế độ màu</label><select class="input select-inline" id="theme-select" data-action="setting-select" data-key="theme"><option value="system" ${s.theme === 'system' ? 'selected' : ''}>Theo hệ thống</option><option value="light" ${s.theme === 'light' ? 'selected' : ''}>Sáng</option><option value="dark" ${s.theme === 'dark' ? 'selected' : ''}>Tối</option></select>`)}
        </section>
        <section class="card settings-section" id="s-mic"><h2>${icon('mic')}Micro và ghi âm</h2>
          ${row('Micro', 'Dùng cho mọi lần ghi', `<label class="sr-only" for="mic-select">Micro</label><select class="input select-inline mic-select" id="mic-select" data-action="setting-select" data-key="recording.micId">${micOptions(rc.micId)}</select>`)}
          ${row('Kiểm tra micro', 'Nói thử để xem mức âm', `<span class="od-row" style="--od-gap:12px"><span class="mic-meter" id="mic-meter" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></span><button class="btn btn-sm" data-action="mic-test" aria-pressed="false">${icon('mic', 'icon icon-sm')}Thử mic</button></span>`)}
          ${row('Nguồn thu', 'Thêm âm thanh tab cho họp online', sel('source-select', 'recording.source', 'Nguồn thu', [['mic', 'Chỉ micro'], ['mic-tab', 'Micro và âm thanh tab']], rc.source))}
          ${row('Chất lượng', QUALITY[rc.quality].hint, sel('quality-select', 'recording.quality', 'Chất lượng', Object.entries(QUALITY).map(([k, q]) => [k, q.label]), rc.quality))}
        </section>
        <section class="card settings-section" id="s-detect"><h2>${icon('sparkles')}Tự phát hiện</h2>
          <div class="settings-row">${sw('detect.calendar', 'Cuộc họp trong lịch', 'Nhắc kèm nút Ghi âm trước giờ họp', d.calendar)}</div>
          ${row('Nhắc trước', 'Tính theo giờ trong lịch', sel('lead-select', 'detect.lead', 'Nhắc trước giờ họp', [[1, '1 phút'], [5, '5 phút'], [15, '15 phút']], d.lead))}
          <div class="settings-row">${sw('detect.apps', 'App họp dùng micro', 'Zoom, Meet, Teams · đang mô phỏng', d.apps)}</div>
          ${row('Chạy thử', 'Giả lập một app họp vừa bật micro', `<span class="od-cluster" style="--od-gap:8px"><label class="sr-only" for="detect-app">App họp để chạy thử</label><select class="input select-inline" id="detect-app">${DETECT_APPS.map(a => `<option>${a}</option>`).join('')}</select><button class="btn btn-sm" data-action="detect-sim">Chạy thử</button></span>`)}
          ${detectDismissed().ids.length ? row('Đã bỏ qua hôm nay', `${detectDismissed().ids.length} cuộc họp trong lịch`, `<button class="btn btn-sm btn-ghost" data-action="detect-undismiss">Nhắc lại</button>`) : ''}
          ${d.muted.length ? row('Không hỏi với', esc(d.muted.join(', ')), `<button class="btn btn-sm btn-ghost" data-action="detect-unmute">Hỏi lại</button>`) : ''}
          <div class="settings-row">${sw('detect.micSwitch', 'Tự đổi sang micro mới cắm', 'Tai nghe, micro USB · hoàn tác được', d.micSwitch)}</div>
        </section>
        <section class="card settings-section" id="s-transcript"><h2>${icon('notes')}Lời thoại</h2>
          ${row('Ngôn ngữ cuộc họp', 'Ngôn ngữ chính khi họp', `<label class="sr-only" for="lang-select">Ngôn ngữ</label><select class="input select-inline" id="lang-select" data-action="setting-select" data-key="language"><option value="vi" ${s.language === 'vi' ? 'selected' : ''}>Tiếng Việt</option><option value="en" ${s.language === 'en' ? 'selected' : ''}>English</option><option value="auto" ${s.language === 'auto' ? 'selected' : ''}>Tự nhận diện</option></select>`)}
          ${row('Model nhận dạng', esc(sttLabel()), `<a class="btn btn-sm" href="#/ai">${icon('sparkles', 'icon icon-sm')}Model AI</a>`)}
        </section>
        <section class="card settings-section" id="s-privacy"><h2>${icon('lock-open')}Quyền riêng tư</h2>
          <div class="settings-row">${sw('privacy.localOnly', 'Chỉ trên máy', 'Khoá model gửi dữ liệu ra ngoài', privCfg().localOnly)}</div>
          <div class="settings-row">${sw('recording.consentAsk', 'Nhắc báo người dự họp', 'Hỏi trước mỗi lần ghi', rc.consentAsk)}</div>
          <div class="settings-row settings-block"><div class="field od-fill"><label for="consent-text">Câu thông báo</label><textarea class="input" id="consent-text" rows="3">${esc(rc.consentText)}</textarea><span class="hint">Sao chép vào khung chat cuộc họp, hoặc đọc to trước khi ghi.</span></div><div class="od-cluster" style="--od-gap:8px"><button class="btn btn-sm" data-action="consent-save">${icon('check', 'icon icon-sm')}Lưu</button><button class="btn btn-sm" data-action="consent-copy">${icon('copy', 'icon icon-sm')}Sao chép</button><button class="btn btn-sm btn-ghost" data-action="consent-reset">${icon('refresh', 'icon icon-sm')}Câu gốc</button></div></div>
          ${row('Tự xoá file ghi âm', 'Lời thoại và ghi chú vẫn giữ', sel('keep-select', 'recording.keepDays', 'Tự xoá file ghi âm', [[0, 'Không bao giờ'], [7, 'Sau 7 ngày'], [30, 'Sau 30 ngày'], [90, 'Sau 90 ngày']], rc.keepDays))}
          <p class="small muted privacy-note">${icon('info', 'icon icon-sm')}<span>File ghi âm và ghi chú luôn nằm trên máy này. Âm thanh chỉ đi qua máy chủ Google khi bạn cho phép nhận dạng qua Google. Lời thoại và ghi chú chỉ gửi tới model bạn chọn trong Model AI.</span></p>
          ${policyHtml()}
        </section>
        <section class="card settings-section" id="s-calendar"><h2>${icon('calendar')}Lịch</h2>
          <div class="settings-row">${sw('calendars.google', 'Google Calendar', 'Tự tạo ghi chú theo lịch', s.calendars.google)}</div>
          <div class="settings-row">${sw('calendars.outlook', 'Outlook', 'Microsoft 365 và Exchange', s.calendars.outlook)}</div>
        </section>
        <section class="card settings-section" id="s-notes"><h2>${icon('notes')}Ghi chú</h2>
          ${row('Mẫu mặc định', 'Cho ghi chú mới', `<label class="sr-only" for="tpl-select">Mẫu</label><select class="input select-inline" id="tpl-select" data-action="setting-select" data-key="defaultTemplate">${state.templates.map(t => `<option value="${t.id}" ${t.id === s.defaultTemplate ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select>`)}
          ${row('Model tóm tắt', esc(llmLabel()), `<a class="btn btn-sm" href="#/ai">${icon('sparkles', 'icon icon-sm')}Model AI</a>`)}
          <div class="settings-row">${sw('autoEnhance', 'Tự xử lý sau khi ghi', 'Tạo lời thoại, tóm tắt, bỏ qua màn Xem lại', s.autoEnhance)}</div>
        </section>
        <section class="card settings-section" id="s-shortcuts"><h2>${icon('keyboard')}Phím tắt</h2>${shortcutsHtml()}</section>
        <section class="card settings-section" id="s-data"><h2>${icon('download')}Dữ liệu</h2>
          ${row('Xuất toàn bộ ghi chú', 'Một file Markdown', `<button class="btn btn-sm" data-action="export-all">${icon('download', 'icon icon-sm')}Xuất Markdown</button>`)}
          ${row('File ghi âm', `${state.notes.filter(n => n.audio).length} file · ${fmtBytes(state.notes.reduce((t, n) => t + (n.audio ? n.audio.size : 0), 0))} trong trình duyệt`, `<span class="od-row" style="--od-gap:8px"><a class="btn btn-sm" href="#/recordings">${icon('mic', 'icon icon-sm')}Xem</a><button class="btn btn-sm btn-ghost" data-action="clear-audio-all" ${state.notes.some(n => n.audio) ? '' : 'aria-disabled="true"'}>${icon('trash', 'icon icon-sm')}Xoá hết</button></span>`)}
          ${row('Đặt lại dữ liệu demo', 'Quay về dữ liệu mẫu', `<button class="btn btn-sm btn-danger" data-action="reset-data">${icon('trash', 'icon icon-sm')}Đặt lại</button>`)}
        </section>
        <details class="policy adv" id="s-advanced" ${advOpen ? 'open' : ''}><summary><span class="od-field od-fill"><strong>Nâng cao</strong><span>Quyền của app, xử lý âm thanh, hành vi ghi, nhận dạng, bộ nhớ${advChanged ? ' · có mục đã chỉnh' : ''}</span></span>${icon('chevron', 'icon policy-chev')}</summary>
        <div class="adv-body">
        <section class="card settings-section" id="s-perms"><h2>${icon('lock-open')}Quyền của app</h2><p class="small muted adv-why">Chỉ cần xem khi mic hoặc chia sẻ tab không chạy.</p>
          <p class="small muted perm-env"><strong>Đang chạy:</strong> ${runEnv()[0]}. ${runEnv()[1]}</p>
          ${row('Micro', 'Để ghi âm cuộc họp', `<span class="od-row" style="--od-gap:8px"><span id="perm-status">${permBadge(perm.state)}</span><button class="btn btn-sm btn-primary" id="perm-ask" data-action="perm-ask" hidden>${icon('mic', 'icon icon-sm')}Cho phép</button><button class="btn btn-icon btn-sm btn-ghost" data-action="perm-refresh" aria-label="Kiểm tra lại quyền">${icon('refresh', 'icon icon-sm')}</button></span>`)}
          <div class="perm-help" id="perm-help" hidden>${icon('info', 'icon icon-sm')}<span class="small"><strong>Cách mở lại quyền.</strong> <span data-guide></span></span></div>
          ${row('Chia sẻ tab và âm thanh', 'Thu tiếng từ Meet, Zoom bản web', `<span id="cap-tab"></span>`)}
          ${row('Giữ màn hình sáng', 'Không tắt màn hình khi họp lâu', `<span id="cap-wake"></span>`)}
          ${row('Giữ dữ liệu lâu dài', 'Không tự xoá file khi máy đầy', `<span class="od-row" style="--od-gap:8px"><span id="cap-persist"></span><button class="btn btn-sm" id="persist-ask" data-action="persist-ask" hidden>Bật</button></span>`)}
          <p class="small muted privacy-note">${icon('info', 'icon icon-sm')}<span>Khi đóng gói thành app desktop, macOS và Windows sẽ hỏi thêm quyền micro của hệ điều hành một lần.</span></p>
        </section>
        <section class="card settings-section" id="s-audio"><h2>${icon('volume')}Xử lý âm thanh</h2>
          <div class="settings-row">${sw('recording.noise', 'Lọc tiếng ồn', 'Giảm tiếng quạt, gõ phím', rc.noise)}</div>
          <div class="settings-row">${sw('recording.echo', 'Khử tiếng vọng', 'Cần khi không đeo tai nghe', rc.echo)}</div>
          <div class="settings-row">${sw('recording.agc', 'Tự cân âm lượng', 'Giọng to nhỏ đều nhau', rc.agc)}</div>
        </section>
        <section class="card settings-section" id="s-recording"><h2>${icon('mic')}Hành vi ghi</h2>
          <div class="settings-row">${sw('recording.precheck', 'Kiểm tra trước khi ghi', 'Chỉ hiện lần đầu hoặc khi đổi micro', rc.precheck)}</div>
          <div class="settings-row">${sw('recording.countdown', 'Đếm ngược 3 giây', 'Kịp chuẩn bị trước khi ghi', rc.countdown)}</div>
          ${row('Tự dừng khi im lặng', 'Lỡ quên tắt sau khi họp', sel('silence-select', 'recording.silenceMin', 'Tự dừng khi im lặng', [[0, 'Tắt'], [5, 'Sau 5 phút'], [10, 'Sau 10 phút'], [15, 'Sau 15 phút'], [30, 'Sau 30 phút']], rc.silenceMin))}
          ${row('Giới hạn mỗi lần ghi', 'Đủ giờ thì dừng và lưu', sel('max-select', 'recording.maxMin', 'Giới hạn mỗi lần ghi', [[60, '1 giờ'], [120, '2 giờ'], [180, '3 giờ'], [240, '4 giờ'], [0, 'Không giới hạn']], rc.maxMin))}
        </section>
        <section class="card settings-section" id="s-recognition"><h2>${icon('notes')}Nhận dạng giọng nói</h2>
          ${row('Gói nhận dạng trên máy', 'Âm thanh không rời khỏi máy', `<span class="od-row" style="--od-gap:8px"><span id="pack-status"></span><button class="btn btn-sm" id="pack-install" data-action="pack-install" hidden>${icon('download', 'icon icon-sm')}Tải về</button></span>`)}
          ${row('Nhận dạng qua Google', 'Khi máy chưa có gói nhận dạng', sel('cloud-speech-select', 'privacy.cloudSpeech', 'Nhận dạng qua Google', [['ask', 'Hỏi mỗi lần'], ['always', 'Luôn cho phép'], ['never', 'Không, dùng mẫu']], privCfg().cloudSpeech))}
          <div class="settings-row">${sw('recording.diarize', 'Phân biệt người nói', 'Đổi người nói ngay khi ghi', rc.diarize)}</div>
        </section>
        <section class="card settings-section" id="s-storage"><h2>${icon('download')}Bộ nhớ</h2>
          ${row('Bộ nhớ trình duyệt', 'Nơi lưu file ghi âm', `<span class="small od-nowrap" data-storage>Đang tính…</span>`)}
        </section>
        </div>
        </details>
      </div>
    </div>
  </section>`;
}
const SHORTCUTS = [['Tạo ghi chú mới', ['N']], ['Tìm nhanh và bảng lệnh', ['Ctrl', 'K']], ['Bắt đầu / dừng ghi âm', ['R']], ['Đánh dấu khoảnh khắc khi ghi', ['M']], ['Tóm tắt cuộc họp', ['Ctrl', 'Enter']], ['Mở hỏi đáp', ['C']], ['Nhảy giữa ô ghi chú và Lời thoại', ['Ctrl', 'J']], ['Hoàn tác lần xoá gần nhất', ['Ctrl', 'Z']], ['Về trang chủ', ['G', 'H']], ['Danh sách ghi chú', ['G', 'N']], ['Việc cần làm', ['G', 'T']], ['Ghi âm', ['G', 'R']], ['Model AI', ['G', 'A']], ['Xem phím tắt', ['?']], ['Đóng hộp thoại', ['Esc']]];
function shortcutsHtml() { return `<ul class="shortcut-table">${SHORTCUTS.map(([l, keys]) => `<li><span>${l}</span><span class="keys">${keys.map(k => `<span class="kbd">${k === 'Ctrl' ? MOD_LABEL : k}</span>`).join('')}</span></li>`).join('')}</ul>`; }

/* =====================================================================
   FLOWS: ghi âm, tóm tắt, hỏi đáp, chia sẻ, xuất
   ===================================================================== */
const GENERIC_SCRIPT = [['me', 'Mình bắt đầu nhé, hôm nay cần chốt mấy việc chính.'], ['minh', 'Mình đã xem tài liệu từ hôm qua, có vài điểm cần làm rõ.'], ['thu', 'Về phía thiết kế thì bản mới đã cập nhật theo góp ý.'], ['me', 'Ok, vậy mình chốt phương án hai và giao Minh triển khai trước thứ Tư.'], ['minh', 'Được, mình sẽ gửi kế hoạch chi tiết chiều nay.'], ['thu', 'Mình sẽ cập nhật lại mock theo phương án hai.']];
/* ---------- Mốc thời gian cho từng ý tóm tắt ---------- */
const TIME_KEYS = ['points', 'decisions', 'actions', 'questions'];
function parseTimePrefix(str) {
  const m = String(str || '').match(/^\s*\[\s*(\d{1,2}):(\d{2})(?::(\d{2}))?\s*\]\s*[-–:]?\s*/);
  if (!m) return { t: null, text: String(str || '') };
  const t = m[3] !== undefined ? (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3]) : (+m[1]) * 60 + (+m[2]);
  return { t, text: String(str).slice(m[0].length) };
}
function tokens(str) { return String(str || '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(w => w.length >= 3); }
function guessTime(n, text) {
  if (!n.transcript.length) return null;
  const want = tokens(text); if (want.length < 2) return null; const set = new Set(want);
  let best = null, bestScore = 0;
  n.transcript.forEach((l, i) => { const have = tokens(l[1]); if (!have.length) return; let hit = 0; have.forEach(w => { if (set.has(w)) hit++; }); const score = hit / Math.max(want.length, 3); if (hit >= 2 && score > bestScore) { bestScore = score; best = lineTime(l, i); } });
  return bestScore >= 0.34 ? best : null;
}
function attachTimes(n, e) {
  if (!e) return e; e.times = e.times || {};
  TIME_KEYS.forEach(key => {
    const arr = e[key] || []; const out = [];
    arr.forEach((item, i) => {
      const isObj = typeof item === 'object' && item; const raw = isObj ? item.text : item;
      const p = parseTimePrefix(raw); if (p.t !== null) { if (isObj) item.text = p.text; else arr[i] = p.text; }
      out[i] = p.t !== null ? p.t : guessTime(n, p.text);
    });
    e.times[key] = out;
  });
  return e;
}
function timeBtn(n, e, key, i) {
  const t = e.times && e.times[key] ? e.times[key][i] : null; if (t === null || t === undefined) return '';
  return `<button class="t-seek t-seek-xs" data-action="seek-line" data-note="${n.id}" data-t="${t}" aria-label="${n.audio ? 'Nghe lại' : 'Xem lời thoại'} ở ${fmtTimer(t)}">${icon(n.audio ? 'play' : 'clock', 'icon icon-xs')}${fmtTimer(t)}</button>`;
}
function buildEnhanced(n) {
  const lines = n.raw.split('\n').map(s => s.trim()).filter(Boolean);
  const bullets = lines.filter(l => /^[-•*]/.test(l)).map(l => l.replace(/^[-•*]\s*/, '')).filter(Boolean);
  const tText = n.transcript.map(t => t[1]);
  const pick = (re, src) => src.filter(s => re.test(s));
  const decisions = pick(/chốt|quyết định|thống nhất|đồng ý|ưu tiên/i, bullets.concat(tText)).slice(0, 3);
  const actionsSrc = pick(/sẽ|cần|gửi|chuẩn bị|hoàn thành|review|xem lại|viết/i, bullets.concat(tText)).filter(s => !decisions.includes(s)).slice(0, 4);
  const owners = n.attendees.filter(a => a !== 'me'); const guessOwner = (s, i) => { const hit = owners.find(id => s.includes(PEOPLE[id].name.split(' ').pop())); return hit || (owners.length ? owners[i % owners.length] : 'me'); };
  const questions = pick(/\?|có cần|khi nào|bao giờ/i, bullets.concat(tText)).slice(0, 2);
  const people = n.attendees.length;
  const summary = `${n.title} diễn ra ${n.start ? 'lúc ' + n.start + ' ' : ''}${fmtDate(n.date, false)} với ${people} người tham dự${n.duration ? ', kéo dài khoảng ' + n.duration + ' phút' : ''}. ${tText[0] ? 'Mở đầu, ' + personName(n.transcript[0][0]) + ' nêu: “' + tText[0] + '” ' : ''}${bullets.length ? 'Nhóm đi qua ' + bullets.length + ' ý chính và ' : 'Nhóm '}${decisions.length ? 'chốt ' + decisions.length + ' quyết định' : 'chưa chốt quyết định nào'}${actionsSrc.length ? ', để lại ' + actionsSrc.length + ' việc cần theo dõi.' : '.'}`;
  return attachTimes(n, { summary, points: (bullets.length ? bullets : tText).slice(0, 5), decisions, actions: actionsSrc.map((s, i) => ({ text: s.replace(/^(mình|em|tôi)\s+/i, '').replace(/\.$/, ''), owner: guessOwner(s, i), done: false })), questions: questions.map(q => q.replace(/^.*?(có cần|khi nào|bao giờ)/i, (m) => m.charAt(0).toUpperCase() + m.slice(1))) });
}
function chatAnswer(n, q) {
  const e = n.enhanced; const ql = q.toLowerCase(); const li = arr => `<ul>${arr.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`;
  if (/ai|việc|nhận|phụ trách|giao/.test(ql)) { if (e && e.actions.length) return `Có ${e.actions.length} việc được giao trong cuộc họp:${li(e.actions.map(a => `${personName(a.owner)}: ${a.text}${a.done ? ' (đã xong)' : ''}`))}`; return 'Chưa thấy việc nào được giao. Tóm tắt cuộc họp để gom việc chính xác hơn.'; }
  if (/quyết định|chốt|thống nhất/.test(ql)) { if (e && e.decisions.length) return `Nhóm đã chốt:${li(e.decisions)}`; return 'Cuộc họp chưa chốt quyết định nào.'; }
  if (/tóm tắt|summary|nói gì|nội dung/.test(ql)) { if (e) return esc(e.summary); const first = n.transcript.slice(0, 2).map(t => `${personName(t[0])}: ${t[1]}`); return first.length ? `Dựa trên lời thoại, cuộc họp bắt đầu với:${li(first)}Bấm “Tóm tắt cuộc họp” để có bản đầy đủ.` : 'Chưa có gì để tóm tắt. Ghi âm hoặc gõ vài dòng trước.'; }
  if (/deadline|hạn|khi nào|bao giờ|ngày/.test(ql)) { const hits = n.transcript.map(t => t[1]).concat(n.raw.split('\n')).filter(s => /trước|tuần|tháng|ngày|chiều|sáng|\d{1,2}h|\d{1,2}\/\d{1,2}/i.test(s)); return hits.length ? `Các mốc thời gian được nhắc tới:${li(hits.slice(0, 4))}` : 'Cuộc họp không nhắc mốc thời gian nào.'; }
  if (/câu hỏi|chưa trả lời|mở/.test(ql)) { if (e && e.questions.length) return `Còn ${e.questions.length} câu hỏi chưa có câu trả lời:${li(e.questions)}`; return 'Không còn câu hỏi mở nào.'; }
  const who = Object.keys(PEOPLE).find(id => n.attendees.includes(id) && ql.includes(PEOPLE[id].name.split(' ').pop().toLowerCase()));
  if (who) { const said = n.transcript.filter(t => t[0] === who).map(t => t[1]); return said.length ? `${personName(who)} đã nói:${li(said.slice(0, 3))}` : `${personName(who)} có tham dự nhưng mình chưa ghi được câu nào từ bạn ấy.`; }
  const hit = n.transcript.map(t => t[1]).concat(n.raw.split('\n')).filter(s => ql.split(/\s+/).filter(w => w.length > 2).some(w => s.toLowerCase().includes(w)));
  return hit.length ? `Mình tìm thấy vài đoạn liên quan:${li(hit.slice(0, 3))}` : 'Không tìm thấy nội dung này. Thử hỏi cách khác hoặc chọn một gợi ý.';
}
function sendChat(noteId, q) {
  const n = noteById(noteId); if (!n || !q.trim()) return; n.chat = n.chat || [];
  n.chat.push({ role: 'me', text: q.trim() }); save();
  const log = $('#chat-log'); if (!log) return;
  log.insertAdjacentHTML('beforeend', `<div class="bubble bubble-me">${esc(q.trim())}</div><div class="bubble bubble-ai" id="chat-typing"><span class="t-typing" aria-label="Đang trả lời"><i></i><i></i><i></i></span></div>`); log.scrollTop = log.scrollHeight;
  if (isLocalLLM()) { chatReal(n, q.trim(), $('#chat-typing')); return; }
  setTimeout(() => { const html = chatAnswer(n, q) + `<span class="bubble-by">${esc(llmLabel())} · kết quả mẫu</span>`; n.chat.push({ role: 'ai', html }); save(); const t = $('#chat-typing'); if (t) { t.id = ''; t.innerHTML = html; } log.scrollTop = log.scrollHeight; }, 900 + Math.random() * 600);
}
function noteToMarkdown(n) {
  let md = `# ${n.title}\n\n${fmtDate(n.date)}${n.start ? ' · ' + n.start : ''} · ${n.attendees.map(personName).join(', ')}\n\n`;
  if (n.enhanced) { const e = n.enhanced; md += `## Tổng quan\n${e.summary}\n\n## Điểm chính\n${e.points.map(p => '- ' + p).join('\n')}\n\n## Quyết định\n${e.decisions.map(p => '- ' + p).join('\n') || '-'}\n\n## Việc cần làm\n${e.actions.map(a => `- [${a.done ? 'x' : ' '}] ${a.text}`).join('\n') || '-'}\n\n`; if (e.questions.length) md += `## Câu hỏi còn mở\n${e.questions.map(p => '- ' + p).join('\n')}\n\n`; }
  if (n.raw.trim()) md += `## Ghi chú của tôi\n${n.raw}\n\n`;
  if (n.transcript.length) md += `## Lời thoại\n${n.transcript.map(t => `**${personName(t[0])}:** ${t[1]}`).join('\n\n')}\n`;
  return md;
}
function download(name, content, type = 'text/markdown') { const blob = new Blob([content], { type: type + ';charset=utf-8' }); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500); }
function slug(s) { return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); }
async function copyText(text, okMsg) { try { await navigator.clipboard.writeText(text); toast(okMsg || 'Đã sao chép vào clipboard.'); } catch (e) { const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); toast(okMsg || 'Đã sao chép vào clipboard.'); } catch (err) { toast('Trình duyệt chặn sao chép. Hãy chọn chữ và sao chép tay.', 'error'); } ta.remove(); } }
function noteMenu(noteId) {
  const n = noteById(noteId);
  openModal({ title: 'Tuỳ chọn ghi chú', body: `<div class="menu-list">
    ${n.audio ? `<button class="btn" data-action="open-review" data-note="${n.id}" aria-haspopup="dialog">${icon('user')}Đặt tên người nói</button>` : ''}
    <button class="btn" data-action="duplicate-note" data-note="${n.id}">${icon('copy')}Nhân bản ghi chú</button>
    <button class="btn" data-action="clear-transcript" data-note="${n.id}" ${n.transcript.length ? '' : 'aria-disabled="true"'}>${icon('refresh')}Xoá lời thoại (${n.transcript.length} đoạn)</button>
    <button class="btn btn-danger" data-action="delete-note" data-note="${n.id}">${icon('trash')}Xoá ghi chú</button></div>` });
}
function shortcutsModal() { openModal({ title: 'Phím tắt', body: shortcutsHtml(), foot: `<button class="btn btn-primary" data-action="close-modal">Đóng</button>` }); }
function templatePicker(noteId) {
  const n = noteById(noteId);
  openModal({ title: 'Chèn mẫu', body: `<p class="small muted">Các mục sẽ được ${n.raw.trim() ? 'thêm vào cuối ghi chú hiện tại' : 'chèn vào ghi chú trống'}.</p><div class="od-stack" style="--od-gap:8px">${state.templates.map(t => `<button class="card card-soft card-link option-card" data-action="tpl-insert" data-note="${n.id}" data-id="${t.id}"><strong>${esc(t.name)}</strong><span>${t.sections.join(' · ')}</span></button>`).join('')}</div>` });
}

/* =====================================================================
   GHI ÂM THẬT — MediaRecorder + IndexedDB + nhận dạng giọng nói của trình duyệt
   ===================================================================== */
const audioURLs = {};
async function audioURL(id) {
  if (audioURLs[id]) return audioURLs[id];
  const blob = await AudioDB.get(id).catch(() => null); if (!blob) return null;
  audioURLs[id] = URL.createObjectURL(blob); return audioURLs[id];
}
function dropAudio(n) { if (!n || !n.audio) return; const id = n.audio.id; if (audioURLs[id]) { URL.revokeObjectURL(audioURLs[id]); delete audioURLs[id]; } AudioDB.del(id).catch(() => {}); delete n.audio; }
function audioExt(mime) { return /mp4|m4a|aac/.test(mime) ? 'm4a' : /ogg/.test(mime) ? 'ogg' : /mpeg|mp3/.test(mime) ? 'mp3' : /wav/.test(mime) ? 'wav' : 'webm'; }
function audioFileName(n) { return `${slug(n.title) || 'ghi-am'}-${n.date}.${audioExt(n.audio ? n.audio.mime : '')}`; }
function pickMime() { if (!window.MediaRecorder || !MediaRecorder.isTypeSupported) return ''; return ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'].find(t => MediaRecorder.isTypeSupported(t)) || ''; }
async function downloadAudio(n) {
  if (!n.audio) { toast('Ghi chú này chưa có file ghi âm.', 'error'); return; }
  const blob = await AudioDB.get(n.audio.id).catch(() => null);
  if (!blob) { toast('Không tìm thấy file ghi âm trong trình duyệt này.', 'error'); return; }
  downloadBlob(audioFileName(n), blob); toast('Đang tải file ghi âm.');
}
function downloadBlob(name, blob) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 800); }

function sttLabel() { const s = aiCfg().stt; const p = STT_PROVIDERS.find(x => x.id === s.provider) || STT_PROVIDERS[0]; return p.id === 'browser' ? 'Nhận dạng giọng nói của trình duyệt' : p.id === 'local-stt' ? 'whisper.cpp trên máy' : `${p.name} · ${s.model || p.models[0] || ''}`; }

PEOPLE.spk2 = { name: 'Người nói 2', short: 'N2', color: '#E9EFF9', role: '' };
PEOPLE.spk3 = { name: 'Người nói 3', short: 'N3', color: '#F8E6EF', role: '' };
function whoName(n, id) { return (n && n.speakers && n.speakers[id]) || personName(id); }

/* ---------- Quyền micro và thiết bị (phần trạng thái dùng chung ở src/recording/devices.ts) ---------- */
async function refreshPermUI() {
  const st = await micPermState();
  const box = $('#perm-status'); if (box) box.innerHTML = permBadge(st);
  const ask = $('#perm-ask'); if (ask) ask.hidden = st === 'granted' || st === 'unsupported' || st === 'denied';
  const help = $('#perm-help'); if (help) { help.hidden = !(st === 'denied' || st === 'unsupported'); const t = help.querySelector('[data-guide]'); if (t) t.textContent = st === 'unsupported' ? 'Trình duyệt hoặc khung xem này không cho dùng micro. Hãy mở index.html bằng Chrome hoặc Edge.' : browserGuide(); }
  const sel = $('#mic-select'); if (sel) { await listMics(); sel.innerHTML = micOptions(recCfg().micId); }
}
async function fillStorage() {
  const els = $$('[data-storage]'); if (!els.length) return;
  let txt = 'Trình duyệt không cho biết dung lượng.';
  try { if (navigator.storage && navigator.storage.estimate) { const e = await navigator.storage.estimate(); if (e.quota) txt = `Đã dùng ${fmtBytes(e.usage || 0)}, còn trống khoảng ${fmtBytes(Math.max(0, e.quota - (e.usage || 0)))}`; } } catch (e) { /* giữ câu mặc định */ }
  els.forEach(el => el.textContent = txt);
}

/* ---------- Chỉ trên máy: luồng dữ liệu và đồng ý ---------- */
const FLOW = { local: ['badge-done', 'Trên máy'], cloud: ['badge-raw', 'Gửi ra ngoài'], mixed: ['badge-soon', 'Trên máy hoặc Google'] };
function flowBadge(flow) { const [c, t] = FLOW[flow] || FLOW.cloud; return `<span class="badge flow-badge ${c}">${t}</span>`; }
function enforceLocal() {
  const ai = aiCfg(); let moved = false;
  if (isCloud('stt', ai.stt.provider)) { ai.stt.provider = 'browser'; ai.stt.model = 'Mặc định'; ai.stt.endpoint = ''; moved = true; }
  if (isCloud('llm', ai.llm.provider)) { ai.llm.provider = 'ollama'; ai.llm.model = 'llama3.1:8b'; ai.llm.endpoint = 'http://localhost:11434'; moved = true; }
  if (moved) { save(); toast('Đã chuyển sang model chạy trên máy.', 'info', 3000); }
}
async function packState() {
  if (!SpeechRec) return 'none';
  if (!SpeechRec.available) return 'unknown';
  try { return await SpeechRec.available({ langs: [speechLang()], processLocally: true }); } catch (e) { return 'unavailable'; }
}
const PACK_TEXT = { available: ['badge-done', 'Đã có trên máy'], downloadable: ['badge-soon', 'Chưa tải'], downloading: ['badge-soon', 'Đang tải'], unavailable: ['badge-raw', 'Chưa hỗ trợ'], unknown: ['badge-later', 'Trình duyệt chưa hỗ trợ'], none: ['badge-raw', 'Không có nhận dạng'] };
async function installPack() {
  if (!SpeechRec || !SpeechRec.install) return false;
  try { return !!(await SpeechRec.install({ langs: [speechLang()], processLocally: true })); } catch (e) { return false; }
}
let modalChoice = null;
function choiceModal(opts) {
  return new Promise(resolve => {
    modalChoice = v => { modalChoice = null; resolve(v); };
    openModal({ ...opts, onClose() { if (modalChoice) modalChoice(opts.dismiss || 'sample'); } });
  });
}
async function resolveSpeech() {
  if (aiCfg().stt.provider !== 'browser' || !SpeechRec) return 'sample';
  let st = await packState();
  if (st === 'available') return 'local';
  if (st === 'downloadable' || st === 'downloading') {
    const r = await choiceModal({ title: 'Tải gói nhận dạng về máy?', dismiss: 'skip',
      body: `<div class="od-row-top" style="--od-gap:16px">${mascot('listening', 'mascot-sm')}<div class="od-stack" style="--od-gap:8px"><p>Chrome nhận dạng được ${speechLang() === 'vi-VN' ? 'tiếng Việt' : 'tiếng Anh'} ngay trên máy sau khi tải gói ngôn ngữ một lần.</p><p class="small muted">Sau khi tải, âm thanh không rời khỏi máy.</p></div></div>`,
      foot: `<button class="btn" data-action="choice" data-value="skip">Bỏ qua</button><button class="btn btn-primary" data-action="choice" data-value="install">${icon('download', 'icon icon-sm')}Tải về</button>` });
    if (r === 'install') { toast('Đang tải gói nhận dạng…', 'info', 3000); if (await installPack()) { toast('Đã tải xong. Lời thoại sẽ chạy trên máy.'); return 'local'; } toast('Chưa tải được gói nhận dạng.', 'error', 3500); }
  }
  const p = privCfg();
  if (p.cloudSpeech === 'always') return 'cloud';
  if (p.cloudSpeech === 'never') { toast('Máy chưa có nhận dạng giọng nói. Mình dùng lời thoại mẫu, file ghi âm vẫn là thật.', 'info', 4500); return 'sample'; }
  const r = await choiceModal({ title: 'Gửi âm thanh lên Google để có lời thoại?',
    body: `<div class="od-stack" style="--od-gap:12px"><p>Máy này chưa nhận dạng được giọng nói ngay trên máy. Chrome có thể gửi âm thanh lên máy chủ Google để chuyển thành chữ trong lúc ghi.</p>
      <ul class="perm-list"><li>${icon('mic', 'icon icon-sm')}<span>File ghi âm vẫn chỉ lưu trên máy này.</span></li><li>${icon('globe', 'icon icon-sm')}<span>Phần âm thanh dùng để nhận dạng sẽ đi qua máy chủ Google.</span></li><li>${icon('settings', 'icon icon-sm')}<span>Đổi lựa chọn lúc nào cũng được ở Cài đặt › Lời thoại.</span></li></ul></div>`,
    foot: `<button class="btn" data-action="choice" data-value="sample">Dùng lời thoại mẫu</button><button class="btn" data-action="choice" data-value="always">Luôn cho phép</button><button class="btn btn-primary" data-action="choice" data-value="once">Cho phép lần này</button>` });
  if (r === 'always') { p.cloudSpeech = 'always'; save(); return 'cloud'; }
  return r === 'once' ? 'cloud' : 'sample';
}
async function askPersist(silent) {
  if (!navigator.storage || !navigator.storage.persist) { if (!silent) toast('Trình duyệt này chưa hỗ trợ giữ dữ liệu lâu dài.', 'error', 3500); return false; }
  let ok = false; try { ok = (await navigator.storage.persisted()) || (await navigator.storage.persist()); } catch (e) { ok = false; }
  privCfg().persistAsked = true; save();
  if (!silent) toast(ok ? 'Trình duyệt sẽ không tự xoá dữ liệu của app.' : 'Trình duyệt chưa đồng ý. Chrome thường chỉ đồng ý khi trang được dùng thường xuyên hoặc đã cài thành app.', ok ? 'success' : 'info', 5000);
  fillPermPanel(); return ok;
}
function runEnv() {
  const pr = location.protocol;
  if (pr === 'file:') return ['Mở file trực tiếp', 'Chrome có thể hỏi lại quyền micro mỗi lần mở.'];
  if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) return ['Máy chủ trên máy (localhost)', 'Quyền micro được nhớ cho lần sau.'];
  if (pr === 'https:') return ['Trang https', 'Quyền micro được nhớ cho trang này.'];
  return ['Trang không an toàn', 'Trình duyệt sẽ chặn micro. Hãy mở bằng file trực tiếp hoặc localhost.'];
}
async function fillPermPanel() {
  const set = (id, html) => { const el = $('#' + id); if (el) el.innerHTML = html; };
  const b = (c, t) => `<span class="badge ${c}">${t}</span>`;
  set('cap-tab', navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia ? b('badge-soon', 'Hỏi mỗi lần ghi') : b('badge-raw', 'Không hỗ trợ'));
  set('cap-wake', 'wakeLock' in navigator ? b('badge-done', 'Tự bật khi ghi') : b('badge-raw', 'Không hỗ trợ'));
  let persisted = false; try { persisted = !!(navigator.storage && navigator.storage.persisted && await navigator.storage.persisted()); } catch (e) { /* bỏ qua */ }
  set('cap-persist', persisted ? b('badge-done', 'Đã bật') : b('badge-soon', 'Chưa bật'));
  const pb = $('#persist-ask'); if (pb) pb.hidden = persisted || !(navigator.storage && navigator.storage.persist);
  const ps = await packState(); const [pc, pt] = PACK_TEXT[ps] || PACK_TEXT.unknown;
  set('pack-status', b(pc, pt));
  const ib = $('#pack-install'); if (ib) ib.hidden = !(ps === 'downloadable');
}

/* ---------- Chính sách quyền riêng tư (hiện trong Cài đặt) ---------- */
function policyItems() {
  const p = privCfg(); const days = recCfg().keepDays;
  return [
    ['Chạy trên máy của bạn', 'Cú Nốt không có máy chủ riêng. File ghi âm, lời thoại và ghi chú chỉ lưu trên máy này.'],
    ['Micro chỉ bật khi bạn bấm Ghi âm', 'Khi đang ghi luôn có chấm đỏ và đồng hồ. Bấm Dừng ghi là micro tắt ngay.'],
    ['Nhận dạng giọng nói', p.cloudSpeech === 'always' ? 'Bạn đã cho phép gửi âm thanh lên Google khi máy chưa có gói nhận dạng. Đổi lại ở mục Lời thoại.' : p.cloudSpeech === 'never' ? 'Không gửi âm thanh lên Google. Máy chưa có gói nhận dạng thì dùng lời thoại mẫu.' : 'Nếu máy chưa nhận dạng được, Cú Nốt hỏi trước khi gửi âm thanh lên Google. Bạn có thể từ chối.'],
    ['Model AI trên mạng', p.localOnly ? 'Đang khoá vì Chỉ trên máy đang bật. Không có lời thoại hay ghi chú nào được gửi ra ngoài.' : 'Chỉ trên máy đang tắt. Khi bạn dùng model trên mạng, lời thoại và ghi chú được gửi tới nhà cung cấp bạn chọn.'],
    ['API key', 'Chỉ lưu trong trình duyệt trên máy này, không gửi đi đâu khác ngoài nhà cung cấp tương ứng.'],
    ['Người dự họp', 'Hãy báo cho mọi người trước khi ghi. Giọng nói của họ là dữ liệu cá nhân theo Luật Bảo vệ dữ liệu cá nhân 2025.'],
    ['Xoá dữ liệu', `Xoá từng file, xoá tất cả ở mục Dữ liệu, hoặc đặt tự xoá. Hiện tại: ${days ? `tự xoá file ghi âm sau ${days} ngày` : 'không tự xoá'}.`],
  ];
}
function policyHtml() {
  return `<details class="policy" id="privacy-policy"><summary><span class="od-field od-fill"><strong>Chính sách quyền riêng tư</strong><span>${state.settings.policyAccepted ? `Bạn đã đồng ý ngày ${new Date(state.settings.policyAccepted.at).toLocaleDateString('vi-VN')}` : '7 điều Cú Nốt cam kết, cập nhật theo cài đặt hiện tại'}</span></span>${icon('chevron', 'icon icon-sm policy-chev')}</summary>
    <ol class="policy-list">${policyItems().map(([t, d]) => `<li><strong>${t}</strong><span>${d}</span></li>`).join('')}</ol>
    <div class="od-cluster" style="--od-gap:8px"><button class="btn btn-sm" data-action="policy-copy">${icon('copy', 'icon icon-sm')}Sao chép chính sách</button><button class="btn btn-sm btn-ghost" data-action="policy-download">${icon('download', 'icon icon-sm')}Tải .txt</button></div>
  </details>`;
}
function policyText() { return 'Cú Nốt — Chính sách quyền riêng tư\n\n' + policyItems().map(([t, d], i) => `${i + 1}. ${t}: ${d}`).join('\n'); }

function recNow() {
  if (rec.active) { toast('Đang ghi một cuộc họp khác. Dừng ghi trước đã.', 'error'); return; }
  const nn = blankNote('Ghi âm ' + pad(DEMO_NOW.getHours()) + ':' + pad(DEMO_NOW.getMinutes()) + ' ' + fmtDate(TODAY, false)); state.notes.unshift(nn); save(); go('note/' + nn.id + '?rec=1');
}

/* ---------- Trong lúc ghi: lời thoại, đánh dấu ---------- */
function appendLine(n, line) {
  n.transcript.push(line); if (!n.attendees.includes(line[0])) n.attendees.push(line[0]); save();
  const onNote = route().name === 'note' && route().arg.split('?')[0] === n.id && !ui.chatOpen;
  if (!onNote) return;
  const list = $('#transcript-list');
  if (list) {
    const live = list.querySelector('.t-live'); const el = document.createElement('div'); el.innerHTML = tLine(line, n.transcript.length - 1, n);
    list.insertBefore(el.firstElementChild, live); const body = $('#transcript-body'); if (body) body.scrollTop = body.scrollHeight;
    const head = $('#side-pane .t-count'); if (head) head.textContent = n.transcript.length + ' đoạn';
  } else { const pane = $('#side-pane'); if (pane) { pane.outerHTML = sidePaneHtml(n); mountMascots($('#side-pane')); fillAudio(); const body = $('#transcript-body'); if (body) body.scrollTop = body.scrollHeight; } }
}
function scheduleLine() {
  clearTimeout(rec.lineTimer);
  rec.lineTimer = setTimeout(() => {
    if (!rec.active || rec.paused) return;
    const n = noteById(rec.noteId); if (!n) return;
    const script = (n.script && n.script.length ? n.script : GENERIC_SCRIPT);
    if (rec.lineIdx < script.length) { const l = script[rec.lineIdx++]; appendLine(n, [l[0], l[1], rec.seconds]); scheduleLine(); }
  }, 2200 + Math.random() * 1400);
}
function addMark() {
  if (!rec.active) return; const n = noteById(rec.noteId); if (!n) return;
  n.marks = n.marks || []; n.marks.push({ t: Math.max(0, rec.seconds - 2), label: 'Đánh dấu ' + (n.marks.length + 1) }); save();
  const row = $('#marks-row'); if (row) { row.outerHTML = marksHtml(n); }
  toast(`Đã đánh dấu ở ${fmtTimer(rec.seconds)}.`, 'success', 1500);
}
function marksHtml(n) {
  const m = n.marks || [];
  return `<div class="marks" id="marks-row" ${m.length ? '' : 'hidden'}><span class="small muted od-nowrap">${icon('star', 'icon icon-xs')}Đã đánh dấu</span>${m.map(x => n.audio ? `<button class="t-seek" data-action="seek" data-t="${x.t}" aria-label="Nghe ${esc(x.label)} ở ${fmtTimer(x.t)}">${icon('play', 'icon icon-xs')}${fmtTimer(x.t)}</button>` : `<span class="t-seek is-static">${fmtTimer(x.t)}</span>`).join('')}</div>`;
}
/* ---------- Ghi chú trống cho ghi âm mới, file tải lên, bản khôi phục ---------- */
function blankNote(title) {
  const tpl = templateOf(state.settings.defaultTemplate);
  return { id: uid('n'), title, date: TODAY, start: pad(DEMO_NOW.getHours()) + ':' + pad(DEMO_NOW.getMinutes()), end: '', calendar: false, attendees: ['me'], folder: 'ca-nhan', tags: [], template: tpl ? tpl.id : 'general', duration: 0, raw: '', transcript: [], enhanced: null };
}

/* ---------- Tự xoá file ghi âm quá hạn ---------- */
function purgeOldAudio() {
  const d = recCfg().keepDays; if (!d) return;
  const cut = Date.now() - d * 864e5; let k = 0;
  state.notes.forEach(n => { if (n.audio && n.audio.createdAt && n.audio.createdAt < cut) { dropAudio(n); k++; } });
  if (k) { save(); toast(`Đã tự xoá ${k} file ghi âm cũ hơn ${d} ngày. Lời thoại vẫn giữ nguyên.`, 'info', 5000); }
}

/* ---------- Lời thoại: dòng, nguồn, xuất file ---------- */
function lineTime(line, i) { return typeof line[2] === 'number' ? line[2] : i * 24 + 6; }
function tLine(line, i, n) {
  const [who, text] = line; const t = lineTime(line, i); const seek = n && n.audio;
  const time = seek ? `<button class="t-time t-seek" data-action="seek" data-t="${t}" tabindex="-1" aria-label="Nghe từ ${fmtTimer(t)}">${icon('play', 'icon icon-xs')}${fmtTimer(t)}</button>` : `<span class="t-time">${fmtTimer(t)}</span>`;
  return `<div class="t-line" role="listitem" tabindex="${i === 0 ? 0 : -1}" data-t="${t}">${avatar(who)}<div class="od-field"><span class="t-who"><strong>${esc(whoName(n, who))}</strong>${time}</span><span>${esc(text)}</span></div></div>`;
}
function tSourceHtml(n) {
  if (!n.transcript.length && !(rec.active && rec.noteId === n.id)) return '';
  const live = /^(browser|whisper-local)/.test(n.tsource || '');
  const src = n.tsource === 'import' ? [icon('download', 'icon icon-sm'), 'File tải lên · ' + sttLabel(), 'Lời thoại mẫu', 'badge-later']
    : n.tsource === 'whisper-local' ? [icon('mic', 'icon icon-sm'), `whisper.cpp trên máy${n.whisper && n.whisper.model ? ' · ' + n.whisper.model : ''}`, 'Trên máy', 'badge-done']
    : n.tsource === 'whisper-pending' ? [icon('clock', 'icon icon-sm'), 'whisper.cpp trên máy · chờ tạo lời thoại', 'Trên máy', 'badge-soon']
    : n.tsource === 'browser-local' ? [icon('mic', 'icon icon-sm'), 'Nhận dạng trên máy (Chrome)', 'Trên máy', 'badge-done']
    : n.tsource === 'browser' ? [icon('globe', 'icon icon-sm'), 'Máy chủ Google, qua Chrome', 'Gửi ra ngoài', 'badge-raw']
    : n.tsource === 'model-sample' ? [icon('sparkles', 'icon icon-sm'), sttLabel(), 'Lời thoại mẫu', 'badge-later'] : [icon('notes', 'icon icon-sm'), 'Dữ liệu mẫu có sẵn', 'Mẫu', 'badge-later'];
  return `<div class="t-source">${src[0]}<span class="od-fill od-truncate">Nguồn: ${esc(src[1])}${live ? ' · chạy thật' : ''}</span><span class="badge ${src[3]}">${src[2]}</span></div>`;
}
function audioStripHtml(n) {
  if (n.audio) return `<div class="audio-strip"><audio id="note-audio" controls preload="metadata" data-audio-id="${n.audio.id}" aria-label="File ghi âm của ${esc(n.title)}"></audio><div class="audio-meta"><span class="small muted od-nowrap">${fmtTimer(n.audio.duration)} · ${fmtBytes(n.audio.size)} · .${audioExt(n.audio.mime)}</span><span class="od-cluster" style="--od-gap:8px"><button class="btn btn-sm" data-action="whisper-run" data-note="${n.id}" ${rec.active && rec.noteId === n.id ? 'aria-disabled="true"' : ''}>${icon('sparkles', 'icon icon-sm')}${n.tsource === 'whisper-local' ? 'Tạo lại lời thoại' : 'Tạo lời thoại'}</button><button class="btn btn-sm" data-action="download-audio" data-note="${n.id}">${icon('download', 'icon icon-sm')}Tải file ghi âm</button></span></div></div>`;
  if (n.transcript.length && !(rec.active && rec.noteId === n.id)) return `<div class="audio-strip audio-empty">${icon('info', 'icon icon-sm')}<span class="small">Chưa có file ghi âm cho cuộc họp này.</span></div>`;
  return '';
}
function sidePaneHtml(n) { return `<div class="pane pane-side" id="side-pane">${ui.chatOpen ? chatPaneHtml(n) : transcriptPaneHtml(n)}</div>`; }
async function fillAudio() {
  const el = $('#note-audio'); if (!el) return;
  const url = await audioURL(el.dataset.audioId);
  if (!url) { el.closest('.audio-strip').innerHTML = `${icon('alert', 'icon icon-sm')}<span class="small">Không tìm thấy file ghi âm trong trình duyệt này (có thể đã bị xoá dữ liệu trang).</span>`; return; }
  el.src = url;
  el.addEventListener('timeupdate', () => {
    const lines = $$('#transcript-list .t-line[data-t]'); let cur = null;
    lines.forEach(l => { if (+l.dataset.t <= el.currentTime + 0.2) cur = l; });
    lines.forEach(l => l.classList.toggle('is-playing', l === cur && !el.paused));
  });
}
function transcriptTxt(n) { return n.transcript.map((l, i) => `[${fmtTimer(lineTime(l, i))}] ${whoName(n, l[0])}: ${l[1]}`).join('\n'); }
function srtTime(s) { const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), sec = Math.floor(s % 60); return `${pad(h)}:${pad(m)}:${pad(sec)},000`; }
function transcriptSrt(n) { return n.transcript.map((l, i) => { const t = lineTime(l, i); const next = n.transcript[i + 1] ? lineTime(n.transcript[i + 1], i + 1) : t + 5; return `${i + 1}\n${srtTime(t)} --> ${srtTime(Math.max(t + 1, next))}\n${whoName(n, l[0])}: ${l[1]}\n`; }).join('\n'); }

/* ---------- Xuất file (thay cho chia sẻ nhóm) ---------- */
function shareModal(noteId) {
  const n = noteById(noteId); const has = n.transcript.length > 0;
  const item = (action, ic, title, sub, disabled) => `<button class="option-card export-item" data-action="${action}" data-note="${n.id}" ${disabled ? 'aria-disabled="true"' : ''}><span class="pi-icon" aria-hidden="true">${icon(ic, 'icon icon-sm')}</span><span class="od-field od-fill"><strong>${title}</strong><span>${sub}</span></span></button>`;
  openModal({ title: `Xuất “${esc(n.title)}”`, body: `<div class="export-list">
      ${item('download-audio', 'mic', 'File ghi âm', n.audio ? `.${audioExt(n.audio.mime)} · ${fmtTimer(n.audio.duration)} · ${fmtBytes(n.audio.size)}` : 'Chưa có file ghi âm', !n.audio)}
      ${item('export-txt', 'notes', 'Lời thoại (.txt)', has ? `${n.transcript.length} đoạn, có mốc thời gian` : 'Chưa có lời thoại', !has)}
      ${item('export-srt', 'clock', 'Phụ đề (.srt)', has ? 'Dùng kèm file ghi âm hoặc video' : 'Chưa có lời thoại', !has)}
      ${item('export-md', 'download', 'Ghi chú đầy đủ (.md)', n.enhanced ? 'Tóm tắt, việc cần làm, ghi chú tay, lời thoại' : 'Ghi chú tay và lời thoại')}
      ${item('copy-enhanced', 'copy', 'Sao chép toàn bộ', 'Dán vào Notion, Docs hay email của bạn')}
    </div>`, foot: `<button class="btn btn-primary" data-action="close-modal">Xong</button>` });
}

/* ---------- Phân tích ---------- */
const STOP = new Set('và của là có cho với này được không những một các đã sẽ thì mình bạn em anh chị cũng như khi trong để đến từ lại rồi nhé nữa vậy thế nào đó đây nên phải cần nhưng hay hoặc theo về ra vào lên xuống bên còn chưa rất làm thấy tôi họ chúng ta mỗi việc'.split(' '));
function analysisHtml(n) {
  const lines = n.transcript; const text = lines.map(l => l[1]).join(' ') + ' ' + n.raw;
  const words = text.toLowerCase().replace(/[^\p{L}\s]/gu, ' ').split(/\s+/).filter(w => w.length > 2 && !STOP.has(w));
  const freq = {}; words.forEach(w => freq[w] = (freq[w] || 0) + 1);
  const keys = Object.entries(freq).sort((a, b) => b[1] - a[1]).slice(0, 10);
  const per = {}; let total = 0; lines.forEach(l => { const c = l[1].split(/\s+/).length; per[l[0]] = (per[l[0]] || 0) + c; total += c; });
  const share = Object.entries(per).sort((a, b) => b[1] - a[1]);
  const reminders = lines.filter(l => /(sẽ|cần|nhớ|phải|deadline|trước)/i.test(l[1])).slice(0, 5);
  const dur = n.audio ? n.audio.duration : (n.duration || 0) * 60;
  const wpm = dur > 30 ? Math.round(total / (dur / 60)) : null;
  if (!lines.length && !n.raw.trim()) return `<div class="listen-state">${mascot('sleep')}<strong>Chưa có gì để phân tích</strong><span class="small">Ghi âm hoặc gõ ghi chú trước.</span></div>`;
  return `<div class="enhanced analysis">
    <div class="card card-soft od-row-top" style="--od-gap:12px">${icon('sparkles')}<span class="od-fill small"><strong>Phân tích tự động.</strong> Tính trực tiếp từ lời thoại trên máy, không gửi tới model nào.</span></div>
    <div class="ana-stats">
      <div class="od-stat"><strong class="od-nowrap">${lines.length}</strong><span>đoạn lời thoại</span></div>
      <div class="od-stat"><strong class="od-nowrap">${total}</strong><span>từ đã nói</span></div>
      <div class="od-stat"><strong class="od-nowrap">${wpm ? wpm + ' từ/phút' : '—'}</strong><span>tốc độ nói</span></div>
    </div>
    ${share.length ? `<section class="enh-section"><h4><span class="dot" style="background:var(--c-sky)"></span>Ai nói nhiều nhất</h4><ul class="ana-bars">${share.map(([who, c]) => { const p = Math.round(c / total * 100); return `<li><span class="ana-name od-truncate">${esc(whoName(n, who))}</span><span class="ana-track" aria-hidden="true"><span style="transform:scaleX(${p / 100})"></span></span><span class="ana-pct od-nowrap">${p}%</span></li>`; }).join('')}</ul></section>` : ''}
    ${keys.length ? `<section class="enh-section"><h4><span class="dot" style="background:var(--sun)"></span>Từ khoá</h4><div class="od-cluster" style="--od-gap:6px">${keys.map(([w, c]) => `<span class="tag">${esc(w)}<span class="chip-count">${c}</span></span>`).join('')}</div></section>` : ''}
    <section class="enh-section"><h4><span class="dot" style="background:var(--accent)"></span>Điều cần tự nhắc</h4>${reminders.length ? `<ul class="bullets">${reminders.map(l => `<li><span>${esc(l[1])}</span></li>`).join('')}</ul>` : '<p class="muted small">Không thấy lời hứa hay hạn chót nào trong lời thoại.</p>'}</section>
  </div>`;
}

/* =====================================================================
   MODEL AI — cấu hình (kết quả AI vẫn là dữ liệu mẫu)
   ===================================================================== */
function provList(slot) { return slot === 'stt' ? STT_PROVIDERS : LLM_PROVIDERS; }
function provOf(slot) { const c = aiCfg()[slot]; return provList(slot).find(p => p.id === c.provider) || provList(slot)[0]; }
function profileOf(p) { const pr = aiCfg().profiles[p.id] || {}; return { model: pr.model || p.models[0] || '', key: pr.key || '', endpoint: pr.endpoint || p.endpoint || '', models: pr.models }; }
function isLocalLLM() { const id = aiCfg().llm.provider; return id === 'ollama' || id === 'oai-local'; }
function llmLabel() { const p = provOf('llm'); return `${p.name} · ${aiCfg().llm.model || 'chưa chọn model'}`; }
function llmBase() { return (aiCfg().llm.endpoint || provOf('llm').endpoint || '').trim().replace(/\/+$/, ''); }
const LANG_NAME = { vi: 'Tiếng Việt', en: 'English', auto: 'Tự nhận diện' };
let aiKeyVisible = { stt: false, llm: false };

/* ---------- Kết nối thật tới server trên máy ---------- */
function corsHelp(pid) {
  if (pid === 'ollama') return 'Chạy Ollama với <code>OLLAMA_ORIGINS="*" ollama serve</code> để trình duyệt gọi được.';
  if (pid === 'oai-local') return 'Trong LM Studio: tab Developer › bật <strong>Start server</strong> và <strong>Enable CORS</strong>.';
  if (pid === 'local-stt') return `Chạy <code>${esc(WHISPER_CMD)}</code>.`;
  return '';
}
async function testProvider(slot, p, prof) {
  const base = (prof.endpoint || p.endpoint || '').trim().replace(/\/+$/, '');
  if (p.flow === 'cloud') { if (!prof.key) return { ok: false, error: `Cần API key của ${p.name}.` }; return { ok: true, sim: true }; }
  if (p.id === 'browser') return SpeechRec ? { ok: true, info: 'Trình duyệt có nhận dạng giọng nói.' } : { ok: false, error: 'Trình duyệt này chưa hỗ trợ nhận dạng giọng nói. Hãy dùng Chrome hoặc Edge.' };
  try {
    if (p.id === 'local-stt') { const ok = await whisperPing(base); return ok ? { ok: true, info: 'Server whisper.cpp đang chạy.' } : { ok: false, error: `Không gọi được ${esc(base)}. ` + corsHelp(p.id) }; }
    if (p.id === 'ollama') { const d = await ollamaTags(base); const models = (d.models || []).map(m => m.name); return { ok: true, models }; }
    if (p.id === 'oai-local') { const d = await openaiModels(base); const models = (d.data || []).map(m => m.id).filter(Boolean); return { ok: true, models }; }
  } catch (e) {
    if (e && e.status) return { ok: false, error: `Server trả về lỗi ${e.status}. Kiểm tra lại địa chỉ.` };
    return { ok: false, error: `Không gọi được ${esc(base)}. ` + corsHelp(p.id) };
  }
  return { ok: false, error: 'Không rõ nhà cung cấp.' };
}
function pullHint(pid) { return pid === 'ollama' ? 'Chưa có model nào. Cài một model, ví dụ <code>ollama pull qwen2.5:7b</code>, rồi bấm Thử lại.' : 'Chưa có model nào được nạp. Mở LM Studio, tải một model rồi bấm Load.'; }

/* ---------- Màn Model AI ---------- */
function aiStatusBadge(st) {
  if (!st) return `<span class="badge badge-later">${icon('clock', 'icon icon-sm')}Chưa thử</span>`;
  if (!st.ok) return `<span class="badge badge-raw">${icon('alert', 'icon icon-sm')}Lỗi</span>`;
  if (st.sim) return `<span class="badge badge-soon">${icon('info', 'icon icon-sm')}Mô phỏng</span>`;
  return `<span class="badge badge-done">${icon('check', 'icon icon-sm')}Đã kết nối${Array.isArray(st.models) ? ` · ${st.models.length} model` : ''}</span>`;
}
function renderAI() {
  const cfg = aiCfg(); const lo = privCfg().localOnly; const rc = recCfg();
  const advChangedFor = slot => slot === 'stt' ? (!!rc.vocab || privCfg().cloudSpeech !== 'ask') : (!!(cfg.llm.chat && cfg.llm.chat.on) || Number(cfg.llm.temperature) !== 0.3 || cfg.llm.prompt !== DEFAULT_PROMPT);
  const advOpenFor = slot => (ui.aiAdv && ui.aiAdv[slot] !== undefined) ? ui.aiAdv[slot] : advChangedFor(slot);
  const slotHtml = (slot, title, sub) => {
    const list = provList(slot); const active = provOf(slot); const did = (ui.aiDraft || {})[slot];
    const p = list.find(x => x.id === did) || active; const prof = profileOf(p); const st = cfg.pstatus[p.id];
    const isActive = p.id === active.id; const found = st && st.ok && Array.isArray(st.models) ? st.models : null;
    const modelField = p.id === 'browser' ? ''
      : p.id === 'local-stt' ? `<div class="field"><span class="label">Model</span><p class="ai-static">Do lệnh chạy server quyết định qua tham số <code>-m</code>. Muốn đổi model, chạy lại server với file model khác.</p></div>`
      : found ? (found.length ? `<div class="field"><label for="ai-${slot}-model">Model <span class="small muted">· ${found.length} model trên máy</span></label><select class="input" id="ai-${slot}-model" name="model">${(found.includes(prof.model) || !prof.model ? found : [prof.model, ...found]).map(m => `<option value="${esc(m)}" ${m === prof.model ? 'selected' : ''}>${esc(m)}${found.includes(m) ? '' : ' (không thấy trên máy)'}</option>`).join('')}</select></div>`
        : `<div class="field" data-field="model"><label for="ai-${slot}-model">Model</label><input class="input" id="ai-${slot}-model" name="model" value="${esc(prof.model)}"><span class="hint">${pullHint(p.id)}</span></div>`)
      : `<div class="field"><label for="ai-${slot}-model">Model</label><input class="input" id="ai-${slot}-model" name="model" list="ai-${slot}-models" value="${esc(prof.model)}" placeholder="${p.flow === 'local' ? 'Bấm Thử kết nối để lấy danh sách' : ''}"><datalist id="ai-${slot}-models">${p.models.map(m => `<option value="${esc(m)}">`).join('')}</datalist><span class="hint">${p.flow === 'local' ? 'Bấm Thử kết nối để lấy đúng danh sách model đã cài trên máy.' : 'Tên model theo tài liệu của nhà cung cấp.'}</span></div>`;
    return `<section class="card ai-slot" aria-labelledby="ai-${slot}-title">
      <div class="ai-slot-head"><div class="od-stack" style="--od-gap:2px"><span class="eyebrow">${slot === 'stt' ? 'Bước 1' : 'Bước 2'}</span><h2 id="ai-${slot}-title">${title}</h2><span class="small muted">${sub}</span></div>
        <span class="od-stack" style="--od-gap:4px;align-items:flex-end">${aiStatusBadge(st)}<span class="small muted od-nowrap">${isActive ? 'Đang dùng' : 'Chưa áp dụng'}</span></span></div>
      <ol class="ai-steps"><li><strong>Chọn nhà cung cấp</strong></li></ol>
      <div class="provider-grid" role="radiogroup" aria-label="Nhà cung cấp cho ${title}">${list.map(x => `<button type="button" class="option-card ${x.id === p.id ? 'is-selected' : ''} ${lo && x.flow === 'cloud' ? 'is-locked' : ''}" role="radio" aria-checked="${x.id === p.id}" data-action="ai-provider" data-slot="${slot}" data-value="${x.id}"><strong>${x.name}${x.id === active.id ? ' <span class="small">· đang dùng</span>' : ''}</strong><span>${x.desc}</span>${lo && x.flow === 'cloud' ? `<span class="badge flow-badge badge-later">${icon('lock-open', 'icon icon-xs')}Đang khoá</span>` : flowBadge(x.flow)}</button>`).join('')}</div>
      ${p.flow === 'cloud' ? `<p class="small ai-sim-note">${icon('info', 'icon icon-xs')}Bản này chưa gọi thật ${esc(p.name)}. Cấu hình được lưu, kết quả vẫn là dữ liệu mẫu.</p>` : ''}
      <form class="ai-form" data-form="ai" data-slot="${slot}" data-provider="${p.id}" novalidate>
        ${p.id === 'browser' ? '' : `<ol class="ai-steps" start="2"><li><strong>Kết nối</strong></li></ol>`}
        ${p.key ? `<div class="field" data-field="key"><label for="ai-${slot}-key">API key<span class="req" aria-hidden="true">*</span></label><div class="key-row"><input class="input" id="ai-${slot}-key" name="key" type="${aiKeyVisible[slot] ? 'text' : 'password'}" value="${esc(prof.key)}" autocomplete="off" placeholder="Dán API key của ${p.name}"><button type="button" class="btn btn-icon" data-action="ai-key-toggle" data-slot="${slot}" aria-label="${aiKeyVisible[slot] ? 'Ẩn key' : 'Hiện key'}">${icon(aiKeyVisible[slot] ? 'x' : 'search', 'icon icon-sm')}</button></div><span class="hint">Mỗi nhà cung cấp lưu key riêng, chỉ trong trình duyệt trên máy này.</span><span class="error">${icon('alert', 'icon icon-sm')}<span>Cần API key để dùng ${p.name}.</span></span></div>` : ''}
        ${p.endpoint ? `<div class="field"><label for="ai-${slot}-endpoint">Địa chỉ máy chủ</label><input class="input" id="ai-${slot}-endpoint" name="endpoint" value="${esc(prof.endpoint)}" placeholder="${p.endpoint}"><span class="hint">${corsHelp(p.id)}</span></div>` : ''}
        ${st && !st.ok ? `<div class="ai-err" role="alert">${icon('alert', 'icon icon-sm')}<span>${st.error}</span></div>` : st && st.ok && st.info ? `<p class="small muted">${esc(st.info)}</p>` : ''}
        ${p.id === 'browser' ? '' : `<ol class="ai-steps" start="3"><li><strong>${p.id === 'local-stt' ? 'Model' : 'Chọn model'}</strong></li></ol>`}
        ${modelField}
        ${slot === 'stt' ? `<div class="ai-linked">
            <div class="settings-row"><div class="od-field od-fill"><strong>Ngôn ngữ</strong><span>${LANG_NAME[state.settings.language] || 'Tiếng Việt'} · dùng chung cho mọi cách nhận dạng</span></div><a class="btn btn-sm btn-ghost od-fixed" href="#/settings#transcript">Đổi</a></div>
            <details class="policy ai-adv" data-adv="stt" ${advOpenFor('stt') ? 'open' : ''}><summary><span class="od-field od-fill"><strong>Nâng cao</strong><span>${p.id === 'browser' ? 'Nhận dạng qua Google' : 'Từ điển riêng'}${advChangedFor('stt') ? ' · đã chỉnh' : ''}</span></span>${icon('chevron', 'icon policy-chev')}</summary><div class="ai-adv-body">
            ${p.id === 'browser' ? `<div class="settings-row"><div class="od-field od-fill"><strong>Nhận dạng qua Google</strong><span>Khi máy chưa có gói nhận dạng</span></div><div class="od-fixed"><label class="sr-only" for="ai-cloud-speech">Nhận dạng qua Google</label><select class="input select-inline" id="ai-cloud-speech" data-action="setting-select" data-key="privacy.cloudSpeech">${[['ask', 'Hỏi mỗi lần'], ['always', 'Luôn cho phép'], ['never', 'Không, dùng mẫu']].map(([v, t]) => `<option value="${v}" ${privCfg().cloudSpeech === v ? 'selected' : ''}>${t}</option>`).join('')}</select></div></div>` : ''}
            ${p.id !== 'browser' ? `<div class="field"><label for="vocab-text">Từ điển riêng</label><textarea class="input" id="vocab-text" rows="2" placeholder="Mỗi dòng một từ">${esc(rc.vocab)}</textarea><span class="hint">${p.id === 'local-stt' ? 'Gửi kèm làm câu gợi ý cho whisper.cpp.' : 'Lưu cùng cấu hình.'}</span><div><button type="button" class="btn btn-sm btn-ghost" data-action="vocab-save">${icon('check', 'icon icon-sm')}Lưu từ điển</button></div></div>` : ''}
            </div></details>
          </div>`
          : `<details class="policy ai-adv" data-adv="llm" ${advOpenFor('llm') ? 'open' : ''}><summary><span class="od-field od-fill"><strong>Nâng cao</strong><span>Model riêng cho Hỏi đáp, độ sáng tạo, câu lệnh tóm tắt${advChangedFor('llm') ? ' · đã chỉnh' : ''}</span></span>${icon('chevron', 'icon policy-chev')}</summary><div class="ai-adv-body">
          ${(() => { const ch = cfg.llm.chat || {}; const list = found && found.length ? found : null; return `<div class="ai-chat">
              <label class="switch"><input type="checkbox" name="chatOn" data-action="chat-on" ${ch.on ? 'checked' : ''}><span class="track"></span><span class="sw-text"><strong>Dùng model khác cho Hỏi đáp</strong><span>Tóm tắt nên dùng model lớn cho chính xác, hỏi đáp dùng model nhỏ cho nhanh</span></span></label>
              <div class="field" id="ai-chat-model-wrap" ${ch.on ? '' : 'hidden'}><label for="ai-chat-model">Model cho Hỏi đáp</label>${list ? `<select class="input" id="ai-chat-model" name="chatModel">${list.map(m => `<option value="${esc(m)}" ${m === ch.model ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select>` : `<input class="input" id="ai-chat-model" name="chatModel" value="${esc(ch.model || '')}" placeholder="Ví dụ: qwen2.5:3b"><span class="hint">Bấm Thử kết nối để chọn từ danh sách model trên máy.</span>`}</div>
            </div>`; })()}
          <div class="field"><label for="ai-llm-temp">Độ sáng tạo: <span id="ai-temp-val">${cfg.llm.temperature}</span></label><input class="range" id="ai-llm-temp" name="temperature" type="range" min="0" max="1" step="0.1" value="${cfg.llm.temperature}"><span class="hint">Thấp: bám sát lời thoại. Cao: diễn đạt tự do hơn.</span></div>
          <div class="field"><label for="ai-llm-prompt">Câu lệnh tóm tắt</label><textarea class="input" id="ai-llm-prompt" name="prompt" rows="4">${esc(cfg.llm.prompt)}</textarea><div><button type="button" class="btn btn-sm btn-ghost" data-action="ai-prompt-reset">${icon('refresh', 'icon icon-sm')}Về câu lệnh gốc</button></div></div>
          </div></details>`}
        <div class="od-cluster" style="--od-gap:8px"><button type="button" class="btn" data-action="ai-test" data-slot="${slot}">${icon('link', 'icon icon-sm')}${st ? 'Thử lại' : 'Thử kết nối'}</button><button type="submit" class="btn btn-primary">${icon('check', 'icon icon-sm')}${isActive ? 'Lưu' : 'Lưu và dùng ' + esc(p.name)}</button>${!isActive ? `<button type="button" class="btn btn-ghost" data-action="ai-draft-cancel" data-slot="${slot}">Huỷ</button>` : ''}</div>
      </form>
    </section>`;
  };
  const realStt = provOf('stt').flow !== 'cloud'; const realLlm = isLocalLLM();
  return `<section class="screen" aria-labelledby="ai-title">
    <div class="screen-head"><div class="od-stack"><span class="eyebrow">Tuỳ chỉnh AI</span><h1 id="ai-title">Model AI</h1><p class="muted">Chọn model chuyển giọng nói thành chữ và model tóm tắt.</p></div></div>
    <div class="card local-bar"><label class="switch"><input type="checkbox" data-action="setting-toggle" data-key="privacy.localOnly" ${lo ? 'checked' : ''}><span class="track"></span><span class="sw-text"><strong>Chỉ trên máy</strong><span>${lo ? 'Đang khoá các model gửi dữ liệu ra ngoài' : 'Đang cho phép model trên mạng. Dữ liệu sẽ được gửi tới nhà cung cấp'}</span></span></label></div>
    <p class="small muted ai-real-note">Chạy thật: Chrome, whisper.cpp, Ollama, LM Studio · Mô phỏng: OpenAI, Anthropic, Google, Deepgram (kết quả mẫu).</p>
    <ol class="ai-flow" aria-label="Model đang dùng ở đâu">
      <li><span class="vs-icon" aria-hidden="true">${icon('mic')}</span><span class="od-field"><strong>Ghi âm → Lời thoại</strong><span>${esc(sttLabel())} · ${realStt ? 'chạy thật' : 'mô phỏng'}</span></span></li>
      <li><span class="vs-icon" aria-hidden="true">${icon('sparkles')}</span><span class="od-field"><strong>Tóm tắt và Hỏi đáp</strong><span>${esc(llmLabel())}${cfg.llm.chat && cfg.llm.chat.on ? ` · hỏi đáp: ${esc(cfg.llm.chat.model)}` : ''} · ${realLlm ? 'chạy thật' : 'mô phỏng'}</span></span></li>
    </ol>
    <div class="ai-grid">${slotHtml('stt', 'Chuyển giọng nói thành chữ', 'Dùng khi ghi âm hoặc tải file lên')}${slotHtml('llm', 'Tóm tắt và hỏi đáp', 'Dùng cho Tóm tắt cuộc họp và Hỏi về cuộc họp')}</div>
  </section>`;
}
function readAIForm(f) {
  const slot = f.dataset.slot; const p = provList(slot).find(x => x.id === f.dataset.provider);
  const prof = profileOf(p);
  const out = { model: f.model ? f.model.value.trim() : prof.model, key: f.key ? f.key.value.trim() : prof.key, endpoint: f.endpoint ? f.endpoint.value.trim() : prof.endpoint };
  return { slot, p, prof: out };
}
function keepProfile(p, prof) { const a = aiCfg(); a.profiles[p.id] = { ...(a.profiles[p.id] || {}), model: prof.model, key: prof.key, endpoint: prof.endpoint }; }
function saveAIForm(f) {
  const { slot, p, prof } = readAIForm(f); const c = aiCfg()[slot];
  if (p.key && !prof.key) { f.querySelector('[data-field="key"]').classList.add('has-error'); f.key.focus(); return false; }
  if (slot === 'llm' && !prof.model) { toast('Chọn hoặc gõ tên model trước khi lưu.', 'error', 3500); if (f.model) f.model.focus(); return false; }
  keepProfile(p, prof);
  c.provider = p.id; c.model = prof.model; c.key = prof.key; c.endpoint = prof.endpoint;
  if (f.temperature) c.temperature = +f.temperature.value;
  if (f.prompt) c.prompt = f.prompt.value.trim() || DEFAULT_PROMPT;
  if (f.chatOn) c.chat = { on: f.chatOn.checked && !!(f.chatModel && f.chatModel.value.trim()), model: f.chatModel ? f.chatModel.value.trim() : '' };
  aiCfg().status[slot] = aiCfg().pstatus[p.id] || null;
  ui.aiDraft = { ...(ui.aiDraft || {}), [slot]: null };
  save(); return true;
}
async function aiTest(btn) {
  const slot = btn.dataset.slot; const f = $(`[data-form="ai"][data-slot="${slot}"]`); if (!f) return;
  const { p, prof } = readAIForm(f);
  if (p.key && !prof.key) { f.querySelector('[data-field="key"]').classList.add('has-error'); f.key.focus(); return; }
  keepProfile(p, prof); save();
  btn.classList.add('is-loading'); btn.setAttribute('aria-disabled', 'true');
  const r = await testProvider(slot, p, prof);
  aiCfg().pstatus[p.id] = { ...r, at: Date.now() };
  if (r.ok && Array.isArray(r.models) && r.models.length && !r.models.includes(prof.model)) aiCfg().profiles[p.id].model = r.models[0];
  save(); render();
  toast(!r.ok ? 'Chưa kết nối được. Xem hướng dẫn ngay dưới ô địa chỉ.' : r.sim ? `${p.name}: đã lưu key, kết nối là mô phỏng.` : Array.isArray(r.models) ? `Đã kết nối ${p.name}, tìm thấy ${r.models.length} model.` : `Đã kết nối ${p.name}.`, r.ok ? (r.sim ? 'info' : 'success') : 'error', 3500);
}

function llmErrorHtml(e) {
  const pid = aiCfg().llm.provider;
  if (e && e.kind === 'http') {
    const nf = e.status === 404 || /not found|no such model|model/i.test(e.body || '');
    return `<p>${esc(provOf('llm').name)} trả về lỗi <strong>${e.status}</strong>.</p>${e.body ? `<pre class="w-err">${esc(e.body)}</pre>` : ''}${nf && pid === 'ollama' ? `<p class="small">Có thể máy chưa có model <code>${esc(aiCfg().llm.model)}</code>. Chạy <code>ollama pull ${esc(aiCfg().llm.model)}</code> hoặc chọn model khác trong Model AI.</p>` : ''}`;
  }
  return `<p>Không gọi được <code>${esc(llmBase())}</code>.</p><p class="small">${corsHelp(pid)}</p>`;
}
/* ---------- Phiên bản tóm tắt: thanh phiên bản, chọn model khác ---------- */
function versionBarHtml(n, v, vi, total) {
  const m = verMeta(v); const active = v.id === n.vActive;
  return `<div class="ver-bar" role="group" aria-label="Phiên bản tóm tắt">
    <button class="btn btn-icon btn-sm" data-action="ver-step" data-note="${n.id}" data-dir="-1" aria-label="Phiên bản trước" ${vi <= 0 ? 'aria-disabled="true"' : ''}>${icon('back', 'icon icon-sm')}</button>
    <div class="od-field od-fill ver-info"><strong class="od-nowrap">Phiên bản ${vi + 1}/${total}${active ? ' · đang dùng' : ''}${v.edited ? ' · đã sửa' : ''}</strong><span class="od-truncate">${esc(m.who)} · ${m.when}${m.secs ? ' · ' + m.secs : ''}</span></div>
    <button class="btn btn-icon btn-sm" data-action="ver-step" data-note="${n.id}" data-dir="1" aria-label="Phiên bản sau" ${vi >= total - 1 ? 'aria-disabled="true"' : ''}>${icon('chevron', 'icon icon-sm')}</button>
    <span class="od-cluster ver-actions" style="--od-gap:8px">${!active ? `<button class="btn btn-sm btn-primary" data-action="ver-use" data-note="${n.id}" data-id="${v.id}">${icon('check', 'icon icon-sm')}Dùng bản này</button>` : ''}${total > 1 ? `<button class="btn btn-sm" data-action="ver-compare" data-note="${n.id}">So sánh</button>` : ''}<button class="btn btn-sm" data-action="ver-redo" data-note="${n.id}">${icon('refresh', 'icon icon-sm')}Thử model khác</button></span>
  </div>`;
}
function redoModal(n) {
  const c = aiCfg().llm; const local = ['ollama', 'oai-local'];
  const opts = [];
  local.forEach(pid => { const st = aiCfg().pstatus[pid]; const p = LLM_PROVIDERS.find(x => x.id === pid); const list = st && st.ok && Array.isArray(st.models) ? st.models : (c.provider === pid && c.model ? [c.model] : []); list.forEach(m => opts.push({ pid, name: p.name, model: m })); });
  const used = new Set(versionsOf(n).map(v => v.provider + '|' + v.model));
  openModal({ title: 'Thử model khác', body: opts.length ? `<p class="small muted">Chọn 1 model để chạy, hoặc 2 model để chạy song song rồi so sánh. Bản mới được thêm vào lịch sử, bản đang dùng giữ nguyên.</p>
      <div class="redo-list" id="redo-list">${opts.map(o => `<button class="option-card redo-item" data-action="redo-pick" data-provider="${o.pid}" data-model="${esc(o.model)}" aria-pressed="false"><strong>${esc(o.model)}</strong><span>${esc(o.name)}${o.pid === c.provider && o.model === c.model ? ' · mặc định' : ''}${used.has(o.pid + '|' + o.model) ? ' · đã có bản' : ''}</span></button>`).join('')}</div>`
    : `<p>Chưa thấy model nào trên máy. Mở Model AI, chọn Ollama hoặc LM Studio rồi bấm <strong>Thử kết nối</strong> để lấy danh sách model.</p>`,
    foot: opts.length ? `<button class="btn" data-action="close-modal">Huỷ</button><button class="btn btn-primary" id="redo-go" data-action="redo-go" data-note="${n.id}" aria-disabled="true">${icon('sparkles', 'icon icon-sm')}Chọn model</button>` : `<button class="btn" data-action="close-modal">Đóng</button><a class="btn btn-primary" href="#/ai" data-action="close-modal">Mở Model AI</a>` });
}
function redoPicked() { return $$('#redo-list .redo-item.is-selected').map(b => ({ provider: b.dataset.provider, model: b.dataset.model })); }
function redoRefresh() {
  const go = $('#redo-go'); if (!go) return; const k = redoPicked().length;
  go.setAttribute('aria-disabled', k ? 'false' : 'true');
  go.innerHTML = `${icon(k === 2 ? 'tasks' : 'sparkles', 'icon icon-sm')}${k === 2 ? 'Chạy 2 model và so sánh' : k === 1 ? 'Chạy với model này' : 'Chọn model'}`;
}
function useFor(provider, model) { const p = LLM_PROVIDERS.find(x => x.id === provider); const pr = profileOf(p); return { provider, model, endpoint: pr.endpoint, temperature: aiCfg().llm.temperature, prompt: aiCfg().llm.prompt }; }

/* =====================================================================
   GHI ÂM — thư viện file
   ===================================================================== */
function renderRecordings() {
  const list = sortedNotes().filter(n => n.audio);
  const total = list.reduce((s, n) => s + n.audio.size, 0);
  return `<section class="screen" aria-labelledby="rec-title">
    <div class="screen-head"><div class="od-stack"><span class="eyebrow">${list.length} file · ${fmtBytes(total)}</span><h1 id="rec-title">Ghi âm</h1><p class="muted">Lưu trong trình duyệt trên máy này. Tải về những file quan trọng.</p></div>${list.length ? `<div class="od-cluster" style="--od-gap:8px"><button class="btn" data-action="import-audio">${icon('upload')}Tải file lên<span class="sr-only"> (.mp3, .m4a, .wav, .webm, .ogg)</span></button><button class="btn btn-primary" data-action="new-rec">${icon('mic')}Ghi âm mới</button></div>` : ''}</div>
    ${recCfg().keepDays ? `<p class="small muted rec-policy">${icon('clock', 'icon icon-sm')}File tự xoá sau ${recCfg().keepDays} ngày. <a href="#/settings#privacy">Đổi trong Cài đặt</a></p>` : ''}
    ${list.length ? `<ul class="rec-list stagger">${list.map(n => `<li class="card rec-item" aria-labelledby="rec-t-${n.id}">
        <div class="od-row-top" style="--od-gap:12px"><span class="row-icon" style="background:${(folderOf(n.folder) || {}).color || '#EAE5F1'}" aria-hidden="true">${icon('mic', 'icon icon-sm')}</span>
          <div class="od-field od-fill"><a class="group-link od-truncate" href="#/note/${n.id}" id="rec-t-${n.id}"><strong>${esc(n.title)}</strong></a><span class="small muted">${fmtDate(n.date)} · <span class="od-nowrap">${fmtTimer(n.audio.duration)}</span> · <span class="od-nowrap">${fmtBytes(n.audio.size)}</span> · .${audioExt(n.audio.mime)} · ${n.transcript.length} đoạn lời thoại${n.audio.imported ? ' · tải lên' : n.audio.recovered ? ' · khôi phục' : ''}</span></div></div>
        <audio controls preload="none" data-audio-id="${n.audio.id}" aria-label="Nghe ${esc(n.title)}"></audio>
        <div class="od-cluster" style="--od-gap:8px"><button class="btn btn-sm" data-action="whisper-run" data-note="${n.id}">${icon('sparkles', 'icon icon-sm')}${n.tsource === 'whisper-local' ? 'Tạo lại lời thoại' : 'Tạo lời thoại'}<span class="sr-only">: ${esc(n.title)}</span></button><button class="btn btn-sm" data-action="download-audio" data-note="${n.id}">${icon('download', 'icon icon-sm')}Tải file<span class="sr-only"> ghi âm: ${esc(n.title)}</span></button><button class="btn btn-sm btn-ghost" data-action="delete-audio" data-note="${n.id}" aria-haspopup="dialog">${icon('trash', 'icon icon-sm')}Xoá file<span class="sr-only"> ghi âm: ${esc(n.title)}</span></button></div>
      </li>`).join('')}</ul>`
      : `<div class="empty">${mascot('sleep')}<h3>Chưa có file ghi âm nào</h3><p>Ghi âm mới, hoặc tải lên file .mp3, .m4a, .wav.</p><div class="od-cluster" style="--od-gap:8px;justify-content:center"><button class="btn" data-action="import-audio">${icon('upload')}Tải file lên<span class="sr-only"> (.mp3, .m4a, .wav, .webm, .ogg)</span></button><button class="btn btn-primary" data-action="new-rec">${icon('mic')}Ghi âm mới</button></div></div>`}
  </section>`;
}
async function fillListAudio() { for (const el of $$('audio[data-audio-id]')) { if (el.id === 'note-audio') continue; const url = await audioURL(el.dataset.audioId); if (url) el.src = url; else el.replaceWith(Object.assign(document.createElement('p'), { className: 'small muted', textContent: 'Không tìm thấy file trong trình duyệt này.' })); } }

/* ---------- Thử mic thật trong Cài đặt ---------- */
const micTest = { stream: null, ctx: null, raf: null };
async function micTestToggle(btn) {
  const meter = $('#mic-meter');
  if (micTest.stream) { micTestStop(); btn.setAttribute('aria-pressed', 'false'); btn.innerHTML = `${icon('mic', 'icon icon-sm')}Thử mic`; return; }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.isSecureContext) { toast('Trình duyệt này không cho dùng mic ở đây. Hãy mở index.html bằng Chrome.', 'error', 4500); return; }
  try { micTest.stream = await getMic(); perm.state = 'granted'; refreshPermUI(); }
  catch (e) { toast(micErrKind(e) === 'busy' ? 'Micro đang được app khác dùng.' : 'Mic đang bị chặn. ' + browserGuide(), 'error', 6000); refreshPermUI(); return; }
  const AC = window.AudioContext || window.webkitAudioContext; micTest.ctx = new AC(); const an = micTest.ctx.createAnalyser(); an.fftSize = 512; micTest.ctx.createMediaStreamSource(micTest.stream).connect(an);
  const buf = new Uint8Array(an.fftSize); const bars = meter ? meter.children : [];
  const tick = () => { an.getByteTimeDomainData(buf); let s = 0; for (let i = 0; i < buf.length; i++) { const v = (buf[i] - 128) / 128; s += v * v; } const l = Math.min(1, Math.sqrt(s / buf.length) * 4); for (let i = 0; i < bars.length; i++) bars[i].style.transform = `scaleY(${Math.max(0.15, Math.min(1, l * (0.5 + (i % 4) * 0.18) + 0.1))})`; micTest.raf = requestAnimationFrame(tick); };
  tick(); btn.setAttribute('aria-pressed', 'true'); btn.innerHTML = `${icon('stop', 'icon icon-sm')}Dừng thử`; toast('Nói thử vài câu để xem mức âm.', 'info', 2500);
}
function micTestStop() { cancelAnimationFrame(micTest.raf); if (micTest.stream) micTest.stream.getTracks().forEach(t => t.stop()); if (micTest.ctx) micTest.ctx.close().catch(() => {}); Object.assign(micTest, { stream: null, ctx: null, raf: null }); }

/* =====================================================================
   EVENTS
   ===================================================================== */
document.addEventListener('toggle', e => {
  const d = e.target; if (!d || d.tagName !== 'DETAILS') return;
  if (d.id === 's-advanced') ui.advOpen = d.open;
  else if (d.dataset.adv) ui.aiAdv = { ...(ui.aiAdv || {}), [d.dataset.adv]: d.open };
}, true);
document.addEventListener('click', e => {
  const btn = e.target.closest('[data-action]'); if (!btn) return;
  if (btn.matches('input[type="checkbox"], input[type="radio"], select')) return; // xử lý ở change
  if (btn.dataset.action === 'ob-finish' && !ob.agree) { e.preventDefault(); ob.agreeError = true; const f = $('#ob-agree-field'); if (f) f.classList.add('has-error'); const c = $('#ob-agree'); if (c) c.focus(); return; }
  if (btn.getAttribute('aria-disabled') === 'true') { e.preventDefault(); return; }
  const a = btn.dataset.action; const noteId = btn.dataset.note; const n = noteId ? noteById(noteId) : null;
  switch (a) {
    case 'open-drawer': openDrawer(); break;
    case 'detect-rec': detectRec(); break;
    case 'detect-dismiss': dismissDetect(); break;
    case 'detect-undismiss': detectDismissed().ids = []; det.seen.clear(); save(); render(); toast('Sẽ nhắc lại các cuộc họp đã bỏ qua hôm nay.', 'info', 2500); break;
    case 'detect-mute': { const app = det.card && det.card.app; if (!app) break; const d = detectCfg(); if (!d.muted.includes(app)) d.muted.push(app); save(); closeDetect(); toast(`Sẽ không hỏi khi ${esc(app)} dùng micro.`, 'info', 4000, () => { d.muted = d.muted.filter(x => x !== app); save(); if (route().name === 'settings') render(); }); if (route().name === 'settings') render(); break; }
    case 'detect-unmute': detectCfg().muted = []; save(); render(); toast('Sẽ hỏi lại với mọi app họp.', 'info', 1800); break;
    case 'detect-sim': { const sel = $('#detect-app'); detectSim(sel ? sel.value : 'Zoom'); break; }
    case 'detect-open': { const id = det.card && det.card.noteId; closeDetect(); if (id) go('note/' + id); break; }
    case 'proc-cancel': if (proc.ctrl) proc.ctrl.abort(); procEnd(); break;
    case 'open-review': reviewModal(n); break;
    case 'open-palette': openPalette(); break;
    case 'new-rec': recNow(); break;
    case 'ver-step': { const vs = versionsOf(n); const cur = (ui.viewVer || {})[n.id] || n.vActive; let i = vs.findIndex(v => v.id === cur) + (+btn.dataset.dir); i = Math.max(0, Math.min(vs.length - 1, i)); ui.viewVer = { ...(ui.viewVer || {}), [n.id]: vs[i].id === n.vActive ? null : vs[i].id }; render(); const b = $(`[data-action="ver-step"][data-dir="${btn.dataset.dir}"]`); if (b && b.getAttribute('aria-disabled') !== 'true') b.focus(); break; }
    case 'ver-use': useVersion(n, btn.dataset.id); save(); render(); toast('Đã đặt bản này làm bản chính. Việc cần làm cập nhật theo bản này.', 'success', 3500); break;
    case 'ver-compare': openCompare(n); break;
    case 'ver-redo': redoModal(n); break;
    case 'redo-pick': { const on = btn.classList.contains('is-selected'); if (!on && redoPicked().length >= 2) { toast('Tối đa 2 model một lần. Bỏ chọn một model trước.', 'info', 2500); break; } btn.classList.toggle('is-selected', !on); btn.setAttribute('aria-pressed', String(!on)); redoRefresh(); break; }
    case 'redo-go': { const picked = redoPicked(); if (!picked.length) break; closeModal(true); if (picked.length === 2) enhancePair(n, picked.map(p => useFor(p.provider, p.model))); else enhanceReal(n, useFor(picked[0].provider, picked[0].model)); break; }
    case 'cmp-use': useVersion(n, btn.dataset.id); save(); closeModal(true); render(); toast('Đã đặt bản này làm bản chính. Việc cần làm cập nhật theo bản này.', 'success', 3500); break;
    case 'ver-redo-run': { closeModal(true); const pid = btn.dataset.provider; if (pid === 'ollama' || pid === 'oai-local') enhanceReal(n, useFor(pid, btn.dataset.model)); else enhance(n.id); break; }
    case 'whisper-run': closeModal(true); whisperTranscribe(noteId); break;
    case 'choice': if (modalChoice) { const f = modalChoice; modalChoice = null; closeModal(true); f(btn.dataset.value); } break;
    case 'policy-copy': copyText(policyText(), 'Đã sao chép chính sách quyền riêng tư.'); break;
    case 'policy-download': download('cu-not-chinh-sach-quyen-rieng-tu.txt', policyText(), 'text/plain'); toast('Đang tải chính sách.'); break;
    case 'persist-ask': askPersist(false); break;
    case 'pack-install': { btn.classList.add('is-loading'); btn.setAttribute('aria-disabled', 'true'); installPack().then(ok => { toast(ok ? 'Đã tải gói nhận dạng. Lời thoại sẽ chạy trên máy.' : 'Chưa tải được gói nhận dạng.', ok ? 'success' : 'error', 3500); fillPermPanel(); btn.classList.remove('is-loading'); btn.removeAttribute('aria-disabled'); }); break; }
    case 'perm-continue': closeModal(true); recStart(noteId, { confirmed: true, explained: true }); break;
    case 'perm-ask': (async () => { try { stopStream(await getMic()); perm.state = 'granted'; toast('Đã cho phép micro.'); } catch (err) { toast(micErrKind(err) === 'nomic' ? 'Không tìm thấy micro nào.' : 'Micro chưa được cho phép. ' + browserGuide(), 'error', 6000); } refreshPermUI(); })(); break;
    case 'perm-refresh': refreshPermUI(); toast('Đã kiểm tra lại.', 'info', 1500); break;
    case 'pc-start': { const c = recCfg(); if (c.consentAsk) { const cb = $('#pc-consent'); if (cb && !cb.checked) { $('#pc-consent-field').classList.add('has-error'); cb.focus(); return; } } const skip = $('#pc-skip'); if (skip && skip.checked) c.precheck = false; const srcIn = $('input[name="pc-source"]:checked'); c.source = srcIn ? srcIn.value : 'mic'; c.lastOk = { micId: c.micId, source: c.source, at: Date.now() }; rec.remind = false; save(); const pn = noteById(pre.noteId); const stream = pre.stream; preStop(true); closeModal(true); if (pn && stream) startCapture(pn, stream); break; }
    case 'consent-copy': copyText(recCfg().consentText, 'Đã sao chép câu thông báo. Dán vào khung chat cuộc họp nhé.'); break;
    case 'consent-save': { const t = $('#consent-text'); recCfg().consentText = (t && t.value.trim()) || DEFAULT_CONSENT; save(); toast('Đã lưu câu thông báo.'); break; }
    case 'consent-reset': { const t = $('#consent-text'); if (t) t.value = DEFAULT_CONSENT; recCfg().consentText = DEFAULT_CONSENT; save(); toast('Đã dùng lại câu gốc.', 'info', 1800); break; }
    case 'vocab-save': { const t = $('#vocab-text'); recCfg().vocab = t ? t.value.split('\n').map(x => x.trim()).filter(Boolean).join('\n') : ''; save(); render(); toast('Đã lưu từ điển riêng.'); break; }
    case 'sil-keep': closeModal(); toast('Mình ghi tiếp nhé.', 'info', 1500); break;
    case 'sil-stop': closeModal(true); recStop(); break;
    case 'rec-mark': addMark(); break;
    case 'review-save': reviewSave(n, btn.dataset.then); break;
    case 'recover-save': recoverSave(); break;
    case 'recover-drop': confirmModal({ title: 'Bỏ bản ghi dang dở?', text: 'Phần đã ghi sẽ bị xoá và không lấy lại được.', okLabel: 'Bỏ bản ghi', danger: true, onOk() { clearPending(); recovery.blob = null; toast('Đã bỏ bản ghi dang dở.', 'info'); } }); break;
    case 'import-audio': closeModal(true); pickAudioFile(noteId); break;
    case 'rec-sample': closeModal(true); recStart(noteId, { sample: true, confirmed: true }); break;
    case 'rec-retry': closeModal(true); recStart(noteId, { confirmed: true }); break;
    case 'seek': { const au = $('#note-audio'); if (au) { au.currentTime = +btn.dataset.t; au.play().catch(() => {}); } break; }
    case 'seek-line': {
      const t = +btn.dataset.t;
      if (ui.chatOpen) { ui.chatOpen = false; ui.editorPane = 'side'; render(); }
      else if (ui.editorPane !== 'side') { ui.editorPane = 'side'; const g = $('.editor-grid'); if (g) g.dataset.pane = 'side'; $$('[data-action="editor-pane"]').forEach(b => b.setAttribute('aria-pressed', b.dataset.value === 'side')); }
      const tryPlay = k => { const au = $('#note-audio'); if (!au) return; if (au.src && au.readyState >= 1) { au.currentTime = t; au.play().catch(() => {}); } else if (k < 50) setTimeout(() => tryPlay(k + 1), 100); };
      tryPlay(0);
      const line = $$('#transcript-list .t-line[data-t]').filter(l => +l.dataset.t <= t + 0.2).pop();
      if (line) { line.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); focusTLine(line, false); if (!$('#note-audio')) { line.classList.add('is-flash'); setTimeout(() => line.classList.remove('is-flash'), 2200); } }
      break; }
    case 'download-audio': closeModal(true); downloadAudio(n); break;
    case 'export-txt': download(slug(n.title) + '-loi-thoai.txt', transcriptTxt(n), 'text/plain'); toast('Đang tải lời thoại.'); break;
    case 'export-srt': download(slug(n.title) + '.srt', transcriptSrt(n), 'text/plain'); toast('Đang tải phụ đề.'); break;
    case 'delete-audio': confirmModal({ title: 'Xoá file ghi âm?', text: `File ghi âm của “${esc(n.title)}” sẽ bị xoá khỏi trình duyệt. Lời thoại và ghi chú vẫn giữ nguyên. Không thể hoàn tác.`, okLabel: 'Xoá file', danger: true, onOk() { dropAudio(n); save(); render(); toast('Đã xoá file ghi âm.', 'info'); } }); break;
    case 'clear-audio-all': confirmModal({ title: 'Xoá mọi file ghi âm?', text: 'Toàn bộ file ghi âm trong trình duyệt sẽ bị xoá. Lời thoại và ghi chú vẫn giữ nguyên. Không thể hoàn tác.', okLabel: 'Xoá hết', danger: true, onOk() { state.notes.forEach(dropAudio); AudioDB.clear().catch(() => {}); save(); render(); toast('Đã xoá mọi file ghi âm.', 'info'); } }); break;
    case 'ai-provider': { const slot = btn.dataset.slot; const pid = btn.dataset.value; const pv = provList(slot).find(x => x.id === pid); const pick = () => { ui.aiDraft = { ...(ui.aiDraft || {}), [slot]: pid === provOf(slot).id ? null : pid }; render(); const f = $(`[data-action="ai-provider"][data-slot="${slot}"][data-value="${pid}"]`); if (f) f.focus(); };
      if (privCfg().localOnly && pv.flow === 'cloud') { confirmModal({ title: 'Tắt chế độ Chỉ trên máy?', text: `${esc(pv.name)} gửi lời thoại và ghi chú tới máy chủ của họ. Muốn cấu hình thì cần tắt Chỉ trên máy. Trong bản này ${esc(pv.name)} vẫn là mô phỏng.`, okLabel: 'Tắt và chọn', onOk() { privCfg().localOnly = false; save(); pick(); } }); break; }
      pick(); break; }
    case 'ai-draft-cancel': ui.aiDraft = { ...(ui.aiDraft || {}), [btn.dataset.slot]: null }; render(); break;
    case 'ai-key-toggle': { const slot = btn.dataset.slot; aiKeyVisible[slot] = !aiKeyVisible[slot]; const inp = $(`#ai-${slot}-key`); if (inp) { inp.type = aiKeyVisible[slot] ? 'text' : 'password'; btn.setAttribute('aria-label', aiKeyVisible[slot] ? 'Ẩn key' : 'Hiện key'); btn.innerHTML = icon(aiKeyVisible[slot] ? 'x' : 'search', 'icon icon-sm'); } break; }
    case 'ai-prompt-reset': { const t = $('#ai-llm-prompt'); if (t) t.value = DEFAULT_PROMPT; toast('Đã điền lại câu lệnh gốc. Bấm Lưu để áp dụng.', 'info', 2500); break; }
    case 'ai-test': aiTest(btn); break;
    case 'go-raw': ui.notesFilter = 'raw'; ui.notesFolder = 'all'; ui.searchQuery = ''; if (route().name === 'notes') render(); else go('notes'); break;
    case 'palette-run': runPalette(+btn.dataset.index); break;
    case 'palette-scrim': if (e.target === btn) closePalette(); break;
    case 'toggle-theme': closeDrawer(); toggleTheme(); break;
    case 'tasks-status': ui.tasksStatus = btn.dataset.value; render(); break;
    case 'editor-pane': { ui.editorPane = btn.dataset.value; const g = $('.editor-grid'); if (g) g.dataset.pane = ui.editorPane; $$('[data-action="editor-pane"]').forEach(b => b.setAttribute('aria-pressed', b.dataset.value === ui.editorPane)); break; }
    case 'close-drawer': closeDrawer(); break;
    case 'close-modal': closeModal(); break;
    case 'open-shortcuts': closeDrawer(); shortcutsModal(); break;
    case 'go-folder': ui.notesFolder = btn.dataset.folder; ui.notesFilter = 'all'; closeDrawer(); if (route().name === 'notes') render(); else go('notes'); break;
    case 'notes-filter': ui.notesFilter = btn.dataset.value; render(); break;
    case 'notes-folder': ui.notesFolder = btn.dataset.value; render(); break;
    case 'notes-clear': ui.searchQuery = ''; ui.notesFilter = 'all'; ui.notesFolder = 'all'; render(); break;
    case 'ob-back': ob.step--; renderOnboarding(); break;
    case 'ob-finish': { state.settings.policyAccepted = { at: Date.now(), version: 1 }; state.settings.onboarded = true; state.settings.name = ob.name || 'bạn'; state.settings.language = state.settings.language || 'vi'; state.settings.defaultTemplate = state.settings.defaultTemplate || 'general'; save(); go('home'); render(); toast(`Chào mừng ${esc(state.settings.name)}! Lịch, mẫu ghi chú và ngôn ngữ đổi được trong Cài đặt.`, 'success', 5000); break; }
    case 'rec-start': recStart(noteId); break;
    case 'rec-toggle-pause': recTogglePause(); break;
    case 'rec-stop': recStop(); break;
    case 'enhance': enhance(noteId); break;
    case 'note-tab': ui.noteTab = btn.dataset.value; render(); break;
    case 'toggle-chat': ui.chatOpen = !ui.chatOpen; if (ui.chatOpen) ui.editorPane = 'side'; render(); if (ui.chatOpen) { const i = $('#chat-input'); if (i) i.focus(); } break;
    case 'chat-suggest': sendChat(noteId, btn.dataset.value); break;
    case 'open-share': shareModal(noteId); break;
    case 'open-note-menu': noteMenu(noteId); break;
    case 'open-template-picker': templatePicker(noteId); break;
    case 'tpl-insert': { const t = templateOf(btn.dataset.id); const block = t.sections.map(s => s + '\n- ').join('\n\n'); n.raw = n.raw.trim() ? n.raw.replace(/\s+$/, '') + '\n\n' + block : block; n.template = t.id; save(); closeModal(); ui.noteTab = 'mine'; render(); toast(`Đã chèn mẫu “${esc(t.name)}”.`); break; }
    case 'copy-link': copyText(btn.dataset.link, 'Đã sao chép link chia sẻ.'); break;
    case 'copy-transcript': copyText(n.transcript.map(t => `${whoName(n, t[0])}: ${t[1]}`).join('\n'), 'Đã sao chép lời thoại.'); break;
    case 'copy-enhanced': copyText(noteToMarkdown(n), 'Đã sao chép toàn bộ ghi chú.'); break;
    case 'export-md': download(slug(n.title) + '.md', noteToMarkdown(n)); toast('Đang tải file Markdown.'); break;
    case 'export-all': download('cu-not-tat-ca.md', sortedNotes().map(noteToMarkdown).join('\n\n---\n\n')); toast(`Đang tải ${state.notes.length} ghi chú.`); break;
    case 'share-send': {
      const key = btn.dataset.key; const err = $('#share-error');
      if (!state.settings.integrations[key]) { err.style.display = 'flex'; err.innerHTML = `${icon('alert', 'icon icon-sm')}<span>Chưa kết nối ${key === 'slack' ? 'Slack' : key === 'notion' ? 'Notion' : 'Email'}. <a href="#/settings#integrations" data-action="close-modal">Vào Cài đặt › Tích hợp</a> để kết nối rồi gửi lại.</span>`; return; }
      err.style.display = 'none'; btn.classList.add('is-loading'); btn.setAttribute('aria-disabled', 'true');
      setTimeout(() => { btn.classList.remove('is-loading'); btn.removeAttribute('aria-disabled'); toast(key === 'email' ? `Đã gửi email cho ${n.attendees.length} người tham dự.` : `Đã gửi ghi chú tới ${key === 'slack' ? 'Slack' : 'Notion'}.`); }, 1100);
      break; }
    case 'duplicate-note': { const c = JSON.parse(JSON.stringify(n)); c.id = uid('n'); c.title = n.title + ' (bản sao)'; c.calendar = false; delete c.chat; delete c.audio; state.notes.unshift(c); save(); closeModal(); go('note/' + c.id); toast('Đã nhân bản ghi chú.'); break; }
    case 'clear-transcript': confirmModal({ title: 'Xoá lời thoại?', text: `Toàn bộ ${n.transcript.length} đoạn lời thoại của “${esc(n.title)}” sẽ bị xoá. Ghi chú tay và bản tóm tắt vẫn giữ nguyên.`, okLabel: 'Xoá lời thoại', danger: true, onOk() { n.transcript = []; save(); render(); toast('Đã xoá lời thoại.'); } }); break;
    case 'delete-note': confirmModal({ title: 'Xoá ghi chú?', text: `“${esc(n.title)}” cùng lời thoại, file ghi âm và bản tóm tắt sẽ bị xoá vĩnh viễn. Không thể hoàn tác.`, okLabel: 'Xoá ghi chú', danger: true, onOk() { if (rec.active && rec.noteId === n.id) recStop(); dropAudio(n); state.notes = state.notes.filter(x => x.id !== n.id); save(); go('notes'); toast('Đã xoá ghi chú.', 'info'); } }); break;
    case 'add-tag': openModal({ title: 'Thêm nhãn', body: `<form data-form="tag" data-note="${n.id}" novalidate><div class="field" data-field="tag"><label for="tag-input">Tên nhãn<span class="req" aria-hidden="true">*</span></label><input class="input" id="tag-input" name="tag" maxlength="20" placeholder="Ví dụ: khẩn"><span class="hint">Tối đa 20 ký tự, viết thường.</span><span class="error">${icon('alert', 'icon icon-sm')}<span>Nhãn trống hoặc đã có. Nhập nhãn khác.</span></span></div></form>`, foot: `<button class="btn" data-action="close-modal">Huỷ</button><button class="btn btn-primary" data-action="tag-save" data-note="${n.id}">Thêm</button>` }); break;
    case 'tag-save': { const f = $('[data-form="tag"]'); const v = f.tag.value.trim().toLowerCase(); const ok = v && !n.tags.includes(v); f.querySelector('[data-field="tag"]').classList.toggle('has-error', !ok); if (!ok) { f.tag.focus(); return; } n.tags.push(v); save(); closeModal(); render(); toast(`Đã thêm nhãn “${esc(v)}”.`); break; }
    case 'remove-tag': { const tg = btn.dataset.tag; const i = n.tags.indexOf(tg); n.tags.splice(i, 1); save(); render(); toast(`Đã bỏ nhãn “${esc(tg)}”.`, 'info', 5000, () => { n.tags.splice(i, 0, tg); save(); render(); }); break; }
    case 'add-action': n.enhanced.actions.push({ text: 'Việc mới', owner: 'me', done: false }); if (n.enhanced.times && n.enhanced.times.actions) n.enhanced.times.actions.push(null); save(); render(); setTimeout(() => { const els = $$('[data-enh="actions"]'); const last = els[els.length - 1]; if (last) { last.focus(); document.getSelection().selectAllChildren(last); } }, 50); break;
    case 'remove-action': { const i = +btn.dataset.index; const [removed] = n.enhanced.actions.splice(i, 1); const tms = n.enhanced.times && n.enhanced.times.actions; const rt = tms ? tms.splice(i, 1)[0] : null; save(); render(); toast(`Đã xoá việc “${esc(removed.text)}”.`, 'info', 5000, () => { n.enhanced.actions.splice(i, 0, removed); if (tms) tms.splice(i, 0, rt); save(); render(); toast('Đã khôi phục việc.', 'success', 1800); }); break; }
    case 'tpl-new': templateForm(null); break;
    case 'tpl-edit': templateForm(templateOf(btn.dataset.id)); break;
    case 'tpl-save': { const f = $('[data-form="template"]'); const v = validateTemplateForm(f); if (!v) { (f.querySelector('.has-error input, .has-error textarea') || f.name).focus(); return; } const id = btn.dataset.id; if (id) { Object.assign(templateOf(id), v); } else { state.templates.push({ id: uid('tpl'), ...v, builtin: false }); } save(); closeModal(); render(); toast(id ? 'Đã lưu mẫu.' : `Đã tạo mẫu “${esc(v.name)}”.`); break; }
    case 'tpl-default': { const id = btn.dataset.id; state.settings.defaultTemplate = id; save(); render(); const c = $(`[data-tpl-card][data-id="${CSS.escape(id)}"]`); if (c) focusTplCard(c); toast('Đã đặt làm mẫu mặc định.'); break; }
    case 'tpl-delete': { const t = templateOf(btn.dataset.id); const i = state.templates.indexOf(t); const wasDefault = state.settings.defaultTemplate === t.id; const near = state.templates[i + 1] || state.templates[i - 1]; state.templates.splice(i, 1); if (wasDefault) state.settings.defaultTemplate = 'general'; if (near) ui.tplFocus = near.id; save(); render(); const nc = near && $(`[data-tpl-card][data-id="${CSS.escape(near.id)}"]`); if (nc) focusTplCard(nc); toast(`Đã xoá mẫu “${esc(t.name)}”.`, 'info', 5000, () => { state.templates.splice(i, 0, t); if (wasDefault) state.settings.defaultTemplate = t.id; ui.tplFocus = t.id; save(); render(); const rc = $(`[data-tpl-card][data-id="${CSS.escape(t.id)}"]`); if (rc) focusTplCard(rc); toast('Đã khôi phục mẫu.', 'success', 1800); }); break; }
    case 'integration': { const key = btn.dataset.key; const on = btn.dataset.on === '1'; if (on) { btn.classList.add('is-loading'); setTimeout(() => { state.settings.integrations[key] = true; save(); render(); toast(`Đã kết nối ${key === 'slack' ? 'Slack' : key === 'notion' ? 'Notion' : 'Email'}.`); }, 900); } else { state.settings.integrations[key] = false; save(); render(); toast('Đã ngắt kết nối.', 'info'); } break; }
    case 'mic-test': micTestToggle(btn); break;
    case 'reset-data': confirmModal({ title: 'Đặt lại dữ liệu demo?', text: 'Mọi thay đổi về ghi chú, mẫu và cài đặt sẽ mất. Không thể hoàn tác.', okLabel: 'Đặt lại', danger: true, onOk() { if (rec.active) recStop(); AudioDB.clear().catch(() => {}); Object.keys(audioURLs).forEach(k => { URL.revokeObjectURL(audioURLs[k]); delete audioURLs[k]; }); localStorage.removeItem(STORE_KEY); replaceState(fresh()); state.settings.onboarded = true; save(); go('home'); render(); toast('Đã đặt lại dữ liệu demo.', 'info'); } }); break;
    case 'settings-jump': break; // để link hash chạy tự nhiên
  }
});

document.addEventListener('change', e => {
  const el = e.target; const a = el.dataset.action; const noteId = el.dataset.note; const n = noteId ? noteById(noteId) : null;
  if (el.dataset.bind === 'folder') { n.folder = el.value; save(); renderSidebar(); return; }
  switch (a) {
    case 'toggle-action': { const act = n.enhanced.actions[+el.dataset.index]; act.done = el.checked; save(); (el.closest('.task-row') || el.closest('.action-row, .check')).classList.toggle('is-done', el.checked); if (route().name === 'home') { const badge = $('#todo-count'); if (badge) badge.textContent = openActions().length + ' mở'; } if (route().name === 'tasks' && ui.tasksStatus !== 'all') setTimeout(render, 450); renderSidebar(); toast(el.checked ? 'Đã đánh dấu xong.' : 'Đã mở lại việc.', 'info', 1500); break; }
    case 'set-owner': n.enhanced.actions[+el.dataset.index].owner = el.value; save(); break;
    case 'setting-toggle': { const key = el.dataset.key; if (key.includes('.')) { const [g, k] = key.split('.'); (g === 'privacy' ? privCfg() : g === 'recording' ? recCfg() : g === 'detect' ? detectCfg() : state.settings[g])[k] = el.checked; } else state.settings[key] = el.checked; save(); if (key === 'privacy.localOnly') { if (el.checked) enforceLocal(); render(); const t = $(`[data-key="privacy.localOnly"]`); if (t) t.focus(); } toast('Đã lưu cài đặt.', 'info', 1500); break; }
    case 'audio-import': importAudio(el.files && el.files[0]); break;
    case 'cmp-sel': { const a = $('#cmp-a').value, b = $('#cmp-b').value; const body = $('#cmp-body'); if (body) body.innerHTML = compareBody(n, a, b); const f = $('#' + el.id); if (f) f.focus(); break; }
    case 'chat-on': { const box = $('#ai-chat-model-wrap'); if (box) box.hidden = !el.checked; break; }
    case 'ob-agree': { ob.agree = el.checked; ob.agreeError = false; const f = $('#ob-agree-field'); if (f) f.classList.remove('has-error'); const b = $('[data-action="ob-finish"]'); if (b) { if (el.checked) b.removeAttribute('aria-disabled'); else b.setAttribute('aria-disabled', 'true'); } break; }
    case 'radio-card': { const grp = el.closest('.src-grid'); if (grp) grp.querySelectorAll('.src-card').forEach(c => c.classList.toggle('is-selected', c.contains(el))); break; }
    case 'pc-mic': precheckSwitchMic(el.value); break;
    case 'rec-speaker': rec.speaker = el.value; toast('Đã đổi người đang nói.', 'info', 1200); break;
    case 'setting-select': if (el.dataset.key.startsWith('detect.')) { detectCfg()[el.dataset.key.split('.')[1]] = +el.value; save(); toast('Đã lưu cài đặt.', 'info', 1500); break; } if (el.dataset.key.startsWith('privacy.')) { privCfg()[el.dataset.key.split('.')[1]] = el.value; save(); toast('Đã lưu cài đặt.', 'info', 1500); break; } if (el.dataset.key.startsWith('recording.')) { const k = el.dataset.key.split('.')[1]; recCfg()[k] = /^(silenceMin|maxMin|keepDays)$/.test(k) ? +el.value : el.value; save(); if (k === 'keepDays') purgeOldAudio(); if (k === 'quality' || k === 'keepDays') { const id = el.id; render(); const f = $('#' + id); if (f) f.focus(); } toast('Đã lưu cài đặt.', 'info', 1500); break; }
      state.settings[el.dataset.key] = el.value; save(); if (el.dataset.key === 'theme') { applyTheme(); render(); const t = $('#theme-select'); if (t) t.focus(); } toast('Đã lưu cài đặt.', 'info', 1500); break;
    case 'share-vis': n.share.visibility = el.value; save(); toast(el.value === 'me' ? 'Link giờ chỉ mình bạn mở được.' : 'Đã cập nhật quyền xem.', 'info', 1800); break;
  }
});

let searchTimer = null;
document.addEventListener('input', e => {
  const el = e.target;
  if (el.id === 'ai-llm-temp') { const v = $('#ai-temp-val'); if (v) v.textContent = el.value; return; }
  if (el.id === 'palette-input') { pal.q = el.value; pal.idx = 0; pal.items = paletteItems(pal.q); renderPaletteList(); return; } const bind = el.dataset.bind; const n = el.dataset.note ? noteById(el.dataset.note) : null;
  if (bind === 'title' && n) { n.title = el.value.trim() || 'Ghi chú không tên'; save(); return; }
  if (bind === 'raw' && n) { n.raw = el.value; save(); const b = $('[data-action="enhance"]'); if (b && !(rec.active && rec.noteId === n.id)) { if (n.raw.trim() || n.transcript.length) b.removeAttribute('aria-disabled'); else b.setAttribute('aria-disabled', 'true'); } return; }
  if (el.dataset.action === 'notes-search') { ui.searchQuery = el.value; clearTimeout(searchTimer); searchTimer = setTimeout(() => { const pos = el.selectionStart; render(); const sc = $('.screen'); if (sc) sc.style.animation = 'none'; const s = $('#notes-search'); if (s) { s.focus(); s.setSelectionRange(pos, pos); } }, 220); }
});
document.addEventListener('focusout', e => {
  const el = e.target; if (!el.dataset) return;
  if (el.dataset.enh) { const n = noteById(el.dataset.note); if (el.getAttribute('contenteditable') !== 'true') return; const key = el.dataset.enh; const v = el.textContent.trim(); const av = (n.versions || []).find(x => x.id === n.vActive); if (av) av.edited = true; if (key === 'summary') n.enhanced.summary = v; else if (key === 'actions') n.enhanced.actions[+el.dataset.index].text = v; else n.enhanced[key][+el.dataset.index] = v; save(); }
  if (el.name === 'name' && el.form && el.form.dataset.form === 'account') el.form.querySelector('[data-field="name"]').classList.toggle('has-error', !el.value.trim());
  if (el.form && el.form.dataset.form === 'template') validateTemplateForm(el.form);
});
document.addEventListener('submit', e => {
  const f = e.target; e.preventDefault();
  switch (f.dataset.form) {
    case 'ob-name': ob.name = f.name.value.trim(); ob.step = 1; renderOnboarding(); break;
    case 'account': { const v = f.name.value.trim(); f.querySelector('[data-field="name"]').classList.toggle('has-error', !v); if (!v) { f.name.focus(); return; } const b = f.querySelector('button'); b.classList.add('is-loading'); setTimeout(() => { state.settings.name = v; save(); renderSidebar(); b.classList.remove('is-loading'); toast(`Đã đổi tên thành ${esc(v)}.`); }, 600); break; }
    case 'ai': { const pv = provList(f.dataset.slot).find(x => x.id === f.dataset.provider); if (saveAIForm(f)) { render(); toast(`Đang dùng ${pv.name}${pv.flow === 'cloud' ? ' (mô phỏng)' : ''}.`); } break; }
    case 'chat': { const q = f.q.value; f.q.value = ''; sendChat(f.dataset.note, q); break; }
    case 'template': { const btn = $('[data-action="tpl-save"]'); if (btn) btn.click(); break; }
    case 'tag': { const btn = $('[data-action="tag-save"]'); if (btn) btn.click(); break; }
  }
});
/* Lời thoại: mũi tên lên/xuống đi từng đoạn, Home/End về đầu/cuối, Enter hoặc Space nghe lại đoạn đang đứng */
function focusTLine(line, scroll) {
  if (!line) return;
  $$('#transcript-list .t-line[data-t]').forEach(l => l.setAttribute('tabindex', l === line ? '0' : '-1'));
  line.focus({ preventScroll: true });
  if (scroll) line.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}
document.addEventListener('keydown', e => {
  const line = e.target && e.target.closest ? e.target.closest('#transcript-list .t-line[data-t]') : null; if (!line || e.target !== line) return;
  const lines = $$('#transcript-list .t-line[data-t]'); const i = lines.indexOf(line); if (i < 0) return;
  if (e.key === 'ArrowDown') { e.preventDefault(); focusTLine(lines[Math.min(i + 1, lines.length - 1)], true); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); focusTLine(lines[Math.max(i - 1, 0)], true); }
  else if (e.key === 'Home') { e.preventDefault(); focusTLine(lines[0], true); }
  else if (e.key === 'End') { e.preventDefault(); focusTLine(lines[lines.length - 1], true); }
  else if (e.key === 'Enter' || e.key === ' ') { const b = line.querySelector('[data-action="seek"]'); if (b) { e.preventDefault(); b.click(); } }
});
document.addEventListener('keydown', e => {
  const card = e.target && e.target.closest ? e.target.closest('[data-tpl-card]') : null; if (!card || e.target !== card || e.altKey || e.ctrlKey || e.metaKey) return;
  const cards = $$('[data-tpl-card]'); const i = cards.indexOf(card); if (i < 0) return;
  const cols = tplCols(cards); let j = null;
  if (e.key === 'ArrowRight') j = Math.min(i + 1, cards.length - 1);
  else if (e.key === 'ArrowLeft') j = Math.max(i - 1, 0);
  else if (e.key === 'ArrowDown') j = i + cols < cards.length ? i + cols : i;
  else if (e.key === 'ArrowUp') j = i - cols >= 0 ? i - cols : i;
  else if (e.key === 'Home') j = 0; else if (e.key === 'End') j = cards.length - 1;
  else if (e.key === 'Enter') { const b = card.querySelector('[data-action="tpl-edit"]'); if (b) { e.preventDefault(); b.click(); } return; }
  else if (e.key === 'Delete' || e.key === 'Backspace') {
    e.preventDefault();
    const b = card.querySelector('[data-action="tpl-delete"]');
    if (b) b.click(); else { const t = templateOf(card.dataset.id); toast(`“${esc(t ? t.name : 'Mẫu này')}” là mẫu có sẵn, không xoá được.`, 'info', 2500); }
    return;
  }
  if (j === null) return;
  e.preventDefault(); focusTplCard(cards[j]);
});
/* Ctrl/⌘ + J: nhảy giữa ô ghi chú và khung bên (Lời thoại hoặc Hỏi đáp). Trên mobile tự mở đúng khung */
function jumpPane() {
  const side = $('#side-pane'), notes = $('.pane-notes'); if (!side || !notes) return;
  const want = side.contains(document.activeElement) ? 'notes' : 'side';
  if (ui.editorPane !== want) { ui.editorPane = want; const g = $('.editor-grid'); if (g) g.dataset.pane = want; $$('[data-action="editor-pane"]').forEach(b => b.setAttribute('aria-pressed', b.dataset.value === want)); }
  let target = null, label = '';
  if (want === 'notes') { target = $('#notes-area') || $('.pane-notes [role="tab"][aria-selected="true"]'); label = target && target.id === 'notes-area' ? 'Ô ghi chú' : 'Khung ghi chú'; }
  else if (ui.chatOpen) { target = $('#chat-input'); label = 'Khung hỏi đáp'; }
  else {
    const lines = $$('#transcript-list .t-line[data-t]');
    const line = lines.find(l => l.getAttribute('tabindex') === '0') || lines[0];
    if (line) { focusTLine(line, true); announce('Lời thoại, đoạn ' + (lines.indexOf(line) + 1) + ' trên ' + lines.length); return; }
    target = focusables(side)[0]; label = 'Khung lời thoại';
  }
  if (!target) { announce(want === 'notes' ? 'Chưa có ô ghi chú' : 'Chưa có lời thoại'); return; }
  target.focus({ preventScroll: true }); target.scrollIntoView({ block: 'nearest' }); announce(label);
}
/* Tab trong panel: mũi tên trái/phải (hoặc lên/xuống), Home, End để chuyển tab; chuyển tới đâu mở tab đó */
document.addEventListener('keydown', e => {
  const t = e.target && e.target.closest ? e.target.closest('[role="tab"]') : null; if (!t) return;
  const list = t.closest('[role="tablist"]'); if (!list) return;
  const tabs = $$('[role="tab"]:not([aria-disabled="true"])', list); const i = tabs.indexOf(t); if (i < 0 || !tabs.length) return;
  let j = null;
  if (e.key === 'ArrowRight' || e.key === 'ArrowDown') j = (i + 1) % tabs.length;
  else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') j = (i - 1 + tabs.length) % tabs.length;
  else if (e.key === 'Home') j = 0; else if (e.key === 'End') j = tabs.length - 1;
  if (j === null) return;
  e.preventDefault(); tabs[j].focus(); tabs[j].click();
});
document.addEventListener('keydown', e => {
  const tag = (e.target.tagName || '').toLowerCase(); const typing = tag === 'input' || tag === 'textarea' || tag === 'select' || e.target.isContentEditable;
  const mod = IS_MAC ? e.metaKey : e.ctrlKey; const anyMod = e.metaKey || e.ctrlKey;
  if ($('#palette-root').firstElementChild) {
    if (e.key === 'Escape') { e.preventDefault(); closePalette(); return; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (!pal.items.length) return; pal.idx = (pal.idx + (e.key === 'ArrowDown' ? 1 : -1) + pal.items.length) % pal.items.length; renderPaletteList(); return; }
    if (e.key === 'Enter' && e.target.id === 'palette-input') { e.preventDefault(); runPalette(pal.idx); return; }
    if (e.key === 'Tab') { e.preventDefault(); $('#palette-input').focus(); return; }
    if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); closePalette(); }
    return;
  }
  if (e.key === 'Escape') { if ($('#modal-root').firstElementChild) { closeModal(); e.preventDefault(); } else if ($('#drawer-root').classList.contains('is-open')) closeDrawer(); else if ($$('.toast[data-undo]:not(.is-leaving)').length) { const t = $$('.toast[data-undo]:not(.is-leaving)').pop(); const hadFocus = t.contains(document.activeElement); t.classList.add('is-leaving'); setTimeout(() => t.remove(), 160); if (hadFocus) focusBack(null); } else if (det.card && $('#detect-root').contains(document.activeElement)) dismissDetect(); else if (ui.chatOpen && route().name === 'note') { ui.chatOpen = false; render(); } return; }
  if (e.target.isContentEditable && e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.target.blur(); return; }
  /* Đang mở hộp thoại, menu kéo hoặc đếm ngược: mọi phím tắt của app tạm nghỉ, chỉ còn Esc (ở trên) và Tab (vòng focus) */
  { const ov = overlayState(); if (ov.modal || ov.drawer || ov.cd) { ui.gChord = false; return; } }
  if (mod && e.key === 'Enter' && route().name === 'note') { e.preventDefault(); const b = $('[data-action="enhance"]'); if (b && b.getAttribute('aria-disabled') !== 'true') enhance(b.dataset.note); return; }
  if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') { e.preventDefault(); if (state.settings.onboarded) openPalette(); return; }
  if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'j' && route().name === 'note' && !$('#app').hasAttribute('inert')) { e.preventDefault(); jumpPane(); return; }
  /* Ctrl/⌘ + Z: hoàn tác lần xoá gần nhất còn trên thanh thông báo. Khi đang gõ chữ thì nhường cho hoàn tác chữ của trình duyệt */
  if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'z' && !typing && !$('#app').hasAttribute('inert')) {
    const t = $$('.toast[data-undo]').filter(x => !x.classList.contains('is-leaving')).pop();
    if (t) { e.preventDefault(); t.querySelector('[data-toast-undo]').click(); }
    return;
  }
  if (typing || anyMod || e.altKey || !state.settings.onboarded) return;
  if (ui.gChord) { ui.gChord = false; const k = e.key.toLowerCase(); const map = { h: 'home', n: 'notes', t: 'tasks', r: 'recordings', a: 'ai' }; if (map[k]) { e.preventDefault(); go(map[k]); } return; }
  if (e.key === '?') { e.preventDefault(); shortcutsModal(); return; }
  if (e.key.toLowerCase() === 'm' && rec.active) { e.preventDefault(); addMark(); return; }
  if (e.key.toLowerCase() === 'n') { e.preventDefault(); go('new'); return; }
  if (e.key.toLowerCase() === 'r' && route().name === 'note') { e.preventDefault(); const id = route().arg.split('?')[0]; if (rec.active && rec.noteId === id) recStop(); else recStart(id); return; }
  if (e.key.toLowerCase() === 'c' && route().name === 'note') { e.preventDefault(); ui.chatOpen = !ui.chatOpen; render(); const i = $('#chat-input'); if (i) i.focus(); return; }
  if (e.key.toLowerCase() === 'g') { ui.gChord = true; setTimeout(() => ui.gChord = false, 800); return; }
});
window.addEventListener('beforeunload', () => { if (ui.current) { ui.scroll[ui.current] = scrollPos(); } });
function scroller() { const m = $('.main'); return m && getComputedStyle(m).overflowY === 'auto' ? m : null; }
function scrollPos() { const m = scroller(); return m ? m.scrollTop : window.scrollY; }
function scrollSet(y) { const m = scroller(); if (m) m.scrollTop = y; else window.scrollTo(0, y); }

/* ---------- BOOT ---------- */
if (!location.hash) location.replace('#/home');
recCfg();
privCfg();
detectCfg();
if (!state.settings.autoV2) { state.settings.autoEnhance = true; state.settings.autoV2 = true; save(); }
if (navigator.mediaDevices && navigator.mediaDevices.enumerateDevices) listMics().then(() => { perm.known = new Set(perm.devices.map(d => d.deviceId)); });
render();
purgeOldAudio();
if (state.settings.onboarded) setTimeout(checkRecovery, 400);

/* Các hàm còn ở đây mà router, lớp phủ và các luồng (ghi âm, phát hiện, lời thoại, AI) gọi tới
   (chỉ trong thân hàm, không gọi lúc nạp module). */
export {
  appendLine, askPersist, attachTimes, audioExt, blankNote, buildEnhanced, createNote, downloadBlob, dropAudio, fillAudio, fillListAudio,
  fillPermPanel, fillStorage, GENERIC_SCRIPT, isLocalLLM, lineTime, llmBase, llmErrorHtml, mascot, micTest, micTestStop, minutesOf,
  mountMascots, noteById, openActions, parseTimePrefix, personName, pickMime, profileOf, provOf, recNow, refreshPermUI, renderAI,
  renderBottomNav, renderEditor, renderHome, renderNotes, renderOnboarding, renderRecbar, renderRecordings, renderSettings, renderSidebar,
  renderTasks, renderTemplates, resolveSpeech, resolvedTheme, scheduleLine, scrollPos, scrollSet, shortcutsModal, sidebarHtml, slug,
  sortedNotes, sttLabel, toggleTheme, uid, whoName,
};
