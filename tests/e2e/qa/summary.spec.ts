import { expect, test, type Page } from '@playwright/test';
import { FakeOllama, QA_SUMMARY, QaApp, WHISPER_TEXT, fakeWhisperEnv, goOffline, knownBug, newNote, passPrecheck, recordFor, typeNotes } from './harness';

/* Lời thoại và tóm tắt khi không có model, model lỗi, mất mạng, whisper lỗi (test-plan mục 3). */

let q: QaApp;
let ollama: FakeOllama | undefined;
test.afterEach(async () => { await q?.close(); await ollama?.stop(); ollama = undefined; });

/** Ghi chú mẫu có lời thoại, chưa tóm tắt; ghi chú mẫu đã có bản tóm tắt */
const SHORT_ID = 'n-1on1-minh';
const DONE_ID = 'n-standup-0210';
const modal = (p: Page) => p.locator('#modal-root .modal');

async function summarize(p: Page, id: string) {
  await p.evaluate(i => { location.hash = '#/note/' + i; }, id);
  await expect(p.locator('#note-title-input')).toBeVisible();
  // #186: ghi chú đã tóm tắt để Tóm tắt lại trong menu ⋯; chưa tóm tắt thì nút Tóm tắt ở thanh công cụ
  const btn = p.locator('.toolbar [data-action="enhance"]');
  if (await btn.count()) { await btn.click(); return; }
  await p.locator('.toolbar [data-action="open-note-menu"]').click();
  await p.locator('[role="menu"] [data-action="enhance"]').click();
}

