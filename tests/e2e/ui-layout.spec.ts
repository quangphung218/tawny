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

test('#175 nhãn ngôn ngữ của lời thoại whisper không bị cắt ở 1280×820', async ({ page }) => {
  const prep = 'const n=s.notes[0]; n.tsource="whisper-local"; n.whisper={at:1,model:"base",seconds:3,lang:"en",auto:true}; n.audio={id:"a-x",mime:"audio/wav",size:1000,duration:30,createdAt:1};';
  for (const lang of ['en', 'vi']) {
    await openApp(page, '#/home', { width: 1280, height: 820 }, lang, prep);
    const id = await page.evaluate(k => JSON.parse(localStorage.getItem(k)!).notes[0].id, STORE_KEY);
    await page.evaluate(i => { location.hash = '#/note/' + i; }, id);
    const label = page.locator('.t-lang .od-truncate');
    await expect(label).toBeVisible();
    await expect(page.locator('.t-lang .btn')).toBeVisible();
    for (const sel of ['.t-lang .od-truncate', '.t-source .od-truncate']) {
      const w = await page.locator(sel).evaluate(el => [el.scrollWidth, el.clientWidth]);
      expect(w[0], `${lang} ${sel}`).toBeLessThanOrEqual(w[1]);
    }
  }
});
