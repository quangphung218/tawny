import { $, $$, esc, icon, setText } from '../core/dom';
import { foldVi } from '../core/fold';
import { fmtTimer } from '../core/format';
import { ui } from '../core/state';
import { toast } from '../core/toast';
import { onePane, setEditorPane } from '../core/pane';
import { scrollPos } from '../core/scroll';
import { isLocalSummary } from '../ai/local-summary';
import { callWords, SYLLABLE } from '../data/owner-names';
import { anyNote, inTrash } from '../data/trash';
import { whoName } from '../data/query';
import { cleanName, placeholderTest } from '../data/speaker-names';
import type { Note } from '../data/types';
import { getLocale, t } from '../i18n';
import { fillMedia } from '../media/view';
import { proc } from '../processing';
import { waveColumns, waveReach, type WaveSize } from '../recording/wave';
import { render } from '../router';
import { mascot } from '../shell/widgets';
import { bars, type Bar, chapters, flagLabel, flags, readTalk, type Talk } from '../transcript/strip';
import { sourceTimes } from '../transcript/quotes';
import { lineTime } from '../transcript/times';
import { ensureLine, lineAt, markPlaying, scrollToLine } from '../transcript/window';
import { viewedSummary } from './editor';
import { landStrip } from './strip-motion';

/* =====================================================================
   DẢI CUỘC HỌP trên ghi chú đã xong (#351): sóng của cả cuộc họp, vùng màu theo người, cờ quyết định, ngôi sao, ảnh chụp.
   · Vị trí tính theo px nên HTML được dựng sau khi vẽ màn, ngay trong lượt vẽ đó (router afterRender → drawStrip): khung hình đầu đã có dải.
   · Hai khung #strip-box và #strip-bar có data-keep: vẽ lại màn không đụng vào, drawStrip chỉ thay khi HTML khác đi.
   · Đang phát: stripTick chỉ dời kim và đổi chữ, theo timeupdate của file ghi âm. Không có requestAnimationFrame: dừng phát là không vẽ gì.
   · Một nguồn âm thanh: #note-audio, không có giao diện riêng. Không có file thì bấm dải chỉ cuộn lời thoại.
   ===================================================================== */

/** Ghi chú cuộc họp: có lời thoại, file ghi âm hay biên bản. Ghi chú trống hay chỉ gõ tay giữ màn cũ. */
export const isMeeting = (n: Note | null | undefined): boolean => !!n && !inTrash(n) && !!(n.transcript.length || n.audio || n.enhanced);
/** Lời thoại có giờ thật. File chữ không có giờ (#164): lineTime cho số đoán, nên không hiện ra */
export const hasTimes = (n: Note): boolean => n.transcript.some(l => typeof l[2] === 'number');
/** Tên hiện trên ghi chú: người dùng là "Bạn", trừ khi micro của ghi chú này được đặt tên khác */
export const voiceName = (n: Note, id: string): string => (id === 'me' && !n.speakers?.me ? t('editor.strip.you') : String(whoName(n, id)));

const MAX_VOICE = 6;
/** Người nói → màu: bạn và người khác đầu tiên dùng hai màu của màn đang ghi, từ người sau là 2, 3… theo lượt nói đầu tiên */
export function voices(n: Pick<Note, 'transcript'>): Map<string, string> {
  const out = new Map<string, string>([['me', 'me']]); let k = 0;
  for (const [who] of n.transcript) if (!out.has(who)) { k++; out.set(who, k === 1 ? 'them' : String(Math.min(k, MAX_VOICE))); }
  return out;
}

/** File ghi âm không còn trên máy (fillAudio báo): dải bỏ nút phát */
const gone = new Set<string>();
export const audioGone = (n: Note): boolean => !!n.audio && gone.has(n.audio.id);
export function markAudioGone(id: string) { gone.add(id); }
export const canPlay = (n: Note): boolean => !!n.audio && !audioGone(n);

/** Trạng thái của dải đang hiện. pos: giây đang đứng, -1 là chưa đi đâu; only: chỉ xem một người; follow: lời thoại cuộn theo câu đang phát */
const view = { id: '', pos: -1, only: '', follow: false, seconds: 0, talk: null as Talk | null, x0: 0, width: 0, bx0: 0, bwidth: 0, flags: [] as number[] };
/** Số lần dựng lại dải, để kiểm ngân sách */
export const stripStats = { draws: 0 };

const BIG: WaveSize = { step: 10, dot: 5, height: 80 };
const SMALL: WaveSize = { step: 8, dot: 4, height: 44 };
const n1 = (v: number) => String(Math.round(v * 10) / 10);
interface Size { wave: WaveSize; pad: number; play: number; right: number; line: number; below: number; flag: number; star: number; slide: number; font: number }
/** Cùng mốc bề rộng với screen-strip.css */
function sizeFor(vw: number): Size {
  if (vw < 768) return { wave: SMALL, pad: 12, play: 42, right: 62, line: 44, below: 56, flag: 20, star: 24, slide: 0, font: 12 };
  return { wave: BIG, pad: vw < 1180 ? 37 : 54, play: 60, right: vw < 1180 ? 110 : 150, line: 70, below: 80, flag: 27, star: 24, slide: 44, font: 15 };
}

