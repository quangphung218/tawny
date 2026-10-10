import { expect, test, type Page } from '@playwright/test';
import { modal, openApp, STORE_KEY, toastWith } from './ai/helpers';

/* Thư mục do người dùng tự quản (T112): tạo, đổi tên, xoá ở thanh bên; chuyển ghi chú vào/ra thư mục; còn sau khi tải lại;
   dữ liệu mẫu có thư mục riêng và mất theo khi xoá dữ liệu mẫu; dữ liệu cũ gắn thư mục cố định được giữ gán. */

const MINE = { id: 'n-mine-t112', title: 'Họp kế hoạch tuần', date: '2026-10-02', start: '10:00', end: '10:30', calendar: false, attendees: ['me'], folder: '', tags: [], template: 'general', duration: 0, raw: '- Chốt phương án hai', transcript: [], enhanced: null };
const section = (page: Page) => page.locator('#sidebar .side-section');
const folderBtn = (page: Page, name: string) => section(page).locator('.folder-row', { hasText: name });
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
  await expect(modal(page).locator('#modal-title')).toHaveText('Thư mục mới');
  await page.locator('#folder-name').fill(name);
  await page.keyboard.press('Enter');
  await expect(toastWith(page, `Đã tạo thư mục “${name}”.`)).toBeVisible();
}
async function openMove(page: Page) {
  await page.locator('.toolbar [data-action="open-note-menu"]').click();
  await modal(page).locator('[data-action="move-note"]').click();
  await expect(modal(page).locator('#modal-title')).toHaveText('Chuyển vào thư mục');
}

test('người dùng mới: mục Thư mục trống có gợi ý và nút tạo; tạo, đổi tên, xoá còn sau khi tải lại', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
  await userWithoutSample(page);
  await expect(section(page).locator('[data-action="go-folder"]')).toHaveCount(0);
  await expect(section(page)).toContainText('Gom ghi chú theo dự án, khách hàng hay chủ đề.');
  await expect(section(page).locator('[data-action="folder-new"]')).toHaveText(/Thư mục mới/);

  // Tạo: tên rỗng báo lỗi, rồi hai thư mục theo thứ tự tạo
  await section(page).locator('[data-action="folder-new"]').click();
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-form="folder"] [data-field="name"]')).toHaveClass(/has-error/);
  await expect(page.locator('[data-folder-error]')).toHaveText('Nhập tên thư mục.');
  await page.locator('#folder-name').fill('Dự án Sao Mai');
  await page.locator('[data-action="folder-save"]').click();
  await expect(folderBtn(page, 'Dự án Sao Mai')).toBeVisible();
  await createFolder(page, 'Khách hàng');
  await expect(section(page).locator('[data-action="go-folder"] .od-truncate')).toHaveText(['Dự án Sao Mai', 'Khách hàng']);

  // Trùng tên không phân biệt hoa thường
  await section(page).locator('[data-action="folder-new"]').click();
  await page.locator('#folder-name').fill('khách HÀNG');
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-folder-error]')).toHaveText('Đã có thư mục “Khách hàng”. Chọn tên khác.');
  await page.keyboard.press('Escape');

  await reload(page);
  await expect(section(page).locator('[data-action="go-folder"] .od-truncate')).toHaveText(['Dự án Sao Mai', 'Khách hàng']);

  // Đổi tên qua menu …
  await folderBtn(page, 'Dự án Sao Mai').locator('[data-action="folder-menu"]').click();
  await modal(page).locator('[data-action="folder-rename"]').click();
  await expect(page.locator('#folder-name')).toHaveValue('Dự án Sao Mai');
  await page.locator('#folder-name').fill('Sao Mai 2026');
  await page.keyboard.press('Enter');
  await expect(toastWith(page, 'Đã đổi tên thư mục thành “Sao Mai 2026”.')).toBeVisible();
  await reload(page);
  await expect(section(page).locator('[data-action="go-folder"] .od-truncate')).toHaveText(['Sao Mai 2026', 'Khách hàng']);

  // Xoá thư mục trống
  await folderBtn(page, 'Sao Mai 2026').locator('[data-action="folder-menu"]').click();
  await modal(page).locator('[data-action="folder-delete"]').click();
  await expect(modal(page)).toContainText('Thư mục “Sao Mai 2026” chưa có ghi chú nào.');
  await modal(page).locator('[data-action="confirm-ok"]').click();
  await reload(page);
  expect((await stored(page)).folders).toEqual(['Khách hàng']);
  expect(errors).toEqual([]);
});

