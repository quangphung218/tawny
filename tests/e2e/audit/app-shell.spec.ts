import { expect, test, type Page } from '@playwright/test';
import { DONE_ID, LLM_READY, SHORT_ID, fakeServers, modal, openApp, openNote, settingsOf, toastWith } from '../ai/helpers';
import { NET_ABORT, expectLayoutSane, watchConsole } from './guard';

// T104 · Luồng chính ngoài 118 ca CSV: việc cần làm, thư mục, tìm kiếm, cài đặt, giao diện tối, khổ 390px, bàn phím, mất kết nối.
// Sau mỗi thao tác chính kiểm khung app (guard.ts): không cuộn lệch, không dải trắng, không lỗi console.

const SCREENS = ['#/home', '#/notes', '#/recordings', '#/tasks', '#/settings/ai', '#/settings', `#/note/${DONE_ID}`];
const navCount = (page: Page, href: string) => page.locator(`#sidebar .nav-item[href="${href}"] .nav-count`);
// NOTES-390 (đã sửa): .filters từng kéo cột của .notes-layout rộng theo cả dải chip, trang cuộn ngang ở 390px.
test('Ghi chú ở 390px: không cuộn ngang, dải lọc tự cuộn bên trong', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openApp(page);
  await page.goto('/#/notes');
  await expect(page.locator('#view h1')).toBeVisible();
  await expectLayoutSane(page);
});

test('Việc cần làm: tick ở bộ lọc Đang mở thì việc rời danh sách, sang Đã xong; số trên thanh bên giảm; xoá rồi Hoàn tác', async ({ page }) => {
  const errs = watchConsole(page);
  await openApp(page);
  await page.goto('/#/tasks');
  const open = Number(await navCount(page, '#/tasks').textContent());
  const row = page.locator('.task-row').first();
  const text = (await row.locator('.check-text-main').textContent())!;
  await row.locator('label.check').click();
  await expect(toastWith(page, 'Marked as done.')).toBeVisible();
  await expect(page.locator('.task-row', { hasText: text })).toHaveCount(0);
  await expect(navCount(page, '#/tasks')).toHaveText(String(open - 1));
  await expectLayoutSane(page);
  await page.locator('[data-action="tasks-status"][data-value="done"]').click();
  await expect(page.locator('.task-row.is-done', { hasText: text })).toHaveCount(1);

  await page.locator('[data-action="tasks-status"][data-value="open"]').click();
  const first = (await page.locator('.task-row .check-text-main').first().textContent())!;
  await page.locator('.task-row').first().locator('[data-action="remove-action"]').click();
  await expect(page.locator('.task-row', { hasText: first })).toHaveCount(0);
  await toastWith(page, 'Removed task').locator('[data-toast-undo]').click();
  await expect(page.locator('.task-row', { hasText: first })).toHaveCount(1);
  await expectLayoutSane(page, errs);
});

