import { expect, test, type Page } from '@playwright/test';
import { launchApp, readStore, type Launched } from './launch';

/* #225 trên Electron thật: app dựa vào FocusOptions.focusVisible của Chromium đi kèm Electron. Bấm chuột mở lớp phủ rồi Esc:
   nút mở có focus nhưng không vòng. Tab tới nút, Enter mở, Esc: có vòng. Hộp xoá ghi chú focus vào Huỷ. */
test.describe.configure({ mode: 'serial' });

let run: Launched;
let page: Page;

test.beforeAll(async () => {
  test.setTimeout(180_000);
  run = await launchApp();
  ({ page } = run);
});
test.afterAll(async () => { await run?.close(); });

const ringOf = (p: Page) => p.evaluate(() => (document.activeElement as HTMLElement).matches(':focus-visible'));

test('Electron hỗ trợ FocusOptions.focusVisible', async () => {
  expect(await page.evaluate(() => {
    const b = document.createElement('button'); document.body.append(b);
    b.focus({ focusVisible: true } as FocusOptions); const on = b.matches(':focus-visible');
    b.blur(); b.focus({ focusVisible: false } as FocusOptions); const off = b.matches(':focus-visible');
    b.remove(); return { on, off };
  })).toEqual({ on: true, off: false });
});

test('bảng lệnh: bấm + Esc không vòng; Tab + Enter + Esc có vòng', async () => {
  const btn = page.locator('[data-action="open-palette"]').first();
  await btn.click();
  await expect(page.locator('#palette-input')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(btn).toBeFocused();
  expect(await ringOf(page)).toBe(false);

  await page.keyboard.press('Shift+Tab'); await page.keyboard.press('Tab');
  await expect(btn).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#palette-input')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(btn).toBeFocused();
  expect(await ringOf(page)).toBe(true);
});

test('menu ⋯ và hộp Xoá lời thoại: bấm + Esc không vòng, Huỷ có focus', async () => {
  const id = (await readStore(page)).notes.find((n: any) => n.transcript.length)?.id;
  test.skip(!id, 'kho không có ghi chú có lời thoại');
  await page.evaluate(n => { location.hash = '#/note/' + n; }, id);
  const more = page.locator('.toolbar [data-action="open-note-menu"]');
  await more.click();
  await expect(page.locator('[role="menu"]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(more).toBeFocused();
  expect(await ringOf(page)).toBe(false);

  await more.click();
  await page.locator('[role="menu"] [data-action="clear-transcript"]').click();
  await expect(page.locator('#modal-root .modal-foot [data-action="close-modal"]')).toBeFocused();
  expect(await ringOf(page)).toBe(false);
  await page.keyboard.press('Escape');
  await expect(more).toBeFocused();
  expect(await ringOf(page)).toBe(false);
});