test('chuyển ghi chú vào/ra thư mục từ menu ghi chú: số đếm cập nhật ngay, lọc đúng, còn sau khi tải lại', async ({ page }) => {
  await userWithoutSample(page);
  await createFolder(page, 'Khách hàng');
  await page.goto('/#/note/' + MINE.id);
  await openMove(page);
  const picks = modal(page).locator('[data-action="note-folder-pick"]');
  await expect(picks).toHaveCount(2);
  await expect(picks.first()).toHaveAttribute('aria-pressed', 'true');
  await picks.last().click();
  await expect(toastWith(page, 'Đã chuyển vào thư mục “Khách hàng”.')).toBeVisible();
  await expect(folderBtn(page, 'Khách hàng').locator('[data-action="go-folder"] .small')).toHaveText('1');
  await expect(page.locator('.editor-head .small').first()).toContainText('Khách hàng');
  await expect(page.locator('#folder-select')).toHaveValue(/^f-/);

  await reload(page);
  expect((await stored(page)).notes).toEqual([[MINE.id, expect.stringMatching(/^f-/)]]);
  await folderBtn(page, 'Khách hàng').locator('[data-action="go-folder"]').click();
  await expect(page).toHaveURL(/#\/notes$/);
  await expect(page.locator('.folder-nav [aria-pressed="true"]')).toContainText('Khách hàng');
  await expect(page.locator('#view .note-row')).toHaveCount(1);

  // Bỏ khỏi thư mục
  await page.goto('/#/note/' + MINE.id);
  await openMove(page);
  await picks.first().click();
  await expect(toastWith(page, 'Đã bỏ ghi chú khỏi thư mục.')).toBeVisible();
  await expect(folderBtn(page, 'Khách hàng').locator('[data-action="go-folder"] .small')).toHaveText('0');

  // Ô chọn ở đầu ghi chú cũng dùng thư mục của người dùng
  await page.locator('#folder-select').selectOption({ label: 'Khách hàng' });
  await expect(folderBtn(page, 'Khách hàng').locator('[data-action="go-folder"] .small')).toHaveText('1');
});

test('xoá thư mục đang có ghi chú và đang lọc: hộp nêu số ghi chú, ghi chú về không thư mục, danh sách về Tất cả; Hoàn tác', async ({ page }) => {
  await userWithoutSample(page);
  await createFolder(page, 'Dự án');
  await page.goto('/#/note/' + MINE.id);
  await openMove(page);
  await modal(page).locator('[data-action="note-folder-pick"]').last().click();
  await folderBtn(page, 'Dự án').locator('[data-action="go-folder"]').click();
  await expect(page.locator('.folder-nav [aria-pressed="true"]')).toContainText('Dự án');

  await folderBtn(page, 'Dự án').locator('[data-action="folder-menu"]').click();
  await modal(page).locator('[data-action="folder-delete"]').click();
  await expect(modal(page).locator('#modal-title')).toHaveText('Xoá thư mục?');
  await expect(modal(page)).toContainText('Thư mục “Dự án” có 1 ghi chú. Ghi chú không bị xoá, chỉ không còn nằm trong thư mục nào.');
  await expect(modal(page).getByRole('button', { name: 'Huỷ' })).toBeFocused();
  await modal(page).locator('[data-action="confirm-ok"]').click();
  await expect(page.locator('.folder-nav [aria-pressed="true"]')).toContainText('Tất cả');
  await expect(page.locator('#view .note-row')).toHaveCount(1);
  await expect(page.locator('#view .note-row')).toContainText('Không thư mục');
  await expect(section(page).locator('[data-action="go-folder"]')).toHaveCount(0);
  expect(await stored(page)).toEqual({ folders: [], notes: [[MINE.id, '']] });

  const t = toastWith(page, 'Đã xoá thư mục “Dự án”. 1 ghi chú về không thư mục.');
  await t.getByRole('button', { name: 'Hoàn tác' }).click();
  await expect(folderBtn(page, 'Dự án').locator('[data-action="go-folder"] .small')).toHaveText('1');
  await reload(page);
  expect((await stored(page)).folders).toEqual(['Dự án']);
});

test('dữ liệu mẫu có bốn thư mục riêng; Xoá dữ liệu mẫu thì thư mục mẫu không còn ghi chú cũng mất, thư mục tự tạo giữ nguyên', async ({ page }) => {
  await openApp(page);
  await expect(section(page).locator('[data-action="go-folder"] .od-truncate')).toHaveText(['Sản phẩm', 'Tuyển dụng', 'Khách hàng', 'Cá nhân']);
  await createFolder(page, 'Của tôi');
  await page.locator('[data-action="sample-clear"]').click();
  await expect(modal(page)).toContainText('Thư mục mẫu không còn ghi chú nào (Sản phẩm, Tuyển dụng, Khách hàng, Cá nhân) cũng được bỏ.');
  await modal(page).locator('[data-action="confirm-ok"]').click();
  await expect(section(page).locator('[data-action="go-folder"] .od-truncate')).toHaveText(['Của tôi']);
  await reload(page);
  expect((await stored(page)).folders).toEqual(['Của tôi']);
});

test('dữ liệu cũ (v3) gắn thư mục cố định: chỉ thư mục có ghi chú được tạo lại, gán giữ nguyên', async ({ page }) => {
  await openApp(page);
  await page.evaluate(({ k, note }) => {
    const s = JSON.parse(localStorage.getItem(k) as string);
    delete s.folders; s.schemaVersion = 3;
    s.notes = [{ ...note, id: 'n-old-1', folder: 'ca-nhan' }, { ...note, id: 'n-old-2', folder: 'khach-hang' }, { ...note, id: 'n-old-3', folder: 'thu-muc-la' }];
    localStorage.setItem(k, JSON.stringify(s));
  }, { k: STORE_KEY, note: MINE });
  await reload(page);
  await expect(section(page).locator('[data-action="go-folder"] .od-truncate')).toHaveText(['Khách hàng', 'Cá nhân']);
  expect(await stored(page)).toEqual({ folders: ['Khách hàng', 'Cá nhân'], notes: [['n-old-1', 'ca-nhan'], ['n-old-2', 'khach-hang'], ['n-old-3', '']] });
});
