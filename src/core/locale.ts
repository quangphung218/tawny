import { save } from '../data/save';
import { APP_NAME, getLocale, isLocale, onLocaleChange, setLocale, t, type Locale } from '../i18n';
import { bridge } from '../platform/bridge';
import { render } from '../router';
import { state } from './state';

/* ---------- Đổi ngôn ngữ giao diện (Cài đặt › Language) ----------
   Lưu vào settings.uiLang, đổi locale, vẽ lại toàn app (render() so khác DOM nên ô đang gõ ở màn Cài đặt giữ chữ),
   báo tiến trình chính để menubar, popup họp và hộp thoại đổi theo. */
export function changeUiLang(l: string) {
  if (!isLocale(l)) return;
  state.settings.uiLang = l; save();
  setLocale(l);
}

/** Phần tĩnh của index.html (tiêu đề trang, nút ở thanh trên di động): data-i18n / data-i18n-label giữ key */
export function applyDocText() {
  if (typeof document === 'undefined') return;
  document.title = t('shell.docTitle', { app: APP_NAME });
  document.querySelectorAll<HTMLElement>('[data-i18n]').forEach(el => { el.textContent = t(el.dataset.i18n as any, { app: APP_NAME }); });
  document.querySelectorAll<HTMLElement>('[data-i18n-label]').forEach(el => { el.setAttribute('aria-label', t(el.dataset.i18nLabel as any, { app: APP_NAME })); });
}

/** Báo ngôn ngữ cho tiến trình chính (bản desktop) */
function tellMain(l: Locale) { bridge()?.locale?.set(l); }

/** Gọi một lần lúc khởi động: áp chữ tĩnh, báo tiến trình chính, rồi theo dõi mỗi lần đổi */
export function initLocale() {
  applyDocText(); tellMain(getLocale());
  onLocaleChange(l => { applyDocText(); tellMain(l); render(); });
}
