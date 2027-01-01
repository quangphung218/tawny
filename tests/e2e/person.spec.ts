import { expect, test, type Page } from '@playwright/test';
import { openScreen, STORE_KEY } from './sweep';
import { openSide } from './side-tab';
import { countWork } from './work';

/* #313: trang của một người. Vào từ tên người nói trong lời thoại và từ ⌘K; tick việc, đổi tên, kho lớn. */
const NOTE = 'n-lan-1'; const OLD = 'n-lan-2';
const PAGE = '#/person/pham%20lan';
const PREP = `const base = { start: '09:00', end: '10:00', calendar: false, folder: '', tags: [], template: 'general', duration: 0, raw: '' };
  const sum = (actions, decisions) => ({ summary: 'x', points: [], questions: [], decisions, actions });
  s.notes = [
    { ...base, id: '${NOTE}', title: 'Q4 pricing review with the partner team', date: '2026-10-01', attendees: ['me'], transcript: [['me', 'Hello', 0, 2], ['spk2', 'Hi', 2, 4], ['spk3', 'Morning', 4, 6]], speakers: { spk2: 'Phạm Lan', spk3: 'Other side 2' },
      enhanced: sum([{ text: 'Book the room', owner: 'me', done: false }, { text: 'Send the revised quote to the partner before Friday', owner: 'me', otherOwner: 'Phạm Lan', done: false }], ['Keep the current price until the end of December']) },
    { ...base, id: '${OLD}', title: 'Weekly sync', date: '2026-09-24', attendees: ['me', 'Pham Lan', 'Zoe Park'], transcript: [], enhanced: sum([{ text: 'Share the test plan', owner: 'Pham Lan', done: false }, { text: 'Old and done', owner: 'Pham Lan', done: true }], ['Move the release to October 12']) },
    { ...base, id: 'n-zoe', title: 'Zoe only', date: '2026-09-20', attendees: ['me', 'Zoe Park'], transcript: [], enhanced: null }];`;
const SIZE = { width: 1280, height: 820 };
const open = (page: Page, hash: string, over: Partial<Parameters<typeof openScreen>[2]> = {}) => openScreen(page, hash, { size: SIZE, prep: PREP, ...over });
const title = (page: Page) => page.locator('#person-title');
const actions = (page: Page, id: string) => page.evaluate(([k, i]) => JSON.parse(localStorage.getItem(k)!).notes.find((n: any) => n.id === i).enhanced.actions, [STORE_KEY, id] as const);
const speaker = (page: Page, i: number) => page.locator(`#transcript-list .t-line[data-i="${i}"] [data-action="t-speaker"]`);

test('tên người nói trong lời thoại mở trang của người đó; mỗi dòng mở cuộc họp của nó', async ({ page }) => {
  await open(page, '#/note/' + NOTE);
  await openSide(page); await speaker(page, 1).click();
  const first = page.locator('.menu [role^="menuitem"]').first();
  await expect(first).toHaveText('Open Phạm Lan’s page'); await expect(first).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(title(page)).toHaveText('Phạm Lan'); await expect(page).toHaveTitle(/^Phạm Lan · /);
  await expect(page.locator('.task-row .check-text-main')).toHaveText(['Send the revised quote to the partner before Friday', 'Share the test plan']);
  await expect(page.locator('.person-text')).toHaveText(['Keep the current price until the end of December', 'Move the release to October 12']);
  await expect(page.locator('.note-row')).toHaveCount(2);
  for (const row of ['.person-from', '.person-decision', '.note-row']) {
    await page.locator(row).first().click();
    await expect(page).toHaveURL(new RegExp('#/note/' + NOTE + '$'));
    if (row !== '.note-row') await expect(page.locator('[data-action="note-tab"][data-value="enhanced"]')).toHaveAttribute('aria-selected', 'true');
    await page.goBack(); await expect(title(page)).toBeVisible();
  }
  // Nhãn chung và Tôi: menu như cũ, không có mục mở trang
  await page.goto('/#/note/' + NOTE); await openSide(page);
  for (const i of [0, 2]) {
    await speaker(page, i).click();
    await expect(page.locator('.menu [data-action="t-spk-new"]')).toBeVisible();
    await expect(page.locator('.menu [data-action="open-person"]')).toHaveCount(0);
    await page.keyboard.press('Escape'); await expect(page.locator('.menu')).toHaveCount(0);
  }
});

test('câu có thể là quyết định của tóm tắt nhanh không đếm, không hiện; cuộc họp vẫn có (#412)', async ({ page }) => {
  await open(page, PAGE, { prep: PREP + `s.notes[0].enhanced.by = { provider: 'local', model: '', at: 1 };` });
  await expect(page.locator('.person-text')).toHaveText(['Move the release to October 12']); await expect(page.locator('#person-decisions + .chip-count')).toHaveText('1');
  await expect(page.locator('.note-row')).toHaveCount(2); await expect(page.locator('.task-row')).toHaveCount(2);
});

test('⌘K: gõ tên không dấu, Enter ở hàng Người mở trang', async ({ page }) => {
  await open(page, '#/home');
  await page.keyboard.press('ControlOrMeta+k'); await page.keyboard.type('pham lan');
  const row = page.locator('.palette-item', { hasText: '2 meetings together' }); await expect(row).toContainText('Phạm Lan');
  for (let i = 0; i < 10 && await row.getAttribute('aria-selected') !== 'true'; i++) await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(title(page)).toHaveText('Phạm Lan');
});

