/* =====================================================================
   Trang của cửa sổ nổi khi vào họp (#288; popup.html, cửa sổ electron/meeting-popup.ts): thẻ mời ghi và thanh ghi gọn.
   Cửa sổ chính (src/detect/index.ts) gửi dữ liệu, trang này chỉ vẽ và báo nút bấm. Cửa sổ không nhận focus nên không có phím tắt.
   ===================================================================== */
// Font, token và nút nạp bằng @import trong popup.css: không chung module CSS với trang chính,
// để Vite không tách thành chunk dùng chung làm đổi dist/index.html
import './popup.css';

import { setLocale, t } from '../i18n';
import { fmtTimer } from '../core/format';
import type { PopupAction, PopupLive, PopupView } from '../platform/bridge';

// Giống esc/icon của src/core/dom.ts, chép lại để popup không kéo theo dom.ts. Từ điển (src/i18n) thì dùng chung: Vite tách
// thành chunk chung và thêm modulepreload vào dist/index.html, không đổi hành vi
const esc = (s: unknown) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const icon = (name: string, cls = 'icon') => `<svg class="${esc(cls)}" aria-hidden="true"><use href="#i-${esc(name)}"/></svg>`;

/** window.tawnyPopup của electron/popup-preload.ts */
export interface PopupApi {
  onShow(cb: (view: unknown) => void): void;
  onLive?(cb: (v: unknown) => void): void;
  onLeave?(cb: () => void): void;
  act(action: PopupAction): void;
  hover(on: boolean): void;
  resize(height: number): void;
}

// Khoảng dưới thẻ chừa cho bóng lệch (khớp padding-bottom của .popup-body)
const PAD_BOTTOM = 14;

type Card = Extract<PopupView, { kind: 'card' }>;
type Bar = Extract<PopupView, { kind: 'bar' }>;

/** Ô chữ cái của app: không dùng logo thật. "Google Meet" → M */
const tile = (app: string) => app.replace(/^(Google|Microsoft) /, '').charAt(0).toUpperCase();

function cardHtml(c: Card) {
  const title = [c.app, c.title].filter(Boolean).join(' · ');
  const people = c.people > 1 ? ` · ${t('popup.card.people', { count: c.people })}` : '';
  const sub = c.title ? t('popup.card.calendar', { time: esc(c.start) }) + people : t('popup.card.joining');
  return `<aside class="popup-card" role="region" aria-labelledby="popup-title">
    <div class="popup-head"><span class="popup-tile" aria-hidden="true">${c.app ? esc(tile(c.app)) : icon('calendar')}</span><div class="popup-text"><strong id="popup-title" title="${esc(title)}">${esc(title)}</strong><span class="popup-sub">${sub}</span></div><button type="button" class="btn btn-icon btn-sm btn-ghost" data-act="dismiss" aria-label="${t('popup.dismiss')}">${icon('x', 'icon icon-sm')}</button></div>
    <div class="popup-actions"><button type="button" class="btn btn-sm btn-ghost" data-act="dismiss">${t('popup.dismiss')}</button><button type="button" class="btn btn-sm btn-primary" data-act="rec">${icon('mic', 'icon icon-sm')}${t('popup.record')}</button></div>
    ${c.always ? `<label class="check popup-always"><input type="checkbox" data-always><span class="box">${icon('check')}</span><span>${t('popup.always', { app: esc(c.app) })}</span></label>` : ''}
    <div class="popup-time" aria-hidden="true"><i></i></div>
  </aside>`;
}

const meter = (ch: 'mic' | 'sys', label: string, quiet = false) => `<span class="rec-meter is-${esc(ch)}${quiet ? ' is-quiet' : ''}"><span class="lvl" data-ch="${esc(ch)}" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>${label}</span>`;
/** other như recording/sources.ts: on thì có kênh Người khác; off, wait, ended thì nói rõ chỉ có giọng bạn */
function barHtml(c: Bar) {
  const solo = c.other === 'off' || c.other === 'wait' || c.other === 'ended';
  const stop = `<button type="button" class="btn btn-icon btn-sm btn-danger" data-act="stop" aria-label="${t('popup.stop')}">${icon('stop', 'icon icon-sm')}</button>`;
  return `<aside class="popup-card popup-bar" role="region" aria-labelledby="popup-title">
    <span class="popup-sub popup-name" id="popup-title" title="${esc(c.title)}">${esc(c.title)}</span>
    <div class="popup-rec"><span class="popup-dot" aria-hidden="true"></span><span class="popup-timer" data-timer>00:00</span>${meter('mic', t('recording.other.you'))}${c.other === 'on' ? meter('sys', t('recording.other.others'), c.quiet) : ''}${solo ? `<span class="popup-solo">${t('recording.other.onlyYou')}</span>` : ''}${c.end ? '' : stop}</div>
    ${c.remind && !c.end ? `<p class="popup-sub popup-remind">${icon('info', 'icon icon-sm')}<span>${t('recording.started.remind')}</span></p>` : ''}
    ${c.end ? `<div class="popup-end" role="alert"><strong>${t('popup.end.title')}</strong><span class="popup-sub">${t('popup.end.sub', { app: esc(c.end) })}</span><div class="popup-actions"><button type="button" class="btn btn-sm btn-ghost" data-act="keep">${t('popup.end.keep')}</button><button type="button" class="btn btn-sm btn-danger" data-act="stop">${icon('stop', 'icon icon-sm')}${t('popup.stop')}</button></div></div>` : ''}
  </aside>`;
}
export function popupHtml(c: PopupView) { return c.kind === 'card' ? cardHtml(c) : barHtml(c); }

