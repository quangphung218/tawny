import { $, esc } from '../core/dom';
import { anyNote, inTrash } from '../data/trash';
import { tLine, tScrollBehavior } from '../screens/editor';
import { voices } from '../screens/note-strip';
import { decidedLines } from '../screens/quote';
import { lineTime } from './times';

/* ---------- Lời thoại dài: chỉ render một cửa sổ dòng (#72) ----------
   Cuộc họp 2 giờ có khoảng 1.800 đoạn. Render hết thì mở ghi chú mất gần 300 ms và DOM tăng theo số đoạn.
   #transcript-list chỉ chứa các dòng [start, end) (tối đa T_WIN dòng); phần không render được thay bằng padding trên và dưới
   (số dòng × chiều cao một dòng đo được), để thanh cuộn vẫn đúng tỉ lệ.
   Trạng thái cửa sổ nằm trên chính #transcript-list: data-note, data-start, data-end, data-len (số đoạn lúc vẽ),
   data-cur (dòng đang đứng của phím mũi tên), data-h (chiều cao một dòng kể cả khoảng cách, đo một lần), data-playing.
   Vẽ lại cùng ghi chú (morph) đọc lại các giá trị đó nên cửa sổ không đổi; khung mới (vào màn, đổi ghi chú, đóng hỏi đáp)
   bắt đầu ở cuối như trước. Dòng đang có focus không bao giờ bị gỡ khỏi DOM khi cửa sổ dời. */
export const T_WIN = 200;
/** Còn ít hơn từng này dòng tới mép cửa sổ thì dời cửa sổ về quanh chỗ đang xem. */
const EDGE = 40;
/** Chiều cao một dòng (px, kể cả khoảng cách) khi chưa đo được. */
const ROW_H = 60;

type Note = { id: string; transcript: any[] };
const num = (v: string | undefined, d: number) => { const x = Number(v); return v === undefined || v === '' || !Number.isFinite(x) ? d : x; };
const clamp = (x: number, lo: number, hi: number) => Math.min(Math.max(x, lo), hi);

function listOf(n: Note): HTMLElement | null {
  const list = document.getElementById('transcript-list');
  return list && list.dataset.note === n.id ? list : null;
}
const rendered = (list: Element) => Array.from(list.querySelectorAll<HTMLElement>('.t-line[data-i]'));
/** Chỉ số của dòng lời thoại đang có focus (kể cả focus ở ô sửa chữ bên trong dòng, #153), -1 nếu focus ở chỗ khác. */
function activeIndex(list: Element) {
  const a = document.activeElement as HTMLElement | null;
  const line = a && a.closest ? a.closest<HTMLElement>('.t-line[data-i]') : null;
  return line && line.parentElement === list ? +line.dataset.i! : -1;
}

/** Cửa sổ [start, end) cho len dòng, bắt đầu gần want, tối đa T_WIN dòng. Dòng keep (đang focus) luôn nằm trong cửa sổ
 *  nếu cửa sổ nới ra không quá 2 × T_WIN; xa hơn thì trả keep = false để nơi gọi chuyển focus. */
export function fitWindow(len: number, want: number, keep = -1): { start: number; end: number; kept: boolean } {
  let start = clamp(Math.round(want), 0, Math.max(0, len - T_WIN)); let end = Math.min(len, start + T_WIN);
  if (keep < 0 || keep >= len || (keep >= start && keep < end)) return { start, end, kept: true };
  const s = Math.min(start, keep), e = Math.max(end, keep + 1);
  if (e - s > T_WIN * 2) return { start, end, kept: false };
  return { start: s, end: e, kept: true };
}

/** Màn đang ghi (#329, recording/live-stage.ts). tail: khung mới mở ở cuối ở mọi khổ cửa sổ. hold: đang đọc lại, câu mới chỉ thêm khoảng
    trống ở dưới, không dời cửa sổ và không gỡ dòng nào (dòng có thể đang được chọn chữ) */
