import { expect, test, type Page } from '@playwright/test';
import { LLM_READY, OLLAMA, SHORT_ID, STORE_KEY, chatCalls, enhancedTab, fakeServers, modal, noteOf, openApp, openNote, seedNotes, summaryOf, toastWith, versionMenu, clickSummarize, type FakeServer } from './ai/helpers';
import { BASE_SETTINGS, FAKE_MEDIA_ARGS, mockWhisper, recordFor, recordFromHome, watchModals } from './recording/helpers';

/* P9 · AI gợi ý thư mục sau khi tóm tắt: model trả trường thu_muc cùng bản tóm tắt (cùng một lần gọi, đúng model đang chọn),
   app hiện dải "AI gợi ý" ở .meta-row khi ghi chú chưa thuộc thư mục nào. Nhận hoặc Bỏ ngay tại chỗ, không hộp thoại:
   suốt luồng chỉ có hộp tiến trình "Summarizing the meeting". thu_muc thiếu, rỗng hay sai kiểu thì không có gợi ý.
   Dữ liệu mẫu có bốn thư mục: Product, Hiring, Customers (2 ghi chú), Personal. */

const ID = 'n-fs-e2e';
const looseNote = () => ({ id: ID, title: 'Họp với đối tác giao hàng', date: '2026-10-02', start: '14:00', end: '14:30', calendar: false, attendees: ['me', 'minh'], folder: '', tags: [], template: 'general', duration: 30, raw: '- Chốt lịch giao hàng', transcript: [['me', 'Mình chốt lịch giao hàng tuần sau nhé.', 0], ['minh', 'Ok, gửi kế hoạch thứ Tư.', 4]], enhanced: null });
const strip = (page: Page) => page.locator('.meta-row .folder-suggest');
const sideCount = (page: Page, name: string) => page.locator('#sidebar .side-section .folder-row', { hasText: name }).locator('[data-action="go-folder"] .small');
/** #351: màn ghi chú cuộc họp chỉ có dải biểu tượng, số đếm thư mục xem ở màn Ghi chú rồi quay lại */
async function expectCount(page: Page, name: string, n: string) {
  await page.evaluate(() => { location.hash = '#/notes'; }); await expect(sideCount(page, name)).toHaveText(n);
  await page.evaluate(i => { location.hash = '#/note/' + i; }, ID); await expect(page.locator('#note-title-input')).toBeVisible();
}
const PROGRESS = 'Summarizing the meeting';
// Micro giả cho ca ghi rồi tóm tắt nền (launchOptions chỉ đặt được ở cấp file)
test.use({ permissions: ['microphone'], launchOptions: { args: FAKE_MEDIA_ARGS } });

/** Mở app có model tóm tắt sẵn sàng, nạp ghi chú, mở nó. */
async function setup(page: Page, init: Partial<FakeServer> = {}, settings: Record<string, any> = LLM_READY, note: any = looseNote()) {
  const srv = await fakeServers(page, init);
  await openApp(page, { settings });
  await seedNotes(page, [note]);
  await openNote(page, note.id);
  await watchModals(page);
  return srv;
}
/** Bấm Tóm tắt, chờ xong (tab Bản tóm tắt được chọn) */
async function summarize(page: Page) {
  await expect(strip(page)).toHaveCount(0);
  await clickSummarize(page);
  await expect(enhancedTab(page)).toHaveAttribute('aria-selected', 'true', { timeout: 10_000 });
  await expect(page.locator('#modal-root')).toBeEmpty();
}
/** Mọi hộp thoại đã mở từ lúc watchModals: chỉ hộp tiến trình tóm tắt */
async function expectOnlyProgressModal(page: Page, times = 1) {
  expect(await page.evaluate(() => (window as any).__modals)).toEqual(Array(times).fill(PROGRESS));
  await expect(page.locator('#modal-root')).toBeEmpty();
}
async function reload(page: Page) { await page.reload(); await expect(page.locator('#note-title-input')).toBeVisible(); }

