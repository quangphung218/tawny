import { calendarLinked } from '../config/defaults';
import { isDesktop, macOnlyHidden } from '../config/platform';
import { nowMinutes, todayISO } from '../core/clock';
import { esc, icon, MOD_LABEL } from '../core/dom';
import { fmtDate } from '../core/format';
import { rec, state } from '../core/state';
import { allActions, greetName, greeting, inToday, isLongEvent, meetingStatus, minutesOf, minutesPastStart, sortedNotes } from '../data/query';
import type { Note } from '../data/types';
import { LAST_TIME_MAX, openFromLast } from '../data/last-time';
import { avatars, mascot, noteRow, statusBadge } from '../shell/widgets';
import { modelStrip, sampleBanner, sampleNotes } from './first-run';
import { t } from '../i18n';

/* =====================================================================
   HOME (#188): hôm nay và cuộc họp tiếp theo nằm trên nếp gấp.
   Thứ tự: dải dữ liệu mẫu, dải model chép lời → hàng đầu (ngày, lời chào, nút chính duy nhất "Ghi âm ngay")
   → dải "Cuộc họp tiếp theo" → hai cột: Hôm nay + Gần đây | Việc cần làm + gợi ý hỏi qua ⌘K.
   Bỏ: mascot và eyebrow ở hero, 3 thẻ số liệu, thẻ Mẹo nhanh, khung Hỏi (chuyển sang ⌘K → màn #/ask),
   nút "Tóm tắt N cuộc họp còn dở" (thành trạng thái "Chưa tóm tắt" ở từng dòng và link ở Gần đây).
   ===================================================================== */
/** Số việc đang mở hiện ở cột Việc cần làm của Trang chủ; phần còn lại xem ở #/tasks (#138), như "Gần đây" chỉ 5 dòng. */
export const HOME_TASKS = 5;
type Status = ReturnType<typeof meetingStatus>;

/** Cuộc họp trong lịch hôm nay cho dải "Cuộc họp tiếp theo": cuộc đang ghi trước, rồi cuộc sớm nhất chưa kết thúc;
    sự kiện dài từ 24 giờ chỉ khi không còn cuộc nào khác. Không còn thì null. */
export function nextMeeting(today: Note[]): { note: Note; status: Status } | null {
  const live = today.find(n => meetingStatus(n) === 'live');
  if (live) return { note: live, status: 'live' };
  for (const n of [...today.filter(x => !isLongEvent(x)), ...today.filter(isLongEvent)]) { const s = meetingStatus(n); if (s === 'ongoing' || s === 'soon' || s === 'later') return { note: n, status: s }; }
  return null;
}