export const winMode = { tail: false, hold: false };
export type TWin = { start: number; end: number; cur: number; tab: number; len: number; h: number | null; playing: number };
/** Khung lời thoại tự cuộn (rộng hơn 1180 px): khung mới mở ở cuối (router ghim cuối). Hẹp hơn thì lưới editor về một cột,
 *  .pane bỏ max-height (screens.css @media max-width 1180px), khung cao theo nội dung, cái cuộn là .main hay trang:
 *  người dùng thấy đầu lời thoại trước, nên khung mới mở ở đầu như khi chưa có cửa sổ. */
const paneScrolls = () => typeof matchMedia !== 'function' || !matchMedia('(max-width: 1180px)').matches;
/** Cửa sổ để vẽ lời thoại của n: lấy lại từ khung đang hiện của cùng ghi chú. Khung mới mở ở đầu lời thoại (#351); đang ghi, hay ghi chú
    trong thùng rác ở khổ rộng, thì mở ở cuối. */
export function tWindow(n: Note): TWin {
  const len = n.transcript.length; const list = listOf(n);
  let want = winMode.tail || (inTrash(n as any) && paneScrolls()) ? len - T_WIN : 0, cur = 0, h: number | null = null, playing = -1, keep = -1;
  if (list) {
    const oldLen = num(list.dataset.len, len); const atTail = !winMode.hold && num(list.dataset.end, oldLen) >= oldLen;
    // Đang ở cuối thì bám cuối khi có dòng mới; lời thoại bị thay (tạo lại bằng whisper, xoá) thì kẹp lại trong khoảng mới
    want = atTail ? len - T_WIN : num(list.dataset.start, 0);
    cur = num(list.dataset.cur, 0); h = list.dataset.h ? num(list.dataset.h, ROW_H) : null;
    playing = num(list.dataset.playing, -1); keep = activeIndex(list);
  }
  cur = clamp(cur, 0, Math.max(0, len - 1));
  const { start, end } = fitWindow(len, want, keep);
  return { start, end, cur, tab: cur >= start && cur < end ? cur : start, len, h, playing };
}

const pad = (rows: number, h: number) => rows > 0 ? `${Math.round(rows * h)}px` : '';
/** Thuộc tính của #transcript-list theo cửa sổ (đi kèm id, role, aria-label do editor vẽ). */
export function windowAttrs(n: Note, w: TWin) {
  const h = w.h ?? ROW_H; const top = pad(w.start, h), bottom = pad(w.len - w.end, h);
  const css = (top ? `padding-top:${top};` : '') + (bottom ? `padding-bottom:${bottom};` : '');
  const style = css ? ` style="${esc(css)}"` : '';
  return `data-note="${esc(n.id)}" data-start="${esc(w.start)}" data-end="${esc(w.end)}" data-len="${esc(w.len)}" data-cur="${esc(w.cur)}"${w.h !== null ? ` data-h="${esc(w.h)}"` : ''}${w.playing >= 0 ? ` data-playing="${esc(w.playing)}"` : ''}${w.len > T_WIN ? ' data-win' : ''}${style}`;
}
export function windowLines(n: Note, w: TWin, from = w.start, to = w.end) {
  const colors = voices(n as any); const marks = decidedLines(n); let s = ''; for (let i = from; i < to; i++) s += tLine(n.transcript[i], i, n, w.tab, i === w.playing, colors, marks);
  return s;
}

