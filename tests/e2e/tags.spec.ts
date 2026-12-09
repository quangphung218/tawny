import { expect, test, type Page } from '@playwright/test';
import { DONE_ID, openApp, openNote, STORE_KEY, toastWith } from './ai/helpers';
import { expectLayoutSane, watchConsole } from './audit/guard';
import { expectInstantSwitch, stopFrames, watchFrames } from './frames';

/* P9 · Nhãn: thêm tại chỗ ở .meta-row của trình soạn (ô nhập + menu sổ gợi ý nhãn đã dùng, lỗi ngay dưới ô, không hộp thoại),
   bỏ nhãn có Hoàn tác, dải chip Nhãn ở màn Ghi chú để lọc (kết hợp với thư mục ở thanh bên, #191), dữ liệu cũ v4 được chuẩn hoá (migration v5).
   Dữ liệu mẫu: n-standup-0210 có "standup"; "sales" và "ideas" mỗi nhãn ở 2 ghi chú, sáu nhãn khác mỗi nhãn 1 ghi chú. */

const chip = (page: Page) => page.locator(`.meta-row [data-action="add-tag"][data-note="${DONE_ID}"]`);
const input = (page: Page) => page.locator('.meta-row [data-tag-edit]');
const error = (page: Page) => page.locator('.meta-row [data-tag-error]');
const tagsOf = (page: Page) => page.locator('.meta-row .tag').allTextContents();
const suggest = (page: Page) => page.getByRole('menu', { name: 'Tag suggestions' });
const tagNav = (page: Page) => page.locator('.tag-rail');
const tagBtn = (page: Page, name: string) => tagNav(page).locator(`[data-action="notes-tag"][data-value="${name}"]`);
// #191: thư mục chọn ở thanh bên; đang lọc thì màn có chip .folder-chip, bấm chip là bỏ lọc
const folderBtn = (page: Page, id: string) => page.locator(`#sidebar [data-action="go-folder"][data-folder="${id}"]`);
const folderChip = (page: Page) => page.locator('#view .folder-chip');
const rows = (page: Page) => page.locator('#view .note-row');
const storedTags = (page: Page, id: string) => page.evaluate(({ k, id }) => JSON.parse(localStorage.getItem(k) as string).notes.find((n: any) => n.id === id).tags as string[], { k: STORE_KEY, id });
async function reload(page: Page) { await page.reload(); await expect(page.locator('#view h1, #view .title-input').first()).toBeVisible(); }
async function openNotes(page: Page) {
  await page.goto('/#/notes');
  await expect(rows(page).first()).toBeVisible();
  // Chuyển động vào màn (stagger) xong hẳn, để watchFrames chỉ thấy chuyển động do đổi bộ lọc
  await page.evaluate(() => Promise.all(document.querySelector('#view')!.getAnimations({ subtree: true }).filter(a => a.effect?.getComputedTiming().endTime !== Infinity).map(a => a.finished.catch(() => {}))));
  await page.waitForTimeout(100);
}

