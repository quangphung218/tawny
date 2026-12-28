import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

/* #316: Thùng rác. Bố cục ở hai cỡ cửa sổ (mặc định 1280×820, nhỏ nhất 360×560), sáng và tối, hai ngôn ngữ; đường xoá, Hoàn tác, Khôi phục,
   xoá hẳn bằng chuột và bàn phím. Hành vi chi tiết ở tests/unit/trash.test.ts; ghi đĩa và mở lại app ở electron/trash.spec.ts.
   TRASH_SHOTS=<thư mục>: chụp ảnh các màn vào đó. */
const STORE_KEY = 'tawny-v1';
const AXE = createRequire(import.meta.url).resolve('axe-core/axe.min.js');
const NOW = new Date('2026-12-16T09:00:00'); const DAY = 864e5;
const NOTE = 'n-standup-0210';
const SIZES = { default: { width: 1280, height: 820 }, small: { width: 360, height: 560 } } as const;
type Size = keyof typeof SIZES; type Theme = 'light' | 'dark'; type Lang = 'vi' | 'en';
const LONG = { vi: 'Họp rà soát tiến độ triển khai hệ thống quản lý bán hàng cho chuỗi cửa hàng miền Trung quý IV', en: 'Quarterly delivery review for the retail management rollout across all central region stores' };