test('Thư mục: chọn ở thanh bên lọc đúng ghi chú; đổi thư mục của ghi chú thì số đếm cập nhật', async ({ page }) => {
  const errs = watchConsole(page);
  await openApp(page);
  const folderBtn = page.locator('#sidebar [data-action="go-folder"][data-folder="khach-hang"]');
  const before = Number(await folderBtn.locator('.small').textContent());
  await folderBtn.click();
  await expect(page).toHaveURL(/#\/notes$/);
  await expect(folderBtn).toHaveAttribute('aria-current', 'true');
  await expect(page.locator('#view .folder-chip')).toHaveAttribute('data-folder', 'khach-hang');
  const shown = await page.locator('#view .list-row, #view .list .note-row, #view .list > *').count();
  expect(shown).toBe(before);
  await expectLayoutSane(page);

  await openNote(page, SHORT_ID);
  await page.locator('#folder-select').selectOption('khach-hang');
  await page.goto('/#/notes'); // #351: màn ghi chú cuộc họp chỉ có dải biểu tượng, số đếm xem ở màn Ghi chú
  await expect(folderBtn.locator('.small')).toHaveText(String(before + 1));
  await expectLayoutSane(page, errs);
});

test('Tìm kiếm: không khớp thì trạng thái rỗng có Xoá bộ lọc; ⌘K không khớp thì gợi ý cách tìm', async ({ page }) => {
  const errs = watchConsole(page);
  await openApp(page);
  await page.goto('/#/notes');
  await page.locator('#notes-search').fill('zzz-khong-co-dau');
  await expect(page.locator('#view .empty h2')).toHaveText('No notes found');
  await expect(page.locator('#notes-search')).toBeFocused();
  await page.locator('[data-action="notes-clear"]').click();
  await expect(page.locator('#notes-search')).toHaveValue('');
  await expect(page.locator('#view .empty')).toHaveCount(0);
  await expectLayoutSane(page);

  await page.locator('#view').focus();
  await page.keyboard.press('ControlOrMeta+KeyK');
  await page.locator('#palette-input').fill('zzz-khong-co-dau');
  await expect(page.locator('.palette-empty')).toContainText('No results for “zzz-khong-co-dau”.');
  await page.keyboard.press('Escape');
  await expect(page.locator('#palette-root')).toBeEmpty();
  await expectLayoutSane(page, errs);
});

// ST-01 (đã sửa): rời ô tên trống sang nút "Save name" từng hiện dòng lỗi ngay (onFocusOut) và đẩy nút xuống,
// nên lần bấm đầu nhả chuột ngoài nút: form không gửi, focus không về ô tên.
test('Cài đặt › Tên hiển thị trống: bấm Lưu tên một lần thì báo lỗi và focus về ô tên', async ({ page }) => {
  await openApp(page);
  await page.goto('/#/settings');
  await page.locator('#acc-name').fill('');
  await page.locator('[data-form="account"] button[type="submit"]').click();
  await expect(page.locator('[data-form="account"] [data-field="name"]')).toHaveClass(/has-error/);
  await expect(page.locator('#acc-name')).toBeFocused({ timeout: 2_000 });
});

test('Cài đặt: đổi tên hiển thị, đổi Chế độ màu sang Tối và còn sau khi tải lại', async ({ page }) => {
  const errs = watchConsole(page);
  await openApp(page);
  await page.goto('/#/settings');
  await page.locator('#acc-name').fill('Minh Thư');
  await page.locator('[data-form="account"] button[type="submit"]').click();
  await expect(toastWith(page, 'Name changed to Minh Thư.')).toBeVisible();
  // #189: thẻ tài khoản thành dòng Cài đặt, avatar mang tên
  await expect(page.locator('#sidebar .side-settings .avatar')).toHaveAttribute('title', 'Minh Thư');

  await page.locator('#theme-select').selectOption('dark');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  expect((await settingsOf(page)).theme).toBe('dark');
  await expectLayoutSane(page, errs);
});

for (const [w, h] of [[1280, 800], [390, 844]]) {
  test(`Giao diện tối, ${w}px: mọi màn có nền tối, chữ sáng, khung app nguyên vẹn, không lỗi console`, async ({ page }) => {
    const errs = watchConsole(page);
    await page.setViewportSize({ width: w, height: h });
    await openApp(page, { settings: { theme: 'dark' } });
    for (const hash of SCREENS) {
      await page.goto('/' + hash);
      await expect(page.locator('#view h1, #view .title-input').first()).toBeVisible();
      const c = await page.evaluate(() => {
        const lum = (s: string) => { const [r, g, b] = (s.match(/\d+(\.\d+)?/g) || ['0', '0', '0']).slice(0, 3).map(Number); return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255; };
        return { bg: lum(getComputedStyle(document.body).backgroundColor), fg: lum(getComputedStyle(document.querySelector('#view h1, #view .title-input')!).color) };
      });
      expect(c.bg, hash).toBeLessThan(0.25);
      expect(c.fg, hash).toBeGreaterThan(0.6);
      await expectLayoutSane(page);
    }
    expect(errs).toEqual([]);
  });
}

test('Khổ 390px: mọi màn không cuộn ngang, có thanh dưới; hộp thoại và bảng lệnh nằm trọn trong màn hình', async ({ page }) => {
  const errs = watchConsole(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await openApp(page);
  for (const hash of SCREENS) {
    await page.goto('/' + hash);
    await expect(page.locator('#view h1, #view .title-input').first()).toBeVisible();
    // #351: màn ghi chú cuộc họp ẩn thanh dưới như lúc đang ghi; đường về là nút Quay lại
    if (await page.locator('.editor.is-meet').count()) { await expect(page.locator('#bottom-nav')).toBeHidden(); await expect(page.locator('.note-back')).toBeVisible(); }
    else await expect(page.locator('#bottom-nav')).toBeVisible();
    await expectLayoutSane(page);
  }
  // Menu … của ghi chú là menu sổ cạnh nút (T113), phải nằm trọn trong màn
  await page.locator('.toolbar [data-action="open-note-menu"]').click();
  const box = await page.locator('[role="menu"]').boundingBox();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(390);
  await page.keyboard.press('Escape');
  await expect(page.locator('[role="menu"]')).toHaveCount(0);
  await page.locator('#view').focus();
  await page.keyboard.press('ControlOrMeta+KeyK');
  const pal = await page.locator('.palette').boundingBox();
  expect(pal!.x + pal!.width).toBeLessThanOrEqual(390);
  await page.keyboard.press('Escape');
  expect(errs).toEqual([]);
});

test('Điều hướng bàn phím: Tab vào thanh bên có viền focus thấy được, Enter mở màn; Shift+Tab trong trình soạn tới được nút Tóm tắt (#186: nút ở dòng trên tiêu đề)', async ({ page }) => {
  const errs = watchConsole(page);
  await openApp(page);
  await page.locator('#view').focus();
  let found = false;
  for (let i = 0; i < 25 && !found; i++) {
    await page.keyboard.press('Shift+Tab');
    found = await page.evaluate(() => (document.activeElement as HTMLElement)?.getAttribute('href') === '#/tasks');
  }
  expect(found).toBe(true);
  const ring = await page.evaluate(() => { const s = getComputedStyle(document.activeElement!); return s.outlineStyle !== 'none' && s.outlineWidth !== '0px' || s.boxShadow !== 'none'; });
  expect(ring).toBe(true);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#\/tasks$/);
  await expectLayoutSane(page);

  await openNote(page, SHORT_ID);
  await page.locator('#note-title-input').focus();
  let reached = false;
  for (let i = 0; i < 30 && !reached; i++) {
    await page.keyboard.press('Shift+Tab');
    reached = await page.evaluate(() => (document.activeElement as HTMLElement)?.dataset.action === 'enhance');
  }
  expect(reached).toBe(true);
  await expectLayoutSane(page, errs);
});

test('Trạng thái rỗng: Ghi âm chưa có file, Việc cần làm lọc Đã xong khi chưa xong việc nào', async ({ page }) => {
  const errs = watchConsole(page);
  await openApp(page);
  await page.goto('/#/recordings');
  await expect(page.locator('#view .empty h2')).toHaveText('No recordings yet');
  await expectLayoutSane(page);
  await page.goto('/#/tasks');
  // Đánh dấu mở lại mọi việc đã xong để lọc Đã xong trống
  for (let i = 0; i < 10; i++) {
    await page.locator('[data-action="tasks-status"][data-value="done"]').click();
    const done = page.locator('.task-row.is-done label.check');
    if (!(await done.count())) break;
    await done.first().click();
    await page.waitForTimeout(600);
  }
  await page.locator('[data-action="tasks-status"][data-value="done"]').click();
  await expect(page.locator('#view .empty h2')).toHaveText('No completed tasks yet');
  await page.locator('#view .empty [data-action="tasks-status"][data-value="all"]').click();
  await expect(page.locator('.task-row').first()).toBeVisible();
  await expectLayoutSane(page, errs);
});

test('Mất kết nối mạng: các màn vẫn mở, tạo và sửa ghi chú được; tóm tắt bằng Ollama báo không gọi được server', async ({ page, context }) => {
  const errs = watchConsole(page, [NET_ABORT]);
  const srv = await fakeServers(page, { delay: 100 });
  await openApp(page, { settings: LLM_READY });
  await context.setOffline(true);
  srv.down = true; // page.route vẫn chạy khi offline: giả lập máy chủ không tới được
  for (const hash of SCREENS) {
    await page.goto('/' + hash).catch(() => {});
    await page.evaluate(h => { location.hash = h; }, hash);
    await expect(page.locator('#view h1, #view .title-input').first()).toBeVisible();
  }
  await page.locator('#sidebar a[href="#/new"]').click();
  await expect(page).toHaveURL(/#\/note\/n-/);
  await page.locator('#notes-area').fill('- Chốt phương án hai\n- Minh gửi kế hoạch');
  await page.locator('.toolbar [data-action="enhance"]').click();
  await expect(modal(page).locator('#modal-title')).toHaveText('Couldn\'t summarize', { timeout: 10_000 });
  await expect(modal(page)).toContainText("Ollama isn't running.");
  await page.keyboard.press('Escape');
  await expectLayoutSane(page, errs);
  await context.setOffline(false);
});
