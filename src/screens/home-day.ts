import { nowMinutes, todayISO } from '../core/clock';
import { $, esc, setText } from '../core/dom';
import { rec } from '../core/state';
import { isLongEvent, meetingStatus, minutesPastEnd, minutesPastStart, sortedNotes } from '../data/query';
import type { Note } from '../data/types';
import { isBlankNote } from '../docs/templates';
import { onWindowShown, windowHidden } from '../desktop/window-shown';
import { t } from '../i18n';
import { waveColumns, waveReach } from '../recording/wave';
import { render } from '../router';
import { mascot } from '../shell/widgets';
import { bars, readTalk } from '../transcript/strip';
import { helloText, homeLeft, homeNow, recorded, todayMeetings, whenText } from './home';

/* =====================================================================
   ĐƯỜNG CHẤM CỦA NGÀY (#352): mỗi cuộc họp hôm nay ở đúng giờ của nó trên mép dưới của vùng màu, cú đứng ở giờ hiện tại.
   Đã họp: sóng nhỏ của cuộc họp (lời thoại không có mốc giờ thì hàng chấm). Chưa họp: khung trống. Bấm là mở ghi chú.
   Phần tính (dayRange, layout, labels, owlAt) là hàm thuần. Phần vẽ chạy sau mỗi lần vẽ màn (router afterRender) và khi đổi bề rộng.
   Mỗi phút một setTimeout, không có requestAnimationFrame: trạng thái không đổi thì chỉ đổi chữ thời gian và chỗ của cú.
   ===================================================================== */

type DayState = 'done' | 'raw' | 'empty' | 'live' | 'ongoing' | 'soon' | 'later';
/** Phút tính từ 0 giờ hôm nay */
export interface DayItem { id: string; from: number; to: number; /** sự kiện từ 24 giờ: không kéo dài đường chấm */ long?: boolean }
export interface Range { from: number; to: number }
export interface Box { x: number; w: number }

/* ---------- Phần tính ---------- */
/** 08:30 tới 18:00; có cuộc họp nằm ngoài thì nới ra tới mốc 30 phút gần nhất */
export function dayRange(items: readonly DayItem[]): Range {
  let from = 510; let to = 1080;
  for (const x of items) if (!x.long) { from = Math.min(from, Math.floor(x.from / 30) * 30); to = Math.max(to, Math.ceil(x.to / 30) * 30); }
  return { from: Math.max(0, from), to: Math.min(1440, to) };
}
/** Mục ngắn nhất rộng chừng này px, để bấm được (WCAG 2.5.8) */
export const MIN_W = 24;
const GAP = 4;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
/** Chỗ của từng mục trên hàng rộng `width` px. Mục không đè lên nhau: mục sau dời sang phải, hết chỗ thì dời ngược về trái; ngày quá đông
    thì mục rộng nhất bị thu trước. items đã theo giờ bắt đầu. */
export function layout(items: readonly DayItem[], range: Range, width: number): Box[] {
  if (!items.length || width <= 0) return []; const scale = width / (range.to - range.from); const room = width - GAP * (items.length - 1);
  const want = items.map(x => (x.long ? MIN_W : Math.max(MIN_W, (x.to - x.from) * scale))); let cap = Math.max(...want);
  const sum = (c: number) => want.reduce((s, w) => s + Math.min(w, c), 0);
  if (sum(cap) > room) { let lo = 0; for (let i = 0; i < 24; i++) { const mid = (lo + cap) / 2; if (sum(mid) > room) cap = mid; else lo = mid; } cap = lo; }
  const out = items.map((x, i) => ({ x: clamp((x.from - range.from) * scale, 0, width), w: Math.min(want[i]!, cap) }));
  let edge = 0; for (const b of out) { b.x = Math.max(b.x, edge); edge = b.x + b.w + GAP; }
  edge = width; for (const b of [...out].reverse()) { b.x = Math.max(0, Math.min(b.x, edge - b.w)); edge = b.x - GAP; }
  return out;
}
/** Nhãn giờ nào được hiện: nhãn không chồng nhau, mục `first` (cuộc họp kế tiếp) được xếp trước. Trả x của giữa nhãn, null là không hiện. */
export function labels(boxes: readonly Box[], width: number, first = -1, labelW = 40): (number | null)[] {
  const out: (number | null)[] = boxes.map(() => null); const taken: number[] = [];
  for (const i of [...(first >= 0 ? [first] : []), ...boxes.keys()]) {
    if (out[i] !== null) continue; const x = clamp(boxes[i]!.x + boxes[i]!.w / 2, labelW / 2, width - labelW / 2);
    if (taken.every(v => Math.abs(v - x) >= labelW + 6)) { out[i] = x; taken.push(x); }
  }
  return out;
}
/** Chỗ của cú (mép trái, rộng `size`). target: cuộc họp sắp tới hay đang diễn ra, cú đứng sát bên trái nó; không có thì đứng ở `at` (px của giờ
    hiện tại). Chỗ đó có cuộc họp thì dời sang khoảng trống trong tầm một thân cú; không có khoảng trống thì đứng lên trên (raised), không che. */
