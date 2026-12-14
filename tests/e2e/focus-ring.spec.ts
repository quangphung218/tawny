import { expect, test, type Locator, type Page } from '@playwright/test';

/* #225: vòng focus sau khi đóng lớp phủ chỉ hiện khi người dùng mở nó bằng phím.
   Mỗi loại lớp phủ (menu, hộp thoại, bảng lệnh, ô chọn tự vẽ) chạy hai đường, sáng và tối:
   (1) mở bằng chuột, đóng bằng Esc: nút mở có focus nhưng không khớp :focus-visible, không có outline;
   (2) Tab tới nút mở, mở bằng Enter hoặc Space, đóng bằng Esc: nút mở khớp :focus-visible.
   Hộp xác nhận nguy hiểm focus vào Huỷ, không vào nút xoá. Menu mở bằng chuột không tô sáng mục đầu, mũi tên vẫn dùng được. */
const STORE_KEY = 'tawny-v1';
const NOTE = '#/note/n-standup-0210';

async function openApp(page: Page, theme: 'light' | 'dark', hash: string) {
  await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
  await page.clock.setFixedTime(new Date('2026-10-02T13:45:00'));
  // SpeechRecognition.available({ processLocally }) làm renderer Chromium headless crash (xem a11y.spec.ts)
  await page.addInitScript(() => {
    const w = window as any;
    for (const C of [w.SpeechRecognition, w.webkitSpeechRecognition]) if (C) Object.defineProperty(C, 'available', { value: undefined, configurable: true });
  });
  await page.goto('/#/home');
  await page.waitForFunction(k => !!localStorage.getItem(k), STORE_KEY);
  await page.evaluate(k => {
    const s = JSON.parse(localStorage.getItem(k) as string);
    s.settings.onboarded = true;
    localStorage.setItem(k, JSON.stringify(s));
  }, STORE_KEY);
  await page.goto('/' + hash);
  await page.reload();
  await page.locator('#view .screen-head, #view h1, #view .title-input').first().waitFor();
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
}

/** Phần tử đang focus: có khớp :focus-visible không, và outline đang vẽ */
const focusState = (page: Page) => page.evaluate(() => {
  const el = document.activeElement as HTMLElement;
  const cs = getComputedStyle(el);
  return { visible: el.matches(':focus-visible'), outline: cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0 };
});
async function expectQuiet(page: Page, el: Locator) {
  await expect(el).toBeFocused();
  expect(await focusState(page)).toEqual({ visible: false, outline: false });
}
async function expectRing(page: Page, el: Locator) {
  await expect(el).toBeFocused();
  expect(await focusState(page)).toEqual({ visible: true, outline: true });
}
/** Tới nút bằng phím Tab (đi lùi một ô rồi tiến lại), như người dùng bàn phím */
async function tabTo(page: Page, el: Locator) {
  await el.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(el).toBeFocused();
}

const noteMore = (page: Page) => page.locator('.toolbar [data-action="open-note-menu"]');
const menu = (page: Page) => page.locator('[role="menu"][data-level="0"]');
const palBtn = (page: Page) => page.locator('[data-action="open-palette"]').first();
const firstSel = (page: Page) => page.locator('#view .sel-box').first();

