import { calendarLinked } from '../config/defaults';
import { isDesktop, macOnlyHidden } from '../config/platform';
import { isLocalSummary, maybeDecision, realDecisions, sentences } from '../ai/local-summary';
import { dayOffsetISO, nowMinutes, todayISO } from '../core/clock';
import { esc, icon } from '../core/dom';
import { fmtDate, fmtDayShort, fmtTimer } from '../core/format';
import { rec, state } from '../core/state';
import { attendeesOf } from '../data/attendees';
import { allPeople, ownerName, personKeys, personPath } from '../data/people';
import { allActions, dateGroup, folderOf, greetName, greeting, inToday, isLongEvent, meetingStatus, minutesOf, minutesPastStart, noteById, sortedNotes, whoName } from '../data/query';
import type { ActionItem, Note } from '../data/types';
import { isSampleNote } from '../data/sample';
import { LAST_TIME_MAX, openFromLast } from '../data/last-time';
import { recSaving } from '../data/unsaved';
import { isBlankNote } from '../docs/templates';
import { mascot } from '../shell/widgets';
import { modelStrip, sampleBanner, sampleNotes } from './first-run';
import { dayHtml, nameOf } from './home-day';
import { t } from '../i18n';

/* =====================================================================
   HOME (#352): một câu trả lời cho mỗi lần mở app.
   Thứ tự: dải dữ liệu mẫu, dải model chép lời → vùng màu (cuộc họp kế tiếp, nút Ghi âm, thẻ "Còn mở từ lần trước")
   → đường chấm của ngày → "Vừa họp xong" | "Việc còn mở". Chưa có ghi chú nào: vùng màu lớn và các dòng kẻ trống.
   ===================================================================== */
/** Số việc ở "Việc còn mở" và số cuộc họp ở "Vừa họp xong"; phần còn lại xem ở #/tasks (#138) và #/notes. */
export const HOME_TASKS = 5;
const HOME_RESULTS = 5;
/** Số tên người dự hiện ở vùng màu; còn lại gộp thành "và N người" */
const HOME_NAMES = 4;
type Status = ReturnType<typeof meetingStatus>;

/** Đã ghi (kể cả bản ghi đang được lưu) hoặc đã có biên bản: cuộc họp coi như đã họp, dù lịch chưa tới giờ kết thúc. Bấm Ghi âm lần nữa sẽ hỏi ghi đè bản ghi. */
export const recorded = (n: Note): boolean => !!(n.audio || n.transcript.length || n.enhanced || recSaving(n.id)) && meetingStatus(n) !== 'live';
/** Cuộc họp trong lịch hôm nay cho vùng màu: cuộc đang ghi trước, rồi cuộc sớm nhất chưa kết thúc và chưa ghi. Sự kiện dài từ 24 giờ
    (ca trực, hội thảo) không tính: ghi âm nhanh không ghi vào đó (isLongEvent); mở nó từ đường chấm. Không còn thì null. */
export function nextMeeting(today: Note[]): { note: Note; status: Status } | null {
  const live = today.find(n => meetingStatus(n) === 'live');
  if (live) return { note: live, status: 'live' };
  for (const n of today) { const s = meetingStatus(n); if (!isLongEvent(n) && !recorded(n) && (s === 'ongoing' || s === 'soon' || s === 'later')) return { note: n, status: s }; }
  return null;
}
/** Cuộc họp trong lịch của hôm nay, gồm cả cuộc họp từ hôm trước còn đang diễn ra sau 0 giờ (#304), theo giờ bắt đầu */
export const todayMeetings = (): Note[] => state.notes.filter(n => n.calendar && inToday(n)).sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));

/** Trạng thái của vùng màu. live: đang ghi, kể cả ghi chú ngoài lịch; over: hôm nay có cuộc họp và đã họp hết; free: đã nối lịch, hôm nay
    không có cuộc họp nào (sự kiện từ 24 giờ không tính là cuộc họp); none: chưa nối lịch; first: chưa có ghi chú nào. */
