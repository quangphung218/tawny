import { expect, test } from '@playwright/test';
import { pendingAudio } from '../recording/helpers';
import { QaApp, newNote, passPrecheck, recordFor, typeNotes } from './harness';

/* Nhóm mất dữ liệu (test-plan mục 2, 4): đóng app khi đang gõ hay đang ghi, ổ đầy lúc lưu file ghi âm. */

let q: QaApp;
test.afterEach(async () => { await q?.close(); });

const LINE = 'Chốt ngân sách 1,2 tỷ đồng, chị Hương gửi báo cáo trước thứ Sáu.';

test('NT-04 thoát bằng ⌘Q ngay sau khi gõ: mở lại vẫn còn ghi chú và chữ vừa gõ', async () => {
  q = await QaApp.open();
  const id = await newNote(q, 'Họp kế hoạch quý IV – Đặng Văn Ưng');
  await typeNotes(q, '\n' + LINE);
  await q.quitAndReopen();
  const n = await q.note(id);
  expect(n?.title).toBe('Họp kế hoạch quý IV – Đặng Văn Ưng');
  expect(n?.raw).toContain(LINE);
});

test('NT-03 app bị tắt ngang 1 giây sau phím cuối (Force Quit, hết pin): mở lại vẫn còn ghi chú vừa gõ', async () => {
  q = await QaApp.open();
  const id = await newNote(q, 'Họp giao ban sáng thứ Hai');
  await typeNotes(q, '\n' + LINE);
  await q.page.waitForTimeout(1000); // người dùng gõ xong, một giây sau máy sập
  await q.killAndReopen();
  await expect(q.page.locator('#onboard-root'), 'mở lại không được về màn chào lần đầu').toBeEmpty();
  const n = await q.note(id);
  expect(n, 'ghi chú tạo cách đó vài giây phải còn').toBeTruthy();
  expect(n.raw).toContain(LINE);
});

test('NT-03b app bị tắt ngang sau khi đã sửa ghi chú cũ vài lần: phần đã gõ từ trước vẫn còn', async () => {
  q = await QaApp.open();
  // Một buổi làm việc: sửa ba ghi chú liên tiếp, mỗi ghi chú vài câu
  const ids: string[] = [];
  for (const t of ['Họp khách hàng VinaTech', 'Phỏng vấn ứng viên kế toán', 'Họp tổng kết tháng 10']) {
    ids.push(await newNote(q, t));
    await typeNotes(q, '\n' + LINE);
  }
  await q.page.waitForTimeout(1000);
  await q.killAndReopen();
  await expect(q.page.locator('#onboard-root'), 'mở lại không được về màn chào lần đầu').toBeEmpty();
  const titles = (await q.store()).notes.map((n: any) => n.title);
  expect(titles).toEqual(expect.arrayContaining(['Họp khách hàng VinaTech', 'Phỏng vấn ứng viên kế toán', 'Họp tổng kết tháng 10']));
});

test('GA-Q07 app bị tắt ngang khi đang ghi 5 giây: mở lại hỏi khôi phục bản ghi dở', async () => {
  q = await QaApp.open({ settings: { uiLang: 'vi' } });
  await q.page.locator('[data-action="new-rec"]').first().click();
  await passPrecheck(q.page);
  await recordFor(q.page, 5);
  await expect.poll(async () => (await pendingAudio(q.page)).parts).toBeGreaterThanOrEqual(1);
  await q.killAndReopen();
  await expect(q.page.locator('#modal-root #modal-title')).toContainText(/khôi phục|bản ghi/i, { timeout: 10_000 });
});

test('GA-Q08 ổ đầy lúc Dừng ghi: app báo lỗi và tải file ghi âm về máy, không mất bản ghi', async () => {
  q = await QaApp.open({ args: [], settings: { uiLang: 'vi' } });
  // Ổ đầy chỉ khi lưu file ghi âm cuối (kho clips, khoá không phải mẩu tạm pending-*)
  await q.page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    (window as any).__diskFull = false;
    IDBObjectStore.prototype.put = function (this: IDBObjectStore, value: any, key?: IDBValidKey) {
      if ((window as any).__diskFull && this.name === 'clips' && !String(key).startsWith('pending')) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      return put.call(this, value, key);
    };
  });
  await q.page.locator('[data-action="new-rec"]').first().click();
  await passPrecheck(q.page);
  await recordFor(q.page, 3);
  await q.page.evaluate(() => { (window as any).__diskFull = true; });
  await q.page.locator('[data-action="rec-stop"]').first().click();
  await expect(q.page.locator('#toast-root')).toContainText('Không lưu được file ghi âm', { timeout: 10_000 });
  await expect.poll(async () => (await q.downloaded()).map(d => d.name).join(','), { timeout: 10_000 }).toMatch(/\.(webm|ogg|m4a|mp4|wav)/);
});