function applyPad(list: HTMLElement, len: number, start: number, end: number) {
  const h = num(list.dataset.h, ROW_H);
  list.style.paddingTop = pad(start, h); list.style.paddingBottom = pad(len - end, h);
  if (!list.getAttribute('style')) list.removeAttribute('style');
}
/** Đo chiều cao một dòng (kể cả khoảng cách) từ các dòng đang render; đo được thì ghi data-h. */
function measure(list: HTMLElement) {
  // is-now: câu đang hiện cỡ lớn ở màn đang ghi, không có chiều cao
  const lines = rendered(list).filter(l => !l.classList.contains('is-now')); if (lines.length < 2) return;
  const a = lines[0].getBoundingClientRect(), b = lines[lines.length - 1].getBoundingClientRect();
  const gap = parseFloat(getComputedStyle(list).rowGap) || 0;
  const h = (b.bottom - a.top + gap) / lines.length;
  if (h >= 8) list.dataset.h = h.toFixed(1);
}
/** Sau khi vẽ: đo chiều cao dòng một lần cho khung mới để padding đúng trước khi ghim cuối (router afterRender). */
export function measureWindow() {
  const list = $('#transcript-list') as HTMLElement | null; if (!list || list.dataset.h || !list.dataset.note) return;
  measure(list); if (list.dataset.h) applyPad(list, num(list.dataset.len, 0), num(list.dataset.start, 0), num(list.dataset.end, 0));
}

/** Dời cửa sổ về gần want: gỡ dòng ra ngoài, chèn dòng mới vào, sửa padding; giữ dòng đang thấy ở đúng chỗ trên màn hình.
 *  keep: dòng phải còn trong DOM (mặc định dòng đang có focus). */
export function shiftWindow(n: Note, want: number, keep?: number) {
  const list = listOf(n); if (!list) return;
  const len = n.transcript.length; const active = activeIndex(list);
  const fit = fitWindow(len, want, keep ?? active); const { start, end } = fit;
  const os = num(list.dataset.start, 0), oe = num(list.dataset.end, 0);
  if (start === os && end === oe && num(list.dataset.len, len) === len) return;
  measure(list);
  const sc = scrollerOf(list); const top = sc.top;
  const old = rendered(list);
  const anchor = old.find(l => +l.dataset.i >= start && +l.dataset.i < end && l.getBoundingClientRect().bottom > top);
  const anchorY = anchor ? anchor.getBoundingClientRect().top : 0;
  const cur = clamp(num(list.dataset.cur, 0), 0, Math.max(0, len - 1));
  const w: TWin = { start, end, cur, tab: cur >= start && cur < end ? cur : start, len, h: null, playing: -1 };
  old.forEach(l => { const i = +l.dataset.i; if (i < start || i >= end) l.remove(); });
  const kept = rendered(list);
  if (!kept.length) {
    list.insertAdjacentHTML('beforeend', windowLines(n, w));
  } else {
    const first = +kept[0].dataset.i, last = +kept[kept.length - 1].dataset.i;
    if (first > start) kept[0].insertAdjacentHTML('beforebegin', windowLines(n, w, start, first));
    if (last + 1 < end) kept[kept.length - 1].insertAdjacentHTML('afterend', windowLines(n, w, last + 1, end));
  }
  const playing = num(list.dataset.playing, -1);
  rendered(list).forEach(l => {
    const i = +l.dataset.i; l.setAttribute('aria-setsize', String(len));
    l.setAttribute('tabindex', i === w.tab ? '0' : '-1'); l.classList.toggle('is-playing', i === playing);
  });
  Object.assign(list.dataset, { start: String(start), end: String(end), len: String(len) });
  list.toggleAttribute('data-win', len > T_WIN);
  applyPad(list, len, start, end);
  if (anchor && anchor.isConnected && sc.el) { const d = anchor.getBoundingClientRect().top - anchorY; if (d) sc.el.scrollTop += d; }
  // Dòng đang focus ở quá xa chỗ đang xem (cuộn chuột rất xa): chuyển focus sang dòng đầu đang thấy thay vì để focus rơi về trang
  if (!fit.kept && active >= 0) { const to = rendered(list).find(l => l.getBoundingClientRect().bottom > top) || rendered(list)[0]; if (to) { list.dataset.cur = to.dataset.i; to.setAttribute('tabindex', '0'); to.focus({ preventScroll: true }); } }
}

