import { expect, test, type Page } from '@playwright/test';
import { caretEnd, DECISIONS, meeting, openNote, stored } from './meeting';

/* Các lỗi nhỏ của ghi chú đã xong trước bản 0.4.1 (#351): chỗ nào chỉ là CSS thì đo màu và kích thước thật */
test.use({ viewport: { width: 1280, height: 820 } });
const LONG = 'Nguyễn Hoàng Phương Thảo Nguyên';
const decision = (page: Page, i: number) => page.locator('.dec-text').nth(i);
const summary = (page: Page) => page.locator('[data-enh="summary"]');
const clear = async (page: Page) => { await page.keyboard.press('ControlOrMeta+a'); await page.keyboard.press('Backspace'); };
const undo = (page: Page) => page.locator('.toast [data-toast-undo]');
const decisions = async (page: Page) => (await stored(page)).enhanced.decisions;

for (const theme of ['light', 'dark'] as const) test(`Tìm trong Lời thoại, ${theme}: dòng đang chọn tô cả phần chữ, dòng khác thì không`, async ({ page }) => {
  await openNote(page, meeting(), { theme, settings: { theme } }); await page.keyboard.press('ControlOrMeta+f'); await page.locator('#t-find-q').fill('biên bản'); const cur = page.locator('#transcript-list .is-find-cur'); await expect(cur).toHaveCount(1);
  const bg = (sel: string) => page.locator(sel).first().evaluate(e => getComputedStyle(e).backgroundColor); const sun = await page.evaluate(() => { const x = document.createElement('i'); x.style.background = 'var(--sun-soft)'; document.body.append(x); const c = getComputedStyle(x).backgroundColor; x.remove(); return c; });
  await expect.poll(() => bg('#transcript-list .is-find-cur')).toBe(sun); expect(await bg('#transcript-list .is-find-cur > .od-field')).toBe(sun); expect(await bg('#transcript-list .t-line:not(.is-find-cur) > .od-field')).not.toBe(sun);
});

test('ngôi sao trên dải: vùng bấm từ 24×24 px, hình giữ cỡ', async ({ page }) => {
  for (const [width, art] of [[1280, [22, 24]], [360, [16, 18]]] as const) {
    await page.setViewportSize({ width, height: 820 }); await openNote(page); await expect(page.locator('.strip-star')).toHaveCount(2);
    for (const b of await page.locator('.strip-star').evaluateAll(l => l.map(e => { const r = e.getBoundingClientRect(); const s = e.querySelector('svg')!.getBoundingClientRect(); return { w: r.width, h: r.height, svg: [s.width, s.height] }; }))) { expect(b.w).toBeGreaterThanOrEqual(24); expect(b.h).toBeGreaterThanOrEqual(24); expect(b.svg).toEqual(art); }
  }
});

test('tên ghi chú dài: hiện đủ ở mọi bề rộng, cả khi đang gõ', async ({ page }) => {
  await openNote(page, meeting({ title: 'Họp chốt phạm vi phát hành bản 2.0 với VinaTech, lịch dùng thử cho 20 người và phần xuất biên bản PDF gửi ban giám đốc trước cuối tháng 12 năm nay, kèm báo giá gói nhóm' }));
  const title = page.locator('#note-title-input'); // Nét chữ thò ra khỏi dòng chừng 2 px; một dòng bị cắt là từ 22 px
  const hidden = () => title.evaluate(e => e.scrollHeight - e.clientHeight);
  for (const width of [360, 900, 1280]) { await page.setViewportSize({ width, height: 820 }); await expect.poll(hidden, `${width} px`).toBeLessThan(10); expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0); }
  await title.click(); await page.keyboard.press('ControlOrMeta+a'); await page.keyboard.type('Tên dài thêm từng chữ một '.repeat(9)); expect(await hidden()).toBeLessThan(10);
});