let ruler: CanvasRenderingContext2D | null | undefined;
/** Bề rộng chữ, đo bằng canvas để không ép trình duyệt tính lại bố cục */
function textWidth(s: string, px: number, weight = 700): number {
  if (ruler === undefined) { try { ruler = document.createElement('canvas').getContext('2d'); } catch { ruler = null; } }
  if (!ruler) return s.length * px * 0.56;
  ruler.font = `${weight} ${px}px Quicksand, system-ui, sans-serif`; return ruler.measureText(s).width;
}
/** Tên gọi: "Trần Quốc Dũng" là "Dũng", "Carlos Vega" là "Carlos". callWords trả hai từ khi không có họ để biết thứ tự ("Minh Thu"):
    tên gồm toàn âm tiết tiếng Việt thì lấy từ cuối. Nhãn chung như "Người bên kia" không rút gọn. */
export function shortName(name: string): string {
  const s = cleanName(name); if (placeholderTest()(s.toLowerCase())) return s;
  const words = s.split(' '); const call = callWords(words); return (words.every(w => SYLLABLE.test(foldVi(w))) ? call[call.length - 1] : call[0]) || s;
}

/** Một nửa cột: từ hàng chấm lên trên hay xuống dưới h px */
function half(x: number, mid: number, h: number, r: number, up: boolean): string {
  const v = n1(Math.max(0, h - r)); const s = up ? '-' : '';
  return `M${n1(x - r)} ${mid}v${s}${v}a${r} ${r} 0 0 ${up ? 1 : 0} ${2 * r} 0v${up ? '' : '-'}${v}z`;
}
/** Cột chỉ của một người: phần người đó nói giữ nguyên, còn lại là chấm */
export function onlyBar(b: Bar, who: string): Bar {
  if (!who) return b;
  if (!b.split) return b.who === who ? b : { height: 0, who: '' };
  return who === 'me' ? { ...b, split: { up: 0, down: b.split.down } } : who === b.who ? { ...b, split: { up: b.split.up, down: 0 } } : { height: 0, who: '' };
}
interface Geo { left: number; x0: number; count: number; width: number }
function geometry(left: number, right: number, size: WaveSize): Geo {
  const { count, x0 } = waveColumns(Math.max(0, right - left), size); const first = left + x0;
  return { left, x0: first - size.step / 2, count, width: count * size.step };
}
/** Sóng và vùng màu, một SVG. Vùng đầu tiên kéo ra tới mép trái của trang. */
function waveSvg(talk: Talk, g: Geo, W: number, mid: number, H: number, size: WaveSize, color: Map<string, string>, only: string, areas: Area[]): string {
  const r = size.dot / 2; const paths = new Map<string, string>(); const add = (v: string, d: string) => paths.set(v, (paths.get(v) || '') + d);
  const cols = talk.seconds ? bars(talk, g.count).map(b => onlyBar(b, only)) : [];
  const put = (x: number, up: number, down: number, a: string, b: string) => { add(a, half(x, mid, up, r, true)); add(b, half(x, mid, down, r, false)); };
  const reach = (v: number) => waveReach(v && Math.max(0.1, v), size);
  // Hàng chấm đi hết bề ngang trang, cùng nhịp với các cột
  const from = g.x0 + size.step / 2; const lead = Math.floor(from / size.step);
  for (let i = -lead; from + i * size.step < W; i++) {
    const x = from + i * size.step; const b = cols[i];
    if (!b?.height) { put(x, r, r, 'dot', 'dot'); continue; }
    const v = color.get(b.who) || '6';
    if (b.split) put(x, reach(b.split.up), reach(b.split.down), b.split.up ? v : 'dot', b.split.down ? 'me' : 'dot'); else put(x, reach(b.height), reach(b.height), v, v);
  }
  return `<svg class="strip-wave" width="${esc(n1(W))}" height="${esc(H)}" aria-hidden="true" focusable="false">${areas.map(a => `<rect class="strip-area" data-v="${esc(a.v)}" x="${esc(n1(a.x))}" y="${esc(mid)}" width="${esc(n1(a.w))}" height="${esc(H - mid)}"/>`).join('')}${[...paths].map(([v, d]) => `<path data-v="${esc(v)}" d="${esc(d)}"/>`).join('')}</svg>`;
}
interface Area { x: number; w: number; v: string; who: string | null; from: number; to: number }
function areasOf(talk: Talk, g: Geo, color: Map<string, string>, edge: number): Area[] {
  const at = (s: number) => g.x0 + s / talk.seconds * g.width;
  return chapters(talk).map((c, i) => {
    const a = i === 0 && c.from < talk.seconds * 0.02 ? edge : at(c.from) + 1.5; const b = at(c.to) - 1.5;
    return { x: a, w: Math.max(1, b - a), v: c.who === null ? 'none' : color.get(c.who) || '6', who: c.who, from: c.from, to: c.to };
  });
}
/** Tên và giờ của vùng: đủ chỗ thì cả hai, hẹp hơn thì tên gọi, hẹp nữa thì không có chữ */
function areaText(n: Note, a: Area, room: number, px: number): { name: string; time: string } | null {
  const full = a.who === null ? t('editor.strip.discussion') : voiceName(n, a.who); const time = fmtTimer(a.from);
  if (textWidth(full, px) + 6 + textWidth(time, px - 1, 600) <= room) return { name: full, time };
  const short = a.who === null || a.who === 'me' ? full : shortName(full);
  return textWidth(short, px) <= room ? { name: short, time: '' } : null;
}

