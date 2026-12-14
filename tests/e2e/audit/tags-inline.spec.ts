import { expect, test, type Page } from '@playwright/test';
import { DONE_ID, openApp, openNote, toastWith } from '../ai/helpers';
import { expectLayoutSane, watchConsole } from './guard';

// P9 · Nhãn trong trình soạn (src/screens/tags.ts): chip Thêm nhãn đổi thành ô nhập tại chỗ, menu sổ gợi ý nhãn đã dùng,
// lỗi ngay dưới ô. Không còn hộp thoại Thêm nhãn. Ghi chú mẫu n-standup-0210 có sẵn nhãn "standup"; dữ liệu mẫu có "sales".

const chip = (page: Page) => page.locator(`.meta-row [data-action="add-tag"][data-note="${DONE_ID}"]`);
const input = (page: Page) => page.locator('.meta-row [data-tag-edit]');
const error = (page: Page) => page.locator('.meta-row [data-tag-error]');
const tagsOf = (page: Page) => page.locator('.meta-row .tag').allTextContents();
const suggest = (page: Page) => page.getByRole('menu', { name: 'Tag suggestions' });

test('Thêm nhãn tại chỗ: không mở hộp thoại, gợi ý bằng menu sổ, Enter thêm và ô vẫn mở, lỗi dưới ô, Esc về chip', async ({ page }) => {
  const errs = watchConsole(page);
  await openApp(page);
  await openNote(page, DONE_ID);
  await chip(page).click();
  await expect(page.locator('#modal-root')).toBeEmpty();
  await expect(input(page)).toBeFocused();
  await expect(chip(page)).toHaveCount(0);

  // Gõ thì menu gợi ý hiện, focus vẫn ở ô; nhãn ghi chú đã có (standup) không nằm trong gợi ý
  await input(page).pressSequentially('s');
  await expect(suggest(page)).toBeVisible();
  await expect(input(page)).toBeFocused();
  await expect(suggest(page).getByRole('menuitem', { name: 'sales' })).toBeVisible();
  await expect(suggest(page).getByRole('menuitem', { name: 'standup' })).toHaveCount(0);
  // ArrowDown vào menu, Enter chọn: nhãn thêm, ô vẫn mở, trống và có focus
  await page.keyboard.press('ArrowDown');
  await expect(suggest(page).getByRole('menuitem', { name: 'sales' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(toastWith(page, 'Added tag “sales”.')).toBeVisible();
  expect(await tagsOf(page)).toEqual(['standup', 'sales']);
  await expect(input(page)).toHaveValue('');
  await expect(input(page)).toBeFocused();
  await expect(suggest(page)).toHaveCount(0);

  // Enter trong ô thêm đúng chữ đã gõ (viết thường)
  await input(page).fill('Khẩn');
  await page.keyboard.press('Enter');
  await expect(toastWith(page, 'Added tag “khẩn”.')).toBeVisible();
  expect(await tagsOf(page)).toEqual(['standup', 'sales', 'khẩn']);
  await expect(input(page)).toBeFocused();

  // Trống hoặc trùng: lỗi ngay dưới ô, gõ tiếp thì lỗi mất
  await page.keyboard.press('Enter');
  await expect(input(page)).toHaveAttribute('aria-invalid', 'true');
  await expect(error(page)).toHaveAttribute('role', 'alert');
  await expect(error(page)).toHaveText('Enter a tag name.');
  await input(page).pressSequentially('standup');
  await expect(input(page)).not.toHaveAttribute('aria-invalid', 'true');
  await expect(error(page)).toHaveText('');
  await page.keyboard.press('Enter');
  await expect(error(page)).toHaveText('This note already has the tag “standup”.');
  const box = (await input(page).boundingBox())!; const err = (await error(page).boundingBox())!;
  expect(err.y).toBeGreaterThanOrEqual(box.y + box.height);

  // Esc: đóng ô, không thêm gì, focus về chip
  await page.keyboard.press('Escape');
  await expect(input(page)).toHaveCount(0);
  await expect(chip(page)).toBeFocused();
  expect(await tagsOf(page)).toEqual(['standup', 'sales', 'khẩn']);
  await expect(page.locator('#modal-root')).toBeEmpty();
  await expectLayoutSane(page, errs);
});

test('Rời ô nhãn: chữ hợp lệ vẫn được thêm, chữ trùng thì bỏ và báo', async ({ page }) => {
  await openApp(page);
  await openNote(page, DONE_ID);
  await chip(page).click();
  await input(page).fill('mới');
  await page.locator('#note-title-input').click();
  await expect(input(page)).toHaveCount(0);
  await expect(toastWith(page, 'Added tag “mới”.')).toBeVisible();
  expect(await tagsOf(page)).toEqual(['standup', 'mới']);
  await expect(page.locator('#note-title-input')).toBeFocused();

  await chip(page).click();
  await input(page).fill('standup');
  await page.locator('#note-title-input').click();
  await expect(input(page)).toHaveCount(0);
  await expect(toastWith(page, 'This note already has the tag “standup”.')).toBeVisible();
  expect(await tagsOf(page)).toEqual(['standup', 'mới']);
});

test('Gợi ý nhãn bằng chuột: bấm mục thì thêm, ô vẫn mở; vào menu rồi bấm ra ngoài thì ô đóng', async ({ page }) => {
  await openApp(page);
  await openNote(page, DONE_ID);
  await chip(page).click();
  await input(page).pressSequentially('sa');
  await suggest(page).getByRole('menuitem', { name: 'sales' }).click();
  await expect(toastWith(page, 'Added tag “sales”.')).toBeVisible();
  expect(await tagsOf(page)).toEqual(['standup', 'sales']);
  await expect(input(page)).toBeFocused();

  // Ô trống: ArrowDown mở mọi nhãn đã dùng còn lại; bấm ra ngoài thì đóng cả menu lẫn ô, không thêm gì
  await page.keyboard.press('ArrowDown');
  await expect(suggest(page).getByRole('menuitem').first()).toBeFocused();
  await page.locator('#note-title-input').click();
  await expect(suggest(page)).toHaveCount(0);
  await expect(input(page)).toHaveCount(0);
  await expect(chip(page)).toBeVisible();
  expect(await tagsOf(page)).toEqual(['standup', 'sales']);
});

test('Bỏ nhãn: focus sang nhãn kế bên rồi về chip Thêm nhãn, Hoàn tác trả lại đúng chỗ', async ({ page }) => {
  await openApp(page);
  await openNote(page, DONE_ID);
  await chip(page).click();
  await input(page).fill('a');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  expect(await tagsOf(page)).toEqual(['standup', 'a']);

  await page.locator('[data-action="remove-tag"][data-tag="standup"]').click();
  await expect(page.locator('[data-action="remove-tag"][data-tag="a"]')).toBeFocused();
  await page.keyboard.press('Enter');
  expect(await tagsOf(page)).toEqual([]);
  await expect(chip(page)).toBeFocused();
  await toastWith(page, 'Removed tag “a”.').locator('[data-toast-undo]').click();
  expect(await tagsOf(page)).toEqual(['a']);
});

test('Ô nhãn và menu gợi ý ở 390px: không tràn khỏi màn hình', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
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
  await expectLayoutSane(page);
});

/* #227 vòng sửa: đóng menu gợi ý bằng cú bấm chuột vào chính ô nhãn (ví dụ để dời con trỏ). Menu trả focus về nút mở, mà nút
   mở ở đây là ô đang gõ. focusWith không được blur() ô nhập chữ: focusout của ô lưu chữ gõ dở thành nhãn và đóng ô. */
test('bấm vào chính ô nhãn khi menu gợi ý mở: không thêm nhãn dở, ô vẫn mở với chữ đang gõ', async ({ page }) => {
  await openApp(page);
  await openNote(page, DONE_ID);
  await chip(page).click();
  await input(page).pressSequentially('sa');
  await expect(suggest(page)).toBeVisible();
  await input(page).click();
  await expect(suggest(page)).toHaveCount(0);
  await page.waitForTimeout(300); // đủ lâu để focusout (nếu có) lưu nhãn và vẽ lại
  expect(await tagsOf(page)).toEqual(['standup']);
  await expect(input(page)).toBeFocused();
  await expect(input(page)).toHaveValue('sa');
  // Gõ tiếp vẫn vào đúng ô
  await input(page).pressSequentially('les');
  await expect(input(page)).toHaveValue('sales');
});
