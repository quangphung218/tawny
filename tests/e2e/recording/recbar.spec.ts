import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';
import { BASE_SETTINGS, FAKE_MEDIA_ARGS, openApp, recordFor, recordFromHome } from './helpers';

// #187: một thanh ghi âm, "Dừng ghi" là sticker duy nhất ở mép phải; ẩn công cụ không dùng được lúc ghi; hộp kiểm tra gọn.
test.use({ permissions: ['microphone'], launchOptions: { args: FAKE_MEDIA_ARGS } });

const HIDDEN_WHILE_REC = ['open-template-picker', 'toggle-chat', 'open-share', 'enhance', 'open-note-menu'];
/** Nút trong thanh công cụ của ghi chú, theo thứ tự hiện, kèm toạ độ và bóng đổ */
const toolbarControls = (page: Page) => page.locator('#view .toolbar').evaluate(bar => [...bar.querySelectorAll<HTMLElement>('button, select, a')]
  .filter(el => el.offsetParent !== null)
  .map(el => { const r = el.getBoundingClientRect(); return { action: el.dataset.action || el.id, top: Math.round(r.top), right: Math.round(r.right), shadow: getComputedStyle(el).boxShadow }; }));

for (const width of [1280, 1024]) {
  test(`RB-01 @${width}: thanh ghi âm một hàng, Dừng ghi ở mép phải và là nút duy nhất có bóng sticker`, async ({ page }) => {
    await page.setViewportSize({ width, height: 820 });
    await openApp(page, { clock: 'flow', settings: BASE_SETTINGS });
    await recordFromHome(page);
    const ctl = await toolbarControls(page);
    expect(ctl.map(c => c.action)).toEqual(['rec-mark', 'rec-capture-menu', 'rec-toggle-pause', 'rec-stop']);
    // Một hàng: mọi control cùng một đỉnh (±12px vì nút Dừng ghi cao 44px, nút khác 36px)
    const tops = ctl.map(c => c.top); expect(Math.max(...tops) - Math.min(...tops)).toBeLessThanOrEqual(12);
    expect(ctl.at(-1)!.right).toBe(Math.max(...ctl.map(c => c.right)));
    // Bóng lệch cứng chỉ có ở Dừng ghi
    expect(ctl.filter(c => c.shadow !== 'none').map(c => c.action)).toEqual(['rec-stop']);
    await expect(page.locator('#view .btn-primary:visible')).toHaveCount(0);
  });
}

test('RB-02 Mẫu, Hỏi, Xuất, … và Tóm tắt không có lúc đang ghi, hiện lại sau khi dừng; ô Đang ghi ở thanh bên chỉ hiện ở màn khác', async ({ page }) => {
  await openApp(page, { clock: 'flow', settings: { ...BASE_SETTINGS, autoEnhance: false } });
  const id = await recordFromHome(page);
  for (const a of HIDDEN_WHILE_REC) await expect(page.locator(`#view [data-action="${a}"]`)).toHaveCount(0);
  await expect(page.locator('.rec-after')).toHaveText('Ask, export and templates come back after you stop recording.');
  // Thanh bên không lặp mốc giờ khi đang mở đúng ghi chú đang ghi; sang màn khác thì có
  await expect(page.locator('#sidebar .rec-pill')).toHaveCount(0);
  await page.goto('/#/notes');
  await expect(page.locator('#sidebar .rec-pill')).toBeVisible();
  await page.goto('/#/note/' + id);
  await expect(page.locator('#sidebar .rec-pill')).toHaveCount(0);
  // Panel lời thoại: "Trực tiếp", không có linh vật, nguồn nằm ở dòng meta dưới tiêu đề
  await expect(page.locator('#side-pane .t-live-tag')).toHaveText('Live');
  await expect(page.locator('#side-pane .mascot, #side-pane .t-source')).toHaveCount(0);
  // #284: nguồn thu hiện trên thanh ghi (chip Bạn), dòng meta chỉ còn bộ chép lời
  await expect(page.locator('.editor-head .rec-src')).not.toContainText(/mic/i);
  await expect(page.locator('.rec-levels.is-bar .rec-meter')).toHaveText(['You']);

  await recordFor(page, 1);
  await page.locator('[data-action="rec-stop"]').click();
  await expect(page.locator('.modal #modal-title')).toHaveText('Review recording');
  await page.locator('[data-action="review-save"][data-then="none"]').click();
  // #186: Mẫu nằm trong menu ⋯, các nút còn lại hiện lại trên trang
  for (const a of HIDDEN_WHILE_REC.filter(a => a !== 'open-template-picker')) await expect(page.locator(`#view [data-action="${a}"]`)).toHaveCount(1);
  await page.locator('#view [data-action="open-note-menu"]').click();
  await expect(page.locator('.menu[role="menu"] [data-action="open-template-picker"]')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.locator('.rec-after')).toHaveCount(0);
  await expect(page.locator('#view .toolbar [data-action="rec-start"]')).toBeVisible();
});