test('thu_muc trùng thư mục có sẵn khác hoa thường: dải hiện đúng tên, Nhận chuyển vào và số đếm thanh bên tăng, Hoàn tác trả lại', async ({ page }) => {
  await setup(page, { folder: 'cUSTOMERS' });
  await expectCount(page, 'Customers', '2');
  await summarize(page);
  await expect(strip(page)).toBeVisible();
  await expect(strip(page).locator('strong')).toHaveText('Customers');
  await expect(strip(page)).not.toContainText('New folder');
  expect((await noteOf(page, ID)).folderSuggest).toMatchObject({ folderId: 'khach-hang', name: 'Customers' });

  await strip(page).locator('[data-action="folder-suggest-accept"]').click();
  await expect(strip(page)).toHaveCount(0);
  await expect(page.locator('#folder-select')).toHaveValue('khach-hang');
  await expectCount(page, 'Customers', '3');
  const t = toastWith(page, 'Moved to folder “Customers”.');
  await expect(t).toBeVisible();
  expect((await noteOf(page, ID)).folder).toBe('khach-hang');

  await t.locator('[data-toast-undo]').click();
  await expect(page.locator('#folder-select')).toHaveValue('');
  await expectCount(page, 'Customers', '2');
  await expect(strip(page)).toBeVisible();
  expect((await noteOf(page, ID)).folder).toBe('');
  await expectOnlyProgressModal(page);
});

test('thu_muc là tên mới: Nhận tạo thư mục, chuyển ghi chú vào, còn sau khi tải lại', async ({ page }) => {
  await setup(page, { folder: 'Đối tác giao hàng' });
  await summarize(page);
  await expect(strip(page)).toContainText('New folder “Đối tác giao hàng”');
  await expect(page.locator('#sidebar .folder-row', { hasText: 'Đối tác giao hàng' })).toHaveCount(0);

  await strip(page).locator('[data-action="folder-suggest-accept"]').click();
  await expect(toastWith(page, 'Created folder “Đối tác giao hàng” and moved the note into it.')).toBeVisible();
  await expectCount(page, 'Đối tác giao hàng', '1');
  await expect(page.locator('#folder-select option:checked')).toHaveText('Đối tác giao hàng');
  await expect(strip(page)).toHaveCount(0);
  await expectOnlyProgressModal(page);

  await reload(page);
  const s = await page.evaluate(k => JSON.parse(localStorage.getItem(k) as string), STORE_KEY);
  const f = s.folders.find((x: any) => x.name === 'Đối tác giao hàng');
  expect(f).toBeTruthy();
  const n = s.notes.find((x: any) => x.id === ID);
  expect(n.folder).toBe(f.id);
  expect(n.folderSuggest ?? null).toBeNull();
  await expect(strip(page)).toHaveCount(0);
});

test('Bỏ gợi ý: dải mất, không có thông báo, không hiện lại sau khi tải lại', async ({ page }) => {
  await setup(page, { folder: 'Personal' });
  await summarize(page);
  await expect(strip(page)).toContainText('Personal');
  await strip(page).locator('[data-action="folder-suggest-dismiss"]').click();
  await expect(strip(page)).toHaveCount(0);
  await expect(page.locator('#toast-root .toast', { hasText: 'folder' })).toHaveCount(0);
  await expectOnlyProgressModal(page);

  await reload(page);
  await expect(page.locator('.meta-row')).toBeVisible();
  await expect(strip(page)).toHaveCount(0);
  const n = await noteOf(page, ID);
  expect(n.folder).toBe('');
  expect(n.folderSuggest ?? null).toBeNull();
});

