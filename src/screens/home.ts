import { calendarLinked } from '../config/defaults';
import { isDesktop } from '../config/platform';
import { nowHM, nowMinutes, todayISO } from '../core/clock';
import { esc, icon, MOD_LABEL } from '../core/dom';
import { fmtDate } from '../core/format';
import { rec, state } from '../core/state';
import { allActions, greetName, greeting, meetingStatus, minutesOf, sortedNotes } from '../data/query';
import { avatars, mascot, noteRow, sampleBadge, statusBadge } from '../shell/widgets';
import { firstRunCard, sampleBanner, sampleNotes } from './first-run';
import { askBoxHtml } from './ask';
import { t } from '../i18n';

/* =====================================================================
   HOME
   ===================================================================== */
/** Số việc đang mở hiện ở thẻ Việc cần làm của Trang chủ; phần còn lại xem ở #/tasks (#138), như "Gần đây" chỉ 5 dòng. */
export const HOME_TASKS = 5;
export function renderHome() {
  const TODAY = todayISO();
  const today = sortedNotes().filter(n => n.date === TODAY && n.calendar).sort((a, b) => a.start.localeCompare(b.start));
  // Ghi chú tự tạo hôm nay (ghi âm ngay, ghi chú mới) không thuộc lịch và không vào "Gần đây", nên phải hiện dưới timeline
  const todayOwn = sortedNotes().filter(n => n.date === TODAY && !n.calendar);
  const recent = sortedNotes().filter(n => n.date !== TODAY).slice(0, 5);
  const all = allActions(); const acts = all.filter(x => !x.action.done); const shownActs = acts.slice(0, HOME_TASKS);
  // "Xong hết việc!" chỉ đúng khi đã từng có việc; chưa có việc nào thì dùng câu mời
  const noActions = !all.length;
  const rawCount = state.notes.filter(n => !n.enhanced && (n.raw.trim() || n.transcript.length)).length;
  const weekNotes = state.notes.filter(n => ((new Date(TODAY) as any) - (new Date(n.date) as any)) / 86400000 <= 7).length;
  const minutes = state.notes.reduce((s, n) => s + (n.duration || 0), 0);
  const fr = state.settings.firstRun;
  return `<section class="screen" aria-labelledby="home-title">
    ${fr && sampleNotes().length ? sampleBanner() : ''}
    <div class="hero">
      <div class="od-stack" style="--od-gap:12px">
        <span class="eyebrow">${fmtDate(TODAY)} · ${nowHM()}</span>
        <h1 id="home-title">${t('home.greeting', { greeting: greeting(), name: esc(greetName()) })}</h1>
        <p class="muted" style="max-width:52ch">${t('home.todayCount', { count: today.length })}</p>
        <div class="od-cluster" style="--od-gap:12px"><button class="btn btn-primary" data-action="new-rec" ${rec.active ? `aria-disabled="true" title="${t('home.otherActive')}"` : ''}>${icon('mic')}${t('home.recordNow')}</button>${rawCount ? `<button class="btn" data-action="go-raw">${icon('sparkles')}${t('home.summarizePending', { count: rawCount })}</button>` : ''}</div>
      </div>
      ${mascot(rec.active ? 'listening' : 'idle')}
    </div>
    ${fr && !fr.dismissed ? firstRunCard() : ''}
    <div class="stats stagger">
      <div class="card card-soft stat-card"><span class="stat-icon" style="background:var(--sky-soft)">${icon('notes')}</span><div class="od-stat"><strong>${weekNotes}</strong><span>${t('home.stat.week')}</span></div></div>
      <a class="card card-soft stat-card" href="#/tasks" style="text-decoration:none;color:inherit"><span class="stat-icon" style="background:var(--sun-soft)">${icon('tasks')}</span><div class="od-stat"><strong>${acts.length}</strong><span>${t('home.stat.open')}</span></div></a>
      <div class="card card-soft stat-card"><span class="stat-icon" style="background:var(--pink-soft)">${icon('mic')}</span><div class="od-stat"><strong class="od-nowrap">${t('home.stat.minutes', { count: minutes })}</strong><span>${t('home.stat.recorded')}</span></div></div>
    </div>
    ${askBoxHtml('home')}
    <div class="home-grid">
      <div>
        <div class="section-title"><h2>${t('home.today')}</h2>${calendarLinked(state.settings.calendars, isDesktop()) ? '' : `<a class="btn btn-sm" href="#/settings#calendar">${icon('calendar', 'icon icon-sm')}${t('home.connectCalendar')}</a>`}</div>
        ${today.length || todayOwn.length ? `<div class="timeline stagger">${today.map(n => meetingCard(n)).join('')}${todayOwn.map(ownCard).join('')}</div>`
          : `<div class="timeline stagger"><div class="empty">${mascot('sleep')}<h3>${t('home.emptyToday.title')}</h3><p>${t('home.emptyToday.body')}</p></div></div>`}
        <div class="section-title section-gap"><h2>${t('home.recent')}</h2>${recent.length ? `<a class="btn btn-sm" href="#/notes">${t('home.all')} ${icon('chevron', 'icon icon-sm')}</a>` : ''}</div>
        ${recent.length ? `<div class="list stagger">${recent.map(noteRow).join('')}</div>` : recentEmpty()}
      </div>
      <section class="side-stack" aria-labelledby="todo-title"><div>
        <div class="section-title"><h2 id="todo-title">${t('home.tasks')}</h2>${noActions ? '' : `<a class="btn btn-sm" href="#/tasks">${t('home.all')} ${icon('chevron', 'icon icon-sm')}</a>`}</div>
        <div class="card">
          ${acts.length ? `<ul class="action-list">${shownActs.map(({ note, action, index }) => actionCheck(note, action, index, true)).join('')}</ul>${acts.length > shownActs.length ? `<a class="btn btn-sm btn-ghost action-more" href="#/tasks">${t('home.moreTasks', { count: acts.length - shownActs.length })}</a>` : ''}`
            : noActions ? `<div class="od-stack" style="align-items:center;text-align:center;--od-gap:8px"><strong>${t('home.noTasks.title')}</strong><span class="muted small">${t('home.noTasks.body')}</span></div>`
            : `<div class="od-stack" style="align-items:center;text-align:center;--od-gap:8px">${mascot('done')}<strong>${t('home.allDone.title')}</strong><span class="muted small">${t('home.allDone.body')}</span></div>`}
        </div></div>
        <div class="card card-yellow card-soft tip-card"><div class="od-row-top" style="--od-gap:12px">${icon('info')}<div class="od-field"><strong>${t('home.tip.title')}</strong><span class="small">${t('home.tip.body', { mod: MOD_LABEL })}</span></div></div></div>
      </section>
    </div>
  </section>`;
}
/* "Gần đây" chỉ lấy ghi chú trước hôm nay, nên khi đã có ghi chú hôm nay thì không được nói là chưa có ghi chú nào. */
function recentEmpty() {
  const title = state.notes.length ? t('home.recentEmpty.beforeToday') : t('home.recentEmpty.none');
  return `<div class="empty empty-sm"><h3>${title}</h3><p>${t('home.recentEmpty.body')}</p><a class="btn btn-sm" href="#/new">${icon('plus', 'icon icon-sm')}${t('home.newNote')}</a></div>`;
}
function meetingCard(n) {
  const s = meetingStatus(n);
  const cta = s === 'done' ? `<a class="btn btn-sm" href="#/note/${esc(n.id)}">${t('home.card.view')} ${icon('chevron', 'icon icon-sm')}</a>`
    : s === 'raw' ? `<a class="btn btn-sm btn-accent" href="#/note/${esc(n.id)}">${icon('sparkles', 'icon icon-sm')}${t('home.card.summarize')}</a>`
    : s === 'live' ? `<a class="btn btn-sm btn-primary" href="#/note/${esc(n.id)}">${icon('mic', 'icon icon-sm')}${t('home.card.resume')}</a>`
    : s === 'soon' || s === 'ongoing' ? `<a class="btn btn-sm btn-primary" href="#/note/${esc(n.id)}?rec=1">${icon('mic', 'icon icon-sm')}${t('home.card.record')}</a>`
    : `<a class="btn btn-sm" href="#/note/${esc(n.id)}">${icon('edit', 'icon icon-sm')}${t('home.card.prepare')}</a>`;
  const left = s === 'soon' ? `<span class="small muted">${t('home.card.startsIn', { count: Math.max(0, minutesOf(n.start) - nowMinutes()) })}</span>`
    : s === 'ongoing' ? `<span class="small muted">${t('home.card.startedAgo', { count: Math.max(0, nowMinutes() - minutesOf(n.start)) })}</span>`
    : `<span class="small muted">${t('home.card.until', { time: n.end })}</span>`;
  return cardMarkup(n, s, left, cta);
}
/* Ghi chú tự ghi hôm nay: cùng thẻ với lịch để có nút Tóm tắt/Xem ngay ở Trang chủ.
   meetingStatus không xét file ghi âm và trạng thái đang ghi của ghi chú ngoài lịch, nên tự tính ở đây. */