interface Decision { n: number; text: string; at: number | null }
/** Các quyết định đánh số như trang biên bản (export/minutes-page.ts): bỏ dòng trống trước khi đánh số. Giờ là của câu gốc, không
    phải giờ AI ghi: cờ, số và nút nghe phát cùng một câu; không có câu gốc thì không có cờ.
    Tóm tắt nhanh không có quyết định nào, chỉ có câu có thể là quyết định: dải không có cờ (#394) */
export function numbered(n: Note, e: any): (Decision & { i: number })[] {
  if (!e || isLocalSummary(e)) return []; const times = sourceTimes(n, e);
  return (e.decisions || []).map((d: unknown, i: number) => ({ i, text: String(d || '').trim(), at: times[i] ?? null })).filter((d: any) => d.text).map((d: any, k: number) => ({ ...d, n: k + 1 }));
}
const decisionLabel = (d: Decision) => t('editor.strip.decision', { n: d.n, time: fmtTimer(d.at || 0), text: d.text });

interface Spot { x: number; w: number }
const clash = (list: Spot[], x: number, w: number) => list.some(s => x < s.x + s.w && s.x < x + w);
/** Chỗ trống gần x nhất cho một ngôi sao; hết chỗ thì vẫn hiện ở x, vì dấu của người dùng không được mất */
function roomNear(list: Spot[], x: number, w: number): number {
  for (let d = 0; d <= 60; d += 3) for (const at of d ? [x - d, x + d] : [x]) if (!clash(list, at, w)) return at;
  return x;
}