export function renderHome() {
  const TODAY = todayISO();
  // Gồm cả cuộc họp từ hôm trước còn đang diễn ra sau 0 giờ (#304), đứng trước cuộc họp của hôm nay
  const today = sortedNotes().filter(n => n.calendar && inToday(n)).sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
  // Ghi chú tự tạo hôm nay (ghi âm ngay, ghi chú mới) không thuộc lịch và không vào "Gần đây", nên phải hiện trong khối Hôm nay
  const todayOwn = sortedNotes().filter(n => n.date === TODAY && !n.calendar);
  const recent = sortedNotes().filter(n => !inToday(n)).slice(0, 5);
  const all = allActions(); const acts = all.filter(x => !x.action.done); const shownActs = acts.slice(0, HOME_TASKS);
  // "Xong hết việc!" chỉ đúng khi đã từng có việc; chưa có việc nào thì dùng câu mời
  const noActions = !all.length;
  const rawCount = state.notes.filter(n => !n.enhanced && (n.raw.trim() || n.transcript.length)).length;
  const fr = state.settings.firstRun;
  const next = nextMeeting(today);
  // Lịch chỉ có trên bản macOS (tawny-helper); Linux và Windows không có gì để kết nối (#215)
  const calLink = macOnlyHidden() || calendarLinked(state.settings.calendars, isDesktop()) ? '' : `<a class="link-btn" href="#/settings#detect">${t('home.connectCalendar')}</a>`;
  return `<section class="screen home" aria-labelledby="home-title">
    ${fr && sampleNotes().length ? sampleBanner() : ''}${modelStrip()}
    <div class="home-head">
      <div class="od-stack" style="--od-gap:4px"><p class="home-date">${fmtDate(TODAY)}</p><h1 id="home-title">${t('home.greeting', { greeting: greeting(), name: esc(greetName()) })}</h1></div>
      <button class="btn btn-primary" data-action="new-rec" ${rec.active ? `aria-disabled="true" title="${t('home.otherActive')}"` : ''}>${icon('mic')}${t('home.recordNow')}</button>
    </div>
    ${next ? nextStrip(next.note, next.status) : ''}
    <div class="home-grid">
      <div class="home-main">
        <section aria-labelledby="today-title">
          <div class="section-title"><h2 id="today-title">${t('home.today')}</h2><span class="od-cluster" style="--od-gap:16px">${today.length ? `<span class="home-count">${t('home.meetingCount', { count: today.length })}</span>` : ''}${calLink}</span></div>
          ${today.length || todayOwn.length ? `<ul class="card today-list stagger">${today.map(n => todayRow(n, meetingStatus(n), next?.note.id === n.id)).join('')}${todayOwn.map(n => todayRow(n, ownStatus(n), false)).join('')}</ul>`
            : `<div class="empty">${mascot('sleep')}<h3>${t('home.emptyToday.title')}</h3><p>${t('home.emptyToday.body')}</p></div>`}
        </section>
        <section class="section-gap" aria-labelledby="recent-title">
          <div class="section-title"><h2 id="recent-title">${t('home.recent')}</h2><span class="od-cluster" style="--od-gap:16px">${rawCount ? `<button type="button" class="link-btn" data-action="go-raw">${t('home.rawLink', { count: rawCount })}</button>` : ''}${recent.length ? `<a class="link-btn" href="#/notes">${t('home.allNotes')}</a>` : ''}</span></div>
          ${recent.length ? `<div class="list stagger">${recent.map(noteRow).join('')}</div>` : recentEmpty()}
        </section>
      </div>
      <section class="home-side" aria-labelledby="todo-title">
        <div class="section-title"><h2 id="todo-title">${t('home.tasks')}</h2>${noActions ? '' : `<a class="link-btn" href="#/tasks">${t('home.all')}</a>`}</div>
        ${acts.length ? `<ul class="action-list">${shownActs.map(({ note, action, index }) => actionCheck(note, action, index, true)).join('')}</ul>${acts.length > shownActs.length ? `<a class="btn btn-sm btn-ghost action-more" href="#/tasks">${t('home.moreTasks', { count: acts.length - shownActs.length })}</a>` : ''}`
          : noActions ? `<div class="od-stack home-tasks-empty" style="--od-gap:8px"><strong>${t('home.noTasks.title')}</strong><span class="muted small">${t('home.noTasks.body')}</span></div>`
          : `<div class="od-stack home-tasks-empty" style="--od-gap:8px">${mascot('done')}<strong>${t('home.allDone.title')}</strong><span class="muted small">${t('home.allDone.body')}</span></div>`}
        ${state.notes.length ? `<p class="home-ask-hint">${t('home.askHint', { mod: MOD_LABEL })}</p>` : ''}
      </section>
    </div>
  </section>`;
}
/* "Gần đây" chỉ lấy ghi chú trước hôm nay, nên khi đã có ghi chú hôm nay thì không được nói là chưa có ghi chú nào. */
function recentEmpty() {
  const title = state.notes.length ? t('home.recentEmpty.beforeToday') : t('home.recentEmpty.none');
  return `<div class="empty empty-sm"><h3>${title}</h3><p>${t('home.recentEmpty.body')}</p><a class="btn btn-sm" href="#/new">${icon('plus', 'icon icon-sm')}${t('home.newNote')}</a></div>`;
}

/** Dải "Cuộc họp tiếp theo": chữ thời gian theo trạng thái, nút phụ (không phải nút chính thứ hai). */
function nextStrip(n: Note, s: Status) {
  const busy = rec.active && rec.noteId !== n.id;
  const when = s === 'live' ? t('home.next.live', { time: n.start })
    : s === 'ongoing' ? t('home.next.ongoing', { time: n.start, count: Math.max(0, minutesPastStart(n)) })
    : s === 'soon' ? t('home.next.soon', { time: n.start, count: Math.max(0, minutesOf(n.start) - nowMinutes()) })
    : t('home.next.later', { time: n.start });
  const cta = s === 'live' ? `<a class="btn" href="#/note/${esc(n.id)}">${icon('mic', 'icon icon-sm')}${t('home.card.resume')}</a>`
    : s === 'soon' || s === 'ongoing' ? `<a class="btn" href="#/note/${esc(n.id)}?rec=1"${busy ? ` aria-disabled="true" title="${t('home.otherActive')}"` : ''}>${icon('mic', 'icon icon-sm')}${t('home.card.record')}</a>`
    : `<a class="btn" href="#/note/${esc(n.id)}">${icon('edit', 'icon icon-sm')}${t('home.card.prepare')}</a>`;
  return `<section class="next-strip${s === 'live' ? ' is-live' : ''}" aria-labelledby="next-title" data-status="${esc(s)}">
    <div class="od-stack od-fill" style="--od-gap:2px"><p class="next-when">${when}</p><h2 id="next-title"><a href="#/note/${esc(n.id)}">${esc(n.title)}</a></h2></div>
    ${avatars(n.attendees)}${cta}${lastOpen(n)}
  </section>`;
}
/** Việc còn mở của buổi trước cùng cuộc họp (#276), cuối dải "Cuộc họp tiếp theo". Không có buổi trước hay không còn việc mở: rỗng. */
function lastOpen(n: Note) {
  const o = openFromLast(n); if (!o) return '';
  const shown = o.items.slice(0, LAST_TIME_MAX);
  return `<div class="last-open" role="group" aria-labelledby="last-open-title" data-prev="${esc(o.prev.id)}">
    <div class="last-open-head"><h3 id="last-open-title">${t('home.lastOpen.title', { count: o.items.length })}</h3><a class="link-btn" href="#/note/${esc(o.prev.id)}">${t('home.lastOpen.link', { date: fmtDate(o.prev.date, false) })}</a></div>
    <ul class="action-list">${shown.map(({ action, index }) => actionCheck(o.prev, action, index, false)).join('')}</ul>
    ${o.items.length > shown.length ? `<a class="btn btn-sm btn-ghost action-more" href="#/note/${esc(o.prev.id)}">${t('home.lastOpen.more', { count: o.items.length - shown.length })}</a>` : ''}
  </div>`;
}
/** Sau khi tích một việc ở Trang chủ (events/forms.ts toggle-action), không vẽ lại màn: việc đó có thể hiện ở cả cột Việc cần làm
    và khối "Còn mở từ lần trước", nên tích luôn ô kia; cập nhật số việc còn mở của buổi trước. */