test('Bỏ gợi ý rồi tải lại: dải không hiện; Tóm tắt lại thì dải hiện lại', async ({ page }) => {
  await setup(page, { folder: 'Personal' });
  await summarize(page);
  await strip(page).locator('[data-action="folder-suggest-dismiss"]').click();
  await expect(strip(page)).toHaveCount(0);

  await reload(page);
  await expect(strip(page)).toHaveCount(0);
  // #186: ghi chú đã tóm tắt để Tóm tắt lại trong menu ⋯
  await page.locator('.toolbar [data-action="open-note-menu"]').click();
  await expect(page.locator('[role="menu"] [data-action="enhance"]')).toContainText('Summarize again');
  await page.keyboard.press('Escape');
  // Tải lại trang xoá bộ đếm hộp thoại, gắn lại
  await watchModals(page);
  await summarize(page);
  await expect(strip(page)).toBeVisible();
  await expect(strip(page).locator('strong')).toHaveText('Personal');
  expect((await noteOf(page, ID)).folderSuggest).toMatchObject({ folderId: 'ca-nhan' });
  await expectOnlyProgressModal(page);
});

test('chạy 2 model (Try another model): đóng hộp So sánh thì dải gợi ý hiện đúng tên', async ({ page }) => {
  const srv = await setup(page, { folder: '' });
  await summarize(page);
  await expect(strip(page)).toHaveCount(0);

  srv.folder = 'Customers';
  const [A, B] = ['llama3.1:8b', 'gemma2:9b'];
  await versionMenu(page, 'ver-redo');
  await expect(modal(page).locator('#modal-title')).toHaveText('Try another model');
  for (const m of [A, B]) await modal(page).locator(`[data-action="redo-pick"][data-model="${m}"]`).click();
  await modal(page).locator('#redo-go').click();
  await expect(modal(page).locator('#modal-title')).toHaveText('Compare two summaries', { timeout: 10_000 });
  expect(chatCalls(srv).filter(c => c.kind === 'summary').map(c => c.model).slice(-2).sort()).toEqual([A, B].sort());
  // Trình đọc màn hình nghe gợi ý ngay khi hộp So sánh còn mở
  await expect(page.locator('#sr-live')).toHaveText(/AI suggests folder Customers/);

  await page.keyboard.press('Escape');
  await expect(page.locator('#modal-root')).toBeEmpty();
  await expect(strip(page)).toBeVisible();
  await expect(strip(page).locator('strong')).toHaveText('Customers');
  await expect(strip(page)).toHaveAttribute('title', `Suggested by Ollama · ${A}`);
  expect((await noteOf(page, ID)).folderSuggest).toMatchObject({ folderId: 'khach-hang', by: { model: A } });
});

test('nhân bản ghi chú đang có gợi ý: bản sao không có dải, bản gốc vẫn giữ gợi ý', async ({ page }) => {
  await setup(page, { folder: 'Customers' });
  await summarize(page);
  await expect(strip(page)).toBeVisible();

  await page.locator('[data-action="open-note-menu"]').first().click();
  await page.locator('[role="menu"] [data-action="duplicate-note"]').click();
  await expect(toastWith(page, 'Note duplicated.')).toBeVisible();
  await expect(page.locator('#note-title-input')).toHaveValue('Họp với đối tác giao hàng (copy)');
  const copyId = await page.evaluate(() => location.hash.replace('#/note/', ''));
  expect(copyId).not.toBe(ID);
  await expect(page.locator('.meta-row')).toBeVisible();
  await expect(strip(page)).toHaveCount(0);
  expect((await noteOf(page, copyId)).folderSuggest ?? null).toBeNull();
  expect((await noteOf(page, ID)).folderSuggest).toMatchObject({ folderId: 'khach-hang' });
});

test('thu_muc rỗng: không có dải, bản tóm tắt vẫn dùng bình thường', async ({ page }) => {
  await setup(page, { folder: '' });
  await summarize(page);
  await expect(page.locator('#view')).toContainText('nhóm chốt phương án hai');
  await expect(strip(page)).toHaveCount(0);
  expect((await noteOf(page, ID)).folderSuggest ?? null).toBeNull();
  await expectOnlyProgressModal(page);
});

