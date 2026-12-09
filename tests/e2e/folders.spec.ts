import { expect, test, type Page } from '@playwright/test';
import { modal, openApp, STORE_KEY, toastWith } from './ai/helpers';
import { expectInstantSwitch, settleView, stopFrames, watchFrames } from './frames';
import { runSidebarFolderScenario } from './sidebar-folders';

/* Thư mục do người dùng tự quản (T112) với thao tác bằng menu sổ và ô sửa tại chỗ (T113): tạo, đổi tên, xoá ở thanh bên;
   chuyển ghi chú vào/ra thư mục từ menu con; còn sau khi tải lại; menu đóng khi bấm ra ngoài / Esc, đi bằng bàn phím,
   không bị cắt mép cửa sổ; dữ liệu mẫu có thư mục riêng và mất theo khi xoá dữ liệu mẫu; dữ liệu cũ gắn thư mục cố định được giữ gán.
   T114: chuyển qua lại giữa Tất cả và các thư mục thì danh sách đổi ngay trong một khung hình (xem frames.ts). */

const MINE = { id: 'n-mine-t112', title: 'Họp kế hoạch tuần', date: '2026-10-02', start: '10:00', end: '10:30', calendar: false, attendees: ['me'], folder: '', tags: [], template: 'general', duration: 0, raw: '- Chốt phương án hai', transcript: [], enhanced: null };
const section = (page: Page) => page.locator('#sidebar .side-section');
const folderBtn = (page: Page, name: string) => section(page).locator('.folder-row', { hasText: name });
const menu = (page: Page, level = 0) => page.locator(`[role="menu"][data-level="${level}"]`);
const editInput = (page: Page) => page.locator('#sidebar [data-folder-edit]');
const stored = (page: Page) => page.evaluate(k => { const s = JSON.parse(localStorage.getItem(k) as string); return { folders: s.folders.map((f: any) => f.name), notes: s.notes.map((n: any) => [n.id, n.folder]) }; }, STORE_KEY);
async function reload(page: Page) { await page.reload(); await expect(page.locator('#view h1, #view .title-input').first()).toBeVisible(); }

/** Người dùng không còn dữ liệu mẫu, có một ghi chú tự tạo chưa thuộc thư mục nào. */
async function userWithoutSample(page: Page) {
  await openApp(page);
  await page.evaluate(({ k, note }) => { const s = JSON.parse(localStorage.getItem(k) as string); s.notes = [note]; s.folders = []; localStorage.setItem(k, JSON.stringify(s)); }, { k: STORE_KEY, note: MINE });
  await reload(page);
}
async function createFolder(page: Page, name: string) {
  await section(page).locator('[data-action="folder-new"]').click();
  await expect(editInput(page)).toBeFocused();
  await editInput(page).fill(name);
  await page.keyboard.press('Enter');
  await expect(toastWith(page, `Created folder “${name}”.`)).toBeVisible();
}
/** Mở menu … của thư mục và chờ nó hiện */
async function openFolderMenu(page: Page, name: string) {
  await folderBtn(page, name).locator('[data-action="folder-menu"]').click();
  await expect(menu(page)).toBeVisible();
}
/** Mở menu … của ghi chú rồi menu con Chuyển vào thư mục */
async function openMove(page: Page) {
  await page.locator('.toolbar [data-action="open-note-menu"]').click();
  await expect(menu(page)).toBeVisible();
  // Rê vào mép phải của mục cha: ở 390px menu con lật sang trái và che phần giữa của mục cha (chữ English ngắn hơn nên
  // menu hẹp hơn), rê vào giữa thì Playwright thấy menu con nằm đè lên điểm đó và thử lại mãi.
  const parent = menu(page).locator('[data-action="move-note"]');
  const box = (await parent.boundingBox())!;
  await parent.hover({ position: { x: box.width - 6, y: box.height / 2 } });
  await expect(menu(page, 1)).toBeVisible();
  return menu(page, 1).locator('[data-action="note-folder-pick"]');
}