for (const theme of ['light', 'dark'] as const) {
  test.describe(`#225 vòng focus (${theme})`, () => {
    test('menu ⋯: chuột + Esc không vòng, mục đầu không tô sáng, mũi tên dùng ngay; phím + Esc có vòng', async ({ page }) => {
      await openApp(page, theme, NOTE);
      const items = menu(page).locator('[role^="menuitem"]');

      // (1) chuột
      await noteMore(page).click();
      await expect(menu(page)).toBeVisible();
      await expect(items.first()).toBeFocused();
      expect(await items.first().evaluate(el => el.matches(':focus-visible'))).toBe(false);
      await page.mouse.move(5, 5); // con trỏ rời menu: nền chỉ còn có thể đến từ focus
      await page.waitForTimeout(300); // hết transition background
      expect(await items.first().evaluate(el => getComputedStyle(el).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
      await page.keyboard.press('Escape');
      await expect(menu(page)).toHaveCount(0);
      await expectQuiet(page, noteMore(page));
      // Tab tiếp theo: vòng hiện lại ngay
      await page.keyboard.press('Tab');
      expect((await focusState(page)).visible).toBe(true);

      // Chuột mở rồi dùng mũi tên: mục kế nhận focus và được tô sáng
      await noteMore(page).click();
      await expect(items.first()).toBeFocused();
      await page.keyboard.press('ArrowDown');
      await expect(items.nth(1)).toBeFocused();
      expect(await items.nth(1).evaluate(el => el.matches(':focus-visible'))).toBe(true);
      await expect.poll(() => items.nth(1).evaluate(el => getComputedStyle(el).backgroundColor)).not.toBe('rgba(0, 0, 0, 0)');
      await page.keyboard.press('Escape');
      await expect(menu(page)).toHaveCount(0);
      await expect(noteMore(page)).toBeFocused(); // đã dùng phím trong menu: vòng hiện là đúng

      // (2) phím
      await page.mouse.click(5, 5);
      await tabTo(page, noteMore(page));
      await page.keyboard.press('Enter');
      await expect(items.first()).toBeFocused();
      expect(await items.first().evaluate(el => el.matches(':focus-visible'))).toBe(true);
      await page.keyboard.press('Escape');
      await expectRing(page, noteMore(page));
    });

    test('hộp xác nhận Xoá ghi chú: focus ở Huỷ, Enter không xoá; chuột + Esc không vòng, phím + Esc có vòng', async ({ page }) => {
      await openApp(page, theme, NOTE);
      const cancel = page.locator('#modal-root .modal-foot [data-action="close-modal"]');
      const ok = page.locator('#modal-root [data-action="confirm-ok"]');

      // (1) chuột: ⋯ › Xoá ghi chú
      await noteMore(page).click();
      await menu(page).locator('[data-action="delete-note"]').click();
      await expect(ok).toBeVisible();
      await expect(ok).toHaveClass(/btn-danger/);
      await expectQuiet(page, cancel);
      await page.keyboard.press('Escape');
      await expect(page.locator('#modal-root')).toBeEmpty();
      await expectQuiet(page, noteMore(page));

      // Enter ngay khi hộp vừa mở bấm Huỷ: ghi chú còn
      await noteMore(page).click();
      await menu(page).locator('[data-action="delete-note"]').click();
      await expect(cancel).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(page.locator('#modal-root')).toBeEmpty();
      await expect(page).toHaveURL(new RegExp(NOTE.replace('#', '\\#') + '$'));
      expect(await page.evaluate(k => JSON.parse(localStorage.getItem(k) as string).notes.some((n: any) => n.id === 'n-standup-0210'), STORE_KEY)).toBe(true);

      // (2) phím: Tab tới ⋯, Enter, End (Xoá ghi chú là mục cuối), Enter
      await page.mouse.click(5, 5);
      await tabTo(page, noteMore(page));
      await page.keyboard.press('Enter');
      await page.keyboard.press('End');
      await expect(menu(page).locator('[data-action="delete-note"]')).toBeFocused();
      await page.keyboard.press('Enter');
      await expectRing(page, cancel);
      await page.keyboard.press('Escape');
      await expect(page.locator('#modal-root')).toBeEmpty();
      await expectRing(page, noteMore(page));
    });

    test('hộp không có ô nhập (phím tắt ?): focus vào khung hộp, không vào nút nào; Esc trả vòng cho nút mở bằng phím', async ({ page }) => {
      await openApp(page, theme, '#/home');
      const opener = page.locator('#sidebar a[href="#/tasks"]');
      await tabTo(page, opener);
      await page.keyboard.press('?');
      const box = page.locator('#modal-root .modal');
      await expect(box).toBeFocused();
      expect(await focusState(page)).toEqual({ visible: false, outline: false });
      // Tab đầu tiên trong hộp: vào nút đầu và hiện vòng
      await page.keyboard.press('Tab');
      expect(await page.evaluate(() => document.getElementById('modal-root')!.contains(document.activeElement))).toBe(true);
      expect(await focusState(page)).toEqual({ visible: true, outline: true });
      await page.keyboard.press('Escape');
      await expectRing(page, opener);
    });

    test('bảng lệnh: bấm nút Tìm + Esc không vòng; Tab + Enter + Esc có vòng', async ({ page }) => {
      await openApp(page, theme, '#/home');
      await palBtn(page).click();
      await expect(page.locator('#palette-input')).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(page.locator('#palette-root')).toBeEmpty();
      await expectQuiet(page, palBtn(page));

      await page.mouse.click(5, 5);
      await tabTo(page, palBtn(page));
      await page.keyboard.press('Enter');
      await expect(page.locator('#palette-input')).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(page.locator('#palette-root')).toBeEmpty();
      await expectRing(page, palBtn(page));

      // Mở bằng phím, bấm chuột vào trong bảng lệnh rồi Esc: vẫn có vòng (cách mở được nhớ từ lúc mở)
      await page.keyboard.press('Enter');
      await expect(page.locator('#palette-input')).toBeFocused();
      await page.locator('#palette-input').click();
      await page.keyboard.press('Escape');
      await expect(page.locator('#palette-root')).toBeEmpty();
      await expectRing(page, palBtn(page));
    });

    test('ô chọn tự vẽ ở Cài đặt: bấm + Esc không vòng; Tab + Space + Esc có vòng', async ({ page }) => {
      await openApp(page, theme, '#/settings');
      const box = firstSel(page);
      await box.click();
      await expect(box).toHaveAttribute('aria-expanded', 'true');
      await page.keyboard.press('Escape');
      await expect(box).toHaveAttribute('aria-expanded', 'false');
      await expect(box).toBeFocused();
      await expect.poll(() => box.evaluate(el => el.matches(':focus-visible'))).toBe(false);
      expect(await box.evaluate(el => getComputedStyle(el).outlineStyle)).toBe('none');

      await page.mouse.click(5, 5);
      await tabTo(page, box);
      await page.keyboard.press(' ');
      await expect(box).toHaveAttribute('aria-expanded', 'true');
      await page.keyboard.press('Escape');
      await expect(box).toHaveAttribute('aria-expanded', 'false');
      await expectRing(page, box);
    });
  });
}
