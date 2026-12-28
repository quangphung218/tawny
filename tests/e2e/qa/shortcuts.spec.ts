import { expect, test, type Page } from '@playwright/test';
import { QaApp, newNote } from './harness';

/* Phím tắt (test-plan mục 6). Người dùng chỉ dùng bàn phím, và gõ tiếng Việt có các chữ trùng phím tắt. */

let q: QaApp;
test.afterEach(async () => { await q?.close(); });

const noteCount = async () => (await q.store()).notes.length;
async function nothingTriggered(p: Page, notes: number) {
  await expect(p.locator('[data-action="rec-stop"]')).toHaveCount(0);
  await expect(p.locator('#modal-root .modal')).toHaveCount(0);
  await expect(p.locator('.palette, #palette-root [role="dialog"]')).toHaveCount(0);
  expect(await noteCount()).toBe(notes);
}

test('KB-01 N tạo ghi chú mới, ⌘K mở Tìm nhanh, G rồi T mở Việc cần làm, ? mở bảng phím tắt', async () => {
  q = await QaApp.open();
  const p = q.page;
  await p.locator('#view').focus();
  const before = await noteCount();
  await p.keyboard.press('n');
  await expect(p).toHaveURL(/#\/note\/n-/);
  expect(await noteCount()).toBe(before + 1);
  await p.locator('#note-title-input').press('Escape');
  await q.go('#/home');
  await p.locator('#view').focus();
  await p.keyboard.press('Meta+k');
  await expect(p.getByRole('dialog')).toBeVisible();
  await p.keyboard.press('Escape');
  await p.keyboard.press('g');
  await p.keyboard.press('t');
  await expect(p).toHaveURL(/#\/tasks/);
  await p.keyboard.press('Shift+?');
  await expect(p.locator('#modal-root .modal')).toContainText('Phím tắt');
});

test('KB-02 gõ câu tiếng Việt có chữ r, n, m, c, g, h, ? trong ô tiêu đề, ghi chú tay, nhãn, ô tìm: không kích hoạt phím tắt nào', async () => {
  q = await QaApp.open();
  const p = q.page;
  const SENTENCE = 'Ghi nhanh: mọi người chốt roadmap, cần gì hỏi chị Hương?';
  const id = await newNote(q, 'Phím tắt');
  const n0 = await noteCount();
  await p.locator('#note-title-input').click();
  await p.keyboard.press('End');
  await p.keyboard.type(' ' + SENTENCE);
  await nothingTriggered(p, n0);
  await p.locator('#notes-area').click();
  await p.keyboard.type(SENTENCE);
  await nothingTriggered(p, n0);
  await p.locator('.meta-row [data-action="add-tag"]').click();
  await p.keyboard.type('crm hng');
  await nothingTriggered(p, n0);
  await p.keyboard.press('Escape');
  expect((await q.note(id)).raw).toContain(SENTENCE);
  await q.go('#/notes');
  await p.locator('#notes-search').click();
  await p.keyboard.type('gh rnmc?');
  await expect(p).toHaveURL(/#\/notes/);
  await nothingTriggered(p, n0);
});

test('KB-04 Esc đóng menu Gửi biên bản, focus trở về nút Gửi biên bản', async () => {
  q = await QaApp.open();
  const p = q.page;
  await q.go('#/note/n-standup-0210');
  const share = p.locator('.toolbar [data-action="open-share"]');
  await share.focus();
  await p.keyboard.press('Enter');
  await expect(p.locator('[role="menu"]')).toBeVisible();
  await p.keyboard.press('Escape');
  await expect(p.locator('[role="menu"]')).toHaveCount(0);
  await expect(share).toBeFocused();
});

test('KB-05 ⌘Enter khi chưa có model: hộp "Chưa có AI để tóm tắt" như bấm nút', async () => {
  q = await QaApp.open();
  const p = q.page;
  await q.go('#/note/n-1on1-minh');
  await p.locator('.pane-notes [data-value="mine"]').click(); // ghi chú có lời thoại hay biên bản: ô ghi chú ở tab thứ hai (#351)
  await p.locator('#notes-area').click();
  await p.keyboard.press('Meta+Enter');
  await expect(p.locator('.modal #modal-title')).toHaveText('Chưa có AI để tóm tắt');
});
