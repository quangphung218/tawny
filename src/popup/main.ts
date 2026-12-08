/* =====================================================================
   Trang popup nổi mời ghi âm khi phát hiện cuộc họp (popup.html, cửa sổ electron/meeting-popup.ts).
   Nội dung giống thẻ phát hiện họp trong app (renderDetect, src/detect/index.ts).
   ===================================================================== */
// Font, token và nút nạp bằng @import trong popup.css: không chung module CSS với trang chính,
// để Vite không tách thành chunk dùng chung làm đổi dist/index.html
import './popup.css';

import { setLocale, t } from '../i18n';
import type { PopupAction, PopupCard } from '../platform/bridge';

// Giống esc/icon của src/core/dom.ts, chép lại để popup không kéo theo dom.ts. Từ điển (src/i18n) thì dùng chung: Vite tách
// thành chunk chung và thêm modulepreload vào dist/index.html, không đổi hành vi
const esc = (s: unknown) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const icon = (name: string, cls = 'icon') => `<svg class="${esc(cls)}" aria-hidden="true"><use href="#i-${esc(name)}"/></svg>`;

/** window.tawnyPopup của electron/popup-preload.ts */
export interface PopupApi {
  onShow(cb: (card: unknown) => void): void;
  onLeave?(cb: () => void): void;
  act(action: PopupAction): void;
  hover(on: boolean): void;
  resize(height: number): void;
}

// Khoảng dưới thẻ chừa cho bóng lệch (khớp padding-bottom của .popup-body)
const PAD_BOTTOM = 14;

export function popupHtml(c: PopupCard) {
  let title, sub, ic, mute = '';
  if (c.kind === 'cal') {
    title = t('popup.cal.title', { title: esc(c.title) });
    sub = c.left > 0 ? t('popup.cal.startLeft', { time: esc(c.start), count: c.left }) : t('popup.cal.start', { time: esc(c.start) });
    ic = 'calendar';
  } else {
    title = t('popup.app.title', { app: esc(c.app) }); sub = t('popup.app.sub'); ic = 'mic';
    mute = `<button type="button" class="btn btn-sm btn-ghost popup-mute" data-act="mute">${t('popup.app.mute', { app: esc(c.short || c.app) })}</button>`;
  }
  return `<aside class="popup-card" role="region" aria-labelledby="popup-title">
    <div class="popup-head"><span class="popup-icon" aria-hidden="true">${icon(ic)}</span><div class="popup-text"><strong id="popup-title">${title}</strong><span class="small muted">${sub}</span></div></div>
    ${c.consent ? `<p class="small popup-consent">${icon('info', 'icon icon-sm')}<span>${t('popup.consent')}</span></p>` : ''}
    <div class="popup-actions"><button type="button" class="btn btn-sm btn-ghost" data-act="dismiss">${t('popup.dismiss')}</button>${mute}<button type="button" class="btn btn-sm btn-primary" data-act="rec">${icon('mic', 'icon icon-sm')}${t('popup.record')}</button></div>
  </aside>`;
}

const isCard = (v: unknown): v is PopupCard => !!v && typeof v === 'object' && ((v as PopupCard).kind === 'app' || (v as PopupCard).kind === 'cal');

/** Gắn trang vào API của preload: vẽ thẻ, báo chiều cao, rê chuột, nút bấm và phím Enter/Esc */
export function mountPopup(api: PopupApi, root: HTMLElement, doc: Document = document) {
  let shown = false;
  const report = () => { if (shown && root.firstElementChild) api.resize(Math.ceil(root.getBoundingClientRect().bottom) + PAD_BOTTOM); };
  const act = (a: PopupAction) => { if (shown) api.act(a); };

  api.onShow(raw => {
    if (!isCard(raw)) return;
    // Tiến trình chính gửi kèm ngôn ngữ giao diện (electron/meeting-popup.ts); thiếu thì giữ ngôn ngữ đang dùng
    const locale = (raw as { locale?: unknown }).locale;
    if (locale !== undefined) setLocale(locale);
    doc.documentElement.dataset.theme = raw.theme === 'dark' ? 'dark' : 'light';
    root.innerHTML = popupHtml(raw);
    shown = true;
    report();
  });
  api.onLeave?.(() => { root.firstElementChild?.classList.add('is-leaving'); });
  // Font nạp xong hay chữ xuống dòng làm thẻ đổi cao: báo lại để cửa sổ vừa khít
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(report).observe(root);

  root.addEventListener('click', e => {
    const b = (e.target as Element).closest<HTMLElement>('[data-act]');
    if (b) act(b.dataset.act as PopupAction);
  });
  root.addEventListener('mouseenter', () => api.hover(true));
  root.addEventListener('mouseleave', () => api.hover(false));
  doc.addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.preventDefault(); act('dismiss'); return; }
    // Enter trên một nút đang focus thì để nút đó tự xử lý
    if (e.key === 'Enter' && !(e.target as Element)?.closest?.('button')) { e.preventDefault(); act('rec'); }
  });
}

const api = typeof window !== 'undefined' ? (window as any).tawnyPopup as PopupApi | undefined : undefined;
const rootEl = typeof document !== 'undefined' ? document.getElementById('popup-root') : null;
if (api && rootEl) mountPopup(api, rootEl);
