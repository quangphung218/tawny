import { en } from './en';
import { formatMessage, type Params } from './format';
import type { Dict, Key, Locale } from './types';
import { vi } from './vi';

export type { Key, Locale, Params };

/* ---------- Ngôn ngữ giao diện ----------
   Chữ giao diện nằm ở src/i18n/en/<vùng>.ts (nguồn) và src/i18n/vi/<vùng>.ts. Gọi t('<vùng>.<key>', { tham số }).
   Ngôn ngữ đang dùng lấy từ state.settings.uiLang (data/store.ts load() gọi setLocale), mặc định English. Cài mới: systemLocale() (#318).
   Module này không import state để store dùng được lúc load().

   t() KHÔNG escape tham số. Chuỗi trả về dùng cả ở chỗ không phải HTML (textContent, aria qua setAttribute,
   document.title, prompt gửi model); escape sẵn sẽ hỏng chữ ở đó và escape hai lần ở chỗ đã esc(). Chỗ dựng HTML
   bọc esc() quanh giá trị đến từ người dùng hay máy khác, như trước: t('x.y', { name: esc(n.name) }).
   tests/unit/toast-escape.test.ts quét tham số của t() trong src/. */

export const LOCALES: Locale[] = ['en', 'vi'];
/** Tên ngôn ngữ viết bằng chính ngôn ngữ đó, giống nhau ở mọi giao diện */
export const LANGUAGE_NAMES: Record<Locale, string> = { en: 'English', vi: 'Tiếng Việt' };
/** Tên sản phẩm hiển thị */
export const APP_NAME = 'Tawny';

const DICTS: Record<Locale, Dict> = { en, vi };
/** Locale BCP 47 cho Intl */
const INTL: Record<Locale, string> = { en: 'en-US', vi: 'vi-VN' };

let current: Locale = 'en';
const listeners = new Set<(l: Locale) => void>();

export function isLocale(v: unknown): v is Locale { return v === 'en' || v === 'vi'; }
export function getLocale(): Locale { return current; }
/** Ngôn ngữ của máy, chỉ dùng cho bản cài mới (#318): máy tiếng Việt thì Tiếng Việt, máy khác thì English.
    Bản desktop: navigator.language cùng ngôn ngữ với app.getLocale() của tiến trình chính (electron/i18n.ts). */
export function systemLocale(): Locale { return typeof navigator !== 'undefined' && /^vi(-|$)/i.test(navigator.language || '') ? 'vi' : 'en'; }
export function intlLocale(l: Locale = current): string { return INTL[l]; }

/** Đổi ngôn ngữ giao diện: cập nhật <html lang> rồi báo các nơi đăng ký. Giá trị lạ thì về English. */
export function setLocale(l: unknown) {
  const next: Locale = isLocale(l) ? l : 'en';
  const changed = next !== current; current = next;
  if (typeof document !== 'undefined') document.documentElement.lang = next;
  if (changed) listeners.forEach(f => f(next));
}
export function onLocaleChange(f: (l: Locale) => void) { listeners.add(f); return () => listeners.delete(f); }

/** Chuỗi của key theo ngôn ngữ đang dùng */
export function t(key: Key, params?: Params): string { return tIn(current, key, params); }

/** Chuỗi của key theo một ngôn ngữ cho trước (prompt theo ngôn ngữ cuộc họp, test) */
export function tIn(locale: Locale, key: Key, params?: Params): string {
  const dot = key.indexOf('.');
  const area = key.slice(0, dot); const k = key.slice(dot + 1);
  const msg: string | undefined = (DICTS[locale] as any)[area]?.[k] ?? (DICTS.en as any)[area]?.[k];
  return msg === undefined ? key : formatMessage(msg, params, INTL[locale]);
}

/** Mọi chuỗi của một key ở mọi ngôn ngữ, để nhận ra giá trị mặc định đã lưu ở ngôn ngữ khác */
export function allLocales(key: Key): string[] { return LOCALES.map(l => tIn(l, key)); }