function boxHtml(n: Note, W: number): string {
  const s = sizeFor(innerWidth); const talk = readTalk(n.transcript, n.audio?.duration || 0); const play = canPlay(n);
  const seconds = talk.seconds || n.audio?.duration || 0; view.talk = talk; view.seconds = seconds;
  const color = voices(n); const flat = !seconds; const mid = flat ? 40 : s.line; const H = flat ? 64 : mid + s.below;
  const g = geometry(play ? s.pad + s.play + 12 : s.pad - 5, W - s.right, s.wave);
  view.x0 = g.x0; view.width = g.width; const at = (sec: number) => g.x0 + Math.min(1, sec / seconds) * g.width;
  const asleep = !play || !!n.sumFail; const owl = `<span class="strip-owl" aria-hidden="true">${mascot(asleep ? 'sleep' : proc.noteId === n.id && proc.kind === 'sum' ? 'processing' : 'idle')}</span>`;
  if (flat) return `<div class="strip-in is-flat" style="height:${H}px"><svg class="strip-wave" width="${esc(n1(W))}" height="${H}" aria-hidden="true" focusable="false"><rect class="strip-area" data-v="none" x="0" y="${esc(mid)}" width="${esc(n1(W))}" height="${esc(H - mid)}"/></svg>${waveSvg(talk, { ...g, count: 0 }, W, mid, H, s.wave, color, '', [])}${owl}</div>`;

  const areas = talk.seconds ? areasOf(talk, g, color, 0) : []; const only = view.only;
  const list = numbered(n, viewedSummary(n)?.e); const fl = flags(list.map(d => d.at), seconds, g.width); view.flags = fl.map(f => f.t);
  const taken: Spot[] = [];
  const flagHtml = fl.map((f, i) => {
    const label = flagLabel(f.numbers); const x = g.x0 + f.x; const next = fl[i + 1];
    const w = Math.max(s.flag, Math.min(s.flag - 9 + label.length * (s.flag > 20 ? 10 : 8), next ? next.x - f.x - 3 : 999)); taken.push({ x: x - 3, w: w + 6 });
    const mine = f.numbers.map(k => list[k - 1]!);
    return `<button type="button" class="strip-flag" data-action="strip-seek" data-t="${esc(f.t)}" data-index="${esc(f.numbers[0])}" data-tip="${esc(mine.map(d => (mine.length > 1 ? String(d.n) + '. ' : '') + d.text).join('\n'))}" style="left:${esc(n1(x - 2))}px;width:${esc(n1(w))}px" aria-label="${esc(mine.map(decisionLabel).join('. '))}"><i aria-hidden="true"></i><span aria-hidden="true">${label}</span></button>`;
  }).join('');
  const marks = (n.marks || []).map(m => ({ t: m.t, label: m.label || t('editor.marks.label') })).sort((a, b) => a.t - b.t);
  const starHtml = marks.map(m => {
    const x = roomNear(taken, at(m.t) - s.star / 2, s.star); taken.push({ x, w: s.star });
    return `<button type="button" class="strip-star" data-action="strip-seek" data-t="${esc(m.t)}" style="left:${esc(n1(x))}px" aria-label="${t('editor.marks.play', { label: esc(m.label), time: fmtTimer(m.t) })}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5l2.9 6.2 6.7.8-5 4.6 1.4 6.7-6-3.4-6 3.4 1.4-6.7-5-4.6 6.7-.8z"/></svg></button>`;
  }).join('');
  // Ảnh chụp: hết chỗ thì ảnh nhường cờ và ngôi sao
  const slideHtml = !s.slide ? '' : (n.shots || []).filter(x => x.kind !== 'video').sort((a, b) => a.t - b.t).map(x => {
    const left = at(x.t) - s.slide / 2; if (left < g.left || clash(taken, left, s.slide + 4)) return ''; taken.push({ x: left, w: s.slide + 4 });
    return `<button type="button" class="strip-slide" data-action="strip-seek" data-t="${esc(x.t)}" style="left:${esc(n1(left))}px" aria-label="${t('media.shot.open', { time: fmtTimer(x.t) })}"><img data-media-id="${esc(x.id)}" alt=""></button>`;
  }).join('');
  const seen = new Set<string>();
  const names = areas.map(a => {
    const x = Math.max(a.x, g.left) + 10; const text = areaText(n, a, a.x + a.w - x - 6, s.font); if (!text) return '';
    const inner = `<strong>${esc(text.name)}</strong>${text.time ? ` <span>${text.time}</span>` : ''}`; const style = `style="left:${esc(n1(x))}px"`;
    if (a.who === null) return `<span class="strip-name" aria-hidden="true" ${style}>${inner}</span>`;
    // Mỗi người một điểm dừng của phím Tab, ở vùng đầu tiên có tên
    const first = !seen.has(a.who); seen.add(a.who); const name = voiceName(n, a.who);
    return `<button type="button" class="strip-name" data-action="strip-only" data-value="${esc(a.who)}" data-from="${esc(Math.round(a.from))}" tabindex="${first ? 0 : -1}" aria-pressed="${only === a.who}" aria-label="${t('editor.strip.only', { name: esc(name), time: fmtTimer(a.from) })}" ${style}>${inner}</button>`;
  }).join('');
  return `<div class="strip-in${only ? ' is-only' : ''}" style="height:${H}px;--mid:${esc(mid)}px">${waveSvg(talk, g, W, mid, H, s.wave, color, only, areas)}
    ${play ? playHtml('strip-play') : ''}<div class="strip-hit" id="strip-hit" role="slider" tabindex="0" aria-label="${t('editor.strip.label', { duration: fmtTimer(seconds) })}" aria-valuemin="0" aria-valuemax="${esc(Math.round(seconds))}" aria-valuenow="0" style="left:${esc(n1(g.x0))}px;width:${esc(n1(g.width))}px"></div>
    ${flagHtml}${starHtml}${slideHtml}${names}
    <div class="strip-needle" aria-hidden="true" hidden><span></span></div>${owl}<span class="strip-total">${fmtTimer(seconds)}</span><div class="strip-tip" aria-hidden="true" hidden><b></b><span></span></div></div>`;
}
const playHtml = (cls: string) => `<button type="button" class="${esc(cls)}" data-action="strip-play" aria-label="${t('editor.strip.play')}">${icon('play')}${icon('pause')}</button>`;

/** Thanh mỏng khi dải đã cuộn khỏi màn hình */
function barHtml(n: Note, W: number): string {
  if (!view.seconds) return ''; const small = innerWidth < 768; const H = small ? 56 : 64; const size: WaveSize = small ? { step: 7, dot: 3, height: 26 } : { step: 8, dot: 4, height: 32 };
  const play = canPlay(n); const pad = small ? 12 : 37; const g = geometry(play ? pad + 48 : pad - 4, W - (small ? 62 : 92), size); view.bx0 = g.x0; view.bwidth = g.width; const mid = small ? 31 : 36;
  const talk = view.talk!; const color = voices(n); const list = numbered(n, viewedSummary(n)?.e);
  const nums = flags(list.map(d => d.at), view.seconds, g.width, 26).map(f => `<button type="button" class="strip-num" tabindex="-1" aria-hidden="true" data-action="strip-seek" data-t="${esc(f.t)}" style="left:${esc(n1(g.x0 + f.x))}px">${flagLabel(f.numbers)}</button>`).join('');
  return `${waveSvg(talk, g, W, mid, H, size, color, view.only, talk.seconds ? areasOf(talk, g, color, g.x0) : [])}${play ? playHtml('strip-play is-small') : ''}<div class="strip-bar-hit" aria-hidden="true" style="left:${esc(n1(g.x0))}px;width:${esc(n1(g.width))}px"></div>${nums}<div class="strip-needle" aria-hidden="true" hidden></div><span class="strip-total">${fmtTimer(view.seconds)}</span>`;
}

