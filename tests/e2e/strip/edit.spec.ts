import { expect, test, type Page } from '@playwright/test';
import { caretEnd, meeting, openNote, soundReady, stored } from './meeting';
import { say, startLive } from '../recording/live-helpers';

/* #351: sửa biên bản rồi bấm chuột thật sang ô khác và gõ tiếp. Vẽ lại màn ngay trong focusout thì trình duyệt bỏ lần chuyển focus đó,
   và chữ gõ tiếp thành phím tắt (n tạo ghi chú, r mở hộp ghi âm). `.blur()` không bắt được lỗi này. */
test.use({ viewport: { width: 1280, height: 820 } });
const task = (page: Page, i: number) => page.locator('.action-row').nth(i).locator('.check-text-main');
const due = (page: Page, i: number) => page.locator('.task-due').nth(i);
const summary = (page: Page) => page.locator('[data-enh="summary"]');
const decision = (page: Page, i: number) => page.locator('.dec-text').nth(i);
const clear = async (page: Page) => { await page.keyboard.press('ControlOrMeta+a'); await page.keyboard.press('Backspace'); };
const editDue = async (page: Page) => { await due(page, 3).click(); await page.keyboard.type('30/12'); };
const dueSaved = async (page: Page) => { await expect(due(page, 3)).toHaveText('30/12'); expect((await stored(page)).enhanced.actions[3].due).toBe('2026-12-30'); };
const alone = async (page: Page) => { await expect(page.locator('.modal, #palette-input')).toHaveCount(0); expect(page.url()).toMatch(/n-strip$/); };

