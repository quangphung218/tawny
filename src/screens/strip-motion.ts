import { $, $$ } from '../core/dom';
import { isTextField } from '../core/morph';
import { onWindowShown, windowHidden } from '../desktop/window-shown';

/* =====================================================================
   TỪ MÀN ĐANG GHI SANG DẢI CUỘC HỌP (#351, bảng "Motion"), một lần sau khi người dùng bấm Dừng ghi.
   0–250 ms     thanh ghi, câu lớn và các câu trước mờ đi
   0–800 ms     sóng và nền màu dời lên thành dải, cú bay theo, Ghi chú của tôi sang trái
   800–1250 ms  vùng của từng người, nút phát, ngôi sao, ảnh hiện dần
   rồi          từng lá cờ rơi xuống, mỗi lá 230 ms
   · Màn mới đã ở trạng thái cuối ngay từ đầu, ở đây chỉ có transform và opacity chạy đè lên. Kết thúc sớm là bỏ hết chuyển động.
   · Phần của màn cũ là bản sao trong #strip-ghost (data-keep, không nhận chuột). Đang gõ thì chỉ ẩn khung đó: gỡ node cắt nhóm hoàn tác (#233).
   · clock là một chuyển động rỗng dài bằng cả lượt: dải được dựng lại giữa chừng thì node mới chạy tiếp từ đúng lúc đó.
   ===================================================================== */
export const MOTION = { fade: 250, move: 800, areas: 450, flag: 230 };
const EASE = 'ease-out';
const FLAG_DROP = 28;

interface Box { left: number; top: number; width: number; height: number }
interface Shot { id: string; look: string; voice: string; wave: Box | null; ground: Box | null; owl: Box | null; notes: Box | null; parts: { el: HTMLElement; at: Box; top: number }[]; canvas: HTMLCanvasElement | null }
interface Run extends Shot { slot: HTMLElement; clock: Animation; all: Animation[]; flags: string[]; held: boolean; off: AbortController }

let armed = ''; let shot: Shot | null = null; let run: Run | null = null;
const still = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
/** Vị trí của phần đang thấy; null khi không có hay đang ẩn (đọc lại, tab kia của cửa sổ hẹp) */
function seen(el: Element | null | undefined): Box | null {
  if (!el) return null; const { left, top, width, height } = el.getBoundingClientRect();
  return width >= 1 && height >= 1 && getComputedStyle(el).visibility === 'visible' ? { left, top, width, height } : null;
}

/** Người dùng vừa bấm Dừng ghi khi đang mở màn đang ghi của ghi chú id (recording/capture.ts recStop) */
export function armMotion(id: string) { armed = !still() && !windowHidden() && typeof Element.prototype.animate === 'function' ? id : ''; }

/** Trước mỗi lần vẽ. id: ghi chú sắp vẽ, '' khi là màn khác hay lại đang ghi. Lần vẽ đầu sau khi dừng thì chụp màn đang ghi. */
export function beforeDraw(id: string) {
  if (run && run.id !== id) endMotion();
  if (!run) clearGhost();
  const from = armed; armed = ''; shot = null; const el = from && from === id ? $('.editor.rl') as HTMLElement | null : null; if (!el || windowHidden()) return;
  const wave = $('.rl-wave', el) as HTMLCanvasElement | null; const at = seen(wave);
  shot = {
    id, look: el.className.replace(/\beditor\b/, ''), voice: el.dataset.voice || '', wave: at, ground: seen($('.rl-ground', el)), owl: seen($('.rl-owl', el)), notes: seen($('.rl-notes', el)),
    canvas: at && wave ? copyCanvas(wave) : null,
    parts: (['.rl-lines', '.rl-now', '.rl-strip', '.rl-label', '.rec-toolbar'].map(s => $(s, el)) as (HTMLElement | null)[]).flatMap(x => { const r = seen(x); return x && r ? [{ el: bare(x), at: r, top: x.scrollTop }] : []; }),
  };
}
function copyCanvas(from: HTMLCanvasElement) {
  const to = document.createElement('canvas'); to.width = from.width; to.height = from.height; if (from.width && from.height) to.getContext('2d')?.drawImage(from, 0, 0); return to;
}
/** Bản sao chỉ để nhìn: không id, không data-action, nên không ai tìm hay bấm trúng nó */
const LOOKS = ['data-fit', 'data-who', 'data-voice'];
function bare(el: HTMLElement): HTMLElement {
  const copy = el.cloneNode(true) as HTMLElement;
  for (const x of [copy, ...copy.querySelectorAll('*')]) for (const a of [...x.attributes]) if (a.name === 'id' || a.name === 'for' || a.name === 'role' || (a.name.startsWith('data-') && !LOOKS.includes(a.name))) x.removeAttribute(a.name);
  return copy;
}