export type HomeNow = { kind: 'first' | 'over' | 'free' | 'none'; note: null } | { kind: 'live' | 'ongoing' | 'soon' | 'later'; note: Note };
export function homeNow(today: Note[] = todayMeetings()): HomeNow {
  const on = rec.active ? noteById(rec.noteId) : null; if (on) return { kind: 'live', note: on };
  if (!state.notes.length) return { kind: 'first', note: null };
  const next = nextMeeting(today); if (next) return { kind: next.status as 'ongoing' | 'soon' | 'later', note: next.note };
  return { kind: !linked() ? 'none' : today.some(n => !isLongEvent(n)) ? 'over' : 'free', note: null };
}
const linked = () => calendarLinked(state.settings.calendars, isDesktop());
const href = (n: Note) => `#/note/${n.id}`;

export function renderHome() {
  const now = homeNow(); const fr = state.settings.firstRun;
  const strips = `${fr && sampleNotes().length ? sampleBanner() : ''}${modelStrip()}`;
  if (now.kind === 'first') return `<section class="screen home is-first" aria-labelledby="home-title">${strips}${firstUse()}</section>`;
  return `<section class="screen home" aria-labelledby="home-title">
    ${strips}${hero(now)}
    <div class="home-paper"><div class="home-cols">${results()}${tasks()}</div></div>
  </section>`;
}

/* ---------- Vùng màu ---------- */
/** Dòng lời chào có ngày */
export const helloText = () => t('home.hello', { greeting: greeting(), name: greetName(), date: fmtDate(todayISO()) });
/** Dòng thời gian phía trên tên cuộc họp ('live' có đồng hồ riêng, cập nhật mỗi giây từ recording/capture.ts) */
export function whenText({ kind, note }: HomeNow): string {
  return kind === 'soon' ? t('home.when.in', { count: Math.max(0, minutesOf(note.start) - nowMinutes()) })
    : kind === 'ongoing' ? t('home.when.ongoing', { count: Math.max(0, minutesPastStart(note)) })
    : kind === 'later' ? t('home.when.at', { time: note.start })
    : kind === 'live' ? t(rec.paused ? 'home.when.paused' : 'home.when.recording')
    : kind === 'over' ? t('home.over.when') : kind === 'free' ? t('home.free.when') : '';
}
/** Cỡ chữ của tên cuộc họp theo độ dài: tên dài dùng chữ nhỏ hơn, vùng màu tự cao thêm, không cắt chữ */
const sizeOf = (s: string) => (s.length <= 24 ? 'l' : s.length <= 32 ? 'm' : 's');

function hero(now: HomeNow) {
  const { kind, note: n } = now;
  const title = n ? nameOf(n) : t(kind === 'over' ? (meetsTomorrow() ? 'home.over.title' : 'home.over.titleLater') : 'home.none.title'); const when = whenText(now);
  // Tên cuộc họp mở ghi chú bằng chuột; bằng phím thì cuộc họp có trong danh sách của ngày, để Tab đầu tiên vào nút Ghi âm
  return `<div class="home-hero is-${kind === 'live' ? 'blue' : kind === 'soon' || kind === 'ongoing' ? 'sun' : 'calm'}" data-status="${esc(kind)}">
    <div class="hero-main">
      <p class="hero-hello" id="home-hello">${esc(helloText())}</p>
      ${when ? `<p class="hero-when" id="home-when">${kind === 'live' ? `<span class="rec-dot${rec.paused ? ' is-paused' : ''}" aria-hidden="true"></span>` : ''}<span id="home-when-text">${esc(when)}</span>${kind === 'live' ? ` <span data-rec-timer>${fmtTimer(rec.seconds)}</span>` : ''}</p>` : ''}
      <h1 id="home-title" data-size="${esc(sizeOf(title))}">${n ? `<a href="${esc(href(n))}" tabindex="-1">${esc(title)}</a>` : title}</h1>
      <div class="hero-acts">${heroActs(now)}</div>
      ${n ? meta(n, kind === 'live') : kind === 'over' || kind === 'free' ? nextDay() : ''}
    </div>${n ? lastOpen(n) : ''}${dayHtml()}
  </div>`;
}
function heroActs({ kind, note: n }: HomeNow) {
  const link = (to: string, text: string, ic = '') => `<a class="hero-link" href="${esc(to)}">${ic ? icon(ic, 'icon icon-sm') : ''}${text}</a>`;
  // Lịch chỉ có trên bản macOS (tawny-helper); Linux và Windows không có gì để kết nối (#215)
  const cal = macOnlyHidden() || linked() ? '' : link('#/settings#detect', t('home.connectCalendar'));
  if (kind === 'live') {
    const next = nextMeeting(todayMeetings().filter(x => x !== n)); const other = next && next.status !== 'later';
    return `<a class="btn btn-primary" href="${esc(href(n))}">${icon('back')}${t('home.backToMeeting')}</a>${other ? `<button type="button" class="hero-link" data-action="new-rec" aria-disabled="true" title="${t('home.otherActive')}">${t('home.recordOther')}</button>` : ''}${cal}`;
  }
  if (!n) return `${newRec()}${cal}`;
  return `<a class="btn btn-primary" href="${esc(href(n))}?rec=1">${icon('mic')}${t('home.record')}</a><button type="button" class="hero-link" data-action="new-rec">${t('home.recordOther')}</button>${kind === 'later' ? link(href(n), t('home.prepare')) : ''}${cal}`;
}
/** Nút chính ghi vào ghi chú mới */
const newRec = () => `<button type="button" class="btn btn-primary" data-action="new-rec">${icon('mic')}${t('home.record')}</button>`;