test('RB-03 Đánh dấu (M), Tạm dừng, Dừng giữ phím tắt và tên; menu "+" mở bằng bàn phím, có Chụp và Quay màn hình', async ({ page }) => {
  await openApp(page, { clock: 'flow', settings: BASE_SETTINGS });
  await recordFromHome(page);
  await expect(page.locator('#view [data-action="rec-mark"]')).toHaveAttribute('aria-keyshortcuts', 'M');
  await expect(page.locator('#view [data-action="rec-toggle-pause"]')).toHaveAccessibleName('Pause recording');
  await expect(page.locator('#view [data-action="rec-stop"]')).toHaveAccessibleName('Stop recording');
  // M: dấu đánh dấu hiện ngay trên ô ghi chú
  await page.locator('#note-title-input').focus(); await page.locator('#note-title-input').blur();
  await page.keyboard.press('m');
  await expect(page.locator('.pane-notes #marks-row .mark-line')).toHaveCount(1);
  await expect(page.locator('.pane-notes #marks-row')).toContainText('Marked at');
  // Menu "+": Tab tới, Enter mở, mũi tên đi giữa hai mục, Esc đóng và trả focus
  const plus = page.locator('#view [data-action="rec-capture-menu"]');
  await expect(plus).toHaveAccessibleName('Take a screenshot or record the screen');
  await plus.focus(); await page.keyboard.press('Enter');
  const menu = page.locator('.menu[role="menu"]');
  await expect(menu.locator('[role="menuitem"]')).toHaveText(['Screenshot', 'Record screen']);
  await expect(menu.locator('[data-action="media-shot"]')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(menu.locator('[data-action="media-clip"]')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(plus).toBeFocused();
  // Nút Dừng quay chỉ hiện khi đang quay clip
  await expect(page.locator('#view .rec-clip')).toBeHidden();
  // Tạm dừng: tên đổi thành Tiếp tục ghi
  await page.locator('#view [data-action="rec-toggle-pause"]').click();
  await expect(page.locator('#view [data-action="rec-toggle-pause"]')).toHaveAccessibleName('Resume recording');
});

test('RB-04 hộp kiểm tra trước khi ghi vừa 1280×820 không cuộn; mặc định gom vào một dòng có Đổi; vẫn bắt tích đồng ý', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 820 });
  await openApp(page, { settings: BASE_SETTINGS });
  await page.locator('[data-action="new-rec"]').first().click();
  await expect(page.locator('.modal #modal-title')).toHaveText('Check before recording');
  await page.waitForTimeout(400);
  const body = page.locator('.modal .modal-body');
  expect(await body.evaluate(el => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
  const box = await page.locator('.modal').boundingBox();
  expect(box!.y + box!.height).toBeLessThanOrEqual(820);
  await expect(page.locator('.pc-facts')).toHaveCount(0);
  await expect(page.locator('.pc-defaults')).toContainText('Quality:');
  await expect(page.locator('.pc-defaults [data-storage]')).not.toHaveText('Calculating…');
  await expect(page.locator('.pc-defaults .pc-change')).toHaveAccessibleName('Change recording settings');
  await expect(page.locator('input[name="pc-source"]')).toHaveCount(2);
  await page.locator('[data-action="pc-start"]').click();
  await expect(page.locator('#pc-consent-field')).toHaveClass(/has-error/);
  await expect(page.locator('[data-action="rec-stop"]')).toHaveCount(0);
});

test('RB-05 khổ 360: thanh ghi âm không cuộn ngang, Dừng ghi vẫn ở mép phải với chữ ngắn', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await openApp(page, { clock: 'flow', settings: BASE_SETTINGS });
  await recordFromHome(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  const stop = page.locator('#view [data-action="rec-stop"]');
  expect(await stop.evaluate(el => (el as HTMLElement).innerText.trim())).toBe('Stop');
  await expect(stop).toHaveAccessibleName('Stop recording');
  const bar = await page.locator('#view .rec-toolbar').boundingBox(); const b = await stop.boundingBox();
  expect(b!.x + b!.width).toBeLessThanOrEqual(bar!.x + bar!.width);
  const timer = await page.locator('#view .rec-timer [data-rec-timer]').boundingBox();
  expect(timer!.width).toBeGreaterThan(30);
});

/* axe-core trên hộp kiểm tra và màn đang ghi, sáng và tối (a11y.spec.ts không phủ trạng thái đang ghi): không vi phạm nào */
const AXE = createRequire(import.meta.url).resolve('axe-core/axe.min.js');
const axe = async (page: Page) => { await page.addScriptTag({ path: AXE }); return page.evaluate(async () => {
  const r = await (window as any).axe.run(document, { resultTypes: ['violations'] });
  return r.violations.map((v: any) => `${v.impact} ${v.id}: ${v.nodes.map((n: any) => n.target.join(' ')).join(', ')}`);
}); };
for (const theme of ['light', 'dark'] as const) {
  test(`RB-06 axe (${theme}): hộp kiểm tra trước khi ghi và màn đang ghi`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 820 });
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await openApp(page, { clock: 'flow', settings: BASE_SETTINGS });
    await page.locator('[data-action="new-rec"]').first().click();
    await expect(page.locator('.modal #modal-title')).toHaveText('Check before recording');
    await page.waitForTimeout(400);
    expect(await axe(page)).toEqual([]);
    await page.locator('#pc-consent-field label.check').click();
    await page.locator('[data-action="pc-start"]').click();
    await expect(page.locator('#view [data-action="rec-stop"]')).toBeVisible({ timeout: 15_000 });
    await recordFor(page, 1);
    await page.locator('#note-title-input').focus(); await page.locator('#note-title-input').blur();
    await page.keyboard.press('m');
    await page.mouse.move(0, 0);
    await page.waitForTimeout(400);
    expect(await axe(page)).toEqual([]);
  });
}