export function owlAt(boxes: readonly Box[], width: number, size: number, at: number, target = -1): { x: number; raised: boolean } {
  const want = clamp(target >= 0 ? boxes[target]!.x - size - 2 : at - size / 2, 0, Math.max(0, width - size));
  const free = (x: number) => x >= 0 && x + size <= width && boxes.every(b => x + size <= b.x || x >= b.x + b.w);
  const near = [want, ...boxes.flatMap(b => [b.x - size, b.x + b.w])].filter(x => free(x) && Math.abs(x - want) <= size).sort((a, b) => Math.abs(a - want) - Math.abs(b - want));
  return near.length ? { x: near[0]!, raised: false } : { x: want, raised: true };
}

/* ---------- Dữ liệu của hôm nay ---------- */
interface Entry extends DayItem { note: Note; state: DayState }
/* Ghi chú tự ghi hôm nay: meetingStatus không xét file ghi âm của ghi chú ngoài lịch, nên tự tính ở đây. */
const ownState = (n: Note): DayState => (rec.active && rec.noteId === n.id ? 'live' : n.enhanced ? 'done' : isBlankNote(n) ? 'empty' : 'raw');
/** Cuộc họp trong lịch và ghi chú tự tạo của hôm nay, theo giờ */
export function dayEntries(): Entry[] {
  const now = nowMinutes(); const day = todayISO();
  const meetings = todayMeetings().map((note): Entry => ({ id: note.id, note, state: recorded(note) ? (note.enhanced ? 'done' : 'raw') : meetingStatus(note) as DayState, long: isLongEvent(note), from: now - minutesPastStart(note), to: now - minutesPastEnd(note) }));
  const own = sortedNotes().filter(n => n.date === day && !n.calendar && n.start).map((note): Entry => { const from = now - minutesPastStart(note); const state = ownState(note); return { id: note.id, note, state, from, to: state === 'live' ? now : from + (note.duration || 0) }; });
  return [...meetings, ...own].map(x => { const from = clamp(x.from, 0, 1439); return { ...x, from, to: clamp(x.to, from, 1440) }; }).sort((a, b) => a.from - b.from);
}