test('người dùng mới: mục Thư mục trống có gợi ý và nút tạo; tạo, đổi tên, xoá ngay tại chỗ, không hộp thoại, còn sau khi tải lại', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
  await userWithoutSample(page);
  await expect(section(page).locator('[data-action="go-folder"]')).toHaveCount(0);
  await expect(section(page)).toContainText('Group notes by project, client or topic.');
  await expect(section(page).locator('[data-action="folder-new"]')).toHaveText(/New folder/);

  // Tạo: dòng ô nhập thay nút; tên rỗng báo lỗi ngay dưới ô; rồi hai thư mục theo thứ tự tạo
  await section(page).locator('[data-action="folder-new"]').click();
  await expect(page.locator('#modal-root')).toBeEmpty();
  await expect(section(page).locator('[data-action="folder-new"]')).toHaveCount(0);
  await page.keyboard.press('Enter');
  await expect(editInput(page)).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#sidebar [data-folder-error]')).toHaveText('Enter a folder name.');
  await editInput(page).fill('Dự án Sao Mai');
  await page.keyboard.press('Enter');
  await expect(folderBtn(page, 'Dự án Sao Mai')).toBeVisible();
  await expect(folderBtn(page, 'Dự án Sao Mai').locator('[data-action="folder-menu"]')).toBeFocused();
  await createFolder(page, 'Khách hàng');
  await expect(section(page).locator('[data-action="go-folder"] .od-truncate')).toHaveText(['Dự án Sao Mai', 'Khách hàng']);

  // Trùng tên không phân biệt hoa thường; Esc bỏ dòng tạo
  await section(page).locator('[data-action="folder-new"]').click();
  await editInput(page).fill('khách HÀNG');
  await page.keyboard.press('Enter');
  await expect(page.locator('#sidebar [data-folder-error]')).toHaveText('There’s already a folder named “Khách hàng”. Choose another name.');
  await page.keyboard.press('Escape');
  await expect(editInput(page)).toHaveCount(0);
  await expect(section(page).locator('[data-action="folder-new"]')).toBeFocused();

  await reload(page);
  await expect(section(page).locator('[data-action="go-folder"] .od-truncate')).toHaveText(['Dự án Sao Mai', 'Khách hàng']);

  // Đổi tên qua menu …: ô nhập tại chỗ, chữ chọn sẵn, Enter lưu
  await openFolderMenu(page, 'Dự án Sao Mai');
  await expect(page.locator('#modal-root')).toBeEmpty();
  await menu(page).locator('[data-action="folder-rename"]').click();
  await expect(menu(page)).toHaveCount(0);
  await expect(editInput(page)).toBeFocused();
  await expect(editInput(page)).toHaveValue('Dự án Sao Mai');
  expect(await editInput(page).evaluate((i: HTMLInputElement) => [i.selectionStart, i.selectionEnd])).toEqual([0, 'Dự án Sao Mai'.length]);
  await page.keyboard.type('Sao Mai 2026');
  await page.keyboard.press('Enter');
  await expect(toastWith(page, 'Renamed folder to “Sao Mai 2026”.')).toBeVisible();
  await expect(editInput(page)).toHaveCount(0);

  // Nhấp đúp tên cũng đổi tên; rời ô (bấm chỗ khác) lưu luôn
  await folderBtn(page, 'Khách hàng').locator('[data-action="go-folder"]').dblclick();
  await expect(editInput(page)).toHaveValue('Khách hàng');
  await editInput(page).fill('Đối tác');
  await page.locator('#view').click();
  await expect(toastWith(page, 'Renamed folder to “Đối tác”.')).toBeVisible();
  await reload(page);
  await expect(section(page).locator('[data-action="go-folder"] .od-truncate')).toHaveText(['Sao Mai 2026', 'Đối tác']);

  // Xoá thư mục trống: xoá ngay, không hỏi, có Hoàn tác
  await openFolderMenu(page, 'Sao Mai 2026');
  await menu(page).locator('[data-action="folder-delete"]').click();
  await expect(page.locator('#modal-root')).toBeEmpty();
  await expect(toastWith(page, 'Deleted folder “Sao Mai 2026”.')).toBeVisible();
  await expect(section(page).locator('[data-action="go-folder"] .od-truncate')).toHaveText(['Đối tác']);
  await reload(page);
  expect((await stored(page)).folders).toEqual(['Đối tác']);
  expect(errors).toEqual([]);
});