const isView = (v: unknown): v is PopupView => !!v && typeof v === 'object' && ((v as PopupView).kind === 'card' || (v as PopupView).kind === 'bar');

/** Gắn trang vào API của preload: vẽ nội dung, báo chiều cao, rê chuột và nút bấm */
export function mountPopup(api: PopupApi, root: HTMLElement, doc: Document = document) {
  let shown = false;
  let live: PopupLive | null = null;
  const report = () => { if (shown && root.firstElementChild) api.resize(Math.ceil(root.getBoundingClientRect().bottom) + PAD_BOTTOM); };
  const paint = () => {
    const timer = root.querySelector('[data-timer]'); if (!live || !timer) return;
    const time = fmtTimer(live.seconds); if (timer.textContent !== time) timer.textContent = time;
    root.firstElementChild!.classList.toggle('is-paused', live.paused);
    for (const m of root.querySelectorAll<HTMLElement>('.lvl')) {
      const l = m.dataset.ch === 'sys' ? live.sys : live.mic;
      [...m.children].forEach((b, i) => { (b as HTMLElement).style.transform = `scaleY(${Math.max(0.15, Math.min(1, l * [0.6, 0.9, 1, 0.85, 0.65][i] + 0.12))})`; });
    }
  };

  api.onShow(raw => {
    if (!isView(raw)) return;
    // Tiến trình chính gửi kèm ngôn ngữ giao diện (electron/meeting-popup.ts); thiếu thì giữ ngôn ngữ đang dùng
    const locale = (raw as { locale?: unknown }).locale;
    if (locale !== undefined) setLocale(locale);
    doc.documentElement.dataset.theme = raw.theme === 'dark' ? 'dark' : 'light';
    // Đang hiện mà đổi nội dung (thẻ thành thanh ghi, thêm câu hỏi kết thúc): đổi tại chỗ, không chạy lại hiệu ứng trượt vào
    const inPlace = !!root.firstElementChild && !root.firstElementChild.classList.contains('is-leaving');
    root.innerHTML = popupHtml(raw);
    root.firstElementChild!.classList.toggle('is-in-place', inPlace);
    shown = true;
    paint(); report();
  });
  api.onLive?.(v => { live = v as PopupLive; paint(); });
  api.onLeave?.(() => { root.firstElementChild?.classList.add('is-leaving'); });
  // Font nạp xong hay chữ xuống dòng làm thẻ đổi cao: báo lại để cửa sổ vừa khít
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(report).observe(root);

  root.addEventListener('click', e => {
    const b = (e.target as Element).closest<HTMLButtonElement>('[data-act]');
    if (!b || !shown || b.disabled) return;
    const act = b.dataset.act as PopupAction;
    // Ghi lại và Dừng ghi mất một lúc mới đổi nội dung: khoá nút để bấm đúp không gửi hai lần
    if (act === 'rec' || act === 'stop') root.querySelectorAll('button').forEach(x => { x.disabled = true; });
    api.act(act);
  });
  root.addEventListener('change', e => { const c = e.target as HTMLInputElement; if (c.matches('[data-always]')) api.act(c.checked ? 'always' : 'ask'); });
  // Vạch thời gian của thẻ đứng khi rê chuột và chạy lại từ đầu khi rời ra, như hẹn giờ ở tiến trình chính
  const hover = (on: boolean) => { root.firstElementChild?.classList.toggle('is-held', on); api.hover(on); };
  root.addEventListener('mouseenter', () => hover(true));
  root.addEventListener('mouseleave', () => hover(false));
}

const api = typeof window !== 'undefined' ? (window as any).tawnyPopup as PopupApi | undefined : undefined;
const rootEl = typeof document !== 'undefined' ? document.getElementById('popup-root') : null;
if (api && rootEl) mountPopup(api, rootEl);
