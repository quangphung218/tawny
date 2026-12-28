import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { QaApp, knownBug, newNote, typeNotes } from './harness';

/* Xuất và chia sẻ (test-plan mục 5). File tải về đi qua will-download (không có hộp Lưu của macOS);
   clipboard giả trong trang để không ghi đè clipboard thật của máy. */

let q: QaApp;
test.afterEach(async () => { await q?.close(); });

/** Ghi chú mẫu đã có bản tóm tắt và lời thoại */
const DONE_ID = 'n-standup-0210';
const share = (p: Page) => p.locator('.toolbar [data-action="open-share"]');
const item = (p: Page, name: string | RegExp) => p.locator('[role="menuitem"]', { hasText: name });

/** Ghi chú đã tóm tắt: các file nằm trong File khác (#350) */
async function exportItem(p: Page, name: string | RegExp) {
  await share(p).click();
  await expect(p.locator('.menu:not(.is-leaving)')).toBeVisible();
  if (await item(p, 'File khác').count()) await item(p, 'File khác').last().click();
  await item(p, name).last().click();
}
async function lastDownload(q: QaApp) {
  await expect.poll(async () => (await q.downloaded()).length, { timeout: 10_000 }).toBeGreaterThan(0);
  const d = (await q.downloaded()).at(-1)!;
  return { name: d.name, text: readFileSync(d.file, 'utf8') };
}
async function fakeClipboard(p: Page) {
  await p.evaluate(() => {
    const w = window as any; w.__clip = [];
    navigator.clipboard.writeText = async (t: string) => { w.__clip.push({ 'text/plain': t }); };
    navigator.clipboard.write = async (items: ClipboardItem[]) => {
      for (const it of items) { const o: Record<string, string> = {}; for (const t of it.types) o[t] = await (await it.getType(t)).text(); w.__clip.push(o); }
    };
  });
}

test('EX-01 tải "Ghi chú đầy đủ (.md)": file UTF-8 có tiêu đề có dấu, bản tóm tắt, ghi chú tay và lời thoại', async () => {
  q = await QaApp.open();
  const p = q.page;
  const n = await q.note(DONE_ID);
  await q.go('#/note/' + DONE_ID);
  await exportItem(p, 'Ghi chú đầy đủ (.md)');
  const { name, text } = await lastDownload(q);
  expect(name).toMatch(/^standup-nhom-san-pham.*\.md$/);
  expect(text).toContain(n.title);
  expect(text).toContain(n.enhanced.summary);
  expect(text).toContain(n.transcript[0][1]);
  expect(text).not.toContain('�');
});

test('EX-02 ghi chú mới chưa có gì: mục chưa dùng được mờ đi kèm lý do', async () => {
  q = await QaApp.open();
  const p = q.page;
  await newNote(q, 'Ghi chú trống để xuất');
  await share(p).click();
  await expect(item(p, 'Sao chép để dán')).toHaveAttribute('aria-disabled', 'true');
  await expect(item(p, 'Sao chép để dán')).toContainText('Chưa tóm tắt');
  await expect(item(p, 'Lời thoại (.txt)')).toContainText('Chưa có lời thoại');
  await expect(item(p, 'File ghi âm')).toContainText('Chưa có file ghi âm');
  await expect(item(p, 'Ghi chú đầy đủ (.md)')).not.toHaveAttribute('aria-disabled', 'true');
});

test('EX-03 "Sao chép để dán": clipboard có bản tóm tắt tiếng Việt, cả HTML và chữ thường', async () => {
  q = await QaApp.open();
  const p = q.page;
  const n = await q.note(DONE_ID);
  await q.go('#/note/' + DONE_ID);
  await fakeClipboard(p);
  await exportItem(p, 'Sao chép để dán');
  await expect(p.locator('#toast-root')).toContainText('Đã sao chép biên bản.');
  const clip = await p.evaluate(() => (window as any).__clip.at(-1));
  expect(clip['text/plain']).toContain(n.enhanced.summary);
  expect(clip['text/html']).toContain(n.enhanced.summary);
});

test('EX-04 tiêu đề chỉ có emoji hoặc chữ không Latin: tên file tải về vẫn có nghĩa, không phải "md.md"', async () => {
  knownBug('QA-007');
  q = await QaApp.open();
  const p = q.page;
  await newNote(q, '📌📌');
  await typeNotes(q, '\nNội dung');
  await exportItem(p, 'Ghi chú đầy đủ (.md)');
  const { name } = await lastDownload(q);
  expect(name).not.toMatch(/^(md)?\.md$/);
  expect(name.length).toBeGreaterThan('.md'.length + 2);
});

test('EX-05 Cài đặt › Dữ liệu › Xuất Markdown: một file gồm mọi ghi chú', async () => {
  q = await QaApp.open();
  const p = q.page;
  const s = await q.store();
  await q.go('#/settings');
  await p.locator('[data-action="export-all"]').click();
  const { name, text } = await lastDownload(q);
  expect(name).toBe('tawny-tat-ca.md');
  for (const n of s.notes) expect(text).toContain(n.title);
});

test('EX-06 tải lời thoại .txt và phụ đề .srt: mốc thời gian đúng định dạng', async () => {
  q = await QaApp.open();
  const p = q.page;
  const n = await q.note(DONE_ID);
  await q.go('#/note/' + DONE_ID);
  await exportItem(p, 'Lời thoại (.txt)');
  const txt = await lastDownload(q);
  expect(txt.name).toMatch(/-loi-thoai\.txt$/);
  expect(txt.text).toContain(n.transcript[0][1]);
  expect(txt.text).toMatch(/\d{2}:\d{2}/);
  await exportItem(p, 'Phụ đề (.srt)');
  await expect.poll(async () => (await q.downloaded()).length).toBe(2);
  const srt = readFileSync((await q.downloaded())[1].file, 'utf8');
  expect(srt).toMatch(/^1\r?\n\d{2}:\d{2}:\d{2},\d{3} --> \d{2}:\d{2}:\d{2},\d{3}\r?\n/);
});
