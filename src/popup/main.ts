/* =====================================================================
   Trang của cửa sổ nổi đi cùng cuộc họp (#288, #328; popup.html, cửa sổ electron/meeting-popup.ts): một tờ giấy đổi hình theo cuộc họp.
   Hỏi ghi → lời thoại trực tiếp (viên, thẻ, tấm cao) → hỏi kết thúc → kết quả biên bản. Cửa sổ chính (src/detect/) quyết định nội dung,
   trang này chọn cỡ, vẽ và báo nút bấm. Cửa sổ không nhận focus nên không có phím tắt; mọi nút đều có trong menu biểu tượng.
   Sóng chỉ vẽ khi có mức âm mới gửi tới (tối đa 10 lần mỗi giây), không dùng requestAnimationFrame: im lặng là 0 khung vẽ.
   ===================================================================== */
// Font, token và nút nạp bằng @import trong popup.css: không chung module CSS với trang chính,
// để Vite không tách thành chunk dùng chung làm đổi dist/index.html
import './popup.css';

import { setLocale, t } from '../i18n';
import { fmtTimer } from '../core/format';
import type { PopupAction, PopupLine, PopupLive, PopupView, StopState } from '../platform/bridge';
import { Hold, IDLE_MS, STAY_MS } from '../detect/voices';
import { Wave } from '../recording/wave';

// Giống esc/icon của src/core/dom.ts, chép lại để popup không kéo theo dom.ts. Từ điển (src/i18n) thì dùng chung: Vite tách
// thành chunk chung và thêm modulepreload vào dist/index.html, không đổi hành vi
const esc = (s: unknown) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const icon = (name: string, cls = 'icon') => `<svg class="${esc(cls)}" aria-hidden="true"><use href="#i-${esc(name)}"/></svg>`;

/** window.tawnyPopup của electron/popup-preload.ts */
export interface PopupApi {
  onShow(cb: (view: unknown) => void): void;
  onLive?(cb: (v: unknown) => void): void;
  onLines?(cb: (v: unknown) => void): void;
  onPlace?(cb: (v: unknown) => void): void;
  onLeave?(cb: () => void): void;
  act(action: PopupAction): void;
  hover(on: boolean): void;
  resize(sheet: { x: number; y: number; width: number; height: number }): void;
  drag?(phase: 'start' | 'move' | 'end', x: number, y: number): void;
}

export { IDLE_MS, STAY_MS };
/** Viết biên bản lâu hơn chừng này thì thu thành viên */
export const BUSY_MS = 10_000;
/** Kéo tay nắm xa chừng này thì đổi cỡ */
const GRIP_PX = 24;
/** Con trỏ đi quá chừng này thì là kéo cửa sổ, không phải bấm */
const DRAG_PX = 4;
/** Cỡ chữ của câu lớn và số dòng tối đa; cỡ cuối dài hơn thì hiện các dòng cuối */
const FITS: [cls: string, lines: number][] = [['fit-20', 2], ['fit-17', 4], ['fit-16', 5]];

type Size = 'pill' | 'card' | 'panel';
type Ask = Extract<PopupView, { kind: 'card' }>;
type Bar = Extract<PopupView, { kind: 'bar' }>;
type After = Extract<PopupView, { kind: 'after' }>;

const btn = (act: PopupAction, label: string, cls = 'btn-ghost', ic = '', aria = '') => `<button type="button" class="btn btn-sm ${esc(cls)}" data-act="${esc(act)}"${aria ? ` aria-label="${esc(aria)}"` : ''}>${ic ? icon(ic, 'icon icon-sm') : ''}${label}</button>`;
const iconBtn = (act: PopupAction, label: string, ic: string, cls: string) => `<button type="button" class="btn btn-icon btn-sm ${esc(cls)}" data-act="${esc(act)}" aria-label="${esc(label)}" title="${esc(label)}">${icon(ic, 'icon icon-sm')}</button>`;
const mark = () => iconBtn('mark', t('popup.mark'), 'star', 'btn-ghost s-mark');
const stop = () => iconBtn('stop', t('popup.stop'), 'stop', 'btn-danger s-stop');
const sheet = (cls: string, label: string, body: string) => `<aside class="sheet ${esc(cls)}" role="region" ${label}>${body}</aside>`;
const LABELLED = 'aria-labelledby="popup-title"';
const box = (cls: string, title: string, sub: string, mid: string, actions: string) => sheet(`is-box ${cls}`, LABELLED,
  `<div class="s-text"${/is-(end|lost)/.test(cls) ? ' role="alert"' : ''}><strong id="popup-title">${title}</strong>${sub ? `<span class="s-sub">${sub}</span>` : ''}</div>${mid}${actions ? `<div class="s-actions">${actions}</div>` : ''}`);

