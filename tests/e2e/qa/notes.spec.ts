import { expect, test, type Page } from '@playwright/test';
import { QaApp, newNote, typeNotes } from './harness';

/* Ghi chú: soạn, sửa, nhãn, thư mục, xoá và hoàn tác (test-plan mục 4). */

let q: QaApp;
test.afterEach(async () => { await q?.close(); });

const toast = (p: Page, text: string) => p.locator('#toast-root .toast', { hasText: text });
const section = (p: Page) => p.locator('#sidebar .side-section');
const folderRow = (p: Page, name: string) => section(p).locator('.folder-row', { hasText: name });
const menu = (p: Page, level = 0) => p.locator(`[role="menu"][data-level="${level}"]`);
const tagInput = (p: Page) => p.locator('.meta-row [data-tag-edit]');

async function setFolder(p: Page, folderName: string) {
  await p.evaluate(name => {
    const sel = document.querySelector('#folder-select') as HTMLSelectElement;
    const opt = [...sel.options].find(o => o.textContent === name)!;
    sel.value = opt.value; sel.dispatchEvent(new Event('change', { bubbles: true }));
  }, folderName);
}

test('NT-01 soạn ghi chú mới tiếng Việt: danh sách có ghi chú, mở lại thấy đủ chữ', async () => {
  q = await QaApp.open();
  const p = q.page;
  const id = await newNote(q, 'Họp phòng Kế toán – quyết toán quý III');
  await typeNotes(q, '\nĐã thống nhất: nộp báo cáo thuế trước 30/10.');
  await q.go('#/notes');
  const row = p.locator(`.note-row[href="#/note/${id}"]`);
  await expect(row).toContainText('Họp phòng Kế toán – quyết toán quý III');
  await row.click();
  await expect(p.locator('#note-title-input')).toHaveValue('Họp phòng Kế toán – quyết toán quý III');
  await expect(p.locator('#notes-area')).toHaveValue(/nộp báo cáo thuế trước 30\/10\./);
});

test('NT-02 gõ dở ở ghi chú A rồi bấm ngay sang ghi chú B: A còn đủ chữ, B không dính chữ của A', async () => {
  q = await QaApp.open();
  const p = q.page;
  const a = await newNote(q, 'Ghi chú A');
  await typeNotes(q, '\nDòng gõ dở của A');
  // Không rời ô, bấm thẳng sang ghi chú mẫu khác ở danh sách Gần đây của thanh bên/Trang chủ
  await q.go('#/note/n-1on1-minh');
  await expect(p.locator('#note-title-input')).toHaveValue('1:1 với Minh');
  await p.locator('.pane-notes [data-value="mine"]').click(); // ghi chú có lời thoại hay biên bản: ô ghi chú ở tab thứ hai (#351)
  await expect(p.locator('#notes-area')).not.toHaveValue(/Dòng gõ dở của A/);
  await q.go('#/note/' + a);
  await expect(p.locator('#notes-area')).toHaveValue(/Dòng gõ dở của A$/);
  expect((await q.note('n-1on1-minh')).raw).not.toContain('Dòng gõ dở của A');
});

test('NT-05 xoá hết tiêu đề: ghi chú thành "Ghi chú không tên", danh sách không có dòng trống', async () => {
  q = await QaApp.open();
  const p = q.page;
  const id = await newNote(q, 'Tạm');
  await p.locator('#note-title-input').fill('   ');
  await p.locator('#notes-area').click();
  await expect.poll(async () => (await q.note(id)).title).toBe('Ghi chú không tên');
  await q.go('#/notes');
  await expect(p.locator(`.note-row[href="#/note/${id}"]`)).toContainText('Ghi chú không tên');
});

test('NT-06 thêm nhãn "Dự Án Q4": lưu thành chữ thường "dự án q4"', async () => {
  q = await QaApp.open();
  const p = q.page;
  const id = await newNote(q, 'Nhãn có dấu');
  await p.locator('.meta-row [data-action="add-tag"]').click();
  await tagInput(p).fill('  Dự Án   Q4 ');
  await p.keyboard.press('Enter');
  await p.keyboard.press('Escape');
  await expect(p.locator('.meta-row .tag', { hasText: 'dự án q4' })).toBeVisible();
  expect((await q.note(id)).tags).toEqual(['dự án q4']);
});

test('NT-08 nhãn trống báo lỗi dưới ô; nhãn 25 ký tự bị cắt còn 20', async () => {
  q = await QaApp.open();
  const p = q.page;
  const id = await newNote(q, 'Nhãn biên');
  await p.locator('.meta-row [data-action="add-tag"]').click();
  await tagInput(p).fill('   ');
  await p.keyboard.press('Enter');
  await expect(p.locator('.meta-row [data-tag-error]')).toBeVisible();
  await tagInput(p).fill('quyết toán thuế năm hai');
  await p.keyboard.press('Enter');
  await p.keyboard.press('Escape');
  const tags = (await q.note(id)).tags as string[];
  expect(tags).toHaveLength(1);
  expect([...tags[0]].length).toBeLessThanOrEqual(20);
});