/** Đưa dòng i vào cửa sổ (dời cửa sổ nếu cần) rồi trả node của nó. jumped: cửa sổ vừa dời, nơi gọi nên cuộn tức thì. */
export function ensureLine(n: Note, i: number): { line: HTMLElement | null; jumped: boolean } {
  const list = listOf(n); if (!list) return { line: null, jumped: false };
  const len = n.transcript.length; if (!len) return { line: null, jumped: false };
  i = clamp(i, 0, len - 1);
  const jumped = i < num(list.dataset.start, 0) || i >= num(list.dataset.end, 0);
  if (jumped) shiftWindow(n, i - T_WIN / 2, i);
  return { line: list.querySelector<HTMLElement>(`.t-line[data-i="${esc(i)}"]`), jumped };
}

/** Thêm một dòng mới vào cuối lời thoại đang hiện (ghi âm): cửa sổ đang ở cuối thì bám cuối, không thì chỉ thêm padding dưới. */
export function appendToWindow(n: Note) {
  const list = listOf(n); if (!list) return;
  const oldLen = num(list.dataset.len, n.transcript.length - 1);
  const atTail = !winMode.hold && num(list.dataset.end, oldLen) >= oldLen;
  shiftWindow(n, atTail ? n.transcript.length - T_WIN : num(list.dataset.start, 0));
}

/** Đưa cửa sổ về cuối lời thoại */
export function followTail(n: Note) { shiftWindow(n, n.transcript.length - T_WIN); }
/** Dòng từ `from` trở đi đổi chỉ số `by` bậc: sửa mọi chỉ số đang ghi trong trang (dòng, ô sửa, menu và hộp thoại người nói), giữ nguyên node */
function renumber(n: Note, list: HTMLElement, from: number, by: 1 | -1) {
  const move = (el: HTMLElement, key: string) => { const x = num(el.dataset[key], -1); if (x >= from) el.dataset[key] = String(x + by); };
  document.querySelectorAll<HTMLElement>(`[data-i][data-note="${esc(n.id)}"]`).forEach(el => move(el, 'i'));
  rendered(list).forEach(l => { move(l, 'i'); l.setAttribute('aria-posinset', String(+l.dataset.i! + 1)); });
  list.querySelectorAll<HTMLElement>('[data-tedit]').forEach(el => {
    move(el, 'tedit'); const i = +el.dataset.tedit!; if (!n.transcript[i]) return;
    // Nhãn của ô sửa có số dòng: lấy từ dòng vẽ mới
    const row = document.createElement('template'); row.innerHTML = tLine(n.transcript[i], i, n); const label = row.content.querySelector('[data-tedit]')?.getAttribute('aria-label'); if (label) el.setAttribute('aria-label', label);
  });
  move(list, 'cur'); if (list.dataset.playing) move(list, 'playing');
}
/** Dòng i có đang được dùng không: focus ở trong dòng, hay menu, hộp thoại người nói của nó đang mở */
export function lineInUse(n: Note, i: number): boolean {
  const list = listOf(n); if (!list) return false;
  return activeIndex(list) === i || [...document.querySelectorAll(`[data-i="${esc(i)}"][data-note="${esc(n.id)}"]`)].some(el => !list.contains(el));
}
const rowOf = (n: Note, i: number) => listOf(n)?.querySelector<HTMLElement>(`.t-line[data-i="${esc(i)}"]`) || null;
/** Người dùng đang chọn chữ có trong dòng i */
export function selectedLine(n: Note, i: number): boolean {
  const el = rowOf(n, i); const sel = getSelection(); return !!el && !!sel && !sel.isCollapsed && sel.getRangeAt(0).intersectsNode(el);
}
/** Chữ của dòng i vừa đổi: vẽ lại riêng phần chữ, các node khác của dòng giữ nguyên */
export function redrawLine(n: Note, i: number) {
  const old = rowOf(n, i)?.querySelector('.t-text'); if (!old) return;
  const row = document.createElement('template'); row.innerHTML = tLine(n.transcript[i], i, n); const next = row.content.querySelector('.t-text'); if (next) old.innerHTML = next.innerHTML;
}
/** Dòng i vừa bị gỡ khỏi lời thoại (câu chỉ lặp lại lời người khác, #287) */
export function removeFromWindow(n: Note, i: number) {
  const list = listOf(n); if (!list) return;
  const start = num(list.dataset.start, 0), end = num(list.dataset.end, 0); const atTail = end >= num(list.dataset.len, n.transcript.length + 1);
  list.querySelector(`.t-line[data-i="${esc(i)}"]`)?.remove(); renumber(n, list, i + 1, -1);
  if (i < start) list.dataset.start = String(start - 1);
  if (i < end) list.dataset.end = String(end - 1);
  shiftWindow(n, atTail ? n.transcript.length - T_WIN : num(list.dataset.start, 0));
}
/** Lời thoại vừa có thêm dòng i ở giữa (#287: hai track chép lần lượt, câu nói trước có thể chép xong sau). Dòng cũ giữ nguyên node, nên ô đang
 *  sửa, focus và chỗ đang đọc còn nguyên. */