test('menu … của thư mục: neo cạnh nút, đóng khi bấm ra ngoài hay Esc, đi bằng mũi tên và Enter, focus về nút …, lật lên khi sát đáy', async ({ page }) => {
  await userWithoutSample(page);
  await createFolder(page, 'Dự án');
  const more = folderBtn(page, 'Dự án').locator('[data-action="folder-menu"]');
  await expect(more).toHaveAttribute('aria-haspopup', 'menu');
  await more.click();
  await expect(menu(page)).toBeVisible();
  await expect(more).toHaveAttribute('aria-expanded', 'true');
  const mb = (await menu(page).boundingBox())!; const bb = (await more.boundingBox())!;
  // Menu nằm sát nút (cách dưới 12px theo chiều dọc) và không che nút
  expect(Math.min(Math.abs(mb.y - (bb.y + bb.height)), Math.abs(bb.y - (mb.y + mb.height)))).toBeLessThan(12);
  await expect(menu(page).getByRole('menuitem', { name: 'Rename' })).toBeFocused();

  // Bấm ra ngoài: đóng
  await page.locator('#view h1').first().click();
  await expect(menu(page)).toHaveCount(0);
  expect(await more.getAttribute('aria-expanded')).toBeNull();

  // Bàn phím: xuống, lên, Esc về nút …
  await more.focus(); await page.keyboard.press('Enter');
  await expect(menu(page).getByRole('menuitem', { name: 'Rename' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(menu(page).getByRole('menuitem', { name: 'Delete folder' })).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(menu(page).getByRole('menuitem', { name: 'Rename' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu(page)).toHaveCount(0);
  await expect(more).toBeFocused();
  // Esc không đóng gì khác (không có hộp thoại) và chữ "n" trong menu không mở ghi chú mới
  await page.keyboard.press('Enter'); await page.keyboard.press('n');
  await expect(page).toHaveURL(/#\/home$/);
  await page.keyboard.press('Escape');

  // Bấm lại nút … khi đang mở: đóng, không mở lại
  await more.click(); await expect(menu(page)).toBeVisible();
  await more.click(); await expect(menu(page)).toHaveCount(0);

  // Cửa sổ thấp, nút … thấp nhất có thể: menu nằm trọn trong cửa sổ và không che nút.
  // #68: phần dưới thanh bên (đổi giao diện, hồ sơ) ghim ở đáy nên nút … thấp nhất nằm ngay trên phần đó, dưới nút luôn còn
  // đủ chỗ cho menu: phần lật lên khi sát đáy kiểm bằng nút … của trình soạn ngay dưới đây (cùng overlays/menu.ts)
  await page.setViewportSize({ width: 1280, height: 300 });
  await page.evaluate(() => document.querySelector('#sidebar')!.scrollTo(0, 10_000));
  await more.click();
  await expect(menu(page)).toBeVisible();
  const low = (await more.boundingBox())!; const lowMenu = (await menu(page).boundingBox())!;
  expect(lowMenu.y).toBeGreaterThanOrEqual(0);
  expect(lowMenu.y + lowMenu.height).toBeLessThanOrEqual(300);
  expect(lowMenu.y >= low.y + low.height || lowMenu.y + lowMenu.height <= low.y, 'menu không che nút …').toBe(true);
  await page.keyboard.press('Escape');

  // Nút … của trình soạn cách đáy 40px: menu lật lên trên và nằm trọn trong cửa sổ.
  // #186: nút nằm ở dòng đầu trang, nên đẩy đầu trang xuống bằng đệm trên thay cho thu nhỏ cửa sổ
  await page.setViewportSize({ width: 1280, height: 520 });
  await page.goto('/#/note/' + MINE.id);
  const noteMore = page.locator('[data-action="open-note-menu"]');
  await noteMore.waitFor();
  for (let i = 0; i < 3; i++) {
    const at = (await noteMore.boundingBox())!;
    await page.locator('.editor').evaluate((el, dy) => { const e = el as HTMLElement; e.style.marginTop = (parseFloat(e.style.marginTop || '0') + dy) + 'px'; }, Math.round(520 - 40 - at.y - at.height));
  }
  // Bàn phím thay cho cú bấm: thẻ báo "đã tạo thư mục" ở góc dưới phải che nút, Playwright sẽ cuộn trang trước khi bấm
  await noteMore.focus();
  await page.keyboard.press('Enter');
  await expect(menu(page)).toBeVisible();
  const box = (await menu(page).boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual((await noteMore.boundingBox())!.y);
  await expect(menu(page)).toHaveClass(/is-up/);
  await page.keyboard.press('Escape');
});

test('chuyển ghi chú vào/ra thư mục từ menu con: số đếm cập nhật ngay, lọc đúng, còn sau khi tải lại; Thư mục mới ngay trong menu', async ({ page }) => {
  await userWithoutSample(page);
  await createFolder(page, 'Khách hàng');
  await page.goto('/#/note/' + MINE.id);
  let picks = await openMove(page);
  await expect(page.locator('#modal-root')).toBeEmpty();
  await expect(picks).toHaveCount(2);
  await expect(picks.first()).toHaveAttribute('aria-checked', 'true');
  await expect(picks.first()).toHaveAttribute('role', 'menuitemradio');
  await picks.last().click();
  await expect(menu(page)).toHaveCount(0);
  await expect(toastWith(page, 'Moved to folder “Khách hàng”.')).toBeVisible();
  await expect(page.locator('.toolbar [data-action="open-note-menu"]')).toBeFocused();
  await expect(folderBtn(page, 'Khách hàng').locator('[data-action="go-folder"] .small')).toHaveText('1');
  await expect(page.locator('.editor-head .small').first()).toContainText('Khách hàng');
  await expect(page.locator('#folder-select')).toHaveValue(/^f-/);

  await reload(page);
  expect((await stored(page)).notes).toEqual([[MINE.id, expect.stringMatching(/^f-/)]]);
  await folderBtn(page, 'Khách hàng').locator('[data-action="go-folder"]').click();
  await expect(page).toHaveURL(/#\/notes$/);
  await expect(page.locator('#view .folder-chip')).toContainText('Khách hàng');
  await expect(page.locator('#view .note-row')).toHaveCount(1);

  // Bỏ khỏi thư mục bằng bàn phím: mũi tên phải mở menu con, Enter chọn
  await page.goto('/#/note/' + MINE.id);
  await page.locator('.toolbar [data-action="open-note-menu"]').click();
  // #186: mục đầu menu là Mẫu, Chuyển vào thư mục là mục thứ hai
  await expect(menu(page).locator('[data-action="open-template-picker"]')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(menu(page).locator('[data-action="move-note"]')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(menu(page, 1)).toBeVisible();
  await expect(menu(page, 1).locator('[data-action="note-folder-pick"]').first()).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(menu(page, 1)).toHaveCount(0);
  await expect(menu(page).locator('[data-action="move-note"]')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await expect(toastWith(page, 'Note removed from its folder.')).toBeVisible();
  await expect(folderBtn(page, 'Khách hàng').locator('[data-action="go-folder"] .small')).toHaveText('0');

  // Thư mục mới ngay trong menu con: tạo rồi chuyển vào luôn
  picks = await openMove(page);
  await menu(page, 1).locator('[data-action="folder-new"]').click();
  const inp = menu(page, 1).locator('[data-folder-menu-new]');
  await expect(inp).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(menu(page, 1).locator('[data-folder-error]')).toHaveText('Enter a folder name.');
  await inp.fill('Dự án B');
  await page.keyboard.press('Enter');
  await expect(menu(page)).toHaveCount(0);
  await expect(toastWith(page, 'Created folder “Dự án B” and moved the note into it.')).toBeVisible();
  await expect(folderBtn(page, 'Dự án B').locator('[data-action="go-folder"] .small')).toHaveText('1');

  // Ô chọn ở đầu ghi chú cũng dùng thư mục của người dùng
  await page.locator('#folder-select').selectOption({ label: 'Khách hàng' });
  await expect(folderBtn(page, 'Khách hàng').locator('[data-action="go-folder"] .small')).toHaveText('1');
  await expect(folderBtn(page, 'Dự án B').locator('[data-action="go-folder"] .small')).toHaveText('0');
});

test('khổ 390px: menu ghi chú và menu con nằm trọn trong màn, menu con nhiều thư mục cuộn được', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 600 });
  await userWithoutSample(page);
  // Thanh bên ẩn ở khổ hẹp: nạp 16 thư mục thẳng vào dữ liệu. #185: với 12 thư mục menu con chỉ tràn 2px nhờ viền 2px;
  // viền 1px của lớp nổi làm nó vừa khít, nên dùng 16 để menu con chắc chắn phải cuộn
  await page.evaluate(k => { const s = JSON.parse(localStorage.getItem(k) as string); s.folders = Array.from({ length: 16 }, (_, i) => ({ id: 'f-tm' + i, name: `Thư mục ${i + 1}`, color: '#DCCBEE' })); localStorage.setItem(k, JSON.stringify(s)); }, STORE_KEY);
  await page.goto('/#/note/' + MINE.id);
  await reload(page);
  const picks = await openMove(page);
  await expect(picks).toHaveCount(17);
  for (const m of [menu(page), menu(page, 1)]) {
    const b = (await m.boundingBox())!;
    expect(b.x).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width).toBeLessThanOrEqual(390);
    expect(b.y).toBeGreaterThanOrEqual(0);
    expect(b.y + b.height).toBeLessThanOrEqual(600);
  }
  expect(await menu(page, 1).evaluate(m => m.scrollHeight > m.clientHeight)).toBe(true);
  // Menu con mở bằng hover thì focus còn ở mục cha: mũi tên phải đưa focus vào, End tới mục cuối (menu cuộn theo)
  await page.keyboard.press('ArrowRight');
  await expect(menu(page, 1).locator('[data-action="note-folder-pick"]').first()).toBeFocused();
  await page.keyboard.press('End');
  await expect(menu(page, 1).locator('[data-action="folder-new"]')).toBeFocused();
  await expect(menu(page, 1).locator('[data-action="folder-new"]')).toBeInViewport();
});

test('xoá thư mục đang có ghi chú và đang lọc: xoá ngay, ghi chú về không thư mục, danh sách về Tất cả; Hoàn tác trả lại gán', async ({ page }) => {
  await userWithoutSample(page);
  await createFolder(page, 'Dự án');
  await page.goto('/#/note/' + MINE.id);
  const picks = await openMove(page);
  await picks.last().click();
  await folderBtn(page, 'Dự án').locator('[data-action="go-folder"]').click();
  await expect(page.locator('#view .folder-chip')).toContainText('Dự án');

  await openFolderMenu(page, 'Dự án');
  await menu(page).locator('[data-action="folder-delete"]').click();
  await expect(page.locator('#modal-root')).toBeEmpty();
  // Về Tất cả: không còn chip thư mục (#191)
  await expect(page.locator('#view .folder-chip')).toHaveCount(0);
  await expect(page.locator('#view .note-row')).toHaveCount(1);
  await expect(page.locator('#view .note-row')).toContainText('No folder');
  await expect(section(page).locator('[data-action="go-folder"]')).toHaveCount(0);
  await expect(section(page).locator('[data-action="folder-new"]')).toBeFocused();
  expect(await stored(page)).toEqual({ folders: [], notes: [[MINE.id, '']] });

  const t = toastWith(page, 'Deleted folder “Dự án”. 1 note is now in no folder.');
  await t.getByRole('button', { name: 'Undo' }).click();
  await expect(folderBtn(page, 'Dự án').locator('[data-action="go-folder"] .small')).toHaveText('1');
  await expect(folderBtn(page, 'Dự án').locator('[data-action="folder-menu"]')).toBeFocused();
  await reload(page);
  expect(await stored(page)).toEqual({ folders: ['Dự án'], notes: [[MINE.id, expect.stringMatching(/^f-/)]] });
});

test('dữ liệu mẫu có bốn thư mục riêng; Xoá dữ liệu mẫu thì thư mục mẫu không còn ghi chú cũng mất, thư mục tự tạo giữ nguyên', async ({ page }) => {
  await openApp(page);
  await expect(section(page).locator('[data-action="go-folder"] .od-truncate')).toHaveText(['Product', 'Hiring', 'Customers', 'Personal']);
  await createFolder(page, 'Của tôi');
  await page.locator('[data-action="sample-clear"]').click();
  await expect(modal(page)).toContainText('Sample folders left with no notes (Product, Hiring, Customers, Personal) will also be removed.');
  await modal(page).locator('[data-action="confirm-ok"]').click();
  await expect(section(page).locator('[data-action="go-folder"] .od-truncate')).toHaveText(['Của tôi']);
  await reload(page);
  expect((await stored(page)).folders).toEqual(['Của tôi']);
});

/* T114: với dữ liệu mẫu (9 ghi chú, 4 thư mục, 3 nhóm ngày), bấm qua lại 12 lần giữa Tất cả và các thư mục: thư mục bấm ở
   thanh bên, Tất cả bấm chip thư mục đang lọc của màn Ghi chú (#191 bỏ cột Thư mục của màn). Mỗi khung hình (requestAnimationFrame) được đo: không khung nào có dòng mờ, dòng cũ đang rời
   hay dòng chạy lại chuyển động xuất hiện; danh sách chỉ có đúng hai trạng thái (trước và sau); ghi chú có ở cả hai thư mục
   giữ nguyên node. Chạy ở giao diện sáng và tối. */
for (const theme of ['light', 'dark'] as const) {
  test(`chuyển qua lại Tất cả và các thư mục (${theme === 'dark' ? 'tối' : 'sáng'}): danh sách đổi ngay, không chớp, không giật, dòng chung giữ node`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await openApp(page);
    await page.goto('/#/notes');
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expect(page.locator('#view .note-row').first()).toBeVisible();
    await settleView(page); // chuyển động vào màn (stagger) xong hẳn
    const total = await page.locator('#view .note-row').count();
    expect(total).toBe(9);

    // Có cả Tất cả ↔ thư mục (chung ghi chú) và thư mục ↔ thư mục (không chung ghi chú)
    const seq = ['san-pham', 'all', 'khach-hang', 'all', 'tuyen-dung', 'all', 'ca-nhan', 'khach-hang', 'san-pham', 'all', 'tuyen-dung', 'all'];
    for (const [i, id] of seq.entries()) {
      // Thư mục: nút ở thanh bên; Tất cả: chip thư mục đang lọc (bấm là bỏ lọc). Cả hai vẽ lại màn Ghi chú tại chỗ
      const btn = id === 'all' ? page.locator('#view .folder-chip') : page.locator(`#sidebar [data-action="go-folder"][data-folder="${id}"]`);
      const want = id === 'all' ? total : Number(await page.locator(`#sidebar [data-folder="${id}"] .small`).textContent());
      await settleView(page);
      await watchFrames(page);
      await btn.click();
      if (id === 'all') await expect(page.locator('#view .folder-chip')).toHaveCount(0);
      else await expect(page.locator('#view .folder-chip')).toHaveAttribute('data-folder', id);
      await expect(page.locator('#view .note-row')).toHaveCount(want);
      await page.waitForTimeout(450); // dài hơn mọi chuyển động dòng (220ms) và thời gian chờ gỡ dòng rời (400ms)
      expectInstantSwitch(await stopFrames(page), `lần ${i + 1}: → ${id}`);
    }
  });
}

/* T115: cửa sổ thấp, thanh bên phải cuộn. #189 bỏ 4 mục ở thanh bên nên 1280x700 không còn cuộn: dùng 1280x540. Bấm thư mục ở thanh bên (nút bị cắt ở mép dưới như trong video), từ Trang chủ
   và giữa các thư mục, bấm nhanh liên tiếp: chọn đúng thư mục, thanh bên không tự cuộn, danh sách đổi ngay (sidebar-folders.ts). */
for (const theme of ['light', 'dark'] as const) {
  test(`thanh bên ở cửa sổ 1280x540 (${theme === 'dark' ? 'tối' : 'sáng'}): bấm thư mục sát mép dưới không làm thanh bên tự cuộn, chọn đúng thư mục, danh sách đổi ngay`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 540 });
    await page.emulateMedia({ colorScheme: theme });
    await openApp(page);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await runSidebarFolderScenario(page, theme === 'dark' ? 'tối' : 'sáng');
  });
}

test('dữ liệu cũ (v3) gắn thư mục cố định: chỉ thư mục có ghi chú được tạo lại, gán giữ nguyên', async ({ page }) => {
  await openApp(page);
  await page.evaluate(({ k, note }) => {
    const s = JSON.parse(localStorage.getItem(k) as string);
    delete s.folders; s.schemaVersion = 3;
    s.notes = [{ ...note, id: 'n-old-1', folder: 'ca-nhan' }, { ...note, id: 'n-old-2', folder: 'khach-hang' }, { ...note, id: 'n-old-3', folder: 'thu-muc-la' }];
    localStorage.setItem(k, JSON.stringify(s));
  }, { k: STORE_KEY, note: MINE });
  await reload(page);
  // Dữ liệu v3 là của người dùng cũ (bản tiếng Việt): thư mục tạo lại lấy tên từ bộ thư mục cố định tiếng Việt, không dịch
  await expect(section(page).locator('[data-action="go-folder"] .od-truncate')).toHaveText(['Khách hàng', 'Cá nhân']);
  expect(await stored(page)).toEqual({ folders: ['Khách hàng', 'Cá nhân'], notes: [['n-old-1', 'ca-nhan'], ['n-old-2', 'khach-hang'], ['n-old-3', '']] });
});
