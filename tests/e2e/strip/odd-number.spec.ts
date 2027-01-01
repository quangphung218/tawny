import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';
import { BOOKED, booking, BOOKING, eightBooking, openNote, stored } from './meeting';

/* #394: số trong quyết định mà câu gốc không có. Luật so số: tests/unit/quotes.test.ts. Trong lời thoại mẫu, máy nghe "hai mươi bốn tháng hai" thành "20-14 tháng 2". */
test.use({ viewport: { width: 1280, height: 820 } });
const row = (page: Page, i: number) => page.locator('.decided > li').nth(i);
/** Chữ đang có nền vàng */
const marked = (page: Page) => page.evaluate(() => [...((CSS as any).highlights.get('odd-number') || [])].map((r: Range) => r.toString()));
const source = async (page: Page, i: number) => (await stored(page)).enhanced.sources[i];
const ok = (page: Page, i: number) => row(page, i).locator('[data-action="quote-ok"]');

test('số không có trong câu gốc: nền vàng ở đúng số đó và một dòng nói rõ; không đâu nói số nào đúng', async ({ page }) => {
  await openNote(page, booking()); await expect.poll(() => marked(page)).toContain('24/02');
  await expect(row(page, 1).locator('.dec-note')).toHaveText('Không thấy "24/02" trong câu gốc Sửa Đúng rồi'); await expect(row(page, 2).locator('.dec-note')).toHaveCount(0);
  await expect(row(page, 1).locator('.dec-text')).toHaveAttribute('aria-describedby', 'dec-note-1'); await expect(page.getByRole('button', { name: 'Đúng rồi, quyết định 2' })).toBeVisible();
  const text = await page.locator('#view').innerText(); expect(text).not.toMatch(/\d\s?%|chắc chắn|độ tin|đã kiểm|✓|✔/i); await expect(page.locator('.decided svg use[href*="check"], .decided .icon-check')).toHaveCount(0);
  await page.addScriptTag({ path: createRequire(import.meta.url).resolve('axe-core/axe.min.js') }); expect(await page.evaluate(async () => (await (window as any).axe.run('.decided')).violations.map((v: any) => v.id))).toEqual([]);
});

test('Đúng rồi: bỏ dấu, lưu lại, focus sang nút phát; sau đó sửa sang số khác thì ghi là đã sửa', async ({ page }) => {
  await openNote(page, booking()); await ok(page, 1).focus(); await page.keyboard.press('Enter');
  await expect(row(page, 1).locator('.dec-note')).toHaveCount(0); expect(await marked(page)).not.toContain('24/02'); await expect(row(page, 1).locator('.quote-play')).toBeFocused(); expect((await source(page, 1)).ok).toBe(BOOKED[1]);
  await page.reload(); await expect(row(page, 1).locator('.quote-said')).toBeVisible(); await expect(row(page, 1).locator('.dec-note')).toHaveCount(0);
  await row(page, 1).locator('.dec-text').evaluate((el: HTMLElement) => { el.focus(); el.textContent = el.textContent!.replace('24/02', '26/02'); }); await page.keyboard.press('Tab');
  await expect(row(page, 1).locator('.dec-note')).toHaveText('Bạn đã sửa quyết định này'); expect(await marked(page)).not.toContain('26/02');
});

test('Sửa: chọn sẵn số đó; sửa xong thì ghi là đã sửa, câu gốc và lời thoại giữ nguyên, mở lại vẫn vậy', async ({ page }) => {
  await openNote(page, booking()); await row(page, 1).locator('[data-action="quote-fix"]').click(); await expect(row(page, 1).locator('.dec-text')).toBeFocused(); expect(await page.evaluate(() => getSelection()!.toString())).toBe('24/02');
  await page.keyboard.type('25/02'); await page.keyboard.press('Tab'); const fixed = BOOKED[1]!.replace('24/02', '25/02');
  for (const again of [false, true]) {
    if (again) await page.reload(); await expect(row(page, 1).locator('.dec-note')).toHaveText('Bạn đã sửa quyết định này'); await expect(row(page, 1).locator('.dec-text')).toHaveText(fixed); await expect(row(page, 1).locator('.quote-said')).toHaveText(BOOKING[12]![1]);
  }
  const n = await stored(page); expect(n.enhanced.decisions[1]).toBe(fixed); expect(n.enhanced.sources[1]).toMatchObject({ edited: true, q: { t: 174.7 } }); expect(n.transcript).toEqual(booking().transcript);
});

test('rời ô mà không đổi chữ thì dấu còn; đang sửa dở mà bấm Đúng rồi thì chữ đã sửa vẫn được lưu', async ({ page }) => {
  await openNote(page, booking()); await row(page, 1).locator('.dec-text').click(); await page.keyboard.press('Tab'); await expect(row(page, 1).locator('.dec-note')).toContainText('24/02'); expect((await source(page, 1)).edited).toBeUndefined();
  await row(page, 1).locator('[data-action="quote-fix"]').click(); await page.keyboard.type('23/02');
  // Người bấm giữ chuột chừng 0,2 giây: nút không được biến mất giữa lúc nhấn và lúc nhả
  await ok(page, 1).click({ delay: 200 }); expect((await source(page, 1)).ok).toContain('23/02');
  await expect(row(page, 1).locator('.dec-note')).toHaveText('Bạn đã sửa quyết định này'); expect((await stored(page)).enhanced.decisions[1]).toContain('23/02'); await expect(page.locator('#modal-root')).toBeEmpty();
});

test('8 quyết định: chỉ nền vàng; dòng nhắc hiện khi trỏ hay đi tới hàng, các hàng không xê dịch', async ({ page }) => {
  await openNote(page, eightBooking()); await expect.poll(() => marked(page)).toContain('24/02'); const note = page.locator('.dec-note', { hasText: '24/02' }); const li = page.locator('.decided > li', { has: note });
  const tops = () => page.locator('.decided > li').evaluateAll(l => l.map(e => Math.round(e.getBoundingClientRect().top))); const was = await tops(); const shown = () => note.evaluate(e => getComputedStyle(e).clipPath === 'none');
  expect(await shown()).toBe(false); await li.hover(); expect(await shown()).toBe(true); expect(await tops()).toEqual(was); await page.mouse.move(2, 2); expect(await shown()).toBe(false);
  await note.locator('[data-action="quote-ok"]').focus(); expect(await shown()).toBe(true); await page.keyboard.press('Enter'); await expect(note).toHaveCount(0); expect(await tops()).toEqual(was);
});

for (const theme of ['light', 'dark'] as const) test(`chữ trên nền vàng đủ tương phản (${theme})`, async ({ page }) => {
  await openNote(page, booking(), { theme, settings: { theme } });
  const ratio = await page.evaluate(() => {
    const g = document.createElement('canvas').getContext('2d')!; const s = getComputedStyle(document.querySelector('.decided .dec-text')!, '::highlight(odd-number)'); const lum = (c: string) => { g.fillStyle = c; g.fillRect(0, 0, 1, 1); const f = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; const [r, gr, b] = g.getImageData(0, 0, 1, 1).data; return 0.2126 * f(r!) + 0.7152 * f(gr!) + 0.0722 * f(b!); };
    const [a, b] = [lum(s.color), lum(s.backgroundColor)].sort((x, y) => y - x); return (a! + 0.05) / (b! + 0.05);
  });
  test.info().annotations.push({ type: 'contrast', description: `${theme}: ${ratio.toFixed(2)}:1` }); expect(ratio).toBeGreaterThanOrEqual(4.5);
});