/** Sau khi vẽ màn và dựng dải: chạy nếu lần vẽ này vừa rời màn đang ghi */
export function afterDraw() {
  if (run && !run.slot.isConnected) endMotion();
  const s = shot; shot = null; const slot = $('#strip-ghost') as HTMLElement | null; if (!s || !slot || !$('#strip-box .strip-in')) return;
  endMotion(); const flags = ($$('#strip-box .strip-flag') as HTMLElement[]).map(flagKey);
  slot.hidden = false; document.documentElement.classList.add('is-landing');
  const clock = slot.animate([{ opacity: 1 }, { opacity: 1 }], { duration: MOTION.move + MOTION.areas + MOTION.flag * flags.length });
  const r: Run = run = { ...s, slot, clock, all: [], flags, held: false, off: new AbortController() };
  clock.onfinish = () => { if (run === r) endMotion(); };
  ghosts(r); landStrip();
  // Cửa sổ hẹp chỉ có một cột: tờ giấy và hàng tab của nó hiện dần tại chỗ
  const tabs = $('.is-meet > .pane-switch'); const one = !!seen(tabs); const notes = $('.is-meet .pane-notes') as HTMLElement | null; const to = seen(notes);
  if (one) for (const x of [tabs, notes]) add(r, x, SHOW, MOTION.move / 2, MOTION.move / 2);
  else if (notes && to && r.notes) add(r, notes, [{ transform: `translate(${r.notes.left - to.left}px, ${r.notes.top - to.top}px)` }, { transform: 'none' }], 0, MOTION.move);
  for (const x of $$('.is-meet :is(.meta-row, .note-crumb)') as HTMLElement[]) add(r, x, SHOW, 0, MOTION.fade);
  add(r, $('.is-meet .pane-side'), SHOW, MOTION.move / 2, MOTION.move / 2);
  listen(r);
}
const SHOW: Keyframe[] = [{ opacity: 0 }, { opacity: 1 }]; const HIDE: Keyframe[] = [{ opacity: 1 }, { opacity: 0 }];
const flagKey = (f: HTMLElement) => `${f.dataset.index}|${f.dataset.t}`;
function add(r: Run, el: Element | null | undefined, frames: Keyframe[], delay: number, duration: number, easing = EASE, fill: FillMode = 'backwards') {
  if (!el) return; const a = el.animate(frames, { duration, delay, easing, fill });
  const now = r.clock.currentTime; if (now) a.currentTime = now; if (r.held) a.pause(); r.all.push(a);
}
/** Dải nằm ở đâu: mép trái, hàng chấm, đáy */
function stripBox() {
  const el = $('#strip-box .strip-in') as HTMLElement; const b = el.getBoundingClientRect(); const mid = parseFloat(getComputedStyle(el).getPropertyValue('--mid')) || 0;
  return { el, left: b.left, width: b.width, line: b.top + mid, bottom: b.bottom };
}
/** Sóng lúc ghi và sóng của dải đi cùng một đường: cùng mép trái, cùng bề ngang, cùng hàng chấm ở mọi thời điểm */
const waveLine = (w: Box) => w.top + w.height / 2;
const SWAP = [MOTION.move * .2, MOTION.move * .45] as const;