/* Server không trả trường thu_muc, hoặc trả sai kiểu: route riêng đăng ký sau fakeServers nên được ưu tiên. */
for (const [label, patch] of [['không có trường thu_muc', (j: any) => { delete j.thu_muc; }], ['thu_muc sai kiểu (số)', (j: any) => { j.thu_muc = 42; }]] as const) {
  test(`server trả ${label}: không có dải, bản tóm tắt vẫn dùng bình thường`, async ({ page }) => {
    await setup(page);
    await page.route(OLLAMA + '/api/chat', async route => {
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' } });
      const body = route.request().postDataJSON();
      const j: any = summaryOf(body.model, 'Customers'); patch(j);
      const lines = [JSON.stringify({ model: body.model, message: { role: 'assistant', content: JSON.stringify(j) }, done: false }), JSON.stringify({ model: body.model, message: { role: 'assistant', content: '' }, done: true })];
      await route.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*' }, contentType: 'application/x-ndjson', body: lines.join('\n') + '\n' });
    });
    await summarize(page);
    await expect(page.locator('#view')).toContainText('nhóm chốt phương án hai');
    await expect(strip(page)).toHaveCount(0);
    expect((await noteOf(page, ID)).folderSuggest ?? null).toBeNull();
    await expectOnlyProgressModal(page);
  });
}

test('thư mục gợi ý bị xoá ở thanh bên: mở lại ghi chú, dải hiện dạng thư mục mới cùng tên; Nhận tạo lại và chuyển ghi chú vào', async ({ page }) => {
  await setup(page, { folder: 'Personal' });
  await summarize(page);
  await expect(strip(page).locator('strong')).toHaveText('Personal');
  expect((await noteOf(page, ID)).folderSuggest).toMatchObject({ folderId: 'ca-nhan' });

  // Xoá thư mục bằng menu … ở thanh bên (màn Ghi chú, #351): không hộp thoại
  await page.evaluate(() => { location.hash = '#/notes'; });
  await page.locator('#sidebar .side-section .folder-row', { hasText: 'Personal' }).locator('[data-action="folder-menu"]').click();
  await page.locator('[role="menu"][data-level="0"] [data-action="folder-delete"]').click();
  await expect(toastWith(page, 'Deleted folder “Personal”.')).toBeVisible();
  await expect(page.locator('#sidebar .folder-row', { hasText: 'Personal' })).toHaveCount(0);

  await page.evaluate(() => { location.hash = '#/home'; });
  await expect(page.locator('#note-title-input')).toHaveCount(0);
  await page.evaluate(i => { location.hash = '#/note/' + i; }, ID);
  await expect(page.locator('#note-title-input')).toBeVisible();
  await expect(strip(page)).toContainText('New folder “Personal”');

  await strip(page).locator('[data-action="folder-suggest-accept"]').click();
  await expect(toastWith(page, 'Created folder “Personal” and moved the note into it.')).toBeVisible();
  await expect(strip(page)).toHaveCount(0);
  await expect(page.locator('#folder-select option:checked')).toHaveText('Personal');
  await expectCount(page, 'Personal', '1');
  const s = await page.evaluate(k => JSON.parse(localStorage.getItem(k) as string), STORE_KEY);
  const f = s.folders.find((x: any) => x.name === 'Personal');
  expect(f).toBeTruthy();
  expect(f.id).not.toBe('ca-nhan');
  expect(s.notes.find((x: any) => x.id === ID).folder).toBe(f.id);
  await expectOnlyProgressModal(page);
});

test('thu_muc dài hơn 30 ký tự: không có dải, bản tóm tắt vẫn lưu bình thường', async ({ page }) => {
  const long = 'Kế hoạch giao hàng cho đối tác miền Bắc';
  expect(long.length).toBeGreaterThan(30);
  await setup(page, { folder: long });
  await summarize(page);
  await expect(page.locator('#view')).toContainText('nhóm chốt phương án hai');
  await expect(strip(page)).toHaveCount(0);
  const n = await noteOf(page, ID);
  expect(n.folderSuggest ?? null).toBeNull();
  expect(n.folder).toBe('');
  expect(n.enhanced.summary).toContain('nhóm chốt phương án hai');
  await expectOnlyProgressModal(page);

  await reload(page);
  await expect(strip(page)).toHaveCount(0);
  expect((await noteOf(page, ID)).enhanced.summary).toContain('nhóm chốt phương án hai');
});

