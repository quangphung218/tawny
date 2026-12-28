import { expect, test, type Page } from '@playwright/test';
import { QaApp, knownBug, newNote, typeNotes } from './harness';

/* Tiếng Việt có dấu trong mọi ô nhập (test-plan mục 8, NT-07, NT-10, NT-11).
   NFD (dấu tổ hợp) là dạng người dùng gặp khi dán chữ từ PDF, tên file trên macOS, hay gõ bằng Unikey/EVKey để
   bảng mã "Unicode tổ hợp". Nhìn giống hệt NFC nên người dùng không phân biệt được. */

let q: QaApp;
test.afterEach(async () => { await q?.close(); });

const SAMPLE = 'Đặng Thị Ưng – họp quý IV ✅';
const nfd = (s: string) => s.normalize('NFD');
const tagInput = (p: Page) => p.locator('.meta-row [data-tag-edit]');

test('VI-01 chữ có dấu và emoji giữ nguyên văn ở tên, tiêu đề, ghi chú tay, nhãn, thư mục, câu thông báo, mẫu ghi chú sau khi mở lại app', async () => {
  q = await QaApp.open();
  const p = q.page;
  // Tên hiển thị
  await q.go('#/settings');
  await p.locator('#acc-name').fill(SAMPLE);
  await p.locator('[data-form="account"] button[type="submit"]').click();
  await expect.poll(async () => (await q.store()).settings.name).toBe(SAMPLE);
  // Câu thông báo trước khi ghi
  await p.locator('#consent-text').fill(`Xin phép ghi âm – ${SAMPLE}`);
  await p.locator('[data-action="consent-save"]').click();
  // Ghi chú: tiêu đề, ghi chú tay, nhãn
  const id = await newNote(q, SAMPLE);
  await typeNotes(q, '\n' + SAMPLE);
  await p.locator('.meta-row [data-action="add-tag"]').click();
  await tagInput(p).fill('ưu tiên 🔥');
  await p.keyboard.press('Enter');
  await p.keyboard.press('Escape');
  // Thư mục
  await p.locator('#sidebar .side-section [data-action="folder-new"]').click();
  await p.locator('#sidebar [data-folder-edit]').fill('Phòng Hành chính – Nhân sự');
  await p.keyboard.press('Enter');
  // Mẫu ghi chú
  await q.go('#/templates');
  await p.locator('[data-action="tpl-new"]').first().click();
  await p.locator('#tpl-name').fill('Họp giao ban đầu tuần');
  await p.locator('#tpl-sections').fill('Việc tuần trước\nKế hoạch tuần này\nVướng mắc');
  await p.locator('[data-action="tpl-save"]').click();

  await q.quitAndReopen();
  const s = await q.store();
  const n = s.notes.find((x: any) => x.id === id);
  expect(s.settings.name).toBe(SAMPLE);
  expect(s.settings.recording.consentText).toBe(`Xin phép ghi âm – ${SAMPLE}`);
  expect(n.title).toBe(SAMPLE);
  expect(n.raw).toContain(SAMPLE);
  expect(n.tags).toEqual(['ưu tiên 🔥']);
  expect(s.folders.map((f: any) => f.name)).toContain('Phòng Hành chính – Nhân sự');
  expect(s.templates.find((t: any) => t.name === 'Họp giao ban đầu tuần')?.sections).toEqual(['Việc tuần trước', 'Kế hoạch tuần này', 'Vướng mắc']);
  await expect(q.page.locator('#view h1').first()).toContainText(SAMPLE);
});

test('NT-07 dán nhãn "dự án" dạng tổ hợp (NFD) khi ghi chú đã có "dự án": báo trùng, không thêm nhãn thứ hai trông giống hệt', async () => {
  knownBug('QA-002');
  q = await QaApp.open();
  const p = q.page;
  const id = await newNote(q, 'Nhãn trùng do bảng mã');
  await p.locator('.meta-row [data-action="add-tag"]').click();
  await tagInput(p).fill('dự án');
  await p.keyboard.press('Enter');
  await tagInput(p).fill(nfd('dự án'));
  await p.keyboard.press('Enter');
  await p.keyboard.press('Escape');
  expect((await q.note(id)).tags).toHaveLength(1);
});

test('NT-10 tạo thư mục "Sản phẩm" dạng tổ hợp (NFD) khi đã có "Sản phẩm": báo trùng', async () => {
  knownBug('QA-002');
  q = await QaApp.open();
  const p = q.page;
  await p.locator('#sidebar .side-section [data-action="folder-new"]').click();
  await p.locator('#sidebar [data-folder-edit]').fill(nfd('Sản phẩm'));
  await p.keyboard.press('Enter');
  await expect(p.locator('#sidebar [data-folder-error]')).toBeVisible({ timeout: 3_000 });
});

test('NT-11 tìm "phỏng vấn" ở màn Ghi chú: thấy ghi chú dù chữ gõ ở dạng NFC hay NFD', async () => {
  knownBug('QA-002');
  q = await QaApp.open();
  const p = q.page;
  await q.go('#/notes');
  const search = p.locator('#notes-search');
  const all = await p.locator('#view .note-row').count();
  await search.fill('phỏng vấn');
  await expect(p.locator('#view .note-row')).toHaveCount(1);
  // Ô tìm vẽ lại sau một nhịp: xoá về danh sách đủ rồi mới gõ dạng NFD, để không đọc nhầm kết quả cũ
  await search.fill('');
  await expect(p.locator('#view .note-row')).toHaveCount(all);
  await search.fill(nfd('phỏng vấn'));
  await expect(p.locator('#view .note-row')).toHaveCount(1);
});

test('NT-11b ghi chú có tiêu đề dạng NFD (ví dụ tạo từ tên file trên macOS): gõ "kế hoạch" ở Tìm nhanh ⌘K vẫn thấy', async () => {
  knownBug('QA-002');
  q = await QaApp.open();
  const p = q.page;
  await newNote(q, nfd('Kế hoạch tuyển dụng 2027'));
  await q.go('#/home');
  // Đối chứng: tiêu đề NFC tìm được bằng đúng cách này
  await p.keyboard.press('Meta+k');
  await p.keyboard.type('phỏng vấn');
  await expect(p.locator('[role="option"]', { hasText: 'Phỏng vấn Frontend' }).first()).toBeVisible();
  await p.keyboard.press('Escape');
  await p.keyboard.press('Meta+k');
  await p.keyboard.type('kế hoạch tuyển');
  await expect(p.getByRole('option', { name: /tuyển dụng 2027/ }).or(p.locator('[role="option"]', { hasText: 'dụng 2027' })).first()).toBeVisible({ timeout: 3_000 });
});

test('VI-02 sửa câu thông báo rồi rời Cài đặt mà chưa bấm Lưu: không mất chữ vừa gõ (tự lưu như ghi chú, hoặc hỏi trước khi rời)', async () => {
  knownBug('QA-006');
  q = await QaApp.open();
  const p = q.page;
  await q.go('#/settings');
  await p.locator('#consent-text').fill('Em xin phép ghi âm buổi họp để làm biên bản ạ.');
  await p.locator('#sidebar :is(.nav-item, .rail-btn)[href="#/home"]').click();
  // Không có hộp hỏi: chữ phải đã được lưu
  if (!(await p.locator('#modal-root .modal').isVisible().catch(() => false))) {
    expect((await q.store()).settings.recording.consentText).toBe('Em xin phép ghi âm buổi họp để làm biên bản ạ.');
  }
});
