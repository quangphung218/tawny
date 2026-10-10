import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { modal, openApp, STORE_KEY } from '../ai/helpers';
import { around, GREEN, mark, RED, unmark } from './mark';

/* Ảnh trước/sau T113: thao tác thư mục dùng menu sổ cạnh nút … và sửa tại chỗ thay cho hộp thoại (docs/t113-evidence/README.md).
   Chỉ chạy khi đặt T113_SHOT; không đặt (ví dụ trong npm run test:e2e) thì skip cả file, vì ảnh "trước" chỉ đúng trên mã
   trước T113 và cả hai lần chạy ghi đè ảnh trong docs/t113-evidence/.
   T113_SHOT=before chụp hiện trạng (chỉ xanh trên mã T112, trước T113); T113_SHOT=after chụp từng thao tác mới.
   Cùng dữ liệu (đã xoá dữ liệu mẫu, một ghi chú tự tạo nằm trong thư mục "Dự án Sao Mai"), cùng cửa sổ 1280x800, sáng và tối.
   Chạy: npm run test:e2e --t113_shot=before -- tests/e2e/evidence/t113-folder-menus.spec.ts (hoặc --t113_shot=after) */

const MODE = process.env.T113_SHOT || process.env.npm_config_t113_shot;
const SHOT = MODE === 'before' || MODE === 'after' ? MODE : '';
test.skip(!SHOT, 'chỉ chạy khi đặt T113_SHOT=before hoặc T113_SHOT=after');
const OUT = path.join(process.cwd(), 'docs', 't113-evidence', SHOT || 'none');
const AFTER = SHOT === 'after';

const MINE = { id: 'n-mine-t113', title: 'Họp kế hoạch tuần', date: '2026-10-02', start: '10:00', end: '10:30', calendar: false, attendees: ['me'], folder: '', tags: [], template: 'general', duration: 0, raw: '- Chốt phương án hai', transcript: [], enhanced: null };
const FOLDER = 'Dự án Sao Mai';
const section = (page: Page) => page.locator('#sidebar .side-section');
const menu = (page: Page, level = 0) => page.locator(`[role="menu"][data-level="${level}"]`);

/** Người dùng không còn dữ liệu mẫu, có một ghi chú tự tạo nằm trong thư mục FOLDER (thư mục tạo qua giao diện của từng bản). */
async function setup(page: Page, theme: 'light' | 'dark') {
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
  await section(page).locator('[data-action="folder-new"]').click();
  if (AFTER) { await page.locator('#sidebar [data-folder-edit=""]').fill(FOLDER); await page.keyboard.press('Enter'); }
  else { await page.locator('#folder-name').fill(FOLDER); await page.locator('[data-action="folder-save"]').click(); }
  await expect(section(page).locator('.folder-row', { hasText: FOLDER })).toBeVisible();
  // Gán ghi chú vào thư mục thẳng trong dữ liệu để hai bản cùng xuất phát điểm
  await page.evaluate(({ k, id }) => { const s = JSON.parse(localStorage.getItem(k) as string); s.notes.find((n: any) => n.id === id).folder = s.folders[0].id; localStorage.setItem(k, JSON.stringify(s)); }, { k: STORE_KEY, id: MINE.id });
  await page.goto('/#/note/' + MINE.id);
  await page.reload();
  await expect(page.locator('#note-title-input')).toBeVisible();
  await expect(section(page).locator('.folder-row', { hasText: FOLDER }).locator('[data-action="go-folder"] .small')).toHaveText('1');
  mkdirSync(OUT, { recursive: true });
}
async function shoot(page: Page, file: string) {
  // Mascot chạy animation vô hạn nên không chờ getAnimations(); hiệu ứng mở hộp/menu xong trong ~300ms
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(OUT, file), caret: 'initial' });
  await unmark(page);
}