test('ghi chú đã có thư mục: không có dải, thư mục giữ nguyên', async ({ page }) => {
  const srv = await fakeServers(page, { folder: 'Customers' });
  await openApp(page, { settings: LLM_READY });
  await openNote(page, SHORT_ID);
  await expect(page.locator('#folder-select')).toHaveValue('san-pham');
  await summarize(page);
  expect(chatCalls(srv).filter(c => c.kind === 'summary')).toHaveLength(1);
  await expect(strip(page)).toHaveCount(0);
  const n = await noteOf(page, SHORT_ID);
  expect(n.folder).toBe('san-pham');
  expect(n.folderSuggest ?? null).toBeNull();
});

test('prompt gửi đi có danh sách thư mục và đúng model đang chọn; gợi ý ghi model đó', async ({ page }) => {
  const MODEL = 'llama3.1:8b';
  const settings = { ai: { ...LLM_READY.ai, llm: { ...LLM_READY.ai.llm, model: MODEL }, profiles: { ollama: { model: MODEL } } } };
  const srv = await setup(page, { folder: 'Product' }, settings);
  await summarize(page);
  const sums = chatCalls(srv).filter(c => c.kind === 'summary');
  // Một lần gọi duy nhất: gợi ý đi kèm bản tóm tắt, không thêm request
  expect(sums).toHaveLength(1);
  expect(sums[0].model).toBe(MODEL);
  const sys = String(sums[0].body.messages[0].content);
  expect(sys).toContain('"Product", "Hiring", "Customers", "Personal"');
  expect(sys).toContain('thu_muc');
  await expect(strip(page)).toHaveAttribute('title', `Suggested by Ollama · ${MODEL}`);
  expect((await noteOf(page, ID)).folderSuggest).toMatchObject({ folderId: 'san-pham', by: { provider: 'ollama', model: MODEL } });
});

test.describe('tóm tắt chạy nền sau khi ghi', () => {
  test('ghi xong, rời ghi chú: tóm tắt nền báo có gợi ý; mở lại ghi chú thấy dải, Nhận được; không hộp thoại nào', async ({ page }) => {
    await mockWhisper(page, 300);
    const srv = await fakeServers(page, { folder: 'Hiring' });
    await openApp(page, { settings: { ...BASE_SETTINGS, ai: { ...LLM_READY.ai, stt: { provider: 'local-stt', model: '', endpoint: 'http://127.0.0.1:17821' } } } });
    const id = await recordFromHome(page);
    await recordFor(page, 3);
    await watchModals(page);
    await page.locator('[data-action="rec-stop"]').first().click();
    // Rời ghi chú trong lúc xử lý nền (đổi hash, không tải lại trang)
    await page.evaluate(() => { location.hash = '#/home'; });
    await expect(toastWith(page, 'Folder suggestion available.')).toBeVisible({ timeout: 20_000 });
    expect(chatCalls(srv).filter(c => c.kind === 'summary')).toHaveLength(1);
    expect((await noteOf(page, id)).folderSuggest).toMatchObject({ folderId: 'tuyen-dung' });

    await page.evaluate(i => { location.hash = '#/note/' + i; }, id);
    await expect(page.locator('#note-title-input')).toBeVisible();
    await expect(strip(page)).toBeVisible();
    await expect(strip(page).locator('strong')).toHaveText('Hiring');
    await strip(page).locator('[data-action="folder-suggest-accept"]').click();
    await expect(toastWith(page, 'Moved to folder “Hiring”.')).toBeVisible();
    expect((await noteOf(page, id)).folder).toBe('tuyen-dung');
    await expectOnlyProgressModal(page, 0);
  });
});