/* ---------- Sóng nhỏ ---------- */
const WAVE = { step: 5, dot: 3, height: 34 };
const waves = new WeakMap<Note, { key: string; d: string }>();
/** Số lần đọc lại lời thoại để tính sóng, cho test */
export const dayStats = { reads: 0 };
/** Dấu của lời thoại: dòng bị sửa tại chỗ (sửa câu, đổi người nói, xoá dòng, chép lại) nên object ghi chú không cho biết nó đã đổi */
function mark(n: Note): string {
  let h = n.transcript.length; const add = (v: number) => { h = (Math.imul(h, 31) + Math.round(v * 100)) | 0; };
  for (const [who, text, from, to] of n.transcript) { add(String(text).length); add(from ?? -1); add(to ?? -1); add(String(who).length); add(String(who).charCodeAt(String(who).length - 1) || 0); }
  return `${n.transcript.length}|${h}`;
}
/** Đường vẽ của sóng rộng w px. Nhớ theo ghi chú: lời thoại dài chỉ đọc lại khi nó, file ghi âm hay bề rộng đổi. '' khi lời thoại không có mốc giờ. */
function wavePath(n: Note, w: number): string {
  if (!n.transcript.length) return ''; const { count, x0 } = waveColumns(w + 16, WAVE);
  const key = `${count}|${Math.round(w)}|${n.audio?.duration || 0}|${mark(n)}`; const hit = waves.get(n); if (hit?.key === key) return hit.d;
  dayStats.reads++; const mid = WAVE.height / 2; const n1 = (v: number) => Math.round(v * 10) / 10;
  const d = bars(readTalk(n.transcript, n.audio?.duration || 0), count).map((b, i) => { const r = waveReach(b.height, WAVE) - WAVE.dot / 2; return `M${n1(x0 - 8 + i * WAVE.step)} ${n1(mid - r)}v${n1(Math.max(0.01, 2 * r))}`; }).join('');
  waves.set(n, { key, d }); return d;
}

/* ---------- Phần vẽ ---------- */
/** Khung của đường chấm trong HTML của màn; nội dung do drawDay vẽ khi biết bề rộng */
export const dayHtml = () => `<section class="home-day" aria-label="${t('home.day')}"><div id="day-box" data-keep></div></section>`;
/** Tên hiện trên Trang chủ; ghi chú chưa đặt tên không dùng câu gợi ý của ô nhập */
export const nameOf = (n: Note) => n.title || t(n.calendar ? 'calendar.untitledMeeting' : 'common.untitledNote');
const past = (s: DayState) => s === 'done' || s === 'raw' || s === 'empty';
const px = (v: number) => `${Math.round(v * 10) / 10}px`;

function itemHtml(e: Entry, b: Box): string {
  // Đang ghi: sóng tới giờ hiện tại
  const share = e.state === 'live' && e.to > e.from ? clamp((nowMinutes() - e.from) / (e.to - e.from), 0, 1) : 1; const w = Math.min(b.w, Math.max(MIN_W, b.w * share));
  const d = past(e.state) || e.state === 'live' ? wavePath(e.note, w) : ''; const time = e.note.start || ''; const title = nameOf(e.note);
  const hint = `${time} ${title}`.trim(); const label = t('home.day.item', { time, title, status: t(`home.day.${e.state}`) });
  const kind = d ? 'is-wave' : past(e.state) ? 'is-flat' : `is-open is-${e.state}`;
  return `<li style="left:${esc(px(b.x))};width:${esc(px(d ? w : b.w))}"><a class="day-item ${esc(kind)}" href="#/note/${esc(e.id)}" title="${esc(hint)}" aria-label="${esc(label)}">${d ? `<svg width="${esc(Math.ceil(w))}" height="${esc(WAVE.height)}" aria-hidden="true"><path d="${esc(d)}"/></svg>` : ''}</a></li>`;
}
/** Đổi mỗi khi màn phải vẽ lại: sang ngày, cuộc họp bắt đầu hay kết thúc, đổi cuộc họp kế tiếp */
const signature = () => { const now = homeNow(); return [todayISO(), now.kind, now.note?.id, ...dayEntries().map(e => `${e.id}:${e.state}:${meetingStatus(e.note)}`)].join('|'); };
let drawn = '';