function askHtml(c: Ask) {
  return box('is-ask', t('popup.ask.title'), esc([c.app, c.title].filter(Boolean).join(' · ')), '<div class="s-count" aria-hidden="true"><i></i></div>',
    btn('rec', t('popup.record'), 'btn-primary', 'mic') + btn('dismiss', t('popup.dismiss')) + (c.always ? btn('always', t('popup.always'), 'btn-ghost s-always', '', t('popup.alwaysApp', { app: c.app })) : ''));
}
/** Bản ghi tự dừng (#361, #366): một dòng nói lý do */
const STOPPED = {
  'lost-mic': 'popup.after.lostMic', 'lost-both': 'popup.after.lostBoth', 'stop-error': 'popup.after.stopError', 'stop-max': 'popup.after.stopMax',
  'stop-silence': 'popup.after.stopSilence', 'stop-calendar': 'popup.after.stopCalendar', 'stop-sleep': 'popup.after.stopSleep',
} as const satisfies Record<StopState, string>;
function afterHtml(c: After, size: Size) {
  // Chấm đầy theo bước thật (lời thoại xong, biên bản xong), không theo giờ
  const steps = `<div class="s-steps" aria-hidden="true">${[0, 1].map(i => `<i${i < c.step ? ' class="is-done"' : ''}></i>`).join('')}</div>`;
  if (c.state === 'busy' && size === 'pill') return sheet('is-pill is-busy', `aria-label="${t('popup.after.busy')}"`, `<button type="button" class="s-open" data-size="card" aria-label="${t('popup.after.busy')}. ${t('popup.expand')}"><span>${t('popup.after.busy')}</span></button>${steps}`);
  const kept = c.kept === 'all' ? t('popup.after.savedAll') : c.kept === 'audio' ? t('popup.after.savedAudio') : '';
  const open = (main: boolean) => btn('open', t(c.state === 'notes' ? 'popup.after.openNotes' : 'popup.after.openNote'), main ? 'btn-primary' : 'btn-ghost');
  const later = btn('later', t('popup.after.later'));
  switch (c.state) {
    case 'busy': return box('is-after', t('popup.after.busy'), esc(c.title), steps, '');
    case 'notes': return box('is-after', t('popup.after.notes'), esc(c.line || c.title), steps, open(true) + later);
    case 'transcript': return box('is-after', t('popup.after.transcript'), esc(c.title), steps, open(true) + later);
    case 'saved': return box('is-after', esc(c.title), esc(c.line) || kept, '', open(true) + later);
    case 'unsaved': return box('is-after is-lost is-unsaved', t('popup.after.unsaved'), `${c.why ? `${t(STOPPED[c.why])}. ` : ''}${t('popup.after.unsavedSub')}`, '', open(true) + later);
    case 'failed': return box('is-after is-failed', t('popup.after.failed'), kept || esc(c.title), steps, btn('retry', t('popup.after.retry'), 'btn-primary', 'refresh') + open(false));
    default: return box('is-after is-lost', t(STOPPED[c.state]), kept || esc(c.title), '', open(true) + later);
  }
}
const time = () => `<span class="s-dot" aria-hidden="true"></span><span class="s-timer" data-timer>00:00</span>`;
const quietHtml = () => `<p class="s-note is-warn" role="status">${icon('alert', 'icon icon-sm')}<span>${t('recording.other.silent')}</span></p>`;
/** Dòng nhỏ trên sóng, chỉ một việc một lúc: micro bị ngắt, micro im lặng, người khác im lặng, nhắc báo mọi người, chỉ thu được một bên, tên cuộc họp trước câu đầu.
    Micro bị ngắt hay im lặng mà người khác cũng im lặng thì hiện cả hai dòng: người dùng có thể đã tự tắt micro và bỏ qua dòng đầu */