/** "15:00 đến 15:45, Trần Quốc Dũng, Lê Hà và 2 người". Người có trang riêng (đã từng họp chung) là link; cửa sổ hẹp chỉ hiện tên đầu. */
function meta(n: Note, live: boolean) {
  // Cửa sổ hẹp chỉ hiện giờ bắt đầu (.span-end ẩn)
  const span = live || !n.start ? '' : `${esc(n.start)}${n.end ? `<span class="span-end"> ${esc(t('home.range', { to: n.end }))}</span>` : ''}`;
  const ids = attendeesOf(n).filter(id => id !== 'me'); let who = '';
  if (ids.length) {
    const key = personKeys(); const known = new Set(allPeople().map(p => p.key));
    const names = ids.slice(0, HOME_NAMES).map(id => { const name = String(whoName(n, id)); const k = key(name); return known.has(k) ? `<a href="#/${esc(personPath(k))}">${esc(name)}</a>` : `<span>${esc(name)}</span>`; });
    const more = (count: number, cls: string) => (count > 0 ? `<span class="${esc(cls)}"> ${t('home.who.and')} <a href="${esc(href(n))}">${t('home.who.more', { count })}</a></span>` : '');
    who = `${names[0]}${names.slice(1).map(x => `<span class="who-wide">, ${x}</span>`).join('')}${more(ids.length - names.length, 'who-wide')}${more(ids.length - 1, 'who-narrow')}`;
  }
  return span || who ? `<p class="hero-meta">${span}${span && who ? ', ' : ''}${who}</p>` : '';
}
/** Lịch ngày mai có cuộc họp. Sự kiện từ 24 giờ không tính, như homeNow */
const meetsTomorrow = () => { const day = dayOffsetISO(1); return state.notes.some(x => x.calendar && x.date === day && !isLongEvent(x)); };
/** Hết lịch hôm nay: cuộc họp sớm nhất của những ngày sau (lịch đồng bộ cả ngày mai) */
function nextDay() {
  const day = todayISO(); const at = (x: Note) => x.date + (x.start || '');
  const n = state.notes.filter(x => x.calendar && x.date > day).reduce<Note | null>((best, x) => (!best || at(x) < at(best) ? x : best), null);
  return n ? `<p class="hero-meta"><a href="${esc(href(n))}">${esc(t('home.over.next', { date: fmtDate(n.date), time: n.start, title: nameOf(n) }))}</a></p>` : '';
}
/** Việc còn mở của buổi trước cùng cuộc họp (#276): thẻ ở vùng màu. Không có buổi trước hay không còn việc mở: rỗng. */
function lastOpen(n: Note) {
  const o = openFromLast(n, state.notes, justTicked); if (!o) return '';
  const shown = o.items.slice(0, LAST_TIME_MAX); const more = o.items.length - shown.length;
  return `<div class="hero-side"><aside class="last-open" aria-labelledby="last-open-title" data-prev="${esc(o.prev.id)}">
    <h2 id="last-open-title"><a href="${esc(href(o.prev))}">${t('home.lastOpen.title')}</a></h2>
    <ul class="action-list">${shown.map(({ action, index }) => actionCheck(o.prev, action, index, false)).join('')}</ul>
    ${more ? `<a class="hero-link" href="${esc(href(o.prev))}">${t('home.lastOpen.more', { count: more })}</a>` : ''}
  </aside></div>`;
}
/** Chưa có ghi chú nào */
function firstUse() {
  return `<div class="home-hero is-sun is-first" data-status="first">
    <div class="hero-main">
      <p class="hero-hello" id="home-hello">${esc(t('home.helloFirst', { name: greetName() }))}</p>
      <h1 id="home-title">${t('home.first.title')}</h1>
      <div class="hero-acts">${newRec()}<button type="button" class="hero-link" data-action="import-audio">${t('home.openFile')}</button></div>
    </div>
    <div class="hero-owl" aria-hidden="true">${mascot('idle')}</div>
  </div><div class="home-paper" aria-hidden="true">${'<i></i>'.repeat(6)}</div>`;
}

