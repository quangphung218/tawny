import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { modal, openApp, STORE_KEY } from '../ai/helpers';
import { around, GREEN, mark, RED, unmark } from './mark';

/* Ảnh trước/sau T112: thư mục do người dùng tự quản thay cho bốn thư mục cố định (docs/t112-evidence/README.md).
   Chỉ chạy khi đặt T112_SHOT; không đặt (ví dụ trong npm run test:e2e) thì skip cả file, vì ảnh "trước" chỉ đúng trên mã
   trước T112 và cả hai lần chạy ghi đè ảnh trong docs/t112-evidence/.
   T112_SHOT=before chụp hiện trạng (chỉ xanh trên mã trước T112); T112_SHOT=after chụp từng thao tác mới.
   Cùng dữ liệu (đã xoá dữ liệu mẫu, một ghi chú tự tạo), cùng cửa sổ 1280x800, giao diện sáng và tối.
   Chạy: npm run test:e2e --t112_shot=before -- tests/e2e/evidence/t112-folders.spec.ts (hoặc --t112_shot=after) */

const MODE = process.env.T112_SHOT || process.env.npm_config_t112_shot;
const SHOT = MODE === 'before' || MODE === 'after' ? MODE : '';
test.skip(!SHOT, 'chỉ chạy khi đặt T112_SHOT=before hoặc T112_SHOT=after');
const OUT = path.join(process.cwd(), 'docs', 't112-evidence', SHOT || 'none');
const AFTER = SHOT === 'after';

const MINE = { id: 'n-mine-t112', title: 'Họp kế hoạch tuần', date: '2026-10-02', start: '10:00', end: '10:30', calendar: false, attendees: ['me'], folder: '', tags: [], template: 'general', duration: 0, raw: '- Chốt phương án hai', transcript: [], enhanced: null };
const FOLDER = 'Dự án Sao Mai';
const sidebarFolders = (page: Page) => page.locator('#sidebar .side-section');

/** Người dùng không còn dữ liệu mẫu, có một ghi chú tự tạo chưa thuộc thư mục nào. */
async function userWithoutSample(page: Page, theme: 'light' | 'dark') {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ colorScheme: theme });
  await openApp(page);
  await page.locator('[data-action="sample-clear"]').click();
  await modal(page).locator('[data-action="confirm-ok"]').click();
  await expect(page.locator('.sample-bar')).toHaveCount(0);
  await page.evaluate(({ k, note }) => { const s = JSON.parse(localStorage.getItem(k) as string); s.notes = [note]; localStorage.setItem(k, JSON.stringify(s)); }, { k: STORE_KEY, note: MINE });
  await page.reload();
  await expect(page.locator('#view h1').first()).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  mkdirSync(OUT, { recursive: true });
}
async function shoot(page: Page, file: string) {
  // Mascot và chấm ghi âm chạy animation vô hạn nên không chờ getAnimations(); hiệu ứng mở hộp xong trong ~200ms
  await page.waitForTimeout(350);
  await page.screenshot({ path: path.join(OUT, file), caret: 'initial' });
  await unmark(page);
}