test('tick việc: ghi chú gốc đổi, dòng rời trang; hết việc thì có chữ ngắn', async ({ page }) => {
  await open(page, PAGE);
  await page.locator('.task-row input').first().focus(); await page.keyboard.press('Space');
  await expect(page.locator('.task-row')).toHaveCount(1);
  expect((await actions(page, NOTE)).map((a: any) => a.done)).toEqual([false, true]);
  await page.locator('.task-row .check').click();
  await expect(page.locator('.task-row')).toHaveCount(0);
  await expect(page.locator('.person-part').first()).toContainText('No open action items.');
  await page.goto('/#/note/' + OLD); await page.locator('[data-action="note-tab"][data-value="enhanced"]').click();
  await expect(page.locator('.action-row input').first()).toBeChecked();
});

test('đổi tên người nói rồi gộp: trang theo tên đang dùng', async ({ page }) => {
  await open(page, '#/note/' + NOTE);
  await page.locator('[data-action="open-note-menu"]:visible').first().click(); await page.locator('[role="menu"] [data-action="open-speakers"]').click();
  await page.locator('#spk-spk2').fill('Zoe Park'); await page.locator('[data-action="speakers-save"]').click();
  await page.goto('/#/person/zoe%20park');
  await expect(page.locator('.task-row .check-text-main')).toHaveText(['Send the revised quote to the partner before Friday']);
  await expect(page.locator('.note-row')).toHaveCount(3);
  await page.goto('/' + PAGE); await expect(page.locator('.note-row')).toHaveCount(1);
  // Gộp: dòng duy nhất của Zoe sang Tôi
  await page.goto('/#/note/' + NOTE); await openSide(page); await speaker(page, 1).click();
  await page.locator('.menu [data-action="t-spk-set"][data-who="me"]').click();
  await expect(page.locator('.modal')).toContainText('Zoe Park has no lines left in this transcript'); await page.locator('.modal [data-action="confirm-ok"]').click();
  await page.goto('/#/person/zoe%20park');
  await expect(page.locator('.note-row')).toHaveCount(2); await expect(page.locator('.task-row')).toHaveCount(0);
});

test('360 px: menu của người có tên 40 ký tự nằm trong cửa sổ, chữ không bị cắt', async ({ page }) => {
  const name = 'Nguyễn Hoàng Phương Khanh Trần Thị Mỹ Duyên'.slice(0, 40);
  await open(page, '#/note/' + NOTE, { size: { width: 360, height: 560 }, lang: 'vi', prep: `${PREP} s.notes[0].speakers.spk2 = '${name}';` });
  await page.locator('[data-action="editor-pane"][data-value="side"]').click(); await openSide(page); await speaker(page, 1).click();
  const item = page.locator('.menu [data-action="open-person"]'); await expect(item).toHaveText('Mở trang của ' + name);
  const r = (await page.locator('.menu').boundingBox())!; expect(r.x).toBeGreaterThanOrEqual(0); expect(r.x + r.width).toBeLessThanOrEqual(360);
  expect(await item.evaluate(b => [b, ...b.querySelectorAll('*')].some(e => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline'))).toBe(false);
  await item.click(); await expect(title(page)).toHaveText(name);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
});

/** Kho 2.000 ghi chú, mỗi ghi chú có một việc và một quyết định của người này */
const openBig = (page: Page) => open(page, '#/home', { prep: `${PREP} const src = JSON.stringify(s.notes[1]); for (let i = 0; i < 2000; i++) s.notes.push({ ...JSON.parse(src), id: 'n-x' + i, title: 'Note ' + i });` });
test('2.000 ghi chú: mở trang đọc mỗi ghi chú một số lượt cố định, chỉ vẽ trang đầu', async ({ page }) => {
  await openBig(page); const work = await countWork(page); await page.evaluate(h => { location.hash = h; }, PAGE); await expect(title(page)).toBeVisible();
  const n = await work.take(); console.log(`open person page, 2000 notes: ${n} calls`);
  // Đo được khoảng 116 lời gọi hàm mỗi ghi chú
  expect(n).toBeGreaterThan(2000); expect(n).toBeLessThan(2000 * 200);
  await expect(page.locator('.note-row')).toHaveCount(30); await expect(page.locator('.task-row')).toHaveCount(30); await expect(page.locator('.person-decision')).toHaveCount(30);
});

test('2.000 ghi chú: mở trang không chậm thấy được', { tag: '@perf' }, async ({ page }) => {
  await openBig(page);
  const ms = await page.evaluate(hash => new Promise<number>(done => {
    const t0 = performance.now();
    addEventListener('hashchange', () => { document.querySelector('#person-title')!.getBoundingClientRect(); done(performance.now() - t0); }, { once: true });
    location.hash = hash;
  }), PAGE);
  console.log(`open person page, 2000 notes: ${ms.toFixed(1)} ms`);
  expect(ms).toBeLessThan(500);
  await expect(page.locator('.note-row')).toHaveCount(30);
});

test('dữ liệu mẫu có trang mà clip-sweep, focus-sweep, narrow và top-spacing quét, đủ ba phần', async ({ page }) => {
  await openScreen(page, '#/person/leo%20garcia', { size: SIZE });
  await expect(title(page)).toHaveText('Leo Garcia');
  for (const row of ['.task-row', '.person-decision', '.note-row']) expect(await page.locator(row).count(), row).toBeGreaterThan(0);
});

// Ảnh cho PR: SHOT_DIR=<thư mục>
for (const width of [1280, 360]) for (const theme of ['light', 'dark'] as const) for (const lang of ['en', 'vi'] as const) {
  test(`ảnh trang ${width} ${theme} ${lang}`, async ({ page }) => {
    test.skip(!process.env.SHOT_DIR, 'chỉ chạy khi có SHOT_DIR');
    await open(page, PAGE, { size: { width, height: width === 360 ? 740 : 820 }, theme, lang });
    await page.screenshot({ path: `${process.env.SHOT_DIR}/person-${width}-${theme}-${lang}.png` });
  });
}
