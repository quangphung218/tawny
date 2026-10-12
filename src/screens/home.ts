import { calendarLinked } from '../config/defaults';
import { isDesktop } from '../config/platform';
import { nowHM, nowMinutes, todayISO } from '../core/clock';
import { esc, icon, MOD_LABEL } from '../core/dom';
import { fmtDate } from '../core/format';
import { rec, state } from '../core/state';
import { allActions, greeting, meetingStatus, minutesOf, openActions, sortedNotes } from '../data/query';
import { avatars, mascot, noteRow, sampleBadge, statusBadge } from '../shell/widgets';
import { firstRunCard, sampleBanner, sampleNotes } from './first-run';

/* =====================================================================
   HOME
   ===================================================================== */
export function renderHome() {
  const TODAY = todayISO();
  const today = sortedNotes().filter(n => n.date === TODAY && n.calendar).sort((a, b) => a.start.localeCompare(b.start));
  // Ghi chú tự tạo hôm nay (ghi âm ngay, ghi chú mới) không thuộc lịch và không vào "Gần đây", nên phải hiện dưới timeline
  const todayOwn = sortedNotes().filter(n => n.date === TODAY && !n.calendar);
  const recent = sortedNotes().filter(n => n.date !== TODAY).slice(0, 5);
  const acts = openActions();
  // "Xong hết việc!" chỉ đúng khi đã từng có việc; chưa có việc nào thì dùng câu mời
  const noActions = !allActions().length;
  const rawCount = state.notes.filter(n => !n.enhanced && (n.raw.trim() || n.transcript.length)).length;
  const weekNotes = state.notes.filter(n => ((new Date(TODAY) as any) - (new Date(n.date) as any)) / 86400000 <= 7).length;
  const minutes = state.notes.reduce((s, n) => s + (n.duration || 0), 0);
  const fr = state.settings.firstRun;
  return `<section class="screen" aria-labelledby="home-title">
    ${fr && sampleNotes().length ? sampleBanner() : ''}
    <div class="hero">
      <div class="od-stack" style="--od-gap:12px">
        <span class="eyebrow">${fmtDate(TODAY)} · ${nowHM()}</span>
        <h1 id="home-title">${greeting()}, ${esc(state.settings.name)}!</h1>
        <p class="muted" style="max-width:52ch">Hôm nay có ${today.length} cuộc họp trong lịch.</p>
        <div class="od-cluster" style="--od-gap:12px"><button class="btn btn-primary" data-action="new-rec" ${rec.active ? 'aria-disabled="true" title="Đang ghi một cuộc họp khác"' : ''}>${icon('mic')}Ghi âm ngay</button>${rawCount ? `<button class="btn" data-action="go-raw">${icon('sparkles')}Tóm tắt ${rawCount} cuộc họp còn dở</button>` : ''}</div>
      </div>
      ${mascot(rec.active ? 'listening' : 'idle')}
    </div>
    ${fr && !fr.dismissed ? firstRunCard() : ''}
    <div class="stats stagger">
      <div class="card card-soft stat-card"><span class="stat-icon" style="background:var(--sky-soft)">${icon('notes')}</span><div class="od-stat"><strong>${weekNotes}</strong><span>ghi chú trong 7 ngày qua</span></div></div>
      <a class="card card-soft stat-card" href="#/tasks" style="text-decoration:none;color:inherit"><span class="stat-icon" style="background:var(--sun-soft)">${icon('tasks')}</span><div class="od-stat"><strong>${acts.length}</strong><span>việc cần làm còn mở</span></div></a>
      <div class="card card-soft stat-card"><span class="stat-icon" style="background:var(--pink-soft)">${icon('mic')}</span><div class="od-stat"><strong class="od-nowrap">${minutes} phút</strong><span>đã ghi âm</span></div></div>
    </div>
    <div class="home-grid">
      <div>
        <div class="section-title"><h2>Hôm nay</h2>${calendarLinked(state.settings.calendars, isDesktop()) ? '' : `<a class="btn btn-sm" href="#/settings#calendar">${icon('calendar', 'icon icon-sm')}Kết nối lịch</a>`}</div>
        ${today.length || todayOwn.length ? `<div class="timeline stagger">${today.map(n => meetingCard(n)).join('')}${todayOwn.map(ownCard).join('')}</div>`
          : `<div class="timeline stagger"><div class="empty">${mascot('sleep')}<h3>Hôm nay lịch trống</h3><p>Không có cuộc họp nào trong lịch.</p></div></div>`}
        <div class="section-title section-gap"><h2>Gần đây</h2>${recent.length ? `<a class="btn btn-sm" href="#/notes">Tất cả ${icon('chevron', 'icon icon-sm')}</a>` : ''}</div>
        ${recent.length ? `<div class="list stagger">${recent.map(noteRow).join('')}</div>` : recentEmpty()}
      </div>
      <aside class="side-stack" aria-labelledby="todo-title"><div>
        <div class="section-title"><h2 id="todo-title">Việc cần làm</h2>${noActions ? '' : `<a class="btn btn-sm" href="#/tasks">Tất cả ${icon('chevron', 'icon icon-sm')}</a>`}</div>
        <div class="card">
          ${acts.length ? `<ul class="action-list">${acts.map(({ note, action, index }) => actionCheck(note, action, index, true)).join('')}</ul>`
            : noActions ? `<div class="od-stack" style="align-items:center;text-align:center;--od-gap:8px"><strong>Chưa có việc nào</strong><span class="muted small">Việc cần làm sẽ hiện ở đây sau khi bạn tóm tắt một cuộc họp.</span></div>`
            : `<div class="od-stack" style="align-items:center;text-align:center;--od-gap:8px">${mascot('done')}<strong>Xong hết việc!</strong><span class="muted small">Việc mới sẽ hiện ở đây sau mỗi lần tóm tắt cuộc họp.</span></div>`}
        </div></div>
        <div class="card card-yellow card-soft tip-card"><div class="od-row-top" style="--od-gap:12px">${icon('info')}<div class="od-field"><strong>Mẹo nhanh</strong><span class="small">Nhấn <span class="kbd">${MOD_LABEL} K</span> để tìm mọi thứ, <span class="kbd">N</span> để tạo ghi chú, <span class="kbd">R</span> để ghi âm trong trình soạn, <span class="kbd">?</span> xem mọi phím tắt.</span></div></div></div>
      </aside>
    </div>
  </section>`;
}
/* "Gần đây" chỉ lấy ghi chú trước hôm nay, nên khi đã có ghi chú hôm nay thì không được nói là chưa có ghi chú nào. */
function recentEmpty() {
  const title = state.notes.length ? 'Chưa có ghi chú nào trước hôm nay' : 'Chưa có ghi chú nào';
  return `<div class="empty empty-sm"><h3>${title}</h3><p>Ghi chú của các cuộc họp đã qua sẽ hiện ở đây.</p><a class="btn btn-sm" href="#/new">${icon('plus', 'icon icon-sm')}Ghi chú mới</a></div>`;
}
function meetingCard(n) {
  const s = meetingStatus(n);
  const cta = s === 'done' ? `<a class="btn btn-sm" href="#/note/${n.id}">Xem ghi chú ${icon('chevron', 'icon icon-sm')}</a>`
    : s === 'raw' ? `<a class="btn btn-sm btn-accent" href="#/note/${n.id}">${icon('sparkles', 'icon icon-sm')}Tóm tắt cuộc họp</a>`
    : s === 'live' ? `<a class="btn btn-sm btn-primary" href="#/note/${n.id}">${icon('mic', 'icon icon-sm')}Quay lại ghi</a>`
    : s === 'soon' ? `<a class="btn btn-sm btn-primary" href="#/note/${n.id}?rec=1">${icon('mic', 'icon icon-sm')}Ghi âm</a>`
    : `<a class="btn btn-sm" href="#/note/${n.id}">${icon('edit', 'icon icon-sm')}Chuẩn bị trước</a>`;
  const left = s === 'soon' ? `<span class="small muted">còn ${minutesOf(n.start) - nowMinutes()} phút</span>` : `<span class="small muted">đến ${n.end}</span>`;
  return cardMarkup(n, s, left, cta);
}
/* Ghi chú tự ghi hôm nay: cùng thẻ với lịch để có nút Tóm tắt/Xem ngay ở Trang chủ.
   meetingStatus không xét file ghi âm và trạng thái đang ghi của ghi chú ngoài lịch, nên tự tính ở đây. */