export function insertToWindow(n: Note, i: number) {
  const list = listOf(n); if (!list) return;
  if (i >= n.transcript.length - 1) { appendToWindow(n); return; }
  renumber(n, list, i, 1);
  const rows = rendered(list); const start = num(list.dataset.start, 0), end = num(list.dataset.end, 0);
  const oldLen = num(list.dataset.len, n.transcript.length - 1); const atTail = !winMode.hold && end >= oldLen;
  if (i < start) list.dataset.start = String(start + 1);
  if (i < end) list.dataset.end = String(end + 1);
  const next = i >= start && i < end ? rows.find(l => +l.dataset.i! === i + 1) : null;
  if (next) next.insertAdjacentHTML('beforebegin', tLine(n.transcript[i], i, n, -1));
  shiftWindow(n, atTail ? n.transcript.length - T_WIN : num(list.dataset.start, 0));
}

/** Dòng ứng với mốc t giây: dòng cuối có mốc ≤ t (lệch 0,2 s), mốc sớm hơn dòng đầu thì lấy dòng đầu (TT-14). */
export function lineAt(n: Note, t: number) {
  let idx = 0; n.transcript.forEach((l, i) => { if (lineTime(l, i) <= t + 0.2) idx = i; });
  return idx;
}
/** Đưa dòng vào chỗ thấy được của khung lời thoại. Màn ghi chú cuộc họp ở khổ rộng chỉ cuộn khung đó: biên bản bên trái đứng yên (#351).
    ifHidden: dòng đã thấy trọn thì không cuộn. */
export function scrollToLine(line: HTMLElement, ifHidden = false) {
  const behavior = tScrollBehavior(); const body = line.closest('#transcript-body');
  if (!body || innerWidth < 768 || !line.closest('.is-meet')) { line.scrollIntoView({ block: 'center', behavior }); return; }
  const b = body.getBoundingClientRect(), r = line.getBoundingClientRect(); const bottom = Math.min(b.bottom, innerHeight);
  if (ifHidden && r.top >= b.top + 8 && r.bottom <= bottom - 24) return;
  body.scrollTo({ top: body.scrollTop + r.top - b.top - Math.max(16, (bottom - b.top - r.height) / 3), behavior });
}
/** Tô dòng đang phát theo file ghi âm; dòng chưa render được tô khi cửa sổ dời tới (data-playing). */
export function markPlaying(au: HTMLAudioElement) {
  const list = $('#transcript-list') as HTMLElement | null; if (!list) return;
  const n = anyNote(list.dataset.note); if (!n) return;
  let cur = -1; n.transcript.forEach((l, i) => { if (lineTime(l, i) <= au.currentTime + 0.2) cur = i; });
  const playing = au.paused ? -1 : cur;
  const was = list.dataset.playing; if (playing < 0) { if (was !== undefined) delete list.dataset.playing; } else if (was !== String(playing)) list.dataset.playing = String(playing);
  rendered(list).forEach(l => l.classList.toggle('is-playing', +l.dataset.i === playing));
}

