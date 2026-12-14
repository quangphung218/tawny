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

/* #231: ô tìm của màn Ghi chú có vòng focus như mọi ô .input (viền --focus + quầng 3 px), sáng và tối, viền đủ tương phản
   3:1 với nền. Quét cả các ô nhập chữ khác trên màn Ghi chú, Cài đặt, Việc, Hỏi và một ghi chú: focus bằng phím thì viền hay quầng phải đổi. */
function contrast(a: string, b: string) {
  const lum = (c: string) => {
    const [r, g, bl] = (c.match(/[\d.]+/g) || []).slice(0, 3).map(Number).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
/** Viền, quầng, outline của ô và màu nền thật phía sau nó (tổ tiên gần nhất có nền đặc) */
const ringOf = (page: Page, sel: string) => page.locator(sel).evaluate(el => {
  const cs = getComputedStyle(el);
  let p: Element | null = el.parentElement; let bg = 'rgb(255, 255, 255)';
  while (p) { const c = getComputedStyle(p).backgroundColor; if (c && c !== 'transparent' && !/,\s*0\)$/.test(c)) { bg = c; break; } p = p.parentElement; }
  return { border: cs.borderTopColor, shadow: cs.boxShadow, outline: cs.outlineStyle === 'none' ? 'none' : cs.outlineColor, bg, visible: el.matches(':focus-visible') };
});
for (const theme of ['light', 'dark'] as const) {
  test(`#231 ô tìm màn Ghi chú có vòng focus khi Tab tới (${theme})`, async ({ page }) => {
    await openApp(page, theme, '#/notes');
    const rest = await ringOf(page, '#notes-search');
    await tabTo(page, page.locator('#notes-search'));
    const focusColor = await page.evaluate(() => { const d = document.createElement('div'); d.style.color = 'var(--focus)'; document.body.append(d); const c = getComputedStyle(d).color; d.remove(); return c; });
    // Viền đổi màu có transition: chờ tới màu cuối
    await expect.poll(async () => (await ringOf(page, '#notes-search')).border, { timeout: 2000 }).toBe(focusColor);
    const on = await ringOf(page, '#notes-search');
    expect(on.visible).toBe(true);
    expect(on.border).not.toBe(rest.border);
    expect(on.shadow).toMatch(/ 0px 0px 0px 3px$|^rgba?\(.*\) 0px 0px 0px 3px/);
    expect(contrast(on.border, on.bg)).toBeGreaterThanOrEqual(3);
  });

  test(`#231 cùng lớp: mọi ô nhập chữ, ô chọn, nút và chip mẫu trên màn Ghi chú, Cài đặt, Việc, Hỏi, một ghi chú đổi viền hay quầng khi focus bằng phím (${theme})`, async ({ page }) => {
    await openApp(page, theme, '#/notes');
    const skipped: string[] = [];
    for (const hash of ['#/notes', '#/settings', '#/tasks', '#/ask', NOTE]) {
      await page.evaluate(h => { location.hash = h; }, hash);
      await page.locator('#view .screen-head, #view h1, #view .title-input').first().waitFor();
      // Ô nhập chữ, ô chọn (select, ô chọn tự vẽ) và tối đa 6 nút, 6 chip mỗi màn: luật calm (system.css, screen-*.css) không được che vòng focus
      const ids = await page.evaluate(() => {
        const vis = (el: HTMLElement) => !!el.getClientRects().length && el.tabIndex >= 0 && !el.closest('[aria-hidden="true"]') && !el.closest('[hidden], .hidden') && !(el as HTMLButtonElement).disabled;
        const all = (sel: string, max = 99) => Array.from(document.querySelectorAll<HTMLElement>(sel)).filter(vis).slice(0, max);
        return [...all('#view input.input:not([type="hidden"]), #view textarea.input, #view select.input, #view .sel-box'), ...all('#view .btn', 6), ...all('#view .chip', 6)]
          .map((el, i) => { el.dataset.ringProbe = String(i); return String(i); });
      });
      if (hash === '#/notes' || hash === '#/settings') expect(ids.length, hash).toBeGreaterThan(0); // Việc không có ô .input
      for (const i of ids) {
        const sel = `[data-ring-probe="${i}"]`;
        const el = page.locator(sel);
        // Nút bị vẽ lại (morph) sau lần focus trước thì bỏ qua: không còn mang dấu dò
        if (!(await el.count())) continue;
        await el.scrollIntoViewIfNeeded();
        const rest = await ringOf(page, sel);
        // Một số ô chọn tự vẽ ở Cài đặt (Stop on silence, Max length, cloud speech) mất focus về #view ngay khi được focus (lỗi khác, ngoài #231): không đo vòng được, bỏ qua
        if (!(await el.evaluate(e => { (e as HTMLElement).focus(); return document.activeElement === e; }))) { skipped.push(`${hash} ${await el.evaluate(e => e.id || e.className)}`); continue; }
        await tabTo(page, el); // Tab thật: :focus-visible như người dùng bàn phím
        await page.waitForTimeout(250); // hết transition viền và quầng
        const on = await ringOf(page, sel);
        const what = await el.evaluate(e => e.outerHTML.slice(0, 120));
        expect(on.visible, `${hash} ${what}`).toBe(true);
        expect(on.border !== rest.border || on.shadow !== rest.shadow || on.outline !== 'none', `${hash} ${what}`).toBe(true);
        await el.blur();
      }
    }
    // Chỉ những ô đã biết mất focus được bỏ qua; thêm ô mới vào đây thì phải ghi lý do
    expect(skipped.every(x => /^#\/settings \S+-select-cb$/.test(x)), skipped.join(", ")).toBe(true);
  });
}

/* #237: menu mở bằng phím khi con trỏ chuột đứng yên đúng chỗ menu hiện ra: focus giữ ở mục đầu (Chromium vẫn gửi mouseover
   cho mục dưới con trỏ). Rê chuột thật thì focus theo chuột như cũ. Chạy với mọi menu dùng overlays/menu.ts qua hai nút. */
/** Menu đã đặt chỗ xong và hết chuyển động mở */
const settled = (page: Page) => page.evaluate(() => Promise.all(document.getAnimations().map(a => a.finished.catch(() => {}))).then(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))));
for (const [name, trigger] of [['Export', '.toolbar [data-action="open-share"]'], ['⋯', '.toolbar [data-action="open-note-menu"]']] as const) {
  test(`#237 menu ${name} mở bằng phím, chuột đứng yên trên mục thứ 4: focus ở mục đầu; rê chuột thì focus theo`, async ({ page }) => {
    await openApp(page, 'light', NOTE);
    const btn = page.locator(trigger); const items = menu(page).locator('[role^="menuitem"]:not([aria-disabled="true"])');
    // Mở một lần để biết chỗ mục thứ 4 hiện ra, rồi đóng
    await btn.click();
    await settled(page);
    const box = (await items.nth(3).boundingBox())!;
    const label = await items.nth(3).textContent();
    await page.keyboard.press('Escape');
    await expect(menu(page)).toHaveCount(0);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await tabTo(page, btn);
    await page.keyboard.press('Enter');
    await expect(menu(page)).toBeVisible();
    await settled(page);
    expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('[role^="menuitem"]')?.textContent, { x: box.x + box.width / 2, y: box.y + box.height / 2 })).toBe(label); // menu hiện đúng dưới con trỏ
    await page.waitForTimeout(150); // để mouseover do menu hiện dưới con trỏ kịp chạy
    await expect(items.first()).toBeFocused();
    // Chuột di chuyển thật trong mục đó: focus theo chuột
    await page.mouse.move(box.x + box.width / 2 + 3, box.y + box.height / 2 + 1);
    await expect(items.nth(3)).toBeFocused();
    await expect(items.nth(3)).toHaveText(label!);
    // Rê sang mục khác: focus theo
    const b2 = (await items.nth(1).boundingBox())!;
    await page.mouse.move(b2.x + b2.width / 2, b2.y + b2.height / 2);
    await expect(items.nth(1)).toBeFocused();
  });
}
