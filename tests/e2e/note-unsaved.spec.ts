import { expect, test, type Page } from '@playwright/test';
import { ID, meeting, openNote } from './strip/meeting';

/* #405: dòng "chưa lưu" hiện lên thì hai khung của ghi chú không đổi bố cục, và tab nào ở cửa sổ hẹp cũng thấy dòng đó.
   Bản web: localStorage từ chối ghi, như khi hết chỗ. */
const line = (page: Page) => page.locator('#note-unsaved');
const height = (page: Page, sel: string) => page.locator(sel).evaluate(e => Math.round(e.getBoundingClientRect().height));
/** Gõ thêm một chữ khi kho không nhận: dòng báo hiện, chữ và con trỏ còn nguyên */
async function failSave(page: Page) {
  await page.evaluate(() => { const real = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (k === 'tawny-v1') throw new DOMException('full', 'QuotaExceededError'); real.call(this, k, v); }; });
  await page.locator('#notes-area').focus(); await page.keyboard.press('End'); await page.keyboard.type('x'); await expect(line(page)).toBeVisible(); await expect(page.locator('#notes-area')).toBeFocused();
}
const plain = () => meeting({ transcript: [], audio: null, enhanced: null, speakers: {}, marks: [], raw: '' });

for (const [name, note, h] of [['ghi chú chưa có lời thoại', plain, 800], ['ghi chú cuộc họp', meeting, 800]] as const) test(`${name}, 1280 px: hàng tab giữ chiều cao, dòng báo nằm trên cả hai khung`, async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: h }); await openNote(page, note(), { lang: 'en' });
  if (note === meeting) await page.locator('.pane-notes [data-action="note-tab"][data-value="mine"]').click();
  const tabs = await height(page, '.pane-notes > .pane-head-tabs'); const body = await height(page, '.pane-notes > .pane-body'); expect(tabs).toBeLessThan(60); await expect(line(page)).toBeHidden();
  await failSave(page);
  expect(await height(page, '.pane-notes > .pane-head-tabs')).toBe(tabs); expect(await height(page, '.pane-notes > .pane-body')).toBeGreaterThan(body - 90);
  const [a, grid] = [await line(page).boundingBox(), await page.locator('.editor-grid').boundingBox()]; expect(a!.y + a!.height).toBeLessThanOrEqual(grid!.y + 1); expect(a!.width).toBeGreaterThan(800);
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/unsaved-${note === meeting ? 'meeting' : 'plain'}-1280.png` });
});
for (const [name, note] of [['ghi chú chưa có lời thoại', plain], ['ghi chú cuộc họp', meeting]] as const) test(`${name}, 400 px: tab Lời thoại vẫn thấy dòng báo`, async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 800 }); await openNote(page, note(), { lang: 'en' }); expect(await page.evaluate(() => location.hash)).toContain(ID);
  if (note === meeting) await page.locator('.pane-switch [data-value="mine"]').click(); await failSave(page);
  await page.locator('.pane-switch [data-value="side"]').click(); await expect(page.locator('.pane-notes')).toBeHidden(); await expect(line(page)).toBeVisible();
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/unsaved-${note === meeting ? 'meeting' : 'plain'}-400.png` });
});