test('TT-Q01 bấm Tóm tắt khi chưa chọn model: hộp "Chưa có AI để tóm tắt", nút Mở Model AI dẫn đúng chỗ', async () => {
  q = await QaApp.open();
  const p = q.page;
  const id = await newNote(q, 'Họp nhanh với phòng Nhân sự');
  await typeNotes(q, '\nTuyển thêm 2 kế toán trong tháng 11.');
  await p.locator('.toolbar [data-action="enhance"]').click();
  await expect(modal(p).locator('#modal-title')).toHaveText('Chưa có AI để tóm tắt');
  await modal(p).getByRole('link', { name: 'Mở Cài đặt › Model AI' }).or(modal(p).getByRole('button', { name: 'Mở Cài đặt › Model AI' })).click();
  await expect(p).toHaveURL(/#\/ai/);
  expect((await q.note(id)).raw).toContain('Tuyển thêm 2 kế toán');
});

test('TT-Q02 Ollama tắt lúc tóm tắt: báo không gọi được, có Thử lại; bật lại rồi Thử lại thì tóm tắt được', async () => {
  ollama = await FakeOllama.start('down');
  q = await QaApp.open({ settings: ollama.ready() });
  const p = q.page;
  await summarize(p, SHORT_ID);
  await expect(modal(p).locator('#modal-title')).toHaveText('Chưa tóm tắt được', { timeout: 15_000 });
  await expect(modal(p)).toContainText(ollama.base.replace('http://', ''));
  ollama.mode = 'ok';
  await modal(p).getByRole('button', { name: 'Thử lại' }).click();
  await expect(p.locator('[data-enh="summary"]')).toHaveText(QA_SUMMARY.tong_quan, { timeout: 15_000 });
});

test('TT-Q03 model đã bị xoá khỏi Ollama (404): báo model không còn và chỉ cách chọn model khác', async () => {
  ollama = await FakeOllama.start('missing-model');
  q = await QaApp.open({ settings: ollama.ready() });
  const p = q.page;
  await summarize(p, SHORT_ID);
  await expect(modal(p).locator('#modal-title')).toHaveText('Chưa tóm tắt được', { timeout: 15_000 });
  await expect(modal(p)).toContainText(/không có model|chưa có model|không còn|not found|tải/i);
  await expect(modal(p)).toContainText(/Model AI|chọn model khác/i);
});

test('TT-Q04 model trả về sai định dạng: báo lỗi, bản tóm tắt cũ giữ nguyên', async () => {
  ollama = await FakeOllama.start('bad-json');
  q = await QaApp.open({ settings: ollama.ready() });
  const p = q.page;
  const before = (await q.note(DONE_ID)).enhanced;
  await summarize(p, DONE_ID);
  // Ghi chú đã có bản tóm tắt: Tóm tắt lại có thể hỏi trước
  const again = modal(p).getByRole('button', { name: /Tóm tắt lại|Tạo bản mới|Tiếp tục/ });
  if (await again.isVisible({ timeout: 1500 }).catch(() => false)) await again.click();
  await expect(modal(p)).toContainText('không đúng định dạng', { timeout: 15_000 });
  expect((await q.note(DONE_ID)).enhanced.summary).toBe(before.summary);
});

test('TT-Q05 mất mạng, model Ollama trên máy: tóm tắt vẫn chạy, không gọi ra ngoài máy', async () => {
  ollama = await FakeOllama.start('ok');
  q = await QaApp.open({ settings: ollama.ready() });
  const p = q.page;
  const blocked = await goOffline(q);
  await summarize(p, SHORT_ID);
  await expect(p.locator('[data-enh="summary"]')).toHaveText(QA_SUMMARY.tong_quan, { timeout: 15_000 });
  expect(await blocked()).toEqual([]);
});

async function recordAndStop(p: Page) {
  await p.locator('[data-action="new-rec"]').first().click();
  await passPrecheck(p);
  await recordFor(p, 3);
  await p.locator('[data-action="rec-stop"]').first().click();
}

test('TT-Q06 whisper đi kèm app lỗi khi tạo lời thoại: báo bằng lời người dùng hiểu, file ghi âm còn, tạo lại được', async () => {
  knownBug('QA-005');
  q = await QaApp.open({ env: fakeWhisperEnv('fail') });
  const p = q.page;
  await recordAndStop(p);
  const id = await q.currentNoteId();
  await expect(modal(p)).toBeVisible({ timeout: 20_000 });
  expect((await q.note(id)).audio?.size).toBeGreaterThan(0);
  // Người dùng văn phòng không tự chạy server: không đưa chữ "server", "log", mã HTTP, hay bảo vào Model AI sửa
  const text = await modal(p).innerText();
  expect(text).not.toMatch(/server|log|500|cổng|--port/i);
  await expect(modal(p).getByRole('button', { name: /Thử lại|Tạo lời thoại/ })).toBeVisible();
});

test('TT-Q07 bấm Huỷ khi đang tạo lời thoại: thanh xử lý tắt, file còn, Tạo lời thoại lại được', async () => {
  q = await QaApp.open({ env: fakeWhisperEnv('slow') });
  const p = q.page;
  await recordAndStop(p);
  const id = await q.currentNoteId();
  const bar = p.locator('#recbar-root .recbar.is-proc');
  await expect(bar).toContainText('Đang tạo lời thoại', { timeout: 10_000 });
  await bar.getByRole('button', { name: /Huỷ/ }).click();
  await expect(bar).toHaveCount(0);
  await expect(p.locator('#toast-root')).toContainText('Đã huỷ tạo lời thoại.');
  expect((await q.note(id)).audio?.size).toBeGreaterThan(0);
  await expect(p.locator('#view').getByRole('button', { name: /Tạo lời thoại/ }).first()).toBeVisible();
});

test('TT-Q09 ghi xong, chưa có model: lời thoại tiếng Việt hiện đúng chữ', async () => {
  q = await QaApp.open({ env: fakeWhisperEnv('ok') });
  const p = q.page;
  await recordAndStop(p);
  // Chưa có model: lời thoại vẫn được tạo, app tự tóm tắt nhanh trên máy (#66)
  await expect(p.locator('#transcript-list .t-line')).toHaveCount(WHISPER_TEXT.length, { timeout: 20_000 });
  for (const [i, t] of WHISPER_TEXT.entries()) await expect(p.locator('#transcript-list .t-line').nth(i)).toContainText(t);
});