/* Dời cửa sổ theo cuộn. Vùng cuộn thật tuỳ khổ màn hình: rộng hơn 1180 px là #transcript-body; hẹp hơn thì khung lời thoại
   cao theo nội dung và cái cuộn là .main hoặc cả trang (screens.css @media max-width 1180px). Nên tìm tổ tiên gần nhất đang
   cuộn được, không có thì là trang; nghe scroll của mọi phần tử và của document (scroll không nổi bọt nên nghe ở pha capture)
   và resize (đổi khổ thì đổi vùng cuộn). */
type Scroller = { el: Element | null; top: number; bottom: number };
export function scrollerOf(list: HTMLElement): Scroller {
  for (let p = list.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
    const oy = getComputedStyle(p).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && p.scrollHeight > p.clientHeight + 1) { const r = p.getBoundingClientRect(); return { el: p, top: r.top, bottom: r.top + p.clientHeight }; }
  }
  return { el: document.scrollingElement, top: 0, bottom: window.innerHeight };
}
/** Vẽ lại lời thoại với chiều cao dòng khác (đổi cách xem bản dịch, #287): đo lại chiều cao, dòng đang đọc đứng yên trên màn hình */
export function keepReading(n: Note, draw: () => void) {
  const list = listOf(n); if (!list) { draw(); return; }
  const top = scrollerOf(list).top; const at = rendered(list).find(l => l.getBoundingClientRect().bottom > top); const i = at?.dataset.i; const y = at?.getBoundingClientRect().top ?? 0;
  delete list.dataset.h; draw(); measureWindow();
  const now = listOf(n); const line = i === undefined ? null : now?.querySelector<HTMLElement>(`.t-line[data-i="${esc(i)}"]`); if (!line) return;
  const d = line.getBoundingClientRect().top - y; const el = scrollerOf(now!).el; if (d && el) el.scrollTop += d;
}
function visibleIndex(list: HTMLElement, y: number, start: number, end: number, len: number) {
  const h = num(list.dataset.h, ROW_H); const padTop = start * h;
  if (y < padTop) return clamp(Math.floor(y / h), 0, len - 1);
  const lt = list.getBoundingClientRect().top; const lines = rendered(list);
  for (const l of lines) if (l.getBoundingClientRect().bottom - lt > y) return +l.dataset.i;
  const lastBottom = lines.length ? lines[lines.length - 1].getBoundingClientRect().bottom - lt : padTop;
  return clamp(end + Math.floor((y - lastBottom) / h), 0, len - 1);
}
export function onTranscriptScroll() {
  const list = document.getElementById('transcript-list');
  if (!list || !list.hasAttribute('data-win')) return;
  const n = anyNote(list.dataset.note); if (!n) return;
  const lr = list.getBoundingClientRect(); if (!lr.height) return; // khung đang ẩn (khổ hẹp, đang xem Ghi chú)
  const sc = scrollerOf(list);
  // Phần danh sách nằm trong vùng thấy được, tính từ mép trên danh sách; danh sách ngoài vùng thấy thì thôi
  const y0 = Math.max(0, sc.top - lr.top), y1 = Math.min(lr.height, sc.bottom - lr.top); if (y1 <= y0) return;
  const len = n.transcript.length; const start = num(list.dataset.start, 0), end = num(list.dataset.end, len);
  const top = visibleIndex(list, y0, start, end, len), bottom = visibleIndex(list, y1, start, end, len);
  if (!((start > 0 && top - start < EDGE) || (end < len && end - 1 - bottom < EDGE))) return;
  shiftWindow(n, (top + bottom) / 2 - T_WIN / 2);
}
let queued = false;
const nextFrame = (f: () => void) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(f) : setTimeout(f, 16));
function schedule(e: Event) {
  if (queued) return;
  const list = document.getElementById('transcript-list'); if (!list || !list.hasAttribute('data-win')) return;
  const t = e.target; if (e.type === 'scroll' && t !== document && !(t instanceof Element && t.contains(list))) return;
  queued = true; nextFrame(() => { queued = false; onTranscriptScroll(); });
}
if (typeof document !== 'undefined') { document.addEventListener('scroll', schedule, true); window.addEventListener('resize', schedule); }