// #266: nút tự chụp slide chỉ có ở bản desktop, nên test gắn bridge giả và đặt trạng thái dài nhất ngay trên nút.
for (const lang of ['en', 'vi'] as const) {
  test(`RB-05 nút tự chụp slide (${lang}): số ảnh không bị cắt, các nút khác giữ cỡ, ở thanh trong ghi chú và thanh nổi`, async ({ page }) => {
    await openApp(page, { settings: { ...BASE_SETTINGS, uiLang: lang } });
    await page.evaluate(() => { (window as any).tawny = { capture: { arm: async () => true } }; });
    await page.locator('[data-action="new-rec"]').first().click();
    await page.locator('#pc-consent-field label.check').click(); await page.locator('[data-action="pc-start"]').click();
    await expect(page.locator('[data-action="rec-stop"]').first()).toBeVisible({ timeout: 15_000 }); await expect(page.locator('.countdown')).toHaveCount(0);
    const label = lang === 'vi' ? 'Đang chờ cửa sổ hiện lại' : 'Waiting for the window';
    const measure = (clip: boolean) => page.evaluate(([text, withClip, lg]) => {
      const bar = document.querySelector<HTMLElement>('.rec-toolbar, .recbar')!; const b = bar.querySelector<HTMLElement>('.rec-auto')!;
      b.hidden = false; b.setAttribute('aria-pressed', 'true'); b.querySelector('.rec-auto-text')!.textContent = text as string; b.querySelector('.rec-auto-n')!.textContent = '100';
      const c = bar.querySelector<HTMLElement>('.rec-clip'); if (c) { c.hidden = !withClip; c.querySelector('.btn-text')!.textContent = lg === 'vi' ? 'Dừng quay 00:12' : 'Stop recording 00:12'; }
      const box = bar.getBoundingClientRect(); const seen = (e: Element | null) => !!e && (e as HTMLElement).offsetParent !== null;
      const inside = (e: Element, o: DOMRect) => { const r = e.getBoundingClientRect(); return r.left >= o.left - 1 && r.right <= o.right + 1; };
      const n = b.querySelector('.rec-auto-n')!; const title = bar.querySelector('.rb-title, .rec-timer')!;
      return {
        count: seen(n) ? inside(n, b.getBoundingClientRect()) && inside(n, box) : 'hidden', icon: inside(b.querySelector('.rec-auto-ic')!, b.getBoundingClientRect()),
        small: [...bar.querySelectorAll<HTMLElement>('.btn-icon')].filter(seen).map(e => Math.round(e.getBoundingClientRect().width)).filter(w => w < 36),
        out: [...bar.querySelectorAll<HTMLElement>('button, a')].filter(seen).filter(e => !inside(e, box)).map(e => e.dataset.action || 'a'),
        over: bar.scrollWidth - bar.clientWidth, title: Math.round(title.getBoundingClientRect().width), width: Math.round(box.width), page: document.documentElement.scrollWidth - innerWidth,
      };
    }, [label, clip, lang] as const);
    for (const width of [1280, 1100, 1024, 360]) {
      await page.setViewportSize({ width, height: 800 });
      for (const clip of [false, true]) {
        const r = await measure(clip);
        expect.soft(r, `${width} px, clip ${clip}`).toMatchObject({ count: true, icon: true, small: [], out: [], page: 0 });
      }
    }
    await page.evaluate(() => { location.hash = '#/notes'; }); await page.locator('.recbar').waitFor();
    for (const width of [1280, 1100, 1024, 360]) {
      await page.setViewportSize({ width, height: 800 });
      const r = await measure(false);
      expect.soft(r, `thanh nổi ${width} px`).toMatchObject({ count: width > 480 ? true : 'hidden', icon: true, small: [], out: [], page: 0 });
      expect.soft(r.title, `thanh nổi ${width} px: còn chỗ cho đồng hồ`).toBeGreaterThanOrEqual(44);
    }
  });
}