/** Phần của màn cũ, trong #strip-ghost */
function ghosts(r: Run) {
  const o = r.slot.getBoundingClientRect(); const s = stripBox();
  const old = document.createElement('div'); old.className = r.look; old.dataset.voice = r.voice; r.slot.replaceChildren(old);
  const put = (el: HTMLElement, at: Box) => { old.append(el); Object.assign(el.style, { left: `${at.left - o.left}px`, top: `${at.top - o.top}px`, width: `${at.width}px`, height: `${at.height}px` }); return el; };
  if (r.ground) {
    const g = put(document.createElement('div'), r.ground); g.className = 'ghost-ground';
    add(r, g, [{ transform: 'none' }, { transform: `translate(${s.left - r.ground.left}px, ${s.line - r.ground.top}px) scale(${s.width / r.ground.width}, ${(s.bottom - s.line) / r.ground.height})` }], 0, MOTION.move, EASE, 'both');
    add(r, g, HIDE, MOTION.move, MOTION.areas, EASE, 'both');
  }
  if (r.canvas && r.wave) {
    const w = r.wave; const cv = put(r.canvas, w); const k = seen($('.strip-wave', s.el)); const full = k?.width || s.width;
    add(r, cv, [{ transform: 'none' }, { transform: `translate(${s.left - w.left}px, ${s.line - waveLine(w)}px) scale(${full / w.width}, ${1 / RISE})` }], 0, MOTION.move, EASE, 'both');
    add(r, cv, HIDE, ...SWAP, 'linear', 'both');
  }
  for (const p of r.parts) { const el = put(p.el, p.at); el.scrollTop = p.top; add(r, el, HIDE, 0, MOTION.fade, EASE, 'both'); }
}
/** Sóng lúc ghi cao 56 px, sóng của dải cao 80 px (wave.ts, note-strip.ts) */
const RISE = 56 / 80;
/** Dải vừa được dựng (note-strip.ts drawStrip). Dựng lại giữa chừng: chạy tiếp; thứ mới tới, như cờ của biên bản vừa xong, hiện ngay. */
export function landStrip() {
  const r = run; if (!r || !$('#strip-box .strip-in')) return; const s = stripBox(); const svg = $('.strip-wave', s.el) as Element | null;
  if (svg && r.wave) add(r, svg, [{ transform: `translate(${r.wave.left - s.left}px, ${waveLine(r.wave) - s.line}px) scale(${r.wave.width / (seen(svg)?.width || s.width)}, ${RISE})` }, { transform: 'none' }], 0, MOTION.move);
  add(r, svg, SHOW, ...SWAP, 'linear');
  const owl = $('.strip-owl', s.el); const to = seen(owl);
  if (to && r.owl) add(r, owl, [{ transform: `translate(${r.owl.left - to.left}px, ${r.owl.top - to.top}px) scale(${r.owl.width / to.width}, ${r.owl.height / to.height})` }, { transform: 'none' }], 0, MOTION.move);
  else add(r, owl, SHOW, 0, MOTION.move);
  for (const x of $$('.strip-area, .strip-name, .strip-play, .strip-star, .strip-slide, .strip-total', s.el)) add(r, x, SHOW, MOTION.move, MOTION.areas);
  // Chỉ lá cờ và cán dời, vùng bấm đứng yên
  for (const f of $$('.strip-flag', s.el) as HTMLElement[]) { const i = r.flags.indexOf(flagKey(f)); if (i >= 0) for (const x of f.children) add(r, x, [{ transform: `translateY(-${FLAG_DROP}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }], MOTION.move + MOTION.areas + i * MOTION.flag, MOTION.flag); }
}

/** Người dùng làm gì cũng có tác dụng ngay và kết thúc chuyển động. Bấm chuột: đứng yên lúc nhấn, để lúc nhả vẫn ở trên đúng nút
    đang thấy, rồi mới kết thúc; nhảy về chỗ cuối ngay lúc nhấn thì nhả ra trúng phần tử khác và mất cú bấm. */
function listen(r: Run) {
  let press: PointerEvent | null = null; const release = () => { if (run !== r) return; endMotion(); if (press) keepField(press); };
  const on = (type: string, fn: (e: Event) => void) => addEventListener(type, fn, { capture: true, passive: true, signal: r.off.signal });
  on('pointerdown', e => { press = e as PointerEvent; r.held = true; for (const a of [r.clock, ...r.all]) if (a.playState === 'running') a.pause(); });
  on('pointerup', () => setTimeout(release)); on('click', release); on('pointercancel', () => setTimeout(() => { if (run === r) endMotion(); }));
  // contextmenu: menu của macOS nhận luôn lần nhả chuột, trang không có pointerup
  for (const k of ['contextmenu', 'keydown', 'wheel', 'touchmove', 'resize']) on(k, endMotion);
  // blur của window (sang app khác lúc đang giữ chuột), không phải blur của một ô trên trang
  on('blur', e => { if (e.target === window) endMotion(); });
}
/** Bấm đúp vào ô ghi chú đang dời: lần nhấn đầu đặt con trỏ và kết thúc chuyển động, trang nhảy về chỗ cuối, nên lần nhấn thứ hai rơi vào phần tử
    khác. Lần nhấn đó (cùng chỗ, liền sau) bị bỏ, focus ở lại ô ghi chú. Bấm chỗ khác, gõ phím hay quá giờ thì mọi thứ như thường. */
const DOUBLE_MS = 600; const DOUBLE_PX = 6;
function keepField(first: PointerEvent) {
  const field = document.activeElement as HTMLElement | null; if (!field || !(isTextField(field) || field.isContentEditable) || !field.contains(first.target as Node)) return;
  let until = performance.now() + DOUBLE_MS; let skip = false; const off = new AbortController(); const opt = { capture: true, signal: off.signal };
  addEventListener('keydown', () => off.abort(), opt);
  addEventListener('pointerdown', e => {
    skip = performance.now() < until && Math.hypot(e.clientX - first.clientX, e.clientY - first.clientY) <= DOUBLE_PX && !field.contains(e.target as Node);
    if (skip) { until = performance.now() + DOUBLE_MS; e.stopImmediatePropagation(); } else off.abort();
  }, opt);
  for (const k of ['mousedown', 'pointerup', 'mouseup', 'click', 'dblclick']) addEventListener(k, e => { if (skip) { e.preventDefault(); e.stopImmediatePropagation(); } }, opt);
}
/** Bỏ mọi chuyển động: trang ở trạng thái cuối */
export function endMotion() {
  const r = run; if (!r) return; run = null; r.off.abort(); r.clock.onfinish = null;
  for (const a of [r.clock, ...r.all]) a.cancel();
  r.slot.hidden = true; document.documentElement.classList.remove('is-landing');
  clearGhost();
}
/** Bỏ bản sao. Đang gõ thì để nó lại trong khung ẩn, lần vẽ sau bỏ */
function clearGhost() {
  const el = $('#strip-ghost'); const at = document.activeElement as HTMLElement | null;
  if (el?.firstChild && !(at && (isTextField(at) || at.isContentEditable))) el.replaceChildren();
}
onWindowShown(on => { if (!on) { armed = ''; endMotion(); } });