/* ---------- Vừa họp xong ---------- */
/** Cuộc họp đã xong hoặc ghi chú đã có, mới nhất trước, gồm cả cuộc ghi xong trước giờ kết thúc. Không tính cuộc đang ghi, đang diễn ra và chưa tới giờ,
    và ghi chú trống: cuộc họp không ghi, không có chữ nào hay ghi chú tự tạo chưa gõ gì (vẫn có trên đường chấm).
    Cuộc họp mẫu có sẵn lời thoại dù chưa tới giờ (#392): chỉ tính là đã ghi khi người dùng ghi hay nhập file vào nó. */
export function finished(): Note[] {
  const day = todayISO(); const held = (n: Note) => recorded(n) && (!isSampleNote(n.id) || !!(n.audio || n.tsource));
  return sortedNotes().filter(n => held(n) || n.date <= day && !isBlankNote(n) && !['live', 'ongoing', 'soon', 'later'].includes(meetingStatus(n)));
}
const STAMP = /^\s*\[\d{1,2}:\d{2}(?::\d{2})?\]\s*/;
/** Dòng kết quả của một cuộc họp: quyết định đầu tiên, không có thì câu đầu của tóm tắt, rồi điểm chính, rồi việc đầu tiên. '' khi chưa có biên bản.
    Tóm tắt nhanh: câu có thể là quyết định không hiện, kể cả khi nằm trong tóm tắt hay việc cần làm, vì ở đây không có chữ nào nói là chưa chắc.
    Tóm tắt từ ghi chú không có dấu câu là hai câu nối liền, không tách lại được: bỏ cả đoạn, lấy điểm chính. */
export function outcome(n: Note): string {
  const e = n.enhanced; if (!e) return '';
  const quick = isLocalSummary(e);
  const first = (xs?: string[]) => (xs || []).map(x => String(x || '').replace(STAMP, '').trim()).find(x => x && !(quick && maybeDecision(x))) || '';
  return first(realDecisions(e)) || first(sentences(e.summary || '')) || first(e.points) || first((e.actions || []).map(a => a.text));
}
function results() {
  const list = finished().slice(0, HOME_RESULTS); const day = todayISO();
  const row = (n: Note) => {
    const text = outcome(n); const f = folderOf(n.folder); const at = n.date === day ? n.start : n.date === dayOffsetISO(-1) ? dateGroup(n.date) : fmtDayShort(n.date);
    return `<li><a class="result" href="${esc(href(n))}"><span class="result-head"><i class="result-dot"${f ? ` style="background:${esc(f.color)}"` : ''} aria-hidden="true"></i>${at ? `<span class="result-at">${esc(at)}</span>` : ''}<strong>${esc(nameOf(n))}</strong></span>
      <span class="result-text${text ? '' : ' is-none'}"${text ? ` title="${esc(text)}"` : ''}>${text ? esc(text) : t('home.noMinutes')}</span></a></li>`;
  };
  return `<section class="home-results" aria-labelledby="results-title">
    <div class="home-h"><h2 id="results-title">${t('home.results')}</h2>${list.length ? `<a class="link-btn" href="#/notes">${t('home.allNotes')}</a>` : ''}</div>
    ${list.length ? `<ul>${list.map(row).join('')}</ul>` : `<div class="home-none"><strong>${t('home.results.empty.title')}</strong><span>${t('home.results.empty.body')}</span></div>`}
  </section>`;
}