/** Vẽ đường chấm. walk: cú đi tới chỗ mới (chỉ khi sang phút); còn lại cú ở ngay chỗ đúng. HTML không đổi thì không đụng trang. */
export function drawDay(walk = false) {
  const box = $('#day-box') as HTMLElement | null; if (!box) { stop(); homeLeft(); return; }
  const W = box.clientWidth || Math.max(280, innerWidth - 96); const now = homeNow(); const items = dayEntries(); const range = dayRange(items); const boxes = layout(items, range, W);
  const target = now.note && now.kind !== 'later' ? items.findIndex(e => e.id === now.note!.id) : -1; const nextUp = now.note ? items.findIndex(e => e.id === now.note!.id) : -1;
  const times = labels(boxes, W, nextUp).map((x, i) => (items[i]!.state === 'live' ? null : x)); // cuộc đang ghi có đồng hồ ở vùng màu
  const list = `${items.length ? `<ol>${items.map((e, i) => itemHtml(e, boxes[i]!)).join('')}</ol>` : ''}${times.map((x, i) => (x === null ? '' : `<span class="day-time${i === nextUp ? ' is-next' : ''}" style="left:${esc(px(x))}" aria-hidden="true">${esc(items[i]!.note.start)}</span>`)).join('')}`;
  if (!box.firstElementChild) box.innerHTML = '<div id="day-list"></div><div id="day-owl" aria-hidden="true"></div>';
  const listEl = box.firstElementChild as HTMLElement & { _html?: string }; const owl = box.lastElementChild as HTMLElement;
  if (listEl._html !== list) {
    const held = (document.activeElement as HTMLElement | null)?.closest?.('#day-list a')?.getAttribute('href'); listEl._html = list; listEl.innerHTML = list;
    if (held) (listEl.querySelector(`a[href="${CSS.escape(held)}"]`) as HTMLElement | null)?.focus({ preventScroll: true });
  }
  const mode = now.kind === 'over' ? 'sleep' : 'idle'; if (owl.dataset.mode !== mode) { owl.dataset.mode = mode; owl.innerHTML = mascot(mode); }
  const size = owl.offsetWidth || 100; const minute = nowMinutes();
  const at = now.kind === 'over' ? W : (clamp(minute, range.from, range.to) - range.from) * W / (range.to - range.from); const spot = owlAt(boxes, W, size, at, target);
  owl.classList.toggle('is-walking', walk); owl.classList.toggle('is-raised', spot.raised); owl.style.left = px(spot.x);
  makeRoom(box, spot.x, size); drawn = signature(); watch(box, W); schedule();
}
/** Cú cao hơn đệm dưới của vùng màu: nút hay thẻ nằm đúng trên đầu cú thì vùng màu cao thêm (class has-owl) */
function makeRoom(box: HTMLElement, x: number, size: number) {
  const hero = $('.home-hero') as HTMLElement | null; if (!hero) return; hero.classList.remove('has-owl');
  const b = box.getBoundingClientRect(); if (!b.width) return; const left = b.left + x; const line = b.top + b.height / 2; const top = line - size;
  const hit = [...hero.querySelectorAll('h1, .hero-meta, .hero-acts > *, .last-open')].some(el => { const r = el.getBoundingClientRect(); return r.right > left - 6 && r.left < left + size + 6 && r.bottom > top && r.top < line; });
  hero.classList.toggle('has-owl', hit);
}

/* ---------- Đổi bề rộng và mỗi phút ---------- */
let watched: HTMLElement | null = null; let ro: ResizeObserver | null = null; let lastW = 0; let timer = 0;
function stop() { ro?.disconnect(); ro = null; watched = null; clearTimeout(timer); timer = 0; }
function watch(el: HTMLElement, W: number) {
  lastW = W; if (watched === el) return; ro?.disconnect(); watched = el;
  if (typeof ResizeObserver === 'function') { ro = new ResizeObserver(() => { if (el.isConnected && el.clientWidth !== lastW) drawDay(); }); ro.observe(el); }
}
function schedule() { clearTimeout(timer); timer = window.setTimeout(minuteTick, 60_000 - (Date.now() % 60_000) + 50); }
/** Sang phút mới. Trạng thái không đổi thì chỉ đổi chữ và chỗ của cú; đổi thì vẽ lại màn như mọi lần (morph giữ node và focus). */
export function minuteTick() {
  if (!$('#day-box')) { stop(); return; }
  if (windowHidden()) { schedule(); return; }
  if (signature() !== drawn) { render(); return; }
  const now = homeNow(); const hello = $('#home-hello'); const when = $('#home-when-text');
  if (hello) setText(hello, helloText()); if (when) setText(when, whenText(now));
  drawDay(true);
}
onWindowShown(shown => { if (shown && $('#day-box')) minuteTick(); });