function subHtml(c: Bar, first: boolean) {
  // Chưa lưu được hay ổ đĩa sắp đầy (#405): luôn hiện; dưới nó chỉ còn các cảnh báo khác, không còn dòng nhắc
  const disk = c.disk ? `<p class="s-note is-warn" role="alert">${icon('alert', 'icon icon-sm')}<span>${t(c.disk === 'fail' ? 'popup.live.diskFail' : 'popup.live.diskLow')}</span></p>` : '';
  return disk + (disk && !c.warn && !c.quiet ? '' : warnHtml(c, first));
}
function warnHtml(c: Bar, first: boolean) {
  if (c.warn === 'lost') return `<p class="s-note is-warn has-close" role="alert">${icon('alert', 'icon icon-sm')}<span>${t('popup.live.micGone')}</span>${iconBtn('warn-close', t('common.close'), 'x', 'btn-ghost')}</p>${c.quiet ? quietHtml() : ''}`;
  if (c.warn) return `<p class="s-note is-warn" role="alert">${icon('alert', 'icon icon-sm')}<span>${t(c.warn === 'zero' ? 'recording.micWarn.zeroTitle' : 'recording.micWarn.quietTitle')}</span></p>${c.quiet ? quietHtml() : ''}`;
  if (c.quiet) return quietHtml();
  if (c.remind) return `<p class="s-note">${icon('info', 'icon icon-sm')}<span>${t('recording.started.remind')}</span></p>`;
  if (c.other === 'off' || c.other === 'wait' || c.other === 'ended') return `<p class="s-note"><span>${t('popup.live.onlyYou')}</span></p>`;
  if (c.other === 'them') return `<p class="s-note"><span>${t('popup.live.onlyOthers')}</span></p>`;
  return first && c.title ? `<p class="s-note"><span>${esc(c.title)}</span></p>` : '';
}
function liveHtml(c: Bar, size: Size, first: boolean) {
  if (c.end) {
    const sub = c.disk === 'fail' ? t('popup.live.diskFail') : c.next ? t('popup.end.nextSub', { title: esc(c.next) }) : t('popup.end.sub'); const go = c.next ? t('popup.end.switch', { title: c.next }) : '';
    return box('is-end', t('popup.end.title'), sub, go ? `<button type="button" class="btn btn-sm btn-primary s-switch" data-act="switch" title="${esc(go)}">${icon('mic', 'icon icon-sm')}<span>${esc(go)}</span></button>` : '', btn('stop', t('popup.stop'), go ? 'btn-ghost' : 'btn-danger', 'stop') + btn('keep', t('popup.end.keep')));
  }
  if (size === 'pill') return sheet('is-pill', `aria-label="${esc(c.title)}"`, `<button type="button" class="s-open" data-size="card" aria-label="${t('popup.expand')}">${time()}<span class="s-paused">${t('shell.rec.paused')}</span><span class="s-dots" aria-hidden="true"></span></button><span class="s-hover">${mark()}${stop()}</span>`);
  const tall = size === 'panel';
  return sheet((tall ? 'is-panel' : 'is-card') + (c.tr ? ' is-tr' : ''), `aria-label="${esc(c.title)}"`, `
    <div class="s-head">${time()}<span class="s-paused">${t('shell.rec.paused')}</span><span class="s-who" data-who hidden></span>${mark()}${stop()}${iconBtn('hide', t('popup.hide'), 'x', 'btn-ghost s-hide')}</div>
    ${tall ? `<div class="s-lines" role="list" aria-label="${t('popup.live.lines')}" data-lines></div>` : ''}
    ${subHtml(c, first)}
    ${c.tr ? '<p class="s-orig" data-orig></p>' : ''}
    <canvas class="s-wave" data-wave aria-hidden="true"></canvas>
    <div class="s-area" data-area><p class="s-by" data-by hidden></p><p class="s-say" data-say></p></div>
    <button type="button" class="s-grip" data-grip aria-label="${t(tall ? 'popup.collapse' : 'popup.expand')}" aria-expanded="${esc(tall)}"><i></i></button>`);
}
/** Tên (khi biết ai nói) và giờ của một câu */
const byHtml = (l: PopupLine) => `${l.who ? `<strong>${esc(l.who)}</strong> ` : ''}${esc(fmtTimer(l.t))}`;
/** size: cỡ trang đang chọn; first: chưa có câu nào */
export function popupHtml(c: PopupView, size: Size = 'card', first = true) { return c.kind === 'card' ? askHtml(c) : c.kind === 'after' ? afterHtml(c, size) : liveHtml(c, size, first); }