for (const theme of ['light', 'dark'] as const) {
  const suffix = theme === 'dark' ? '-toi' : '-sang';
  test(`T112 giao diện ${theme === 'dark' ? 'tối' : 'sáng'}, cửa sổ 1280x800`, async ({ page }) => {
    await userWithoutSample(page, theme);
    const section = sidebarFolders(page);

    if (!AFTER) {
      // Lỗi: bốn thư mục cố định của prototype vẫn hiện dù người dùng không có ghi chú nào trong đó, không có nút tạo hay menu
      await expect(section.locator('.folder-item')).toHaveCount(4);
      await expect(section.locator('[data-action="folder-new"]')).toHaveCount(0);
      await expect(section).toContainText('Sản phẩm');
      await mark(page, [await around(section, RED, '4 thư mục cố định, 0 ghi chú: không tạo, đổi tên hay xoá được', 6)]);
      await shoot(page, `1-thu-muc-trong${suffix}.png`);
      return;
    }

    // 1. Thư mục trống: gợi ý ngắn và nút Thư mục mới
    await expect(section.locator('[data-action="go-folder"]')).toHaveCount(0);
    const add = section.locator('[data-action="folder-new"]');
    await expect(add).toBeVisible();
    await mark(page, [await around(section, GREEN, 'Mục Thư mục trống: gợi ý ngắn, nút Thư mục mới', 6)]);
    await shoot(page, `1-thu-muc-trong${suffix}.png`);

    // 2. Tạo thư mục rồi mở menu … của nó
    await add.click();
    await page.locator('#folder-name').fill(FOLDER);
    await page.locator('[data-action="folder-save"]').click();
    const row = section.locator('.folder-row', { hasText: FOLDER });
    await expect(row).toBeVisible();

    // 3. Chuyển ghi chú vào thư mục từ menu của ghi chú
    await page.goto('/#/note/' + MINE.id);
    await page.locator('.toolbar [data-action="open-note-menu"]').click();
    const move = modal(page).locator('[data-action="move-note"]');
    await mark(page, [await around(move, GREEN, 'Menu ghi chú: Chuyển vào thư mục…')]);
    await shoot(page, `3a-menu-ghi-chu${suffix}.png`);
    await move.click();
    await expect(modal(page).locator('#modal-title')).toHaveText('Chuyển vào thư mục');
    const pick = modal(page).locator(`[data-action="note-folder-pick"]`);
    await expect(pick).toHaveCount(2); // Không thư mục + thư mục vừa tạo
    await mark(page, [
      await around(modal(page), GREEN, 'Chọn thư mục: có lựa chọn Không thư mục', 6),
      await around(pick.last(), GREEN, `“${FOLDER}”: bấm để chuyển`, 4, true),
    ]);
    await shoot(page, `3b-chuyen-ghi-chu${suffix}.png`);
    await pick.last().click();
    await expect(page.locator('#toast-root .toast', { hasText: `Đã chuyển vào thư mục “${FOLDER}”.` })).toBeVisible();
    await expect(row.locator('[data-action="go-folder"] .small')).toHaveText('1');

    // 2 (tiếp). Menu … của thư mục: Đổi tên, Xoá thư mục
    await row.locator('[data-action="folder-menu"]').click();
    await expect(modal(page).locator('#modal-title')).toContainText(FOLDER);
    await mark(page, [
      await around(row, GREEN, 'Thư mục vừa tạo: 1 ghi chú, nút …', 4),
      await around(modal(page), GREEN, 'Menu …: Đổi tên, Xoá thư mục', 6),
    ]);
    await shoot(page, `2-menu-thu-muc${suffix}.png`);

    // 4. Xoá thư mục: hộp xác nhận nêu số ghi chú, ghi chú không mất
    await modal(page).locator('[data-action="folder-delete"]').click();
    await expect(modal(page).locator('#modal-title')).toHaveText('Xoá thư mục?');
    await expect(modal(page)).toContainText('1 ghi chú');
    await mark(page, [await around(modal(page), GREEN, 'Xác nhận xoá: nêu 1 ghi chú bên trong, ghi chú chỉ về không thư mục', 6)]);
    await shoot(page, `4-xoa-xac-nhan${suffix}.png`);
    await modal(page).locator('[data-action="confirm-ok"]').click();
    await expect(section.locator('[data-action="go-folder"]')).toHaveCount(0);
    const stored = await page.evaluate(({ k, id }) => { const s = JSON.parse(localStorage.getItem(k) as string); return { folders: s.folders.length, note: s.notes.find((n: any) => n.id === id) }; }, { k: STORE_KEY, id: MINE.id });
    expect(stored.folders).toBe(0);
    expect(stored.note.title).toBe(MINE.title);
    expect(stored.note.folder).toBe('');
  });
}
