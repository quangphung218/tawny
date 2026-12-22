import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import { en } from './i18n/en.js';
import { vi } from './i18n/vi.js';

/* Ngôn ngữ giao diện của tiến trình chính: menu menubar, hộp thoại, thông báo lỗi gửi về renderer.
   Renderer báo ngôn ngữ qua tawny:set-locale (main.ts) lúc khởi động và mỗi lần đổi; giá trị lưu ở userData/ui-locale.json
   để hộp thoại hiện trước khi renderer báo (crash lúc mở app) vẫn đúng ngôn ngữ. Thiếu file (lần mở đầu) hay giá trị lạ thì
   theo ngôn ngữ của máy (#318), cùng luật với systemLocale() ở src/i18n/index.ts.
   File đọc lười lần đầu cần, mọi chỗ gọi app bọc try: test không có Electron (trayModel, shortcut) vẫn import được. */

export type MainLocale = 'en' | 'vi';
export type MainKey = keyof typeof en;
/** Tên sản phẩm hiển thị */
export const APP_NAME = 'Tawny';

const DICTS: Record<MainLocale, Record<MainKey, string>> = { en, vi };
const FILE = 'ui-locale.json';

let current: MainLocale | null = null;
// Giá trị đang có trong file, để không ghi lại khi không đổi
let stored: MainLocale | null = null;
const listeners = new Set<(l: MainLocale) => void>();

export const isMainLocale = (v: unknown): v is MainLocale => v === 'en' || v === 'vi';

function localeFile(): string | null {
  try { return path.join(app.getPath('userData'), FILE); } catch { return null; }
}

function readStored(): MainLocale | null {
  const f = localeFile(); if (!f) return null;
  try { const v = JSON.parse(readFileSync(f, 'utf8'))?.locale; return isMainLocale(v) ? v : null; } catch { return null; }
}

/** Máy tiếng Việt thì Tiếng Việt, máy khác thì English; null khi app chưa ready (app.getLocale() trả rỗng) */
function systemLocale(): MainLocale | null {
  try { const l = app.getLocale(); return l ? (/^vi(-|$)/i.test(l) ? 'vi' : 'en') : null; } catch { return null; }
}

export function getMainLocale(): MainLocale {
  if (current === null) { stored = readStored(); current = stored ?? systemLocale(); }
  return current ?? 'en';
}

/** Renderer báo ngôn ngữ: giá trị lạ thì bỏ qua. Lưu file nếu khác giá trị đã lưu; đổi thì báo các nơi đăng ký */
export function setMainLocale(l: unknown): boolean {
  if (!isMainLocale(l)) return false;
  const changed = l !== getMainLocale();
  current = l;
  if (stored !== l) {
    const f = localeFile();
    if (f) try { writeFileSync(f, JSON.stringify({ locale: l })); stored = l; } catch { /* không ghi được thì lần mở sau theo ngôn ngữ của máy */ }
  }
  if (changed) listeners.forEach(fn => fn(l));
  return changed;
}

export function onMainLocaleChange(fn: (l: MainLocale) => void) { listeners.add(fn); return () => listeners.delete(fn); }

/** Chuỗi của key theo ngôn ngữ đang dùng; {name} thay bằng params.name */
export function t(key: MainKey, params?: Record<string, string | number>): string {
  const msg = DICTS[getMainLocale()][key] ?? en[key] ?? key;
  return params ? msg.replace(/\{(\w+)\}/g, (m, k: string) => (k in params ? String(params[k]) : m)) : msg;
}
