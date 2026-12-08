import { expect, test, type Page } from '@playwright/test';

/* #169 focus không bị thanh dính che, #170 khoảng dưới khung Hỏi, #172 bố cục và chữ còn sót sau #139, #175 nhãn ngôn ngữ lời thoại.
   Cửa sổ desktop trên macOS có thanh cuộn dọc cổ điển 15px: khổ 345px ở đây là phần còn lại của cửa sổ 360px. */
const STORE_KEY = 'tawny-v1';

async function openApp(page: Page, hash: string, viewport: { width: number; height: number }, lang = 'en', prep = '') {
  await page.setViewportSize(viewport);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  // SpeechRecognition.available({ processLocally }) làm renderer Chromium headless crash (xem parity.spec.ts).
  await page.addInitScript(() => {
    const w = window as any;
    for (const C of [w.SpeechRecognition, w.webkitSpeechRecognition]) if (C) Object.defineProperty(C, 'available', { value: undefined, configurable: true });
  });
  await page.goto('/#/home');
  await page.waitForFunction(k => !!localStorage.getItem(k), STORE_KEY);
  await page.evaluate(([k, l, p]) => {
    const s = JSON.parse(localStorage.getItem(k)!); s.settings.onboarded = true; s.settings.uiLang = l;
    if (p) new Function('s', p)(s);
    localStorage.setItem(k, JSON.stringify(s));
  }, [STORE_KEY, lang, prep]);
  await page.reload();
  await page.evaluate(h => { location.hash = h; }, hash);
  await page.locator('#view .screen').first().waitFor();
}
const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test('#170 khung Hỏi nhiều cuộc họp cách phần dưới như thẻ thống kê cách khung Hỏi', async ({ page }) => {
  for (const width of [360, 1280]) {
    await openApp(page, '#/home', { width, height: 820 });
    const g = await page.evaluate(() => {
      const ask = document.querySelector('.ask-box')!.getBoundingClientRect(); const grid = document.querySelector('.home-grid')!.getBoundingClientRect();
      const stats = document.querySelector('.stats')!.getBoundingClientRect();
      return { below: grid.top - ask.bottom, above: ask.top - stats.bottom };
    });
    expect(g.below, `khổ ${width}`).toBeGreaterThanOrEqual(24);
    expect(Math.abs(g.below - g.above), `khổ ${width}`).toBeLessThanOrEqual(1);
  }
});

