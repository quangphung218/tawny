import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';
import { booking, BOOKING, openNote } from './meeting';

/* #394: công tắc Câu gốc của quyết định. Nội dung của từng nơi nhận: tests/unit/quote-out.test.ts */
test.use({ viewport: { width: 1280, height: 820 } });
const panel = (page: Page) => page.locator('#send-panel');
const openParts = async (page: Page) => { await page.locator('.toolbar [data-action="open-share"]').click(); await page.locator('.menu [data-action="share-parts"]').click(); await expect(panel(page)).toBeVisible(); };
const flip = (page: Page) => panel(page).locator('label.switch', { has: page.locator('[name="quotes"]') }).click();
const save = async (page: Page) => { const [dl] = await Promise.all([page.waitForEvent('download'), panel(page).locator('[data-save="html"]').click()]); return readFileSync((await dl.path())!, 'utf8'); };
const opacity = (page: Page, sel: string) => page.locator(sel).first().evaluate(async el => { await Promise.all(document.getAnimations().map(a => a.finished.catch(() => {}))); let o = 1; for (let e: Element | null = el; e; e = e.parentElement) o *= Number(getComputedStyle(e).opacity); return Math.round(o * 100) / 100; });

test('công tắc tắt sẵn, câu gốc mờ và không có trong trang; bật thì câu sáng và có trong trang; lần sau lại tắt', async ({ page }) => {
  await openNote(page, booking()); await openParts(page); const box = panel(page).getByRole('checkbox', { name: 'Câu gốc của quyết định' }); await expect(box).not.toBeChecked();
  expect(await opacity(page, '.decided .quote-said')).toBeLessThan(.5); expect(await opacity(page, '.decided .dec-text')).toBe(1); expect(await save(page)).not.toContain(BOOKING[12]![1]);
  await openParts(page); await flip(page); await expect(box).toBeChecked(); expect(await opacity(page, '.decided .quote-said')).toBe(1); expect(await opacity(page, '.dec-note')).toBeLessThan(.5);
  const html = await save(page); for (const i of [6, 12, 17]) expect(html).toContain(BOOKING[i]![1]); await openParts(page); await expect(box).not.toBeChecked();
});

for (const [width, scheme] of [[1100, 'light'], [1100, 'dark'], [360, 'light'], [360, 'dark']] as const) test(`trang có câu gốc ở ${width} px, ${scheme}: đọc được, không tràn, không lỗi axe`, async ({ page }) => {
  await openNote(page, booking()); await openParts(page); await flip(page); const html = await save(page);
  await page.emulateMedia({ colorScheme: scheme }); await page.setViewportSize({ width, height: 900 }); await page.setContent(html.replace(/<meta http-equiv[^>]*>/, '')); await page.evaluate(() => document.fonts.ready);
  const said = page.locator('.decided .said'); await expect(said).toHaveCount(3); await expect(said.nth(1)).toHaveText(`Alex Morgan 02:54 ${BOOKING[12]![1]}`);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true); expect(await said.nth(1).evaluate(e => getComputedStyle(e).fontWeight)).toBe('500');
  if (process.env.OUT) await page.screenshot({ path: `${process.env.OUT}/page-${scheme}-${width}.png` });
  await page.addScriptTag({ path: createRequire(import.meta.url).resolve('axe-core/axe.min.js') }); expect(await page.evaluate(async () => (await (window as any).axe.run('.band')).violations.map((v: any) => v.id))).toEqual([]);
});