test('NT-09 thư mục: tạo "Phòng Kế toán", chuyển ghi chú vào, đổi tên, xoá rồi Hoàn tác: ghi chú không mất', async () => {
  q = await QaApp.open();
  const p = q.page;
  const id = await newNote(q, 'Quyết toán quý III');
  await section(p).locator('[data-action="folder-new"]').click();
  await p.locator('#sidebar [data-folder-edit]').fill('Phòng Kế toán');
  await p.keyboard.press('Enter');
  await expect(toast(p, 'Đã tạo thư mục “Phòng Kế toán”.')).toBeVisible();
  await q.go('#/note/' + id);
  await setFolder(p, 'Phòng Kế toán');
  await expect(folderRow(p, 'Phòng Kế toán')).toContainText('1');
  // Đổi tên
  await folderRow(p, 'Phòng Kế toán').locator('[data-action="folder-menu"]').click();
  await menu(p).locator('[data-action="folder-rename"]').click();
  await p.locator('#sidebar [data-folder-edit]').fill('Phòng Tài chính – Kế toán');
  await p.keyboard.press('Enter');
  await expect(folderRow(p, 'Phòng Tài chính – Kế toán')).toBeVisible();
  // Xoá rồi Hoàn tác
  await folderRow(p, 'Phòng Tài chính – Kế toán').locator('[data-action="folder-menu"]').click();
  await menu(p).locator('[data-action="folder-delete"]').click();
  await expect(folderRow(p, 'Phòng Tài chính – Kế toán')).toHaveCount(0);
  expect((await q.note(id))).toBeTruthy();
  await p.locator('#toast-root [data-toast-undo]').first().click();
  await expect(folderRow(p, 'Phòng Tài chính – Kế toán')).toContainText('1');
  const s = await q.store();
  expect(s.folders.find((f: any) => f.id === s.notes.find((n: any) => n.id === id).folder)?.name).toBe('Phòng Tài chính – Kế toán');
});

test('NT-09b tạo thư mục trùng tên khác hoa thường: báo trùng ngay dưới ô', async () => {
  q = await QaApp.open();
  const p = q.page;
  await section(p).locator('[data-action="folder-new"]').click();
  await p.locator('#sidebar [data-folder-edit]').fill('SẢN PHẨM');
  await p.keyboard.press('Enter');
  await expect(p.locator('#sidebar [data-folder-error]')).toBeVisible();
});

test('NT-13 xoá ghi chú: hỏi xác nhận; xoá khỏi danh sách, Việc cần làm và Tìm nhanh', async () => {
  q = await QaApp.open();
  const p = q.page;
  const id = 'n-standup-0210';
  const title = (await q.note(id)).title as string;
  const action = (await q.note(id)).enhanced.actions[0].text as string;
  await q.go('#/note/' + id);
  await p.locator('.toolbar [data-action="open-note-menu"]').click();
  await p.getByRole('menuitem', { name: 'Xoá ghi chú' }).click();
  await expect(p.locator('.modal #modal-title')).toHaveText('Xoá ghi chú?');
  await p.locator('.modal-foot button', { hasText: 'Xoá ghi chú' }).click();
  await expect(p).not.toHaveURL(new RegExp(id));
  expect(await q.note(id)).toBeUndefined();
  await q.go('#/notes');
  await expect(p.locator(`.note-row[href="#/note/${id}"]`)).toHaveCount(0);
  await q.go('#/tasks');
  await expect(p.locator('.task-row', { hasText: action })).toHaveCount(0);
  await p.keyboard.press('Meta+k');
  await p.keyboard.type(title.slice(0, 8));
  await expect(p.locator('#palette-root, .palette').getByText(title)).toHaveCount(0);
});

test('NT-14 xoá một việc cần làm rồi nhấn ⌘Z: việc trở lại', async () => {
  q = await QaApp.open();
  const p = q.page;
  await q.go('#/tasks');
  const row = p.locator('.task-row').first();
  const text = (await row.locator('.check-text-main').textContent())!;
  await row.locator('[data-action="remove-action"]').click();
  await expect(p.locator('.task-row', { hasText: text })).toHaveCount(0);
  await p.keyboard.press('Meta+z');
  await expect(p.locator('.task-row', { hasText: text })).toHaveCount(1);
});

test('NT-15 bỏ nhãn bằng dấu X rồi Hoàn tác: nhãn trở lại', async () => {
  q = await QaApp.open();
  const p = q.page;
  await q.go('#/note/n-standup-0210');
  const tag = ((await q.note('n-standup-0210')).tags as string[])[0];
  await p.locator(`.meta-row [data-action="remove-tag"][data-tag="${tag}"]`).click();
  await expect(p.locator(`.meta-row [data-action="remove-tag"][data-tag="${tag}"]`)).toHaveCount(0);
  await p.locator('#toast-root [data-toast-undo]').first().click();
  await expect(p.locator(`.meta-row [data-action="remove-tag"][data-tag="${tag}"]`)).toHaveCount(1);
});

test('NT-16 xoá dữ liệu mẫu khi đã có ghi chú riêng trong thư mục mẫu "Sản phẩm": ghi chú riêng và thư mục còn', async () => {
  q = await QaApp.open({ onboard: 'ui' });
  const p = q.page;
  const id = await newNote(q, 'Ghi chú riêng của Hương');
  await setFolder(p, 'Sản phẩm');
  await q.go('#/home');
  await p.locator('[data-action="sample-clear"]').click();
  await p.locator('.modal-foot .btn-danger, .modal-foot .btn-primary').last().click();
  await expect(p.locator('[data-action="sample-clear"]')).toHaveCount(0);
  const s = await q.store();
  expect(s.notes.map((n: any) => n.id)).toEqual([id]);
  expect(s.folders.map((f: any) => f.name)).toContain('Sản phẩm');
  await expect(folderRow(p, 'Sản phẩm')).toContainText('1');
});