const shownNote = (): Note | null => { const el = $('#strip') as HTMLElement | null; const n = el ? anyNote(el.dataset.note) : null; return n || null; };
const audioEl = (): HTMLAudioElement | null => $('#strip #note-audio');
function put(box: HTMLElement, html: string) {
  if ((box as any)._html === html) return false; (box as any)._html = html;
  // Giữ focus ở đúng cờ, ngôi sao, nút hay dải
  const a = document.activeElement as HTMLElement | null; const inside = a && box.contains(a) ? a : null;
  const key = inside && (inside.id ? `#${inside.id}` : `[data-action="${CSS.escape(inside.dataset.action || '')}"]${(['t', 'value', 'from', 'index'] as const).map(k => (inside.dataset[k] === undefined ? '' : `[data-${k}="${CSS.escape(inside.dataset[k]!)}"]`)).join('')}`);
  box.innerHTML = html; stripStats.draws++;
  if (key) ((box.querySelector(key) || box.querySelector('#strip-hit')) as HTMLElement | null)?.focus({ preventScroll: true });
  return true;
}
/** style của .editor-grid: chỗ bắt đầu của hai cột. HTML của màn mang sẵn giá trị này, để vẽ lại không làm hai cột đổi chiều cao rồi đổi về */
export let gridTop = '';
/** Chiều cao khung lời thoại: từ dưới dải tới đáy cửa sổ (screen-strip.css) */
export function placeGrid() {
  const grid = $('.is-meet > .editor-grid') as HTMLElement | null; const top = grid ? Math.round(grid.getBoundingClientRect().top + scrollPos()) : 0;
  if (grid) { gridTop = `--mt-top: ${top}px;`; if (grid.getAttribute('style') !== gridTop) grid.setAttribute('style', gridTop); }
}
/** Dựng dải của ghi chú đang mở. Gọi sau mỗi lần vẽ màn, khi đổi bề rộng, khi mất file ghi âm. HTML không đổi thì không đụng trang. */
export function drawStrip() {
  const el = $('#strip') as HTMLElement | null; const n = shownNote(); if (!el || !n) { unwatch(); return; }
  if (view.id !== n.id) Object.assign(view, { id: n.id, pos: -1, only: '', follow: false });
  if (view.only && !n.transcript.some(l => l[0] === view.only)) view.only = '';
  const W = el.clientWidth || innerWidth; const a = put($('#strip-box'), boxHtml(n, W)); const b = put($('#strip-bar'), barHtml(n, W));
  placeGrid();
  if (a) landStrip();
  if (a || b) { stripTick(true); void fillMedia(); }
  watch(el, W);
}

/* ---------- Theo dõi bề rộng và chỗ cuộn ---------- */
let watched: HTMLElement | null = null; let ro: ResizeObserver | null = null; let io: IntersectionObserver | null = null; let lastW = 0;
function unwatch() { ro?.disconnect(); io?.disconnect(); ro = io = null; watched = null; }
/** W: bề rộng drawStrip vừa đo. Đo lại ở đây là bắt trình duyệt tính bố cục thêm một lần */
function watch(el: HTMLElement, W: number) {
  if (watched === el) return; unwatch(); watched = el; lastW = W;
  if (typeof ResizeObserver === 'function') { ro = new ResizeObserver(() => { if (!el.isConnected) return; if (el.clientWidth === lastW) { placeGrid(); return; } lastW = el.clientWidth; drawStrip(); }); ro.observe(el); const head = $('.is-meet > .editor-head'); if (head) ro.observe(head); } // tên dài thêm dòng thì dải dời xuống
  if (typeof IntersectionObserver === 'function') {
    // Cuộn nhanh xuống rồi lên: một lần gọi có nhiều mục, chỉ mục cuối là chỗ đang đứng
    io = new IntersectionObserver(es => { const e = es[es.length - 1]; const bar = $('#strip-bar') as HTMLElement | null; const thin = !e!.isIntersecting && e!.boundingClientRect.bottom < 80; bar?.classList.toggle('is-on', thin); bar?.toggleAttribute('inert', !thin); }, { rootMargin: '-64px 0px 0px 0px' });
    io.observe(el);
  }
}