export function homeTicked(el: HTMLInputElement) {
  const sel = `input[data-action="toggle-action"][data-note="${CSS.escape(el.dataset.note || '')}"][data-index="${CSS.escape(el.dataset.index || '')}"]`;
  document.querySelectorAll<HTMLInputElement>(sel).forEach(x => { if (x === el) return; x.checked = el.checked; x.closest('.check')?.classList.toggle('is-done', el.checked); });
  lastOpenCount();
}
function lastOpenCount() {
  const box = document.querySelector<HTMLElement>('.last-open[data-prev]'); const el = document.getElementById('last-open-title'); if (!box || !el) return;
  const prev = state.notes.find(x => x.id === box.dataset.prev);
  el.textContent = t('home.lastOpen.title', { count: (prev?.enhanced?.actions || []).filter(a => !a.done).length });
}
/* Ghi chú tự ghi hôm nay: meetingStatus không xét file ghi âm và trạng thái đang ghi của ghi chú ngoài lịch, nên tự tính ở đây. */
function ownStatus(n: Note): Status {
  return rec.active && rec.noteId === n.id ? 'live'
    : n.enhanced ? 'done'
    : n.raw.trim() || n.transcript.length || n.audio ? 'raw' : 'empty';
}
/** Một dòng gọn của khối Hôm nay: giờ, tiêu đề, chấm trạng thái, avatar. Cả dòng là link mở ghi chú. */
function todayRow(n: Note, s: Status, isNext: boolean) {
  const meta = s === 'done' && n.enhanced ? `<span class="today-meta">${t('home.card.tasksCount', { count: n.enhanced.actions.length })}</span>`
    : s === 'soon' ? `<span class="today-meta">${t('home.card.startsIn', { count: Math.max(0, minutesOf(n.start) - nowMinutes()) })}</span>`
    : !n.calendar && n.duration ? `<span class="today-meta">${t('home.card.duration', { count: n.duration })}</span>` : '';
  // Giờ đã ở cột trái nên cuộc họp chưa tới giờ ghi "Chưa bắt đầu" (dòng của cuộc họp tiếp theo: "Sau N phút") thay cho "Lúc 10:30"
  const badge = s === 'later' ? `<span class="badge ${isNext ? 'badge-next' : 'badge-later'}">${isNext ? t('home.card.inMinutes', { count: Math.max(0, minutesOf(n.start) - nowMinutes()) }) : t('home.card.notStarted')}</span>` : statusBadge(n, s);
  return `<li><a class="today-row${isNext ? ' is-next' : ''}${s === 'live' ? ' is-live' : ''}" href="#/note/${esc(n.id)}">
    <span class="today-time">${esc(n.start || '')}</span>
    <span class="od-field od-fill"><strong class="od-truncate">${esc(n.title)}</strong><span class="today-status">${badge}${meta}</span></span>
    ${n.attendees.length ? avatars(n.attendees) : ''}
  </a></li>`;
}
function actionCheck(note, a, index, withNote) {
  return `<li><label class="check ${a.done ? 'is-done' : ''}"><input type="checkbox" data-action="toggle-action" data-note="${esc(note.id)}" data-index="${esc(index)}" ${a.done ? 'checked' : ''}><span class="box">${icon('check')}</span><span class="check-text"><span class="check-text-main">${esc(a.text)}</span>${withNote ? `<small>${esc(note.title)}</small>` : ''}</span></label></li>`;
}