test('thêm nhãn tại chỗ: không hộp thoại, gợi ý chọn bằng mũi tên và Enter, lỗi trống/trùng dưới ô, ô vẫn mở để thêm tiếp, Esc về chip', async ({ page }) => {
  const errs = watchConsole(page);
  await openApp(page);
  await openNote(page, DONE_ID);
  await chip(page).click();
  await expect(page.locator('#modal-root')).toBeEmpty();
  await expect(input(page)).toBeFocused();

  // Gõ "st": nhãn ghi chú đã có (standup) không nằm trong gợi ý, không gì khớp thì không có menu
  await input(page).pressSequentially('st');
  await expect(suggest(page)).toHaveCount(0);
  // Gõ "k": menu gợi ý nhãn đã dùng có chứa "k", focus vẫn ở ô
  await input(page).fill('');
  await input(page).pressSequentially('k');
  await expect(suggest(page)).toBeVisible();
  await expect(suggest(page).getByRole('menuitem')).toHaveText(['kickoff']);
  await expect(input(page)).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(suggest(page).getByRole('menuitem', { name: 'kickoff' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(toastWith(page, 'Added tag “kickoff”.')).toBeVisible();
  expect(await tagsOf(page)).toEqual(['standup', 'kickoff']);
  // Ô vẫn mở, trống, có focus: gõ tiếp nhãn mới (viết thường) rồi Enter
  await expect(input(page)).toBeFocused();
  await expect(input(page)).toHaveValue('');
  await input(page).pressSequentially('Ưu Tiên');
  await page.keyboard.press('Enter');
  await expect(toastWith(page, 'Added tag “ưu tiên”.')).toBeVisible();
  expect(await tagsOf(page)).toEqual(['standup', 'kickoff', 'ưu tiên']);
  await expect(input(page)).toBeFocused();
  await expect(page.locator('#modal-root')).toBeEmpty();

  // Trống: lỗi ngay dưới ô
  await page.keyboard.press('Enter');
  await expect(input(page)).toHaveAttribute('aria-invalid', 'true');
  await expect(error(page)).toHaveAttribute('role', 'alert');
  await expect(error(page)).toHaveText('Enter a tag name.');
  // Trùng (khác hoa thường): lỗi ngay dưới ô, không thêm
  await input(page).pressSequentially('STANDUP');
  await expect(error(page)).toHaveText('');
  await page.keyboard.press('Enter');
  await expect(error(page)).toHaveText('This note already has the tag “standup”.');
  const box = (await input(page).boundingBox())!; const err = (await error(page).boundingBox())!;
  expect(err.y).toBeGreaterThanOrEqual(box.y + box.height - 1);
  expect(Math.abs(err.x - box.x)).toBeLessThan(40);
  expect(await tagsOf(page)).toEqual(['standup', 'kickoff', 'ưu tiên']);

  // Esc: đóng ô, focus về chip, không thêm gì
  await page.keyboard.press('Escape');
  await expect(input(page)).toHaveCount(0);
  await expect(chip(page)).toBeFocused();
  await expect(page.locator('#modal-root')).toBeEmpty();
  await reload(page);
  expect(await storedTags(page, DONE_ID)).toEqual(['standup', 'kickoff', 'ưu tiên']);
  await expectLayoutSane(page, errs);
});

test('bỏ nhãn rồi Hoàn tác trả lại đúng chỗ; bỏ hẳn thì còn sau khi tải lại', async ({ page }) => {
  await openApp(page);
  await openNote(page, DONE_ID);
  await chip(page).click();
  await input(page).fill('demo');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  expect(await tagsOf(page)).toEqual(['standup', 'demo']);

  await page.locator('[data-action="remove-tag"][data-tag="standup"]').click();
  expect(await tagsOf(page)).toEqual(['demo']);
  expect(await storedTags(page, DONE_ID)).toEqual(['demo']);
  await toastWith(page, 'Removed tag “standup”.').locator('[data-toast-undo]').click();
  expect(await tagsOf(page)).toEqual(['standup', 'demo']);
  expect(await storedTags(page, DONE_ID)).toEqual(['standup', 'demo']);
  // Hoàn tác đưa focus về nút bỏ của nhãn vừa khôi phục
  await expect(page.locator('.meta-row [data-action="remove-tag"][data-tag="standup"]')).toBeFocused();
  await reload(page);
  expect(await tagsOf(page)).toEqual(['standup', 'demo']);

  await page.locator('[data-action="remove-tag"][data-tag="demo"]').click();
  await expect(toastWith(page, 'Removed tag “demo”.')).toBeVisible();
  await reload(page);
  expect(await tagsOf(page)).toEqual(['standup']);
  expect(await storedTags(page, DONE_ID)).toEqual(['standup']);
  await expect(page.locator('#modal-root')).toBeEmpty();
});

test('bỏ nhãn, thêm lại đúng nhãn đó rồi Hoàn tác: chỉ còn một chip, focus về nút bỏ của nhãn', async ({ page }) => {
  await openApp(page);
  await openNote(page, DONE_ID);
  await page.locator('[data-action="remove-tag"][data-tag="standup"]').click();
  const undo = toastWith(page, 'Removed tag “standup”.').locator('[data-toast-undo]');
  await expect(undo).toBeVisible();
  expect(await tagsOf(page)).toEqual([]);

  await chip(page).click();
  await input(page).fill('standup');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  expect(await tagsOf(page)).toEqual(['standup']);

  await undo.click();
  expect(await tagsOf(page)).toEqual(['standup']);
  expect(await storedTags(page, DONE_ID)).toEqual(['standup']);
  await expect(page.locator('.meta-row [data-action="remove-tag"][data-tag="standup"]')).toBeFocused();
});

test('màn Ghi chú: dải Nhãn có số đếm; bấm lọc đúng, kết hợp thư mục, bấm lại bỏ lọc, Xoá bộ lọc về tất cả', async ({ page }) => {
  await openApp(page);
  await openNotes(page);
  const total = await rows(page).count();
  expect(total).toBe(9);
  await expect(tagNav(page)).toHaveAttribute('aria-label', 'Tags');
  // Nhiều ghi chú trước (bằng số thì theo tên): ideas và sales mỗi nhãn 2 ghi chú
  await expect(tagNav(page).locator('[data-action="notes-tag"]').nth(0)).toHaveAttribute('data-value', 'ideas');
  await expect(tagNav(page).locator('[data-action="notes-tag"]').nth(1)).toHaveAttribute('data-value', 'sales');
  await expect(tagBtn(page, 'sales').locator('.chip-count')).toHaveText('2');
  await expect(tagBtn(page, 'ideas').locator('.chip-count')).toHaveText('2');
  await expect(tagBtn(page, 'standup').locator('.chip-count')).toHaveText('1');
  await expect(tagNav(page).locator('[data-action="notes-tag"]')).toHaveCount(8);

  // Lọc theo nhãn
  await tagBtn(page, 'ideas').click();
  await expect(tagBtn(page, 'ideas')).toHaveAttribute('aria-pressed', 'true');
  await expect(rows(page)).toHaveCount(2);
  await expect(rows(page).filter({ hasText: 'Q&A feature brainstorm' })).toHaveCount(1);
  await expect(rows(page).filter({ hasText: 'Weekend idea notes' })).toHaveCount(1);

  // Kết hợp với thư mục: chỉ ghi chú vừa có nhãn vừa trong thư mục
  await folderBtn(page, 'san-pham').click();
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page)).toContainText('Q&A feature brainstorm');
  await expect(tagBtn(page, 'ideas')).toHaveAttribute('aria-pressed', 'true');

  // Bấm lại nhãn đang lọc: bỏ lọc nhãn, giữ thư mục
  await tagBtn(page, 'ideas').click();
  await expect(tagBtn(page, 'ideas')).toHaveAttribute('aria-pressed', 'false');
  await expect(folderBtn(page, 'san-pham')).toHaveAttribute('aria-current', 'true');
  await expect(folderChip(page)).toHaveAttribute('data-folder', 'san-pham');
  await expect(rows(page)).toHaveCount(Number(await folderBtn(page, 'san-pham').locator('.small').textContent()));

  // Thư mục và nhãn không chung ghi chú nào: trống, Xoá bộ lọc về Tất cả và bỏ cả nhãn
  await folderBtn(page, 'tuyen-dung').click();
  await tagBtn(page, 'sales').click();
  await expect(rows(page)).toHaveCount(0);
  await expect(page.locator('#view .empty')).toContainText('No notes tagged “sales” in the current filter.');
  await page.locator('[data-action="notes-clear"]').click();
  await expect(rows(page)).toHaveCount(total);
  await expect(folderChip(page)).toHaveCount(0);
  await expect(tagNav(page).locator('[aria-pressed="true"]')).toHaveCount(0);
  await expect(page.locator('#modal-root')).toBeEmpty();
});

/* Đổi qua lại giữa các nhãn (và bỏ lọc) ở dải Nhãn: danh sách đổi ngay trong một khung hình, dòng chung giữ node (frames.ts). */
for (const theme of ['light', 'dark'] as const) {
  test(`đổi nhãn qua lại (${theme === 'dark' ? 'tối' : 'sáng'}): danh sách đổi ngay, không chớp`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await openApp(page);
    await openNotes(page);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    const total = await rows(page).count();
    // '' là bấm lại nhãn đang lọc để bỏ lọc
    const seq = ['sales', 'ideas', 'standup', '', 'retro', 'sales', '', 'demo', 'ideas', ''];
    let cur = '';
    for (const [i, t] of seq.entries()) {
      const name = t || cur;
      const want = t ? Number(await tagBtn(page, t).locator('.chip-count').textContent()) : total;
      await watchFrames(page);
      await tagBtn(page, name).click();
      await expect(tagBtn(page, name)).toHaveAttribute('aria-pressed', String(!!t));
      await expect(rows(page)).toHaveCount(want);
      await page.waitForTimeout(450); // dài hơn mọi chuyển động dòng (220ms) và thời gian chờ gỡ dòng rời (400ms)
      expectInstantSwitch(await stopFrames(page), `lần ${i + 1}: → ${t || 'bỏ lọc'}`);
      cur = t;
    }
  });
}