test('tên người làm dài ở cửa sổ hẹp: hiện đủ, dấu phẩy đứng ngay sau tên, bấm được', async ({ page }) => {
  const n = meeting({ speakers: { spk2: 'Trần Quốc Dũng', spk3: LONG, spk4: 'Alexandria Konstantinopoulou-Wellington' } }); n.enhanced.actions[0].due = undefined; await openNote(page, n);
  for (const width of [360, 390, 800, 1100]) {
    await page.setViewportSize({ width, height: 820 }); await page.waitForTimeout(120);
    const rows = await page.locator('.task-who').evaluateAll(l => l.map(who => {
      const val = who.querySelector('.sel-val')!; const lines = [...val.getClientRects()]; const last = lines.at(-1)!; const comma = who.querySelector(':scope > span[aria-hidden]')!.getClientRects()[0]!; const box = val.closest('.action-row')!.getBoundingClientRect();
      return { name: val.textContent, cut: val.scrollWidth > val.clientWidth && getComputedStyle(val).overflow !== 'visible', over: Math.max(...lines.map(r => r.right)) > box.right + 1, gap: Math.abs(comma.left - last.right), drop: Math.abs(comma.top - last.top), hit: who.querySelector('.sel-box')!.getClientRects()[0]!.height };
    }));
    expect(rows.map(r => r.name), `${width} px`).toContain(LONG); for (const r of rows) { expect(r, `${width} px`).toMatchObject({ cut: false, over: false }); expect(r.gap, `${width} px: ${r.name}`).toBeLessThan(2); expect(r.drop, `${width} px: ${r.name}`).toBeLessThan(6); expect(r.hit).toBeGreaterThanOrEqual(24); }
  }
  await page.setViewportSize({ width: 360, height: 820 }); await page.locator('.task-who .sel-box').first().click(); await expect(page.locator('.sel-pop')).toBeVisible(); await page.locator('.sel-opt', { hasText: 'Trần Quốc Dũng' }).click(); await expect(page.locator('.task-who .sel-val').first()).toHaveText('Trần Quốc Dũng');
});

test('xoá hết chữ của một quyết định: có Hoàn tác, chữ về đúng chỗ, đúng số và cờ', async ({ page }) => {
  await openNote(page); await decision(page, 1).click(); await clear(page); await summary(page).click(); await expect(page.locator('.dec-num')).toHaveText(['1', '2']); await expect(page.locator('.toast')).toContainText(`Đã xoá quyết định “${DECISIONS[1]}”.`);
  await undo(page).click(); await expect(page.locator('.dec-text')).toHaveText(DECISIONS); await expect(page.locator('.dec-num')).toHaveText(['1', '2', '3']); await expect(page.locator('.dec-time')).toHaveText(['12:35', '24:10', '38:20']); await expect(page.locator('.strip-flag')).toHaveCount(3); expect(await decisions(page)).toEqual(DECISIONS);
});
test('xoá hết chữ rồi Enter và ⌘Z: quyết định trở lại', async ({ page }) => {
  await openNote(page); await decision(page, 0).click(); await clear(page); await page.keyboard.press('Enter'); await expect(undo(page)).toBeVisible(); await page.keyboard.press('ControlOrMeta+z'); await expect(page.locator('.dec-text')).toHaveText(DECISIONS); expect(await decisions(page)).toEqual(DECISIONS);
});
test('xoá quyết định duy nhất rồi Hoàn tác: mục quyết định trở lại', async ({ page }) => {
  await openNote(page, meeting({ enhanced: { ...meeting().enhanced, decisions: ['Chỉ một'], times: null } })); await decision(page, 0).click(); await clear(page); await summary(page).click(); await expect(page.locator('.enh-decided')).toHaveCount(0);
  await undo(page).click(); await expect(page.locator('.enh-decided .dec-text')).toHaveText(['Chỉ một']); await expect(page.locator('.enh-lead')).toHaveCount(0);
});
test('xoá hết chữ rồi bấm sang màn khác ngay: vẫn có Hoàn tác', async ({ page }) => {
  await openNote(page); await decision(page, 0).click(); await clear(page); await page.locator('#sidebar a[href="#/tasks"]').first().click(); await expect(page.locator('.editor')).toHaveCount(0); await undo(page).click(); expect(await decisions(page)).toEqual(DECISIONS);
});
test('bỏ trống, quay lại ô đó rồi rời lần nữa: một thông báo, Hoàn tác trả chữ ban đầu; gõ chữ mới thì không có thông báo', async ({ page }) => {
  await openNote(page); await decision(page, 0).click(); await clear(page);
  // Rời ô rồi quay lại trước khi dòng được gỡ
  await page.evaluate(() => { const el = document.activeElement as HTMLElement; el.blur(); el.focus(); }); await page.waitForTimeout(80); await expect(page.locator('.toast')).toHaveCount(0); await expect(page.locator('.dec-num')).toHaveCount(3);
  await summary(page).click(); await expect(page.locator('.toast')).toHaveCount(1); await undo(page).click(); expect(await decisions(page)).toEqual(DECISIONS);
  await decision(page, 1).click(); await caretEnd(page); await page.keyboard.type(' nhé'); await summary(page).click(); await expect(undo(page)).toHaveCount(0); expect((await decisions(page))[1]).toBe(DECISIONS[1] + ' nhé');
});