async function open(page: Page, hash: string, o: { size?: Size; theme?: Theme; lang?: Lang; bin?: boolean } = {}) {
  const { size = 'default', theme = 'light', lang = 'en', bin = true } = o;
  await page.setViewportSize(SIZES[size]);
  await page.clock.setFixedTime(NOW);
  await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
  // SpeechRecognition.available({ processLocally }) làm renderer Chromium headless crash (xem parity.spec.ts).
  await page.addInitScript(() => {
    const w = window as any;
    for (const C of [w.SpeechRecognition, w.webkitSpeechRecognition]) if (C) Object.defineProperty(C, 'available', { value: undefined, configurable: true });
  });
  await page.addInitScript(l => { Object.defineProperty(navigator, 'language', { value: l === 'vi' ? 'vi-VN' : 'en-US', configurable: true }); }, lang);
  await page.goto('/#/home');
  await page.waitForFunction(k => !!localStorage.getItem(k), STORE_KEY);
  await page.evaluate(([k, lang, long, now, bin]) => {
    const s = JSON.parse(localStorage.getItem(k as string)!);
    s.settings.onboarded = true; s.settings.uiLang = lang;
    if (bin) {
      // Ba ghi chú trong thùng rác: tên dài; còn 3 ngày; ghi chú lịch không có thư mục
      const at = (left: number) => (now as number) - (30 - left) * 864e5;
      const full = { ...s.notes.find((n: any) => n.transcript.length), enhanced: s.notes.find((n: any) => n.enhanced).enhanced }; const copy = (id: string, extra: any) => ({ ...JSON.parse(JSON.stringify(full)), id, ...extra });
      s.trash = [copy('bin-long', { title: long, date: '2026-12-14', start: '14:00', end: '14:39', deletedAt: at(30), calendar: false, tags: ['sales', 'demo'] }),
        copy('bin-soon', { title: 'Demo 1:1', date: '2026-11-18', start: '10:00', end: '10:30', deletedAt: at(3), calendar: false }),
        copy('bin-cal', { title: 'Weekly sync', date: '2026-12-02', start: '16:00', end: '16:30', deletedAt: at(17), calendar: true, folder: '' })];
    }
    localStorage.setItem(k as string, JSON.stringify(s));
  }, [STORE_KEY, lang, LONG[lang], NOW.getTime(), bin] as const);
  await page.goto('/' + hash);
  await page.reload();
  await page.locator('#view .screen').first().waitFor();
  await page.evaluate(() => document.fonts.ready);
}
const chip = (page: Page) => page.locator('#view [data-action="notes-filter"][data-value="trash"]');
const rows = (page: Page) => page.locator('#view .trash-row');
const store = (page: Page) => page.evaluate(k => JSON.parse(localStorage.getItem(k)!), STORE_KEY);
async function deleteFromMenu(page: Page) {
  await page.locator('[data-action="open-note-menu"]').first().click();
  await page.locator('[role="menu"] [data-action="delete-note"]').click();
}
async function shot(page: Page, name: string) {
  const dir = process.env.TRASH_SHOTS; if (!dir) return;
  await page.waitForTimeout(400); // màn mới hiện dần
  mkdirSync(dir, { recursive: true }); await page.screenshot({ path: path.join(dir, name + '.png') });
}
/** Chữ bị cắt hay phần tử tràn khỏi khung nhìn trong vùng sel; nút phải nằm trọn trong khung nhìn theo chiều ngang */
const clipped = (page: Page, sel: string) => page.evaluate(sel => {
  const out: string[] = []; const W = document.documentElement.clientWidth;
  if (document.documentElement.scrollWidth > W) out.push('trang cuộn ngang');
  for (const root of document.querySelectorAll<HTMLElement>(sel)) for (const el of [root, ...root.querySelectorAll<HTMLElement>('*')]) {
    const r = el.getBoundingClientRect(); if (!r.width || !r.height || el.closest('.sr-only, svg')) continue;
    const name = `${el.tagName}.${el.className} "${(el.textContent || '').trim().slice(0, 30)}"`;
    if (r.left < -0.5 || r.right > W + 0.5) out.push('ngoài khung: ' + name);
    const cs = getComputedStyle(el); if (cs.overflowX !== 'visible' && el.scrollWidth > el.clientWidth + 1) out.push('cắt chữ: ' + name);
    if (el.matches('.btn, .badge') && el.scrollHeight > el.clientHeight + 1 && cs.overflowY !== 'visible') out.push('cắt chữ dọc: ' + name);
    if (el.matches('.btn, .badge') && r.height > 60) out.push('chữ xuống dòng: ' + name);
  }
  return [...new Set(out)];
}, sel);
async function axe(page: Page) {
  await page.addScriptTag({ path: AXE });
  return page.evaluate(async () => (await (window as any).axe.run('#view, #modal-root, #toast-root', { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa'] })).violations.map((v: any) => `${v.id}: ${v.nodes.map((n: any) => n.target.join(' ')).join(' | ')}`)).catch(e => [String(e)]);
}

for (const size of ['default', 'small'] as const) for (const theme of ['light', 'dark'] as const) for (const lang of ['vi', 'en'] as const) {
  const tag = `${lang}-${theme}-${size}`;
  test(`bố cục ${tag}: thông báo, danh sách, trang đọc, hộp hỏi không cắt chữ, axe không báo lỗi`, async ({ page }) => {
    test.slow();
    // Vừa xoá: thông báo có Hoàn tác, bộ lọc Thùng rác hiện ra
    await open(page, '#/note/' + NOTE, { size, theme, lang, bin: false });
    await deleteFromMenu(page);
    await expect(page.locator('#toast-root .toast[data-undo]')).toBeVisible(); await expect(chip(page)).toHaveCount(1);
    await shot(page, `1-deleted-${tag}`); expect(await clipped(page, '#toast-root .toast')).toEqual([]);
    const lines = await page.locator('#toast-root .toast[data-undo] > span').evaluate(el => Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight || '20')));
    expect(lines).toBeLessThanOrEqual(2);

    await open(page, '#/notes', { size, theme, lang });
    await chip(page).click(); await expect(chip(page)).toHaveAttribute('aria-pressed', 'true'); await expect(rows(page)).toHaveCount(3);
    // Bộ lọc đang chọn nằm trọn trong khung nhìn
    const c = (await chip(page).boundingBox())!; expect(c.x).toBeGreaterThanOrEqual(0); expect(c.x + c.width).toBeLessThanOrEqual(SIZES[size].width);
    await page.mouse.move(1, 1); await shot(page, `2-trash-${tag}`);
    if (size === 'small') { await rows(page).first().scrollIntoViewIfNeeded(); await rows(page).last().scrollIntoViewIfNeeded(); await shot(page, `2b-trash-scrolled-${tag}`); }
    expect(await clipped(page, '.trash-policy, .trash-row')).toEqual([]);
    // Tên dài hiện đủ; ở cửa sổ hẹp số ngày và nút nằm dưới tên, cùng một hàng
    await expect(rows(page).first()).toContainText(LONG[lang]);
    const box = (sel: string) => rows(page).first().locator(sel).evaluate(el => { const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, mid: (r.top + r.bottom) / 2 }; });
    const [title, left, acts] = [await box('.od-field'), await box('.trash-left'), await box('.trash-acts')];
    if (size === 'small') expect(left.top).toBeGreaterThanOrEqual(title.bottom); else expect(left.mid).toBeLessThan(title.bottom);
    expect(Math.abs(left.mid - acts.mid)).toBeLessThan(6);
    expect(await axe(page)).toEqual([]);

    await page.locator('[data-action="trash-empty"]').click(); await expect(page.locator('#modal-root .btn-danger')).toBeVisible();
    await expect(page.locator('#modal-root .modal-foot [data-action="close-modal"]')).toBeFocused();
    await shot(page, `4-empty-${tag}`); expect(await clipped(page, '#modal-root .modal')).toEqual([]); await page.keyboard.press('Escape');

    await rows(page).first().locator('a').click(); await expect(page).toHaveURL(/#\/trash\/bin-long$/);
    await page.mouse.move(1, 1); await shot(page, `3-note-${tag}`);
    expect(await clipped(page, '.trash-bar, .note-crumb, h1')).toEqual([]);
    await expect(page.locator('.trash-where')).toBeVisible({ visible: size === 'default' });
    expect(await axe(page)).toEqual([]);
  });
}

test('xoá, Hoàn tác, xoá lại, Khôi phục, Xoá ngay: chuột', async ({ page }) => {
  await open(page, '#/note/' + NOTE, { bin: false });
  const before = (await store(page)).notes.find((n: any) => n.id === NOTE);
  await deleteFromMenu(page); await expect(page.locator('#modal-root')).toBeEmpty(); await expect(page).toHaveURL(/#\/notes$/);
  await page.locator('[data-toast-undo]').click(); await expect(page).toHaveURL(new RegExp(NOTE + '$'));
  expect((await store(page)).notes.find((n: any) => n.id === NOTE)).toEqual(before); await expect(page.locator('.editor.is-meet .enhanced')).toBeVisible();
  await deleteFromMenu(page); await page.reload(); await chip(page).click();
  await page.getByRole('button', { name: /^Restore: / }).click(); await expect(chip(page)).toHaveCount(0);
  await page.goto('/#/note/' + NOTE); await deleteFromMenu(page); await chip(page).click();
  await page.getByRole('button', { name: /^Delete now: / }).click(); await page.locator('#modal-root .btn-danger').click();
  await expect(chip(page)).toHaveCount(0); await expect(page.locator('#view [data-value="all"][data-action="notes-filter"]')).toHaveAttribute('aria-pressed', 'true');
  const s = await store(page); expect([s.trash, s.notes.some((n: any) => n.id === NOTE)]).toEqual([[], false]);
});

test('bàn phím: Khôi phục bằng Enter thì focus sang nút của dòng kế tiếp; Enter trên tên mở trang đọc; ⌘Z hoàn tác', async ({ page }) => {
  await open(page, '#/notes'); await chip(page).click();
  const restore = rows(page).locator('[data-action="trash-restore"]');
  await restore.first().focus(); await page.keyboard.press('Enter'); await expect(rows(page)).toHaveCount(2); await expect(restore.first()).toBeFocused();
  await rows(page).first().locator('a').focus(); await page.keyboard.press('Enter'); await expect(page).toHaveURL(/#\/trash\//);
  await page.goto('/#/note/' + NOTE); await deleteFromMenu(page); await expect(page).toHaveURL(/#\/notes$/);
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z'); await expect(page).toHaveURL(new RegExp(NOTE + '$'));
});

for (const size of ['default', 'small'] as const) test(`bàn phím ${size}: Dọn thùng rác xong focus ở bộ lọc Tất cả, Enter lần nữa không lọc theo nhãn`, async ({ page }) => {
  await open(page, '#/notes', { size }); await chip(page).click(); await expect(rows(page)).toHaveCount(3);
  await page.locator('#view [data-action="trash-empty"]').focus(); await page.keyboard.press('Enter');
  await page.locator('#modal-root [data-action="confirm-ok"]').focus(); await page.keyboard.press('Enter');
  await expect(page.locator('#modal-root .modal')).toHaveCount(0); await expect(page.locator('#sr-live')).toHaveText('Trash emptied');
  await expect(page.locator('#view [data-action="notes-tag"]').first()).toBeAttached(); // nhãn đứng kề, node có thể bị dùng lại
  const all = page.locator('#view [data-action="notes-filter"][data-value="all"]'); await expect(all).toBeFocused();
  const count = await page.locator('#view .note-row').count(); await page.keyboard.press('Enter');
  await expect(all).toHaveAttribute('aria-pressed', 'true'); await expect(page.locator('#view .note-row')).toHaveCount(count);
});

test('trang đọc: đổi tab, xem lời thoại, không gõ được chữ nào; quay lại Thùng rác', async ({ page }) => {
  await open(page, '#/trash/bin-long'); const was = (await store(page)).trash.find((n: any) => n.id === 'bin-long');
  for (const v of ['mine', 'enhanced', 'analysis']) {
    await page.locator(`[data-action="note-tab"][data-value="${v}"]`).click(); await expect(page.locator(`[data-action="note-tab"][data-value="${v}"]`)).toHaveAttribute('aria-selected', 'true');
    expect(await page.locator('#view textarea, #view select, #view [contenteditable]').count()).toBe(0);
    await page.locator('.pane-notes .pane-body').click({ position: { x: 60, y: 60 } }); await page.keyboard.type('xyz');
  }
  // Nhấp đúp, Enter, S trên dòng lời thoại không mở ô sửa
  const line = page.locator('#transcript-list [data-i="0"]'); await line.dblclick(); await line.press('Enter'); await line.press('s'); await expect(page.locator('#modal-root')).toBeEmpty();
  expect(await page.locator('#view textarea, #view [contenteditable]').count()).toBe(0);
  const now = (await store(page)).trash.find((n: any) => n.id === 'bin-long');
  expect([now.title, now.raw, now.transcript, now.enhanced?.summary]).toEqual([was.title, was.raw, was.transcript, was.enhanced?.summary]);
  await page.locator('.note-back').click(); await expect(rows(page)).toHaveCount(3); await expect(chip(page)).toHaveAttribute('aria-pressed', 'true');
});

test('app đang mở qua mốc 30 ngày: ghi chú tự mất khỏi thùng rác', async ({ page }) => {
  await open(page, '#/notes'); await chip(page).click(); await expect(rows(page)).toHaveCount(3);
  await page.clock.install({ time: new Date(NOW.getTime() + 2.9 * DAY) }); await page.reload(); await expect(rows(page).or(chip(page)).first()).toBeVisible();
  expect((await store(page)).trash).toHaveLength(3);
  await page.clock.runFor(4 * 3600e3); expect((await store(page)).trash.map((n: any) => n.id)).toEqual(['bin-long', 'bin-cal']);
});
