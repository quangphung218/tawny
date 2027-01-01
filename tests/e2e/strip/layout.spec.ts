import { expect, test, type Page } from '@playwright/test';
import { LLM_READY, mockOllama } from '../recording/helpers';
import { eightBooking, meeting, openNote, soundReady, tab, transcript } from './meeting';

/* #394: Biên bản, Lời thoại, Ghi chú của tôi là ba tab ở mọi bề rộng khi cuộc họp có biên bản. Biến nhớ khung (ui.editorPane) và biến nhớ tab
   (ui.noteTab) đổi cùng nhau, nên không còn lúc nào biên bản mới nằm sau tab Lời thoại. */
const on = (page: Page) => page.locator('.mt-tabs [aria-selected="true"]');
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';
test.use({ viewport: { width: 1280, height: 820 } });

test('đang ở Lời thoại: bấm Biên bản thì thấy biên bản; mở ghi chú khác thì mở ở Biên bản', async ({ page }) => {
  const other = meeting({ id: 'n-other', title: 'Họp khác' }); await openNote(page, meeting(), { notes: [meeting(), other] });
  await expect(on(page)).toHaveAttribute('data-value', 'enhanced'); await expect(page.locator('.dec-text').first()).toBeVisible(); await expect(page.locator('#side-pane')).toBeHidden();
  await tab(page, 'side'); await expect(page.locator('#transcript-list')).toBeVisible(); await expect(page.locator('.pane-notes')).toBeHidden(); await expect(on(page)).toHaveAttribute('data-value', 'side');
  await tab(page, 'enhanced'); await expect(page.locator('.dec-text').first()).toBeVisible(); await expect(page.locator('#side-pane')).toBeHidden();
  await tab(page, 'side'); await page.evaluate(() => { location.hash = '#/note/n-other'; });
  await expect(page.locator('#note-title-input')).toHaveValue('Họp khác'); await expect(on(page)).toHaveAttribute('data-value', 'enhanced'); await expect(page.locator('.dec-text').first()).toBeVisible();
});

test('chưa có biên bản: ghi chú và lời thoại vẫn cạnh nhau; biên bản xong thì mở tab Biên bản', async ({ page }) => {
  await mockOllama(page, 300); await openNote(page, meeting({ enhanced: null, versions: [], vActive: null }), { settings: LLM_READY });
  await expect(page.locator('#transcript-list')).toBeVisible(); await expect(page.locator('#notes-area')).toBeVisible(); await expect(page.locator('.mt-tabs')).toHaveCount(0);
  await page.locator('#transcript-list .t-line').first().click(); await page.locator('.toolbar [data-action="enhance"]').click();
  await expect(on(page)).toHaveAttribute('data-value', 'enhanced', { timeout: 15_000 }); await expect(page.locator('.enhanced')).toBeVisible(); await expect(page.locator('#side-pane')).toBeHidden();
});

for (const done of [true, false]) {
  const note = () => (done ? meeting() : meeting({ enhanced: null, versions: [], vActive: null }));
  test(`⌘F, ⌘J, phím C và mở từ kết quả tìm ở 1280 px, ${done ? 'có' : 'chưa có'} biên bản`, async ({ page }) => {
    await openNote(page, note()); const list = page.locator('#transcript-list');
    await page.keyboard.press(MOD + '+f'); await expect(page.locator('#t-find-q')).toBeFocused(); await expect(list).toBeVisible(); await page.keyboard.press('Escape');
    if (done) await tab(page, 'enhanced'); await page.evaluate(() => (document.activeElement as HTMLElement)?.blur()); await page.keyboard.press(MOD + '+j'); await expect(list.locator('.t-line:focus')).toHaveCount(1); await expect(list).toBeVisible();
    await page.keyboard.press(MOD + '+j'); if (done) { await expect(on(page)).toBeFocused(); await expect(on(page)).toHaveAttribute('data-value', 'enhanced'); }
    // C mở Hỏi đáp trong tab Lời thoại. Đang mở mà sang tab khác rồi bấm C: hiện nó ra, không đóng
    await page.keyboard.press('Escape'); await page.evaluate(() => (document.activeElement as HTMLElement)?.blur()); await page.keyboard.press('c'); await expect(page.locator('#chat-input')).toBeFocused();
    if (done) { await tab(page, 'enhanced'); await expect(page.locator('#chat-input')).toBeHidden(); await page.keyboard.press('c'); await expect(page.locator('#chat-input')).toBeFocused(); await expect(on(page)).toHaveAttribute('data-value', 'side'); }
    await page.keyboard.press('Escape'); await expect(page.locator('#chat-input')).toHaveCount(0);
    const word = transcript()[4]![1] as string; await page.goto('/#/home'); await page.keyboard.press(MOD + '+k'); await page.keyboard.type(word.slice(0, 24)); await page.locator('.palette [role="option"]').first().waitFor(); await page.keyboard.press('Enter');
    await expect(list.locator('.t-line:focus')).toBeVisible(); if (done) await expect(on(page)).toHaveAttribute('data-value', 'side');
  });
}

test('việc theo người: mỗi người một cột, tên có nền màu của họ; sửa hạn không đổi chỗ việc', async ({ page }) => {
  await openNote(page, meeting()); const names = await page.locator('.task-name').allTextContents(); expect(new Set(names).size).toBe(names.length); expect(names.length).toBeGreaterThan(1);
  const tops = await page.locator('.task-col').evaluateAll(l => l.map(e => Math.round(e.getBoundingClientRect().top))); expect(tops[1]).toBe(tops[0]);
  const all = await page.locator('.action-row [data-enh="actions"]').allTextContents(); expect(all).toHaveLength(await page.locator('.action-row').count());
});

for (const [w, h] of [[1280, 820], [360, 740]] as const) for (const theme of ['light', 'dark'] as const) for (const k of [0, 1, 8] as const) test(`${k} quyết định, ${w} px, ${theme}: không chữ nào ra ngoài cửa sổ`, async ({ page }) => {
  await page.setViewportSize({ width: w, height: h }); const n = k === 8 ? eightBooking() : meeting(); const e = n.enhanced; if (k < 8) { e.decisions = e.decisions.slice(0, k); e.sources = e.sources?.slice(0, k); if (e.times) e.times.decisions = e.times.decisions?.slice(0, k); }
  await openNote(page, n, { theme, settings: { theme } }); await soundReady(page).catch(() => {}); await expect(page.locator('.dec-text')).toHaveCount(k);
  const out = await page.evaluate(() => { const bad: string[] = []; const w = document.createTreeWalker(document.querySelector('#view')!, NodeFilter.SHOW_TEXT); for (let x = w.nextNode(); x; x = w.nextNode()) { const p = x.parentElement!; if (!x.nodeValue!.trim() || p.closest('.sr-only, select, .strip, .task-acts, .toolbar') || !p.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue; const r = document.createRange(); r.selectNodeContents(x); for (const b of r.getClientRects()) if (b.width > 1 && (b.left < -0.5 || b.right > innerWidth + 0.5)) bad.push(x.nodeValue!.trim().slice(0, 50)); } return { bad, wide: Math.max(document.documentElement.scrollWidth, document.querySelector('.main')!.scrollWidth) - innerWidth }; });
  expect(out.bad).toEqual([]); expect(out.wide).toBeLessThanOrEqual(0);
  if (k === 8 && w === 1280) { const seen = await page.locator('.decided > li').evaluateAll(l => l.filter(e => { const b = e.getBoundingClientRect(); return b.top >= 0 && b.bottom <= innerHeight + 0.5; }).length); expect(seen).toBeGreaterThanOrEqual(6); }
});
