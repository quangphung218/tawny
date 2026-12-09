import { expect, test } from '@playwright/test';
import { QaApp, newNote } from './harness';

/* Cài đặt (test-plan mục 7). */

let q: QaApp;
test.afterEach(async () => { await q?.close(); });

test('ST-01 đổi tên hiển thị thành "Trần Văn Đức": Trang chủ chào tên mới, mở lại app vẫn giữ', async () => {
  q = await QaApp.open();
  const p = q.page;
  await q.go('#/settings');
  await p.locator('#acc-name').fill('Trần Văn Đức');
  await p.locator('[data-form="account"] button[type="submit"]').click();
  await expect.poll(async () => (await q.store()).settings.name).toBe('Trần Văn Đức');
  await q.quitAndReopen();
  await q.go('#/home');
  await expect(q.page.locator('#view h1').first()).toContainText('Trần Văn Đức');
});

test('ST-01b xoá trống tên rồi Lưu: báo "Bạn chưa nhập tên.", tên cũ giữ nguyên', async () => {
  q = await QaApp.open();
  const p = q.page;
  await q.go('#/settings');
  await p.locator('#acc-name').fill('   ');
  await p.locator('[data-form="account"] button[type="submit"]').click();
  await expect(p.locator('[data-form="account"] [data-field="name"]')).toHaveClass(/has-error/);
  await expect(p.locator('#acc-name')).toBeFocused();
  expect((await q.store()).settings.name).toBe('Nguyễn Thị Hương');
});

test('ST-02 chọn giao diện Tối: giữ tối sau khi mở lại app', async () => {
  q = await QaApp.open();
  const p = q.page;
  await q.go('#/settings');
  await p.evaluate(() => { const s = document.querySelector('#theme-select') as HTMLSelectElement; s.value = 'dark'; s.dispatchEvent(new Event('change', { bubbles: true })); });
  await expect(p.locator('html')).toHaveAttribute('data-theme', 'dark');
  await q.quitAndReopen();
  await expect(q.page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('ST-03 Xoá toàn bộ dữ liệu: hỏi xác nhận, focus ở Huỷ; xác nhận xong ghi chú riêng không còn', async () => {
  q = await QaApp.open();
  const p = q.page;
  await newNote(q, 'Ghi chú sẽ bị xoá');
  await q.go('#/settings');
  await p.locator('[data-action="wipe-all"]').click();
  await expect(p.locator('.modal #modal-title')).toHaveText('Xoá toàn bộ dữ liệu?');
  await expect(p.locator('.modal-foot [data-action="close-modal"]')).toBeFocused();
  await p.locator('.modal-foot button', { hasText: 'Xoá toàn bộ' }).click();
  // Xoá xong app về như người mới: màn chào lần đầu
  await expect(p.locator('#onboard-root')).toContainText('Chào bạn, mình là Tawny');
  await q.quitAndReopen({ onboarding: true });
  const s = await q.store();
  expect(s.notes.some((n: any) => n.title === 'Ghi chú sẽ bị xoá')).toBe(false);
});