/* ---------- Phát và tua ---------- */
const secondsNow = () => { const au = audioEl(); return au && au.src && (au.currentTime > 0 || !au.paused) ? au.currentTime : Math.max(0, view.pos); };
/** Câu ở giây `sec`; null khi đang ở khoảng nghỉ dài hơn một phút, kèm số phút nghỉ */
function sentenceAt(n: Note, sec: number): { i: number; rest: number } | null {
  if (!n.transcript.length || !hasTimes(n)) return null; const i = lineAt(n, sec); const l = n.transcript[i]!; const next = n.transcript[i + 1];
  const end = typeof l[3] === 'number' ? l[3] : lineTime(l, i) + 30; const to = next ? lineTime(next, i + 1) : view.seconds;
  return { i, rest: sec > end && to - end >= 60 ? Math.round((to - end) / 60) : 0 };
}
/** Đang phát một câu gốc (#394): from là giây bắt đầu, dừng ở giây to. Tua hay bấm phát chỗ khác thì bỏ */
let part: { from: number; to: number } | null = null; let partTimer = 0;
const dropPart = () => { part = null; clearTimeout(partTimer); partTimer = 0; };
/** timeupdate cách nhau tới 250 ms: gần hết câu thì hẹn giờ, để không nghe sang câu sau */
function endPart(au: HTMLAudioElement) {
  if (!part || au.paused) return; const left = part.to - au.currentTime;
  if (left <= 0.03) { dropPart(); au.pause(); } else if (left < 0.5 && !partTimer) partTimer = window.setTimeout(() => { partTimer = 0; endPart(au); }, left * 1000 / au.playbackRate);
}
/** Nút của câu gốc: phát từ đầu câu tới hết câu, bấm lại lúc đang phát thì dừng. Trang không cuộn */
export function playPart(from: number, to: number) {
  const n = shownNote(); const au = n && canPlay(n) ? audioEl() : null; if (!au) return;
  if (part?.from === from && !au.paused) { au.pause(); return; }
  seekTo(from, true); part = { from, to }; stripTick(true);
}
/** Cập nhật kim, giờ và câu đang phát. Chỉ đổi transform, chữ và hidden: không gỡ node nào nên ô đang gõ giữ ⌘Z và con trỏ. */
let spoken = '';
export function stripTick(force = false) {
  const n = shownNote(); const box = $('#strip-box'); if (!n || !box) return;
  const au = audioEl(); const playing = !!au && !au.paused && !au.ended; const sec = secondsNow(); const moved = playing || sec > 0 || view.pos >= 0;
  for (const id of ['#strip-box', '#strip-bar']) $(id)?.classList.toggle('is-playing', playing);
  const at = moved ? sentenceAt(n, sec) : null; const time = fmtTimer(sec);
  for (const [sel, x0, width] of [['#strip-box', view.x0, view.width], ['#strip-bar', view.bx0, view.bwidth]] as const) {
    const nd = $(`${sel} .strip-needle`) as HTMLElement | null; if (!nd) continue;
    nd.hidden = !moved; nd.style.transform = `translateX(${n1(x0 + Math.min(1, view.seconds ? sec / view.seconds : 0) * width)}px)`;
  }
  const pill = $('#strip-box .strip-needle > span'); if (pill) setText(pill, time);
  const thin = $('#strip-bar .strip-total'); if (thin) setText(thin, moved ? time : fmtTimer(view.seconds));
  for (const b of $$('.strip-play')) { const l = t(playing ? 'editor.strip.pause' : 'editor.strip.play'); if (b.getAttribute('aria-label') !== l) b.setAttribute('aria-label', l); }
  // Trình đọc màn hình đọc giá trị của dải mỗi lần đổi khi dải đang có focus: lúc phát chỉ đổi khi sang câu khác
  const hit = $('#strip-hit') as HTMLElement | null; const who = at && !at.rest ? voiceName(n, n.transcript[at.i]![0]) : ''; const key = `${at?.i}|${at?.rest}`;
  if (hit && (force || !playing || document.activeElement !== hit || key !== spoken)) {
    const say = at?.rest ? `${time}, ${t('editor.strip.rest', { n: at.rest })}` : [time, who].filter(Boolean).join(', '); const now = String(Math.round(sec));
    if (hit.getAttribute('aria-valuetext') !== say) { hit.setAttribute('aria-valuenow', now); hit.setAttribute('aria-valuetext', say); }
  }
  spoken = key;
  if (au) { markPlaying(au); endPart(au); }
  for (const b of $$('[data-action="quote-play"]')) { const on = String(playing && part?.from === +b.dataset.t! && part.to === +b.dataset.end!); if (b.getAttribute('aria-pressed') !== on) b.setAttribute('aria-pressed', on); }
  nowCard(n, playing && at && !at.rest ? at.i : -1);
  if (playing && at) followLine(n, at.i);
}
/** Cửa sổ hẹp: câu đang phát là thẻ cố định ở đáy, trừ khi đang xem Lời thoại */
function nowCard(n: Note, i: number) {
  const el = $('#strip-now') as HTMLElement | null; if (!el) return; const l = i >= 0 ? n.transcript[i] : null; el.hidden = !l; if (!l) return;
  const v = voices(n).get(l[0]) || '6'; if (el.dataset.v !== v) el.dataset.v = v; setText(el.firstElementChild!, `${voiceName(n, l[0])} ${fmtTimer(lineTime(l, i))}`); setText(el.lastElementChild!, String(l[1]));
}
let followed = -1;
/** Vừa mở tab Lời thoại giữa lúc phát: cuộn tới câu đang phát (#394) */
export function showPlaying() { followed = -1; stripTick(true); }
/** Đang gõ hay sửa trong khung Lời thoại (ô sửa dòng, ô tìm): không cuộn khung đó */
const busyInTranscript = () => { const a = document.activeElement as HTMLElement | null; return !!a?.closest('#side-pane') && (a.isContentEditable || /^(INPUT|TEXTAREA)$/.test(a.tagName)); };
function followLine(n: Note, i: number) {
  if (i === followed || !view.follow) return; followed = i;
  if (busyInTranscript()) return; const { line } = ensureLine(n, i); if (line?.getClientRects().length) scrollToLine(line, true);
}
/** Người dùng tự cuộn lời thoại thì thôi cuộn theo, tới lần bấm phát hay tua kế tiếp */
function stopFollow(e: Event) { if (view.follow && e.target instanceof Element && e.target.closest(innerWidth < 768 ? '#view' : '#side-pane')) view.follow = false; }
if (typeof document !== 'undefined') for (const k of ['wheel', 'touchmove'] as const) document.addEventListener(k, stopFollow, { passive: true, capture: true });