for (const [name, to, saved] of [
  ['chữ của việc khác', (p: Page) => task(p, 1), (n: any) => n.enhanced.actions[1].text],
  ['Tóm tắt', summary, (n: any) => n.enhanced.summary],
  ['chữ của quyết định', (p: Page) => decision(p, 1), (n: any) => n.enhanced.decisions[1]],
  ['tên ghi chú', (p: Page) => p.locator('#note-title-input'), (n: any) => n.title],
] as const) {
  test(`sửa hạn rồi bấm sang ${name}: chữ gõ tiếp vào đúng ô đó`, async ({ page }) => {
    await openNote(page); await editDue(page); await to(page).click(); await expect(to(page)).toBeFocused(); await page.keyboard.type('Nam ra soat'); await alone(page);
    await page.keyboard.press('Tab'); await expect.poll(async () => saved(await stored(page))).toContain('Nam ra soat'); await dueSaved(page);
  });
}
test('sửa hạn rồi Tab: focus sang ô kế, không về đầu trang; bấm ô chọn thì ô chọn mở', async ({ page }) => {
  await openNote(page); await due(page, 0).click(); await clear(page); await page.keyboard.type('30/12'); await page.keyboard.press('Tab');
  expect(await page.evaluate(() => (document.activeElement as HTMLElement).closest('.action-row')?.querySelector('.check-text-main')?.textContent)).toBe('Chuẩn bị tài khoản dùng thử cho 20 người');
  await editDue(page); await page.locator('.action-row').nth(1).locator('.box').click(); expect((await stored(page)).enhanced.actions[1].done).toBe(true); await dueSaved(page);
});
test('sửa hạn rồi sửa về ngày cũ: lần sửa thứ hai cũng được lưu', async ({ page }) => {
  await openNote(page); const set = async (v: string) => { await due(page, 0).click(); await clear(page); await page.keyboard.type(v); await task(page, 1).click(); await expect(due(page, 0)).toHaveText(v); return (await stored(page)).enhanced.actions[0].due; };
  expect(await set('30/12')).toBe('2026-12-30'); expect(await set('24/12')).toBe('2026-12-24');
});
test('xoá hết chữ của một quyết định rồi bấm sang ô khác và gõ: dòng mất, đánh số lại, chữ vào đúng ô', async ({ page }) => {
  await openNote(page); await decision(page, 1).click(); await clear(page); await summary(page).click(); await page.keyboard.type('Nam ra soat'); await alone(page);
  await expect(page.locator('.dec-num')).toHaveText(['1', '2']); await expect(page.locator('.dec-text')).toHaveText([/Phát hành/, /dùng thử/]); await expect(page.locator('.dec-num').nth(1)).toHaveAttribute('aria-label', /^Quyết định 2, 38:20/); await expect(page.locator('.strip-flag')).toHaveCount(2);
  await decision(page, 1).click(); await expect.poll(async () => (await stored(page)).enhanced.summary).toContain('Nam ra soat'); await caretEnd(page); await page.keyboard.type(' ok'); await summary(page).click();
  expect((await stored(page)).enhanced.decisions).toEqual([meeting().enhanced.decisions[0], '', meeting().enhanced.decisions[2] + ' ok']);
});
test('xoá hết chữ của quyết định rồi bấm ô đánh dấu ở dưới: dòng không chạy khỏi con trỏ, lần bấm vẫn có tác dụng', async ({ page }) => {
  await openNote(page); await decision(page, 0).click(); await clear(page); const b = (await page.locator('.action-row .box').first().boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.down(); await page.waitForTimeout(80); await page.mouse.up(); await expect(page.locator('.dec-num')).toHaveCount(2); expect((await stored(page)).enhanced.actions[0].done).toBe(true);
});
test('xoá quyết định cuối cùng: tóm tắt lên đầu như ghi chú không có quyết định', async ({ page }) => {
  await openNote(page, meeting({ enhanced: { ...meeting().enhanced, decisions: ['Chỉ một'], times: null } })); await decision(page, 0).click(); await clear(page); await page.locator('#transcript-list .t-line').nth(2).locator('.t-text').click();
  await expect(page.locator('.enh-decided')).toHaveCount(0); await expect(page.locator('.enhanced > section').first()).toHaveClass(/enh-lead/);
});
test('xoá hết chữ của việc có hạn: không lưu phần hạn thành tên việc', async ({ page }) => {
  await openNote(page, meeting({ enhanced: { ...meeting().enhanced, actions: [{ text: 'Gửi báo giá (hạn: 30/12)', owner: 'me', due: '2026-12-30', done: false }, { text: 'Việc hai', owner: 'me', done: false }] } }));
  await task(page, 0).click(); await clear(page); await task(page, 1).click(); expect((await stored(page)).enhanced.actions[0].text).toBe(''); await expect(due(page, 0)).toHaveText('');
});
test('đang gõ chữ của việc 2 mà màn vẽ lại: phím tiếp theo vẫn vào việc 2', async ({ page }) => {
  await openNote(page); await task(page, 1).click(); await caretEnd(page); await page.keyboard.type(' mot'); const row = await page.locator('.action-row').nth(1).elementHandle();
  for (const more of [' hai', ' ba']) { await page.evaluate(() => { window.dispatchEvent(new HashChangeEvent('hashchange')); }); await expect(task(page, 1)).toBeFocused(); await page.keyboard.type(more); }
  expect(await row!.evaluate(e => e.isConnected)).toBe(true); await summary(page).click(); const n = await stored(page);
  expect(n.enhanced.actions[1].text).toBe('Chuẩn bị tài khoản dùng thử cho 20 người mot hai ba'); expect(n.enhanced.decisions).toEqual(meeting().enhanced.decisions); expect(n.enhanced.points).toEqual(meeting().enhanced.points);
});
test('ghi thêm vào ghi chú có biên bản, ghé ghi chú khác rồi quay lại, dừng lúc đang gõ: vẫn ở Ghi chú của tôi', async ({ page }) => {
  await startLive(page); await page.locator('[data-action="rec-stop"]').click(); await page.locator('.modal').getByRole('button', { name: 'Save', exact: true }).click(); await expect(page.locator('.modal')).toHaveCount(0);
  const go = (id: string) => page.evaluate(h => { location.hash = h; }, '#/note/' + id);
  await go('n-standup-0210'); await page.locator('.toolbar [data-action="open-note-menu"]').click(); await page.locator('.menu [data-action="rec-start"]').click(); await page.locator('.modal .btn-primary, .modal .btn-danger').first().click(); await expect(page.locator('.editor.rl')).toBeVisible(); await say(page, 'Câu mới của cuộc họp.');
  await go('n-1on1-minh'); await expect(page.locator('.editor.is-meet')).toBeVisible(); await go('n-standup-0210'); await expect(page.locator('.editor.rl')).toBeVisible();
  const area = page.locator('#notes-area'); await area.click(); await expect(area).toBeFocused(); await area.evaluate((e: HTMLTextAreaElement) => e.setSelectionRange(e.value.length, e.value.length)); await page.keyboard.type(' mot'); await expect(area).toHaveValue(/ mot$/); await page.evaluate(() => { (document.querySelector('[data-action="rec-stop"]') as HTMLElement).click(); });
  await expect(page.locator('.editor.rl')).toHaveCount(0); await expect(page.locator('.pane-notes [role="tab"][data-value="mine"]')).toHaveAttribute('aria-selected', 'true'); await expect(area).toHaveValue(/ mot$/);
});
test('tên người làm dài: nội dung không vượt mép tờ, từ 768 tới 1440 px', async ({ page }) => {
  const names = ['Trần Quốc Dũng', 'Nguyễn Hoàng Phương Thảo', 'Nguyễn Hoàng Phương Thảo Nguyên']; const n = meeting({ speakers: { spk2: names[0], spk3: names[1], spk4: names[2] } }); n.enhanced.actions[3].owner = 'spk4'; n.enhanced.actions[3].due = '2026-12-31'; await openNote(page, n);
  for (const width of [360, 768, 800, 900, 1024, 1179, 1180, 1280, 1440]) {
    await page.setViewportSize({ width, height: 820 }); await page.waitForTimeout(120);
    const over = await page.evaluate(() => { const right = (e: Element) => e.getBoundingClientRect().right - parseFloat(getComputedStyle(e).paddingRight); const p = document.querySelector('.pane-notes')!; const edge = p.getBoundingClientRect().right - parseFloat(getComputedStyle(p).paddingRight); return [...p.querySelectorAll('.enhanced *')].filter(e => !e.closest('.task-acts, .sr-only') && e.getClientRects().length && right(e) > edge + 1).map(e => `${e.tagName}.${e.className} ${Math.round(right(e) - edge)}`); });
    expect(over, `${width} px`).toEqual([]);
    // Đo chữ thật bằng Range: dưới 1180 px tên là chữ inline, clientWidth luôn bằng 0
    const cut = await page.locator('.task-who .sel-val').evaluateAll(l => l.filter(e => { const r = document.createRange(); r.selectNodeContents(e); const inline = getComputedStyle(e).display === 'inline'; const edge = (inline ? e.closest('.action-row')! : e).getBoundingClientRect().right; return Math.max(...[...r.getClientRects()].map(x => x.right)) > edge + 1; }).map(e => e.textContent));
    if (width < 1180) expect(cut, `${width} px`).toEqual([]); else expect(cut, `${width} px: tên 24 ký tự phải hiện đủ`).not.toContain(names[1]);
  }
});
test('tên và giờ trên dải: chương bắt đầu lúc người đó nói liền (02:42 và 13:30)', async ({ page }) => {
  await openNote(page); await expect(page.locator('.strip-name', { hasText: 'Minh Thu' }).first()).toHaveText('Minh Thu 02:42'); await expect(page.locator('.strip-name', { hasText: 'Dũng' }).first()).toHaveAttribute('aria-label', /13:30/);
});
test('máy không phát được file ghi âm: có thông báo; bị dừng giữa chừng thì không', async ({ page }) => {
  await openNote(page); await soundReady(page); const fail = (name: string) => page.evaluate(n => { HTMLMediaElement.prototype.play = () => Promise.reject(new DOMException('x', n)); }, name);
  await fail('AbortError'); await page.locator('#strip-box .strip-play').click(); await page.waitForTimeout(150); expect(await page.locator('#toast-root > *').count()).toBe(0); // đếm ngay: toHaveCount chờ tới khi thông báo tự mất
  await fail('NotSupportedError'); await page.locator('.strip-flag').first().click(); await expect(page.locator('#toast-root')).toContainText('Không phát được file ghi âm.');
});
test('trỏ và bấm: cờ, nút phát và dòng quyết định đổi hình', async ({ page }) => {
  await openNote(page); const css = (sel: string, k: string) => page.locator(sel).first().evaluate((e, k) => getComputedStyle(e).getPropertyValue(k), k);
  const parts = [['.strip-flag', '.strip-flag > span', 'transform'], ['#strip-box .strip-play', '#strip-box .strip-play', 'box-shadow'], ['.dec-num', '.decided li', 'background-color']] as const;
  for (const [at, look, prop] of parts) {
    await page.mouse.move(700, 600); const rest = await css(look, prop); await page.locator(at).first().hover(); await expect.poll(() => css(look, prop)).not.toBe(rest); await page.waitForTimeout(250); const hover = await css(look, prop);
    await page.mouse.down(); await expect.poll(() => css(look, prop)).not.toBe(hover); expect(await css(look, prop)).not.toBe(rest); await page.mouse.move(700, 600); await page.mouse.up();
  }
});

/* Đổi sang app khác (⌘Tab) giữa lúc sửa: Chromium bắn focusout nhưng document.hasFocus() là false và ô vẫn là ô đang sửa khi quay lại.
   Trang headless không tự bắn sự kiện này nên dựng lại đúng hai điều đó. */
const switchApp = (page: Page) => page.evaluate(() => {
  const el = document.activeElement!; const real = document.hasFocus; document.hasFocus = () => false;
  try { el.dispatchEvent(new FocusEvent('focusout', { bubbles: true })); } finally { document.hasFocus = real; }
});
test('xoá chữ của quyết định, đổi app rồi quay lại gõ: dòng còn, chữ vào đúng ô', async ({ page }) => {
  await openNote(page); await decision(page, 0).click(); await clear(page); await switchApp(page); await page.waitForTimeout(50);
  await expect(page.locator('.dec-num')).toHaveCount(3); await expect(decision(page, 0)).toBeFocused(); await page.keyboard.type('Nam'); await alone(page);
  await summary(page).click(); await expect.poll(async () => (await stored(page)).enhanced.decisions[0]).toBe('Nam');
});
test('xoá chữ của việc có hạn, đổi app rồi quay lại gõ: hạn còn', async ({ page }) => {
  await openNote(page, meeting({ enhanced: { ...meeting().enhanced, actions: [{ text: 'Gửi báo giá (hạn: 30/12)', owner: 'me', due: '2026-12-30', done: false }, { text: 'Việc hai', owner: 'me', done: false }] } }));
  await task(page, 0).click(); await clear(page); await switchApp(page); await page.keyboard.type('Goi khach'); await task(page, 1).click();
  await expect(due(page, 0)).toHaveText('30/12'); await expect.poll(async () => (await stored(page)).enhanced.actions[0]).toMatchObject({ text: 'Goi khach (hạn: 30/12)', due: '2026-12-30' });
});
test('đang gõ hạn thì đổi app: ô giữ nguyên chữ, gõ tiếp ra đúng ngày; sửa về ngày cũ vẫn lưu', async ({ page }) => {
  await openNote(page, meeting(), { lang: 'en' }); const old = (await due(page, 0).textContent())!;
  await due(page, 0).click(); await clear(page); await page.keyboard.type('12/3'); await switchApp(page); await expect(due(page, 0)).toHaveText('12/3');
  await page.keyboard.type('0'); await task(page, 1).click(); await expect.poll(async () => (await stored(page)).enhanced.actions[0].due).toBe('2026-12-30');
  await due(page, 0).click(); await clear(page); await page.keyboard.type('12/2'); await switchApp(page); await clear(page); await page.keyboard.type(old); await task(page, 1).click();
  await expect.poll(async () => (await stored(page)).enhanced.actions[0].due).toBe('2026-12-24'); await expect(due(page, 0)).toHaveText(old);
});
test('xoá chữ của quyết định rồi Tab hay Shift+Tab: focus ở lại trong biên bản', async ({ page }) => {
  const at = () => page.evaluate(() => (document.activeElement as HTMLElement).closest('.enhanced') ? (document.activeElement as HTMLElement).closest('li')?.className ?? 'khac' : 'mat');
  await openNote(page); await decision(page, 1).click(); await clear(page); await page.keyboard.press('Shift+Tab'); await expect(page.locator('.dec-num')).toHaveCount(2); expect(await at()).not.toBe('mat');
  const one = meeting({ enhanced: { ...meeting().enhanced, decisions: ['Chỉ một'], times: { decisions: [755] } } });
  for (const k of ['Tab', 'Shift+Tab']) { await openNote(page, one); await decision(page, 0).click(); await clear(page); await page.keyboard.press(k); await expect(page.locator('.enh-decided')).toHaveCount(0); expect(await at()).not.toBe('mat'); }
});