function ownCard(n) {
  const s = rec.active && rec.noteId === n.id ? 'live'
    : n.enhanced ? 'done'
    : n.raw.trim() || n.transcript.length || n.audio ? 'raw' : 'empty';
  const cta = s === 'live' ? `<a class="btn btn-sm btn-primary" href="#/note/${n.id}">${icon('mic', 'icon icon-sm')}Quay lại ghi</a>`
    : s === 'done' ? `<a class="btn btn-sm" href="#/note/${n.id}">Xem ghi chú ${icon('chevron', 'icon icon-sm')}</a>`
    : s === 'raw' ? `<a class="btn btn-sm btn-accent" href="#/note/${n.id}">${icon('sparkles', 'icon icon-sm')}Tóm tắt cuộc họp</a>`
    : `<a class="btn btn-sm" href="#/note/${n.id}">${icon('edit', 'icon icon-sm')}Mở ghi chú</a>`;
  return cardMarkup(n, s, `<span class="small muted">${n.duration ? `${n.duration} phút` : ''}</span>`, cta, statusBadge(n, s));
}
function cardMarkup(n, s, left, cta, badge = statusBadge(n)) {
  const sample = sampleBadge(n);
  return `<article class="card ${s === 'soon' ? 'card-yellow' : s === 'live' ? 'card-pink' : ''} meeting-card">
    <div class="meeting-time"><strong class="od-nowrap">${n.start}</strong>${left}</div>
    <div class="meeting-body"><div class="od-row-top" style="justify-content:space-between"><h3 class="od-fill">${esc(n.title)}</h3>${sample ? `<span class="od-cluster" style="--od-gap:4px">${sample}${badge}</span>` : badge}</div>
      <div class="meeting-foot">${avatars(n.attendees)}<span class="od-cluster" style="--od-gap:8px">${n.enhanced ? `<span class="small muted">${n.enhanced.actions.length} việc · ${n.duration} phút</span>` : ''}${cta}</span></div></div>
  </article>`;
}
function actionCheck(note, a, index, withNote) {
  return `<li><label class="check ${a.done ? 'is-done' : ''}"><input type="checkbox" data-action="toggle-action" data-note="${note.id}" data-index="${index}" ${a.done ? 'checked' : ''}><span class="box">${icon('check')}</span><span class="check-text"><span class="check-text-main">${esc(a.text)}</span>${withNote ? `<small>${esc(note.title)}</small>` : ''}</span></label></li>`;
}