/** Đưa câu ở giây `sec` ra khung lời thoại, không cuộn phần còn lại của trang. Trả dòng đó, để mốc giờ của biên bản đưa focus tới */
const showAt = (n: Note, sec: number, flash: boolean) => (n.transcript.length ? showLine(n, lineAt(n, sec), flash) : undefined);
/** Mở lời thoại ở dòng i (câu gốc của quyết định, #394) */
export function openLine(i: number) { const n = shownNote(); return n?.transcript[i] ? showLine(n, i, true) : undefined; }
function showLine(n: Note, i: number, flash: boolean): HTMLElement | undefined {
  if (busyInTranscript()) return;
  if (flash) { if (ui.chatOpen) { ui.chatOpen = false; render(); } if (onePane() && ui.editorPane !== 'side') setEditorPane('side'); }
  const { line } = ensureLine(n, i); if (!line?.getClientRects().length) return; scrollToLine(line);
  if (flash) { line.classList.add('is-flash'); setTimeout(() => line.classList.remove('is-flash'), 2200); }
  return line;
}
/** Tới giây `sec`. play: phát từ đó; không thì giữ nguyên đang phát hay đang dừng. reveal: đưa câu gốc ra trước mắt dù có file ghi âm
    (mốc giờ trong Hỏi đáp: đóng Hỏi đáp để thấy lời thoại) */
export function seekTo(sec: number, play: boolean, reveal = false) {
  const n = shownNote(); if (!n) return; dropPart(); if (view.seconds) sec = Math.max(0, Math.min(view.seconds, sec));
  view.pos = sec; view.follow = true; followed = -1; const au = canPlay(n) ? audioEl() : null;
  if (au) {
    const go = () => { au.currentTime = sec; if (play) start(au); stripTick(true); };
    if (au.readyState >= 1) go(); else au.addEventListener('loadedmetadata', () => { if (view.pos === sec) go(); }, { once: true });
  }
  const line = showAt(n, sec, reveal || !au); stripTick(true); return line;
}
/** Phát; máy không phát được thì báo. AbortError là lần phát bị một lần dừng hay đổi file cắt ngang, không phải lỗi */
function start(au: HTMLAudioElement) { au.play().catch(e => { if (e?.name !== 'AbortError') toast(t('editor.strip.playFailed'), 'error'); }); }
export function togglePlay() {
  const n = shownNote(); const au = n && canPlay(n) ? audioEl() : null; if (!au) return;
  dropPart(); if (au.paused) { view.follow = true; followed = -1; start(au); } else au.pause();
}
/** Chỉ xem một người; bấm lại thì về đủ mọi người */
export function toggleOnly(who: string) { view.only = view.only === who ? '' : who; drawStrip(); }
/* Tốc độ phát: giữ tới khi đóng app. defaultPlaybackRate để lần nạp file sau không về 1× */
export const RATES = [1, 1.25, 1.5, 2];
let rate = 1;
export const playRate = () => rate;
export const rateLabel = (r: number) => `${new Intl.NumberFormat(getLocale() === 'vi' ? 'vi-VN' : 'en-US').format(r)}×`;
const applyRate = (au: HTMLAudioElement) => { au.defaultPlaybackRate = rate; au.playbackRate = rate; };
export function setPlayRate(r: number) { if (!RATES.includes(r)) return; rate = r; const au = audioEl(); if (au) applyRate(au); }
/** fillAudio vừa gắn file: nghe các sự kiện của trình phát */
export function listenAudio(au: HTMLAudioElement) { applyRate(au); for (const k of ['timeupdate', 'play', 'pause', 'ended', 'seeked']) au.addEventListener(k, () => stripTick(k !== 'timeupdate')); }