/* ---------- Việc còn mở ---------- */
function tasks() {
  const all = allActions(); const open = all.filter(x => !x.action.done || justTicked(x.note, x.action)); const shown = open.slice(0, HOME_TASKS); const more = open.length - shown.length;
  // "Xong hết việc!" chỉ đúng khi đã từng có việc; chưa có việc nào thì dùng câu mời
  const none = (kind: 'noTasks' | 'allDone') => `<div class="home-none">${kind === 'allDone' ? mascot('done') : ''}<strong>${t(`home.${kind}.title`)}</strong><span>${t(`home.${kind}.body`)}</span></div>`;
  return `<section class="home-side" aria-labelledby="todo-title">
    <div class="home-h"><h2 id="todo-title">${t('home.tasks')}</h2>${all.length ? `<a class="link-btn" href="#/tasks">${t('home.allTasks')}</a>` : ''}</div>
    ${open.length ? `<ul class="action-list">${shown.map(({ note, action, index }) => actionCheck(note, action, index, true)).join('')}</ul>${more ? `<a class="link-btn action-more" href="#/tasks">${t('home.moreTasks', { count: more })}</a>` : ''}` : none(all.length ? 'allDone' : 'noTasks')}
  </section>`;
}
/** Việc vừa tích, giữ theo chính object: hai việc trong một ghi chú có thể trùng chữ */
let ticked = new WeakSet<ActionItem>(); const justTicked = (_n: Note, a: ActionItem) => ticked.has(a);
/** Rời Trang chủ (screens/home-day.ts): lần vào sau chỉ còn việc chưa xong */
export function homeLeft() { ticked = new WeakSet(); }
/** Người làm để hiện ở Trang chủ: "Bạn", tên, hoặc "Chưa giao" */
const doer = (n: Note, a: ActionItem) => ownerName(n, a, id => (id === 'me' && !n.speakers?.me ? t('home.you') : String(whoName(n, id)))) || t('exporter.page.noOwner');
function actionCheck(note: Note, a: ActionItem, index: number, withNote: boolean) {
  return `<li><label class="check ${a.done ? 'is-done' : ''}"><input type="checkbox" data-action="toggle-action" data-note="${esc(note.id)}" data-index="${esc(index)}" ${a.done ? 'checked' : ''}><span class="box">${icon('check')}</span><span class="check-text"><span class="check-text-main">${esc(a.text)}</span><small>${esc(doer(note, a))}${withNote ? ` · ${esc(nameOf(note))}` : ''}</small></span></label></li>`;
}
/** Sau khi tích một việc ở Trang chủ (events/forms.ts toggle-action), không vẽ lại màn: việc đó có thể hiện ở cả "Việc còn mở"
    và thẻ "Còn mở từ lần trước", nên tích luôn ô kia. Màn có thể vẽ lại vì sang phút hay lịch đồng bộ: việc vừa tích ở lại tới khi rời Trang chủ. */
export function homeTicked(el: HTMLInputElement) {
  const act = noteById(el.dataset.note)?.enhanced?.actions[Number(el.dataset.index)]; if (act) ticked.add(act);
  const sel = `input[data-action="toggle-action"][data-note="${CSS.escape(el.dataset.note || '')}"][data-index="${CSS.escape(el.dataset.index || '')}"]`;
  document.querySelectorAll<HTMLInputElement>(sel).forEach(x => { if (x === el) return; x.checked = el.checked; x.closest('.check')?.classList.toggle('is-done', el.checked); });
}