const isView = (v: unknown): v is PopupView => !!v && typeof v === 'object' && ['card', 'bar', 'after'].includes((v as PopupView).kind);

/** Gắn trang vào API của preload: vẽ nội dung, chọn cỡ, báo khung tờ giấy, rê chuột, kéo và nút bấm */
export function mountPopup(api: PopupApi, root: HTMLElement, doc: Document = document) {
  let view: PopupView | null = null; let live: PopupLive | null = null; let lines: PopupLine[] = [];
  let size: Size = 'card';
  /** Người dùng tự chọn viên hay tấm cao: giữ tới khi họ đổi */
  let chosen = false;
  /** Câu đang hiện ở vùng lớn */
  const hold = new Hold<PopupLine>();
  /** Ghi chú đang ghi: chỉ hiện câu của ghi chú này (#399) */
  let note: string | undefined;
  /** Bỏ câu đang hiện. Khung có thể không đổi (dòng nhắc báo mọi người thay dòng tên cuộc họp), nên draw() không vẽ lại câu */
  function forget() { hold.take(null); draw(); say(false); list(); }
  let over = false; let active = 0; let html = '';
  const wave = new Wave();
  const still = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const $ = <T extends Element = HTMLElement>(sel: string) => root.querySelector<T>(sel);
  const el = () => root.querySelector<HTMLElement>('.sheet');

  const report = () => { const s = el(); if (s && !s.classList.contains('is-leaving')) api.resize({ x: s.offsetLeft, y: s.offsetTop, width: s.offsetWidth, height: s.offsetHeight }); };
  // Nội dung cần đọc hay cần bấm thì không ở trong viên hay tấm cao
  const shownSize = (): Size => (view?.kind === 'bar' ? (view.end || view.warn || view.disk || view.quiet ? 'card' : size) : view?.kind === 'after' && view.state === 'busy' ? size : 'card');

  /** Vẽ lại khi cấu trúc đổi; đồng hồ, tên, sóng và câu được cập nhật tại chỗ */
  function draw(enter = false) {
    if (!view) return;
    const next = popupHtml(view, shownSize(), !hold.shown);
    if (next !== html || !el()) {
      html = next; root.innerHTML = next;
      const s = el()!; const owl = doc.getElementById('tpl-owl') as HTMLTemplateElement | null;
      if (owl) s.append(owl.content.cloneNode(true));
      s.classList.toggle('is-entering', enter); s.classList.toggle('is-over', over);
      wave.rest($('[data-wave]'), '', true); say(false); list();
    }
    paint(); report(); if (over) api.hover(true);
  }

  /* ---------- Đồng hồ, tên, trạng thái chép, sóng ---------- */
  function paint() {
    if (!live || view?.kind !== 'bar') return;
    const s = el(); const timer = $('[data-timer]'); if (!s) return;
    const time = fmtTimer(live.seconds); if (timer && timer.textContent !== time) timer.textContent = time;
    s.classList.toggle('is-paused', live.paused);
    const who = $('[data-who]');
    if (who) {
      const name = live.writing ? t('popup.live.writing') : live.who === 'both' ? t('popup.live.both') : live.who === 'me' ? t('recording.other.you') : live.who === 'them' ? t('recording.other.others') : '';
      if (who.textContent !== name) who.textContent = name;
      who.hidden = !name || live.paused; who.dataset.who = live.writing ? '' : live.who;
    }
    // Cú liếc một lần khi đổi người nói
    if (s.dataset.look !== live.who) { const was = s.dataset.look; s.dataset.look = live.who; if (was) { s.classList.remove('is-look'); void s.offsetWidth; s.classList.add('is-look'); } }
  }

  /* ---------- Câu ở vùng lớn ---------- */
  let sayTimer: ReturnType<typeof setTimeout> | null = null;
  function newest() {
    const last = lines[lines.length - 1] || null;
    // Câu tới muộn chen vào giữa làm số thứ tự dời: vẫn là câu đang hiện, chỉ lấy số (và tên, nếu người dùng vừa đổi) mới
    const was = hold.shown; const twin = (l: PopupLine) => l.text === was?.text && l.t === was.t; const back = [...lines].reverse();
    const now = was && (back.find(l => twin(l) && l.voice === was?.voice) || back.find(twin));
    if (now) {
      hold.shown = now; if (now.voice !== was.voice || now.who !== was.who) { by(); report(); }
      // Bản dịch của câu đang hiện vừa tới, hay câu này thôi chờ (#287): bản dịch cũng đứng đủ STAY_MS
      if (now.tr !== was.tr || now.wait !== was.wait) { if (now.tr) { hold.take(now); touch(); } say(!!now.tr); report(); }
    }
    const said = hold.shown; list(); if (!last || last === said) return;
    const wait = hold.wait();
    if (wait > 0) { sayTimer ??= setTimeout(() => { sayTimer = null; newest(); }, wait); return; }
    hold.take(last); touch();
    // Chữ mới mở viên ra, trừ khi người dùng đã chọn viên
    if (view?.kind === 'bar' && size === 'pill' && !chosen) size = 'card';
    // Câu đầu bỏ dòng tên cuộc họp; đổi cỡ cũng vẽ lại
    if (!said || html !== popupHtml(view!, shownSize(), false)) draw();
    say(true); list(); report();
  }
  /** Màu và tên của người nói câu đang hiện: đổi cùng lúc với chữ, không theo mức âm */
  function by() {
    const p = $('[data-by]'); const area = $('[data-area]'); const said = hold.shown; if (!p || !area) return;
    area.dataset.voice = said?.voice || ''; p.hidden = !said?.who; p.innerHTML = said?.who ? byHtml(said) : '';
  }
  function say(fresh: boolean) {
    const p = $('[data-say]'); const area = $('[data-area]'); if (!p || !area || view?.kind !== 'bar') return;
    const said = hold.shown;
    area.classList.toggle('is-empty', !said); by();
    const orig = $('[data-orig]'); const words = said ? said.tr || said.text : '';
    if (orig) { orig.textContent = said?.tr ? said.text : said?.wait ? t('recording.translate.wait') : ''; }
    p.className = 's-say'; p.textContent = said ? words : t(view.live ? 'popup.live.listening' : 'editor.t.whisperAfter');
    if (!said) return;
    // Chọn cỡ chữ một lần, lúc chữ tới: cỡ lớn nhất mà câu nằm đủ trong số dòng của cỡ đó
    for (const [cls, max] of FITS) { p.className = `s-say ${cls}`; const lh = parseFloat(getComputedStyle(p).lineHeight) || 1; if (Math.round(p.scrollHeight / lh) <= max) break; if (cls === 'fit-16') { p.classList.add('is-long'); p.innerHTML = `<span>${esc(words)}</span>`; } }
    if (fresh) p.classList.add('is-new');
  }

  /* ---------- Tấm cao: các câu trước ---------- */
  function list() {
    const box = $('[data-lines]'); if (!box) return;
    const said = hold.shown; const end = box.scrollHeight - box.scrollTop - box.clientHeight <= 32 || !box.childElementCount;
    const old = lines.filter(l => !said || l.id < said.id); const have = new Map([...box.children].map(c => [(c as HTMLElement).dataset.id, c as HTMLElement]));
    for (const l of old) {
      let row = have.get(String(l.id)); have.delete(String(l.id));
      if (!row) { row = doc.createElement('div'); row.className = 's-line'; row.setAttribute('role', 'listitem'); row.dataset.id = String(l.id); box.append(row); }
      row.dataset.voice = l.voice; const body = `<span class="s-at">${byHtml(l)}</span>${l.tr ? `<span class="s-src">${esc(l.text)}</span>` : ''}<span>${esc(l.tr || l.text)}</span>`; if (row.innerHTML !== body) row.innerHTML = body;
    }
    have.forEach(x => x.remove());
    // Đang cuộn lên đọc thì không kéo xuống
    if (end) box.scrollTop = box.scrollHeight;
  }

  /* ---------- Cỡ tự đổi ---------- */
  let sizeTimer: ReturnType<typeof setTimeout> | null = null;
  function arm(ms: number) { if (sizeTimer) clearTimeout(sizeTimer); sizeTimer = setTimeout(shrink, ms); }
  /** Có tiếng, có chữ mới, hay người dùng vừa bấm: đếm lại giờ thu nhỏ */
  function touch() { active = Date.now(); if (!sizeTimer) arm(limit()); }
  const limit = () => (view?.kind === 'after' ? BUSY_MS : IDLE_MS);
  function shrink() {
    sizeTimer = null;
    if (!view || size !== 'card' || chosen || !(view.kind === 'bar' || (view.kind === 'after' && view.state === 'busy'))) return;
    const left = active + limit() - Date.now();
    // Con trỏ đang ở trên, đang chờ chữ, hay đang hỏi thì chưa thu
    if (left > 0) { arm(left); return; }
    if (over || (view.kind === 'bar' && (view.end || view.warn || view.disk || view.quiet || live?.writing))) { arm(1000); return; }
    size = 'pill'; draw();
  }
  function pick(next: Size) { size = next; chosen = next !== 'card'; active = Date.now(); arm(limit()); draw(); }

  api.onShow(raw => {
    if (!isView(raw)) return;
    // Tiến trình chính gửi kèm ngôn ngữ giao diện (electron/meeting-popup.ts); thiếu thì giữ ngôn ngữ đang dùng
    const locale = (raw as { locale?: unknown }).locale;
    if (locale !== undefined) setLocale(locale);
    const theme = raw.theme === 'dark' ? 'dark' : 'light'; if (doc.documentElement.dataset.theme !== theme) { doc.documentElement.dataset.theme = theme; html = ''; }
    const was = view; view = raw;
    // Đang hiện mà đổi nội dung thì đổi tại chỗ, không chạy lại hiệu ứng hiện ra
    const enter = !el() || el()!.classList.contains('is-leaving'); if (enter) html = '';
    if (raw.kind !== was?.kind || enter) {
      // Cỡ người dùng chọn giữ qua các lần ẩn hiện trong cùng một bản ghi
      if (raw.kind !== 'bar') { size = 'card'; chosen = false; }
      if (raw.kind === 'card') { hold.take(null); lines = []; live = null; note = undefined; }
      if (enter && size === 'pill' && !chosen) size = 'card';
      active = Date.now(); arm(limit());
    } else if (raw.kind === 'after' && was.kind === 'after' && raw.state !== was.state) { size = 'card'; active = Date.now(); arm(limit()); }
    const other = raw.kind === 'bar' && raw.note !== note; if (other) { note = raw.note; hold.take(null); lines = []; }
    draw(enter); if (other) { say(false); list(); }
  });
  api.onLive?.(raw => {
    const v = raw as PopupLive; const restart = !!live && v.seconds < live.seconds; live = v;
    // Bản ghi mới: bỏ câu và cỡ của bản ghi trước
    if (restart) { size = 'card'; chosen = false; forget(); }
    if (v.mic || v.sys) touch();
    paint(); wave.beat($('[data-wave]'), v, still());
  });
  api.onLines?.(raw => {
    // Câu của bản ghi trước có thể tới muộn, sau thẻ hỏi ghi hay sau khi bản ghi mới đã chạy
    lines = Array.isArray(raw) && view?.kind !== 'card' ? (raw as PopupLine[]).filter(l => l.note === note) : [];
    if (!lines.length && hold.shown) { forget(); return; }
    newest();
  });
  api.onPlace?.(raw => {
    const p = raw as { corner?: string; panelH?: number }; const corner = p.corner || 'tr';
    root.style.setProperty('--panel-h', `${Number(p.panelH) || 600}px`);
    if (root.dataset.corner === corner) return;
    const moved = !!root.dataset.corner; root.dataset.corner = corner; const s = el();
    if (s && moved) { s.classList.remove('is-entering'); void s.offsetWidth; s.classList.add('is-entering'); }
    report();
  });
  let gone: ReturnType<typeof setTimeout> | null = null;
  api.onLeave?.(() => {
    el()?.classList.add('is-leaving'); if (sizeTimer) { clearTimeout(sizeTimer); sizeTimer = null; } setOver(false);
    // Cửa sổ ẩn rồi thì không giữ lời thoại trong trang
    if (gone) clearTimeout(gone); gone = setTimeout(() => { if (el()?.classList.contains('is-leaving')) { root.innerHTML = ''; html = ''; lines = []; view = null; } }, 400);
  });
  // Font nạp xong hay chữ xuống dòng làm tờ giấy đổi cao: báo lại khung
  if (doc.fonts?.ready) void doc.fonts.ready.then(() => { if (view) { say(false); report(); } });

  /* ---------- Rê chuột: phần trong suốt cho chuột đi qua ---------- */
  function setOver(on: boolean) { if (over === on) return; over = on; el()?.classList.toggle('is-over', on); api.hover(on); if (!on) active = Math.max(active, Date.now() - 2000); }
  doc.addEventListener('mousemove', e => { if (!drag) setOver(!!(e.target as Element | null)?.closest?.('.sheet')); });
  doc.documentElement.addEventListener('mouseleave', () => { if (!drag) setOver(false); });

  /* ---------- Kéo cửa sổ và tay nắm ---------- */
  let drag: { x: number; y: number; grip: boolean; on: boolean } | null = null; let dragged = false;
  root.addEventListener('pointerdown', e => {
    dragged = false; const at = e.target as Element; const b = at.closest('button');
    if (e.button !== 0 || !at.closest('.sheet') || at.closest('[data-lines]') || (b && !b.matches('.s-open, [data-grip]'))) return;
    drag = { x: e.screenX, y: e.screenY, grip: !!b?.matches('[data-grip]'), on: false };
  });
  doc.addEventListener('pointermove', e => {
    if (!drag || drag.grip) return;
    if (!drag.on) {
      if (Math.hypot(e.screenX - drag.x, e.screenY - drag.y) < DRAG_PX) return;
      drag.on = true; root.setPointerCapture?.(e.pointerId); el()?.classList.add('is-dragging'); api.drag?.('start', drag.x, drag.y);
    }
    api.drag?.('move', e.screenX, e.screenY);
  });
  /** click của chính lần kéo này tới ngay sau pointerup; click sau đó (cả của VoiceOver, không có pointerdown) là bấm thật */
  const wasDrag = () => { dragged = true; setTimeout(() => { dragged = false; }, 50); };
  const drop = (e: PointerEvent) => {
    const d = drag; drag = null; if (!d) return;
    if (d.on) { wasDrag(); el()?.classList.remove('is-dragging'); api.drag?.('end', e.screenX, e.screenY); return; }
    if (!d.grip) return;
    // Neo ở góc trên thì tờ giấy dài xuống dưới; ở góc dưới thì dài lên trên
    const grow = (e.screenY - d.y) * (root.dataset.corner?.[0] === 'b' ? -1 : 1);
    if (Math.abs(grow) < GRIP_PX) return;
    wasDrag(); pick(size === 'panel' ? 'card' : grow > 0 ? 'panel' : 'pill');
  };
  doc.addEventListener('pointerup', drop); doc.addEventListener('pointercancel', drop);

  root.addEventListener('click', e => {
    const b = (e.target as Element).closest<HTMLButtonElement>('button'); if (dragged) { dragged = false; return; }
    if (!b || b.disabled || !view) return;
    if (b.matches('[data-size]')) { pick('card'); return; }
    if (b.matches('[data-grip]')) { pick(size === 'panel' ? 'card' : 'panel'); return; }
    const act = b.dataset.act as PopupAction; if (!act) return;
    // Bước sau mất một lúc mới đổi nội dung: khoá nút để bấm đúp không gửi hai lần
    if (act !== 'mark' && act !== 'hide' && act !== 'warn-close') root.querySelectorAll('button').forEach(x => { x.disabled = true; });
    if (act === 'mark') { b.classList.add('is-on'); setTimeout(() => b.classList.remove('is-on'), STAY_MS); }
    api.act(act);
  });
  return { wave };
}

const api = typeof window !== 'undefined' ? (window as any).tawnyPopup as PopupApi | undefined : undefined;
const rootEl = typeof document !== 'undefined' ? document.getElementById('popup-root') : null;
// __wave: số khung sóng đã vẽ, test e2e đọc để kiểm lúc im lặng
if (api && rootEl) (window as any).__wave = mountPopup(api, rootEl).wave;