test('khổ 390px: ô nhãn, menu gợi ý và lỗi nằm trong màn; màn Ghi chú không cuộn ngang', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const errs = watchConsole(page);
  await openApp(page);
  await openNote(page, DONE_ID);
  await chip(page).click();
  await input(page).pressSequentially('s');
  await expect(suggest(page)).toBeVisible();
  for (const el of [input(page), suggest(page)]) {
    const b = (await el.boundingBox())!;
    expect(b.x).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width).toBeLessThanOrEqual(390);
  }
  // Nhãn trùng: không gì khớp nên menu đóng, lỗi hiện dưới ô
  await input(page).fill('standup');
  await expect(suggest(page)).toHaveCount(0);
  await page.keyboard.press('Enter');
  await expect(error(page)).toHaveText('This note already has the tag “standup”.');
  const eb = (await error(page).boundingBox())!;
  expect(eb.x).toBeGreaterThanOrEqual(0);
  expect(eb.x + eb.width).toBeLessThanOrEqual(390);
  await expectLayoutSane(page);

  await page.goto('/#/notes');
  await expect(rows(page).first()).toBeVisible();
  await expectLayoutSane(page, errs);
});

test('dữ liệu cũ v4 có nhãn viết hoa, trùng, rỗng: được chuẩn hoá khi mở app, lọc theo nhãn đã chuẩn hoá', async ({ page }) => {
  await openApp(page);
  await page.evaluate(k => {
    const s = JSON.parse(localStorage.getItem(k) as string);
    s.schemaVersion = 4;
    s.notes = s.notes.slice(0, 2);
    s.notes[0].tags = ['Sales', 'sales', '  Khẩn   Cấp ', '', 'KHẨN CẤP', 42];
    s.notes[1].tags = ['SALES'];
    localStorage.setItem(k, JSON.stringify(s));
  }, STORE_KEY);
  await reload(page);
  const ids = await page.evaluate(k => JSON.parse(localStorage.getItem(k) as string).notes.map((n: any) => n.id), STORE_KEY);

  await openNotes(page);
  await expect(tagNav(page).locator('[data-action="notes-tag"]')).toHaveCount(2);
  await expect(tagBtn(page, 'sales').locator('.chip-count')).toHaveText('2');
  await expect(tagBtn(page, 'khẩn cấp').locator('.chip-count')).toHaveText('1');
  await tagBtn(page, 'khẩn cấp').click();
  await expect(rows(page)).toHaveCount(1);

  // Lưu lại dạng đã chuẩn hoá ở lần ghi kế tiếp, còn sau khi tải lại
  await openNote(page, ids[1]);
  await page.locator(`.meta-row [data-action="add-tag"][data-note="${ids[1]}"]`).click();
  await input(page).fill('Mới');
  await page.keyboard.press('Enter');
  await expect(toastWith(page, 'Added tag “mới”.')).toBeVisible();
  await reload(page);
  const s = await page.evaluate(k => JSON.parse(localStorage.getItem(k) as string), STORE_KEY);
  expect(s.schemaVersion).toBeGreaterThanOrEqual(5);
  expect(s.notes.find((n: any) => n.id === ids[0]).tags).toEqual(['sales', 'khẩn cấp']);
  expect(s.notes.find((n: any) => n.id === ids[1]).tags).toEqual(['sales', 'mới']);
});

