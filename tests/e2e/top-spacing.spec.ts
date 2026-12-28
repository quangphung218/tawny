import { expect, test, type Page } from '@playwright/test';
import { firstBoxGap, firstTextGap, MIN_GAP } from './top-gap';

/* #214: chữ đầu tiên của mỗi màn chính cách đỉnh vùng nội dung (.main) từ 24px trở lên.
   Khổ ≥1024px bỏ đệm trên của .screen; các màn bù bằng .screen-head hay .editor (var(--s6)), Trang chủ có đệm của vùng màu (screen-home.css).
   Cách đo: tests/e2e/top-gap.ts. Ghi chú đang ghi âm: tests/e2e/recording/status-live.spec.ts. */
const STORE_KEY = 'tawny-v1';

async function openApp(page: Page, viewport: { width: number; height: number }, theme: string, sample: boolean) {
  await page.setViewportSize(viewport);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  // SpeechRecognition.available({ processLocally }) làm renderer Chromium headless crash (xem parity.spec.ts).
  await page.addInitScript(() => {
    const w = window as any;
    for (const C of [w.SpeechRecognition, w.webkitSpeechRecognition]) if (C) Object.defineProperty(C, 'available', { value: undefined, configurable: true });
  });
  await page.goto('/#/home');
  await page.waitForFunction(k => !!localStorage.getItem(k), STORE_KEY);
  await page.evaluate(([k, th, smp]) => {
    const s = JSON.parse(localStorage.getItem(k as string)!);
    s.settings.onboarded = true; s.settings.theme = th;
    // firstRun có thì Trang chủ hiện dải dữ liệu mẫu ở đầu màn (comment của #214: dải này cũng sát mép trên)
    if (smp) s.settings.firstRun = { done: {} }; else delete s.settings.firstRun;
    localStorage.setItem(k as string, JSON.stringify(s));
  }, [STORE_KEY, theme, sample] as const);
  await page.reload();
  await page.locator('#view .screen').first().waitFor();
}

async function go(page: Page, hash: string) {
  await page.evaluate(h => { location.hash = h; }, hash);
  await page.locator('#view .screen').first().waitFor();
  await page.evaluate(() => { (document.querySelector('.main') as HTMLElement).scrollTop = 0; });
}

const SIZES = [{ width: 1280, height: 820 }, { width: 1024, height: 700 }];
for (const vp of SIZES) for (const theme of ['light', 'dark']) {
  test(`#214 ${vp.width}×${vp.height} ${theme}: chữ đầu tiên của mỗi màn chính cách đỉnh vùng nội dung ≥ ${MIN_GAP}px`, async ({ page }) => {
    await openApp(page, vp, theme, true);
    expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe(theme);
    const noteHref = await (async () => { await go(page, '#/notes'); return page.locator('.note-row').first().getAttribute('href'); })();
    expect(noteHref).toMatch(/^#\/note\//);
    const screens: [string, string][] = [['Trang chủ (có dải mẫu)', '#/home'], ['Ghi chú', '#/notes'], ['Việc cần làm', '#/tasks'], ['Trang của một người', '#/person/leo%20garcia'], ['Cài đặt', '#/settings'], ['Ghi chú đang mở', noteHref!]];
    const bad: string[] = [];
    for (const [name, hash] of screens) {
      await go(page, hash);
      const r = await firstTextGap(page);
      expect(r, name).not.toBeNull();
      if (r!.gap < MIN_GAP) bad.push(`${name}: "${r!.text}" ở ${r!.gap.toFixed(1)}px`);
    }
    // Trang chủ không có dải mẫu: hàng ngày tháng là chữ đầu tiên
    await openApp(page, vp, theme, false);
    await go(page, '#/home');
    await expect(page.locator('.home-strip:not([hidden])')).toHaveCount(0);
    const r = await firstTextGap(page);
    if (r!.gap < MIN_GAP) bad.push(`Trang chủ (không dải mẫu): "${r!.text}" ở ${r!.gap.toFixed(1)}px`);
    expect(bad).toEqual([]);
  });
}

for (const vp of SIZES) for (const theme of ['light', 'dark']) {
  test(`#311 ${vp.width}×${vp.height} ${theme}: khung Không tìm thấy ghi chú cách đỉnh vùng nội dung ≥ ${MIN_GAP}px`, async ({ page }) => {
    await openApp(page, vp, theme, false);
    await go(page, '#/note/khong-co');
    await expect(page.locator('#view .empty h3')).toHaveText('Note not found');
    expect(await firstBoxGap(page)).toBeGreaterThanOrEqual(MIN_GAP);
  });
}
