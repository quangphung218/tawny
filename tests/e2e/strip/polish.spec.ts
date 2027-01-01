import { expect, test, type Page } from '@playwright/test';
import { caretEnd, DECISIONS, meeting, openNote, soundReady, stored } from './meeting';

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
  // Đang phát tới đúng dòng đó: dòng có màu của người nói, phần chữ vẫn tô
  await soundReady(page); await page.evaluate(() => { (document.querySelector('#note-audio') as HTMLAudioElement).currentTime = 16; }); await page.locator('#strip-box .strip-play').click(); await expect(cur).toHaveClass(/is-playing/); // câu này dài 7 giây, đo trong lúc còn phát
  await cur.evaluate(e => Promise.all(e.getAnimations({ subtree: true }).map(a => a.finished.catch(() => null)))); // nền đổi dần: đo sau khi đổi xong
  expect(await bg('#transcript-list .is-find-cur.is-playing > .od-field')).toBe(sun);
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
  for (const width of [360, 900, 1280]) { await page.setViewportSize({ width, height: 820 }); await expect.poll(hidden, `${width} px`).toBeLessThan(10); await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${width} px`).toBeLessThanOrEqual(0); }
  await title.click(); await page.keyboard.press('ControlOrMeta+a'); await page.keyboard.type('Tên dài thêm từng chữ một '.repeat(9)); expect(await hidden()).toBeLessThan(10);
});
test('gõ tên từ một dòng thành ba dòng: khung Lời thoại vẫn vừa cửa sổ, chưa cần vẽ lại màn', async ({ page }) => {
  await openNote(page, meeting({ title: 'Họp' })); const title = page.locator('#note-title-input'); const one = await title.evaluate(e => e.clientHeight); const over = () => page.evaluate(() => Math.round(document.querySelector('.pane-side')!.getBoundingClientRect().bottom - innerHeight)); const was = await over(); expect(was).toBeLessThanOrEqual(0);
  await title.click(); await page.keyboard.press('ControlOrMeta+a'); await page.keyboard.type('Tên dài thêm từng chữ một '.repeat(9)); expect(await title.evaluate(e => e.clientHeight)).toBeGreaterThan(one * 2); await expect.poll(over).toBe(was);
  await page.keyboard.press('ControlOrMeta+a'); await page.keyboard.type('Họp'); await expect.poll(over).toBe(was);
});

test('tên người làm dài ở cửa sổ hẹp: đầu cột hiện đủ tên; đổi người được bằng chuột và bằng bàn phím', async ({ page }) => {
  const n = meeting({ speakers: { spk2: 'Trần Quốc Dũng', spk3: LONG, spk4: 'Alexandria Konstantinopoulou-Wellington' } }); n.enhanced.actions[0].due = undefined; await openNote(page, n);
  for (const width of [360, 390, 800, 1100]) {
    await page.setViewportSize({ width, height: 820 }); await page.waitForTimeout(120);
    const cols = await page.locator('.task-name').evaluateAll(l => l.map(e => ({ name: e.textContent, cut: e.scrollWidth > e.clientWidth + 1, over: e.getBoundingClientRect().right > e.closest('.task-col')!.getBoundingClientRect().right }))); expect(cols.map(c => c.name)).toContain(LONG); for (const c of cols) expect(c, `${width} px`).toMatchObject({ cut: false, over: false });
    // Nút của hàng nằm trong cửa sổ, đủ to để bấm
    const row = page.locator('.action-row').nth(1); await row.hover(); await row.locator('.task-more').click(); for (const b of await row.locator('.task-acts > *').evaluateAll(l => l.map(e => e.getBoundingClientRect()).filter(r => r.width > 1).map(r => [r.left, r.right, r.height]))) { expect(b[0], `${width} px`).toBeGreaterThanOrEqual(0); expect(b[1], `${width} px`).toBeLessThanOrEqual(width); expect(b[2]).toBeGreaterThanOrEqual(24); }
  }
  await page.setViewportSize({ width: 360, height: 820 }); const row = page.locator('.action-row').first(); await row.hover(); await row.locator('.task-more').click(); await row.locator('.sel-box').click(); await expect(page.locator('.sel-pop')).toBeVisible(); await page.locator('.sel-opt', { hasText: 'Trần Quốc Dũng' }).click(); await expect(page.locator('.task-name')).toHaveText(['Trần Quốc Dũng', 'Alexandria Konstantinopoulou-Wellington', 'Bạn']); await expect(page.locator('.task-col').first().locator('.action-row')).toHaveCount(2);
  await page.locator('.task-due').nth(2).focus(); await page.keyboard.press('Tab'); await expect(page.locator('.action-row').nth(2).locator('.task-acts')).toHaveCSS('opacity', '1');
});

test('trỏ vào một việc: không nút nào che chữ, bấm vào chữ là sửa; nút ⋯ mở các nút ở dưới hàng, bấm lần nữa thì đóng', async ({ page }) => {
  await openNote(page); const rows = page.locator('.action-row');
  for (const width of [1440, 1280, 1024, 800, 360]) {
    await page.setViewportSize({ width, height: 820 }); await page.waitForTimeout(120);
    for (let i = 0; i < 4; i++) {
      const row = rows.nth(i); const text = row.locator('.check-text-main'); await row.scrollIntoViewIfNeeded(); await text.hover(); await page.waitForTimeout(60);
      // Quét từng điểm trên mọi dòng chữ: điểm nào cũng phải trả về ô chữ
      const lost = await text.evaluate(el => { let all = 0, off = 0; const r = document.createRange(); r.selectNodeContents(el); for (const b of r.getClientRects()) for (let x = b.left + 1; x < b.right - 1; x += 4) { all++; if (document.elementFromPoint(x, b.top + b.height / 2) !== el) off++; } return all ? off / all : 1; });
      expect(lost, `${width} px, việc ${i}`).toBe(0);
      const b = (await text.boundingBox())!; await page.mouse.click(b.x + b.width * 0.6, b.y + 12); await expect(text, `${width} px, việc ${i}`).toBeFocused(); await expect(page.locator('.sel-pop')).toHaveCount(0);
    }
  }
  await page.setViewportSize({ width: 1280, height: 820 }); await page.waitForTimeout(120); const row = rows.nth(1); const acts = row.locator('.task-acts'); await row.hover();
  const high = (await row.boundingBox())!.height; await row.locator('.task-more').click(); await expect(acts).toHaveCSS('opacity', '1'); await expect(acts.locator('button, .sel-box').first()).toBeFocused();
  const t = (await row.boundingBox())!; const a = (await acts.boundingBox())!; expect(a.y).toBeGreaterThanOrEqual(t.y + t.height - 1); expect((await row.boundingBox())!.height).toBe(high);
  await row.locator('.task-more').click(); await expect(acts).toHaveCSS('opacity', '0');
  // Việc cuối của cột: các nút không bị cắt ở mép dưới, bấm được
  await rows.nth(3).hover(); await rows.nth(3).locator('.task-more').click(); await expect(rows.nth(3).locator('.task-acts')).toHaveCSS('opacity', '1');
  expect(await rows.nth(3).locator('.task-acts').evaluate(e => { const r = e.getBoundingClientRect(); return [r.top + 4, r.bottom - 4].map(y => e.contains(document.elementFromPoint(r.left + r.width / 2, y))).concat(document.querySelector('.task-cols')!.scrollTop === 0); }), 'hiện đủ, khung các cột không cuộn').toEqual([true, true, true]);
  await rows.nth(3).locator('[data-action="remove-action"]').click(); await expect(rows).toHaveCount(3);
});

test('xoá hết chữ của một quyết định: có Hoàn tác, chữ về đúng chỗ, đúng số và cờ', async ({ page }) => {
  await openNote(page); await decision(page, 1).click(); await clear(page); await summary(page).click(); await expect(page.locator('.dec-num')).toHaveText(['1', '2']); await expect(page.locator('.toast')).toContainText(`Đã xoá quyết định “${DECISIONS[1]}”.`);
  await undo(page).click(); await expect(page.locator('.dec-text')).toHaveText(DECISIONS); await expect(page.locator('.dec-num')).toHaveText(['1', '2', '3']); await expect(page.locator('.quote-time')).toHaveText(['12:35', '24:10', '38:20']); await expect(page.locator('.strip-flag')).toHaveCount(3); expect(await decisions(page)).toEqual(DECISIONS);
});
test('xoá hết chữ rồi Enter và ⌘Z: quyết định trở lại', async ({ page }) => {
  await openNote(page); await decision(page, 0).click(); await clear(page); await page.keyboard.press('Enter'); await expect(undo(page)).toBeVisible(); await page.keyboard.press('ControlOrMeta+z'); await expect(page.locator('.dec-text')).toHaveText(DECISIONS); expect(await decisions(page)).toEqual(DECISIONS);
});
test('xoá hai quyết định rồi Hoàn tác từng cái: đúng chữ, đúng thứ tự', async ({ page }) => {
  await openNote(page); for (const _ of [0, 1]) { await decision(page, 0).click(); await clear(page); await summary(page).click(); } await expect(page.locator('.dec-text')).toHaveText([DECISIONS[2]!]); await expect(undo(page)).toHaveCount(2);
  await undo(page).first().click(); await expect(page.locator('.dec-text')).toHaveText([DECISIONS[0]!, DECISIONS[2]!]); await undo(page).first().click(); await expect(page.locator('.dec-text')).toHaveText(DECISIONS); expect(await decisions(page)).toEqual(DECISIONS);
});
test('có biên bản khác trong lúc thông báo còn hiện: thông báo mất, không còn Hoàn tác cho bản cũ', async ({ page }) => {
  const e = meeting().enhanced; await openNote(page, meeting({ versions: [{ id: 'v1', at: 1, provider: null, model: '', data: null }, { id: 'v2', at: 2, provider: null, model: '', data: { ...e, decisions: ['Bản hai'] } }], vActive: 'v1' }));
  await decision(page, 0).click(); await clear(page); await summary(page).click(); await expect(undo(page)).toBeVisible(); await page.evaluate(() => { const b = document.createElement('button'); Object.assign(b.dataset, { action: 'ver-use', note: 'n-strip', id: 'v2' }); document.querySelector('#view')!.append(b); b.click(); });
  await expect(page.locator('.dec-text')).toHaveText(['Bản hai']); await expect(undo(page)).toHaveCount(0);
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
  // Rời, quay lại, rời trong cùng một nhịp: vẫn một thông báo; lần sau có gõ chữ mới thì không thông báo gì
  const twice = (text: string) => decision(page, 0).evaluate((el, text) => { (el as HTMLElement).focus(); el.textContent = ''; (el as HTMLElement).blur(); (el as HTMLElement).focus(); el.textContent = text; (el as HTMLElement).blur(); }, text);
  await expect(undo(page)).toHaveCount(0); await twice('Câu mới'); await page.waitForTimeout(80); await expect(undo(page)).toHaveCount(0); expect((await decisions(page))[0]).toBe('Câu mới'); await twice(''); await expect(page.locator('.dec-num')).toHaveCount(2); await expect(undo(page)).toHaveCount(1); await undo(page).click(); expect((await decisions(page))[0]).toBe('Câu mới');
  await decision(page, 1).click(); await caretEnd(page); await page.keyboard.type(' nhé'); await summary(page).click(); await expect(undo(page)).toHaveCount(0); expect((await decisions(page))[1]).toBe(DECISIONS[1] + ' nhé');
});