/* Nhãn là dải chip .tag-rail cuộn ngang dưới dải lọc ở mọi khổ (#191 bỏ cột trái .folder-nav). */
const railBtn = (page: Page, name: string) => page.locator(`.tag-rail [data-action="notes-tag"][data-value="${name}"]`);
for (const vp of [{ width: 390, height: 844 }, { width: 900, height: 800 }, { width: 1280, height: 820 }]) {
  test(`khổ ${vp.width}px: dải nhãn dưới dải lọc, lọc đúng, bấm lại bỏ lọc, trang không cuộn ngang`, async ({ page }) => {
    await page.setViewportSize(vp);
    const errs = watchConsole(page);
    await openApp(page);
    await openNotes(page);
    const total = await rows(page).count();
    await expect(page.locator('.folder-nav')).toHaveCount(0);
    // Đúng một nhóm Nhãn hiện ở khổ này, nằm ngay dưới dải lọc
    await expect(page.getByRole('group', { name: 'Tags' })).toHaveCount(1);
    await expect(page.locator('.tag-rail')).toBeVisible();
    await expect(page.locator('.tag-rail [data-action="notes-tag"]')).toHaveCount(8);
    const fb = (await page.locator('.filters').boundingBox())!; const rb = (await page.locator('.tag-rail').boundingBox())!;
    expect(rb.y).toBeGreaterThanOrEqual(fb.y + fb.height - 12);
    // Chip nhãn đầu thẳng hàng với chip lọc đầu (không bị cuộn lệch vào phần đệm)
    const fx = (await page.locator('.filters > .chip').first().boundingBox())!.x;
    const tx = (await page.locator('.tag-rail > .chip').first().boundingBox())!.x;
    expect(Math.abs(tx - fx)).toBeLessThan(2);
    const noOverflow = () => page.evaluate(() => { const se = document.scrollingElement as HTMLElement; return se.scrollWidth <= se.clientWidth; });
    expect(await noOverflow()).toBe(true);

    await railBtn(page, 'ideas').click();
    await expect(railBtn(page, 'ideas')).toHaveAttribute('aria-pressed', 'true');
    await expect(railBtn(page, 'ideas')).toHaveClass(/is-active/);
    await expect(page.locator('.tag-rail [aria-pressed="true"]')).toHaveCount(1);
    await expect(rows(page)).toHaveCount(2);
    await expect(rows(page).filter({ hasText: 'Q&A feature brainstorm' })).toHaveCount(1);
    expect(await noOverflow()).toBe(true);

    // Nhãn ở cuối dải cũng bấm được (dải tự cuộn bên trong)
    const last = page.locator('.tag-rail [data-action="notes-tag"]').last();
    const lastName = (await last.getAttribute('data-value'))!;
    await last.click();
    await expect(railBtn(page, lastName)).toHaveAttribute('aria-pressed', 'true');
    await expect(rows(page)).toHaveCount(Number(await railBtn(page, lastName).locator('.chip-count').textContent()));

    await railBtn(page, lastName).click();
    await expect(railBtn(page, lastName)).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('.tag-rail [aria-pressed="true"]')).toHaveCount(0);
    await expect(rows(page)).toHaveCount(total);
    expect(await noOverflow()).toBe(true);
    await expectLayoutSane(page, errs);
  });
}

