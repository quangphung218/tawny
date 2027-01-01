import { type Page } from '@playwright/test';
import { settleView } from './frames';

/* Phần chung của focus-sweep.spec.ts (#243) và clip-sweep.spec.ts (#244): các màn chính, hai cỡ cửa sổ, mở app như
   người dùng đã làm quen, chờ font và chuyển động xong. */
export const STORE_KEY = 'tawny-v1';
export const SCREENS = ['#/home', '#/notes', '#/note/n-standup-0210', '#/tasks', '#/person/leo%20garcia', '#/recordings', '#/settings/ai', '#/settings'];
export const SIZES = [{ width: 1280, height: 820 }, { width: 360, height: 560 }];

/** Ngoại lệ trong file *.allow.json: `id` là chuỗi spec in ra cho phần tử, `screen`/`width` thu hẹp phạm vi (bỏ trống là mọi màn, mọi cỡ). */
export type Allow = { id: string; screen?: string; width?: number; reason: string; issue?: number };
export const allowed = (list: Allow[], id: string, screen: string, width: number) =>
  list.some(a => a.id === id && (!a.screen || a.screen === screen) && (!a.width || a.width === width));

export type OpenOpts = { size: { width: number; height: number }; theme?: 'light' | 'dark'; lang?: 'en' | 'vi'; /** chạy trên state `s` trước khi tải lại */ prep?: string; /** trang đã mở app: xoá dữ liệu cũ trước */ fresh?: boolean };

export async function openScreen(page: Page, hash: string, o: OpenOpts) {
  await page.setViewportSize(o.size);
  await page.emulateMedia({ colorScheme: o.theme || 'light', reducedMotion: 'reduce' });
  await page.clock.setFixedTime(new Date('2026-10-02T13:45:00'));
  // SpeechRecognition.available({ processLocally }) làm renderer Chromium headless crash (xem a11y.spec.ts)
  await page.addInitScript(() => {
    const w = window as any;
    for (const C of [w.SpeechRecognition, w.webkitSpeechRecognition]) if (C) Object.defineProperty(C, 'available', { value: undefined, configurable: true });
  });
  await page.goto('/#/home');
  if (o.fresh) { await page.evaluate(() => localStorage.clear()); await page.reload(); }
  await page.waitForFunction(k => !!localStorage.getItem(k), STORE_KEY);
  await page.evaluate(([k, lang, prep]) => {
    const s = JSON.parse(localStorage.getItem(k as string)!);
    s.settings.onboarded = true;
    if (lang) s.settings.uiLang = lang;
    if (prep) new Function('s', prep)(s);
    localStorage.setItem(k as string, JSON.stringify(s));
  }, [STORE_KEY, o.lang || '', o.prep || ''] as const);
  // Không đổi hash trong app đang mở: nó còn giữ dữ liệu cũ và có thể tự chuyển sang màn khác trước khi kịp tải lại
  await page.evaluate(h => history.replaceState(null, '', '/' + h), hash);
  await page.reload();
  await ready(page);
}
/** Đổi màn trong app đang mở. App vẽ ngay trong hashchange; đang ở đúng màn đó thì qua Trang chủ để màn được dựng mới */
export async function goScreen(page: Page, hash: string) {
  await page.evaluate(async to => {
    const go = (h: string) => new Promise(r => { addEventListener('hashchange', r, { once: true }); location.hash = h; });
    if (location.hash === to) await go(to === '#/home' ? '#/tasks' : '#/home'); await go(to);
  }, hash);
  await ready(page);
}
async function ready(page: Page) {
  await page.locator('#view .screen, #view .editor, #onboard-root .onboard-card').first().waitFor();
  await page.evaluate(() => document.fonts.ready);
  await settleView(page);
}