for (const theme of ['light', 'dark'] as const) {
  const suffix = theme === 'dark' ? '-toi' : '-sang';
  test(`T113 giao diện ${theme === 'dark' ? 'tối' : 'sáng'}, cửa sổ 1280x800`, async ({ page }) => {
    await setup(page, theme);
    const row = section(page).locator('.folder-row', { hasText: FOLDER });
    const more = row.locator('[data-action="folder-menu"]');

    // 1. Nút … của thư mục
    await more.click();
    if (AFTER) {
      await expect(menu(page)).toBeVisible();
      await mark(page, [await around(more, GREEN, 'Nút …', 3), await around(menu(page), GREEN, 'Menu sổ neo cạnh nút: Đổi tên, Xoá thư mục', 6, true)]);
    } else {
      await expect(modal(page).locator('#modal-title')).toContainText(FOLDER);
      await mark(page, [await around(more, RED, 'Nút …', 3), await around(modal(page), RED, 'Hộp thoại giữa màn, che cả app, thêm một bước bấm', 6)]);
    }
    await shoot(page, `1-menu-thu-muc${suffix}.png`);

    // 2. Đổi tên
    if (AFTER) {
      await menu(page).locator('[data-action="folder-rename"]').click();
      const input = page.locator(`#sidebar [data-folder-edit]`);
      await expect(input).toBeFocused();
      await expect(input).toHaveValue(FOLDER);
      await mark(page, [await around(input, GREEN, 'Đổi tên ngay tại chỗ, chữ chọn sẵn; Enter lưu, Esc huỷ', 6, true)]);
      await shoot(page, `2-doi-ten${suffix}.png`);
      await page.keyboard.press('Escape');
      await expect(input).toHaveCount(0);
      await expect(more).toBeFocused();
    } else {
      await modal(page).locator('[data-action="folder-rename"]').click();
      await expect(modal(page).locator('#modal-title')).toHaveText('Đổi tên thư mục');
      await mark(page, [await around(modal(page), RED, 'Hộp Đổi tên: thêm hộp thứ hai, phải bấm Lưu', 6)]);
      await shoot(page, `2-doi-ten${suffix}.png`);
      await page.keyboard.press('Escape');
      await expect(page.locator('#modal-root')).toBeEmpty();
    }

    // 3. Xoá thư mục
    await more.click();
    if (AFTER) {
      await menu(page).locator('[data-action="folder-delete"]').click();
      await expect(section(page).locator('[data-action="go-folder"]')).toHaveCount(0);
      const t = page.locator('#toast-root .toast', { hasText: `Đã xoá thư mục “${FOLDER}”. 1 ghi chú về không thư mục.` });
      await expect(t).toBeVisible();
      await mark(page, [await around(section(page), GREEN, 'Xoá ngay, không hỏi lại', 6), await around(t, GREEN, 'Thông báo nêu số ghi chú, có Hoàn tác', 6)]);
      await shoot(page, `3-xoa-hoan-tac${suffix}.png`);
      await t.getByRole('button', { name: 'Hoàn tác' }).click();
      await expect(row.locator('[data-action="go-folder"] .small')).toHaveText('1');
    } else {
      await modal(page).locator('[data-action="folder-delete"]').click();
      await expect(modal(page).locator('#modal-title')).toHaveText('Xoá thư mục?');
      await mark(page, [await around(modal(page), RED, 'Hộp xác nhận xoá: thêm một bước dù đã có Hoàn tác', 6)]);
      await shoot(page, `3-xoa-hoan-tac${suffix}.png`);
      await page.keyboard.press('Escape');
      await expect(page.locator('#modal-root')).toBeEmpty();
    }

    // 4. Chuyển ghi chú vào thư mục từ menu của ghi chú
    const noteMore = page.locator('.toolbar [data-action="open-note-menu"]');
    await noteMore.click();
    if (AFTER) {
      await menu(page).locator('[data-action="move-note"]').hover();
      await expect(menu(page, 1)).toBeVisible();
      const picks = menu(page, 1).locator('[data-action="note-folder-pick"]');
      await expect(picks).toHaveCount(2);
      await expect(picks.last()).toHaveAttribute('aria-checked', 'true');
      await mark(page, [
        await around(noteMore, GREEN, 'Nút …', 3),
        await around(menu(page), GREEN, 'Menu ghi chú sổ cạnh nút', 6, true),
        await around(menu(page, 1), GREEN, 'Menu con: thư mục đang chọn có dấu tick, Không thư mục, + Thư mục mới', 6, true),
      ]);
      await shoot(page, `4-chuyen-thu-muc${suffix}.png`);
      await page.keyboard.press('Escape');
      await expect(menu(page)).toHaveCount(0);
      await expect(noteMore).toBeFocused();
    } else {
      await expect(modal(page).locator('#modal-title')).toHaveText('Tuỳ chọn ghi chú');
      await modal(page).locator('[data-action="move-note"]').click();
      await expect(modal(page).locator('#modal-title')).toHaveText('Chuyển vào thư mục');
      await mark(page, [await around(noteMore, RED, 'Nút …', 3), await around(modal(page), RED, 'Hai hộp liên tiếp: Tuỳ chọn ghi chú rồi Chuyển vào thư mục', 6)]);
      await shoot(page, `4-chuyen-thu-muc${suffix}.png`);
      await page.keyboard.press('Escape');
    }
  });
}