/** Quyết định trước hay sau giây đang đứng, theo thứ tự thời gian */
const nextFlag = (dir: 1 | -1) => { const now = secondsNow(); const f = dir > 0 ? view.flags.find(x => x > now + 0.5) : [...view.flags].reverse().find(x => x < now - 0.5); return f; };
/** Phím trên dải: mũi tên 5 giây, Shift + mũi tên tới cờ kề, Home, End, Space phát hay dừng */
export function onStripKey(e: KeyboardEvent) {
  if ((e.target as HTMLElement)?.id !== 'strip-hit' || e.altKey || e.ctrlKey || e.metaKey) return;
  const dir = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : 0;
  if (e.key === ' ') { e.preventDefault(); togglePlay(); return; }
  if (!dir && e.key !== 'Home' && e.key !== 'End') return; e.preventDefault();
  if (dir && e.shiftKey) { const f = nextFlag(dir); if (f !== undefined) seekTo(f, false); return; }
  seekTo(dir ? secondsNow() + dir * 5 : e.key === 'Home' ? 0 : view.seconds, false);
}

/* ---------- Chuột trên dải ---------- */
/** Đang gõ mà bấm dải, cờ hay số của quyết định: ô đang gõ giữ focus, con trỏ và ⌘Z */
function keepTyping(e: MouseEvent) {
  if ((e.target as Element | null)?.closest?.('.task-more')) { e.preventDefault(); return; } // #394: nút ⋯ của một việc, xem events/click.ts
  const a = document.activeElement as HTMLElement | null; if (!a || !(a.isContentEditable || /^(INPUT|TEXTAREA)$/.test(a.tagName))) return;
  if ((e.target as Element | null)?.closest?.('#strip, #strip-bar, [data-action="strip-seek"], [data-action="quote-play"]')) e.preventDefault();
}
const secAt = (e: MouseEvent, el: Element) => { const r = el.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * view.seconds; };
export function onStripClick(e: MouseEvent) {
  const el = (e.target as Element | null)?.closest?.('.strip-hit, .strip-bar-hit'); if (el) seekTo(secAt(e, el), true);
}
export function onStripMove(e: PointerEvent) {
  const tip = $('#strip-box .strip-tip') as HTMLElement | null; if (!tip) return; const n = shownNote(); const el = e.target as Element | null;
  const hit = el?.closest?.('.strip-hit'); const spot = el?.closest?.('#strip-box [data-action="strip-seek"], #strip-box .strip-name') as HTMLElement | null;
  if (!n || e.pointerType === 'touch' || (!hit && !spot)) { if (!tip.hidden) tip.hidden = true; return; }
  let head = ''; let text = '';
  if (spot?.dataset.tip) { head = `${spot.textContent!.trim()} · ${fmtTimer(+spot.dataset.t!)}`; text = spot.dataset.tip; }
  else if (spot) { head = spot.getAttribute('aria-label') || spot.textContent!.trim(); }
  else {
    const sec = secAt(e, hit!); const at = sentenceAt(n, sec); const l = at && n.transcript[at.i];
    if (at?.rest) head = `${t('editor.strip.rest', { n: at.rest })}`; else if (l) { head = `${voiceName(n, l[0])} ${fmtTimer(sec)}`; text = String(l[1]); } else head = fmtTimer(sec);
  }
  setText(tip.firstElementChild!, head); setText(tip.lastElementChild!, text); tip.hidden = false;
  const r = tip.parentElement!.getBoundingClientRect(); const w = tip.offsetWidth; const x = Math.max(8, Math.min(r.width - w - 8, e.clientX - r.left - w / 2)); tip.style.transform = `translateX(${Math.round(x)}px)`;
}
if (typeof document !== 'undefined') { document.addEventListener('pointermove', onStripMove as EventListener, { passive: true }); document.addEventListener('mousedown', keepTyping); document.addEventListener('click', onStripClick as EventListener); document.addEventListener('keydown', onStripKey); }

/** Khung của dải trong màn ghi chú; drawStrip điền sau khi vẽ */
export function stripHtml(n: Note): string {
  return `<div class="strip-ghost" id="strip-ghost" data-keep hidden inert aria-hidden="true"></div><div class="strip" id="strip" data-part="audio" data-note="${esc(n.id)}">${canPlay(n) ? `<audio id="note-audio" preload="metadata" data-audio-id="${esc(n.audio.id)}"></audio>` : ''}<div id="strip-box" data-keep></div></div><div class="strip-bar" id="strip-bar" data-keep inert></div><div class="strip-now" id="strip-now" data-keep hidden aria-hidden="true"><span></span><strong></strong></div>`;
}