function ownCard(n) {
  const s = rec.active && rec.noteId === n.id ? 'live'
    : n.enhanced ? 'done'
    : n.raw.trim() || n.transcript.length || n.audio ? 'raw' : 'empty';
  const cta = s === 'live' ? `<a class="btn btn-sm btn-primary" href="#/note/${esc(n.id)}">${icon('mic', 'icon icon-sm')}${t('home.card.resume')}</a>`
    : s === 'done' ? `<a class="btn btn-sm" href="#/note/${esc(n.id)}">${t('home.card.view')} ${icon('chevron', 'icon icon-sm')}</a>`
    : s === 'raw' ? `<a class="btn btn-sm btn-accent" href="#/note/${esc(n.id)}">${icon('sparkles', 'icon icon-sm')}${t('home.card.summarize')}</a>`
    : `<a class="btn btn-sm" href="#/note/${esc(n.id)}">${icon('edit', 'icon icon-sm')}${t('home.card.open')}</a>`;
  return cardMarkup(n, s, `<span class="small muted">${n.duration ? t('home.card.duration', { count: n.duration }) : ''}</span>`, cta, statusBadge(n, s));
}
function cardMarkup(n, s, left, cta, badge = statusBadge(n)) {
  const sample = sampleBadge(n);
  return `<article class="card ${s === 'soon' || s === 'ongoing' ? 'card-yellow' : s === 'live' ? 'card-pink' : ''} meeting-card">
    <div class="meeting-time"><strong class="od-nowrap">${n.start}</strong>${left}</div>
    <div class="meeting-body"><div class="od-row-top" style="justify-content:space-between"><h3 class="od-fill">${esc(n.title)}</h3>${sample ? `<span class="od-cluster" style="--od-gap:4px">${sample}${badge}</span>` : badge}</div>
      <div class="meeting-foot">${avatars(n.attendees)}<span class="od-cluster" style="--od-gap:8px">${n.enhanced ? `<span class="small muted">${t('home.card.meta', { count: n.enhanced.actions.length, minutes: n.duration })}</span>` : ''}${cta}</span></div></div>
  </article>`;
}
function actionCheck(note, a, index, withNote) {
  return `<li><label class="check ${a.done ? 'is-done' : ''}"><input type="checkbox" data-action="toggle-action" data-note="${esc(note.id)}" data-index="${esc(index)}" ${a.done ? 'checked' : ''}><span class="box">${icon('check')}</span><span class="check-text"><span class="check-text-main">${esc(a.text)}</span>${withNote ? `<small>${esc(note.title)}</small>` : ''}</span></label></li>`;
}
