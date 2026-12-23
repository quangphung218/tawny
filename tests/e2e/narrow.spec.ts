import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';

/* #139: cửa sổ desktop hẹp tới 360 px (minWidth trong electron/main.ts). Ở 360–520 px: không cuộn ngang cả trang,
   không nút nào bị cắt, nhãn thanh điều hướng dưới một dòng, axe không báo vi phạm, cả English và tiếng Việt, sáng và tối. */
const STORE_KEY = 'tawny-v1';
const AXE = createRequire(import.meta.url).resolve('axe-core/axe.min.js');
const SCREENS = ['#/home', '#/notes', '#/note/n-standup-0210', '#/tasks', '#/person/leo%20garcia', '#/recordings', '#/settings/ai', '#/settings'];
// 60 ký tự, không dấu cách (đường dẫn kiểu Windows, Linux)
const LONG_DIR = 'C:\\Users\\nguyenvana\\AppData\\Roaming\\Tawny\\models\\whisper\\x';

type Opts = { lang: 'en' | 'vi'; theme?: 'light' | 'dark'; width: number; models?: boolean };

async function open(page: Page, hash: string, o: Opts) {
  await page.setViewportSize({ width: o.width, height: 640 });
  await page.emulateMedia({ colorScheme: o.theme || 'light', reducedMotion: 'reduce' });
  // SpeechRecognition.available({ processLocally }) làm renderer Chromium headless crash (xem parity.spec.ts).
  await page.addInitScript(() => {
    const w = window as any;
    for (const C of [w.SpeechRecognition, w.webkitSpeechRecognition]) if (C) Object.defineProperty(C, 'available', { value: undefined, configurable: true });
  });
  if (o.models) {
    // Bản desktop giả: bảng model whisper (#56) với thư mục model dài không có dấu cách
    await page.addInitScript(dir => {
      const row = (id: string, q: number) => ({ id, file: `ggml-${id}.bin`, sizeMB: 466, quality: q, speed: 6 - q, state: 'none', have: 0, total: 0, active: false });
      const list = { models: [row('small', 3), row('medium', 4), row('large-v3-turbo', 5)], bundled: null, free: 52e9, dir, ready: false };
      (window as any).tawny = {
        platform: 'win32', whisper: { endpoint: 'http://127.0.0.1:9/inference' }, askMicrophone: async () => true,
        whisperModels: { list: async () => list, download: async () => list, pause: async () => list, cancel: async () => list,
          remove: async () => ({ result: 'ok', list }), use: async () => ({ result: 'ok', list }), onProgress() {} },
      };
    }, LONG_DIR);
  }
  await page.goto('/#/home');
  await page.waitForFunction(k => !!localStorage.getItem(k), STORE_KEY);
  await page.evaluate(([k, lang, models]) => {
    const s = JSON.parse(localStorage.getItem(k as string)!);
    s.settings.onboarded = true; s.settings.uiLang = lang;
    if (models) { s.settings.ai ||= { stt: { provider: 'browser', model: '', key: '', endpoint: '' } }; s.settings.ai.stt.provider = 'local-stt'; }
    localStorage.setItem(k as string, JSON.stringify(s));
  }, [STORE_KEY, o.lang, !!o.models] as const);
  await page.goto('/' + hash);
  await page.reload();
  await page.locator('#view .screen').first().waitFor();
  await page.waitForTimeout(300);
}

/** Phần trang tràn ra ngoài khung nhìn theo chiều ngang (px) */
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

for (const width of [360, 400, 440, 480]) {
  test(`AI models: the model table does not push the page sideways at ${width} px`, async ({ page }) => {
    await open(page, '#/settings/ai', { lang: 'en', width, models: true });
    const dl = page.locator('#wm-table [data-action="wm-download"]');
    await expect(dl).toHaveCount(3);
    // #281: thư mục model không còn hiện trong bảng
    await expect(page.locator('#wm-table')).not.toContainText(LONG_DIR);
    expect(await overflow(page)).toBe(0);
    // Tab tới nút trong bảng: trình duyệt cuộn nút vào khung nhìn, trang không được lệch sang trái
    await dl.last().focus();
    expect(await page.evaluate(() => [window.scrollX, document.querySelector('.topbar')!.getBoundingClientRect().left])).toEqual([0, 0]);
    for (const b of await dl.all()) {
      const r = (await b.boundingBox())!;
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.x + r.width).toBeLessThanOrEqual(width);
    }
  });
}

for (const lang of ['en', 'vi'] as const) {
  test(`Home: the header button, next-meeting button and section links are fully visible at 360 px (${lang})`, async ({ page }) => {
    await open(page, '#/home', { lang, width: 360 });
    await expect(page.locator('.home-head [data-action="new-rec"]')).toBeVisible();
    const out = await page.evaluate(() => {
      const view = document.querySelector('#view')!.getBoundingClientRect();
      return Array.from(document.querySelectorAll<HTMLElement>('#view .home-head .btn, #view .next-strip .btn, #view .section-title a, #view .section-title .link-btn')).map(b => {
        const r = b.getBoundingClientRect();
        return { label: b.textContent, clipped: r.left < view.left || r.right > view.right || b.scrollWidth > b.clientWidth };
      });
    });
    // Ghi âm ngay luôn có; Hôm nay, Gần đây và Việc cần làm có link ở tiêu đề
    expect(out.length).toBeGreaterThanOrEqual(3);
    expect(out.filter(x => x.clipped)).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  });
}

test('Bottom nav: every label sits on one line at 360 px in Vietnamese', async ({ page }) => {
  await open(page, '#/home', { lang: 'vi', width: 360 });
  await expect(page.locator('#bottom-nav .bn-item')).toHaveCount(4); // #189: Trang chủ, Ghi chú, Việc cần làm, Cài đặt
  const out = await page.evaluate(() => Array.from(document.querySelectorAll<HTMLElement>('#bottom-nav .bn-item > span')).map(s => {
    const lh = parseFloat(getComputedStyle(s).lineHeight); const item = s.parentElement!.getBoundingClientRect(); const r = s.getBoundingClientRect();
    return { label: s.textContent, lines: Math.round(r.height / lh), fits: r.left >= item.left && r.right <= item.right };
  }));
  expect(out.map(x => x.label)).toContain('Trang chủ');
  expect(out.filter(x => x.lines !== 1 || !x.fits)).toEqual([]);
});

for (const lang of ['en', 'vi'] as const) {
  for (const theme of ['light', 'dark'] as const) {
    for (const hash of SCREENS) {
      test(`360 px ${lang} ${theme}: ${hash.slice(2)} has no page overflow and no axe violations`, async ({ page }) => {
        await open(page, hash, { lang, theme, width: 360 });
        expect(await overflow(page)).toBe(0);
        await page.addScriptTag({ path: AXE });
        const found = await page.evaluate(async () => {
          const r = await (window as any).axe.run(document, { resultTypes: ['violations'] });
          return r.violations.map((v: any) => `${v.impact} ${v.id}: ${v.nodes.map((n: any) => n.target.join(' ')).join(', ')}`);
        });
        expect(found).toEqual([]);
      });
    }
  }
}