test('#191 màn Ghi chú không lặp danh sách thư mục: một nhóm Nhãn, không có nav Thư mục trong màn; đang lọc thì có chip thư mục bỏ lọc được', async ({ page }) => {
  await openApp(page);
  await openNotes(page);
  await expect(page.locator('#view').getByRole('navigation', { name: 'Folders' })).toHaveCount(0);
  await expect(page.locator('#view [data-action="notes-folder"]')).toHaveCount(0);
  const group = page.getByRole('group', { name: 'Tags' });
  await expect(group).toHaveCount(1);
  await expect(group).toHaveClass(/tag-rail/);
  await expect(group).toBeVisible();
  // Danh sách chiếm cả bề rộng cột nội dung: thẳng hàng với ô tìm
  const sb = (await page.locator('#view .search').boundingBox())!; const lb = (await page.locator('#view .list').first().boundingBox())!;
  expect(Math.abs(sb.x - lb.x)).toBeLessThan(2);
  expect(Math.abs(sb.width - lb.width)).toBeLessThan(2);

  await folderBtn(page, 'san-pham').click();
  await expect(folderChip(page)).toBeVisible();
  await expect(folderChip(page)).toHaveAccessibleName('Stop filtering by folder Product');
  await expect(folderChip(page).locator('.chip-count')).toHaveText(await folderBtn(page, 'san-pham').locator('.small').textContent() as string);
  await folderChip(page).click();
  await expect(folderChip(page)).toHaveCount(0);
  await expect(folderBtn(page, 'san-pham')).not.toHaveAttribute('aria-current', 'true');
  await expect(rows(page)).toHaveCount(9);
});
