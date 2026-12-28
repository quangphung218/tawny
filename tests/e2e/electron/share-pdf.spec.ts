import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, realpathSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { editStore, launchApp, removeTempDir, waitBooted, type Launched } from './launch';

/* #158: Xuất PDF trên bản desktop. Tạo PDF thật từ một cuộc họp một giờ, đọc lại bằng PDFKit của macOS: đủ mọi dòng lời thoại,
   không chữ nào nằm ngoài vùng in, không câu nào bị chia giữa hai trang; cửa sổ ẩn đóng sau khi xong và cả khi lỗi. */
test.describe.configure({ mode: 'serial' });
test.setTimeout(90_000);
test.skip(process.platform !== 'darwin', 'đọc PDF bằng PDFKit (osascript), chỉ có trên macOS');

const ID = 'n-share-pdf'; const COUNT = 1200;
const line = (i: number) => `Câu ${i} mở đầu, ${i % 7 === 0 ? 'đoạn này dài để xuống nhiều dòng trên giấy, '.repeat(6) : ''}bàn về kế hoạch phát hành, hết câu ${i}.`;
let run: Launched; let app: ElectronApplication; let page: Page; let tmp = '';

test.beforeAll(async () => {
  test.setTimeout(180_000);
  tmp = realpathSync(mkdtempSync(path.join(tmpdir(), 'tawny-pdf-e2e-')));
  run = await launchApp(); ({ app, page } = run);
  await waitBooted(page);
  await editStore(page, s => {
    s.notes.unshift({ id: ID, title: 'Họp với Chị Hà', date: '2026-10-02', start: '09:00', end: '', calendar: false, attendees: ['me', 'spk2', 'Nguyễn Lan'], folder: '', tags: [], template: 'general', duration: 60, raw: 'Ghi chú riêng của tôi',
      speakers: { spk2: 'Chị Hà' }, tsource: 'whisper-local', transcript: Array.from({ length: COUNT }, (_, i) => [i % 2 ? 'spk2' : 'me', line(i), i * 3]),
      enhanced: { summary: 'Chốt phương án hai. Nguyễn Lan trình bày tiến độ.', points: ['<img src=x onerror=alert(1)>'], decisions: [], actions: [{ text: 'Gửi biên bản', owner: 'spk2', done: false }], questions: [] } });
  });
  await page.evaluate(() => { (window as any).__tawnyReloading = true; }); await page.reload(); await waitBooted(page);
  // File tải về đi thẳng vào thư mục tạm, không mở hộp Lưu của hệ điều hành
  await app.evaluate(({ session }, dir) => { session.defaultSession.on('will-download', (_e, item) => { item.setSavePath(`${dir}/${item.getFilename()}`); item.once('done', (_x, st) => { (globalThis as any).__saved = st; }); }); }, tmp);
  await page.evaluate(id => { location.hash = `#/note/${id}`; }, ID);
});
test.afterAll(async () => { await run?.close(); if (tmp) removeTempDir(tmp); });

const windows = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().filter(w => !w.isDestroyed()).map(w => w.webContents.getURL()).filter(u => u.startsWith('tawny-share:')));
const panel = () => page.locator('#send-panel');
async function openDialog() {
  await page.locator('.toolbar [data-action="open-share"]').click();
  await page.getByRole('menuitem', { name: 'Choose the parts…' }).click();
  await expect(panel()).toBeVisible();
}
/** Chữ từng trang và khung bao của chữ so với khổ giấy, đọc bằng PDFKit */
function readPdf(file: string): { pages: { text: string; w: number; h: number; box: [number, number, number, number] }[] } {
  const js = `ObjC.import('PDFKit'); ObjC.import('Foundation');
    const d = $.PDFDocument.alloc.initWithURL($.NSURL.fileURLWithPath(${JSON.stringify(file)})); const pages = [];
    for (let i = 0; i < d.pageCount; i++) { const p = d.pageAtIndex(i), m = p.boundsForBox(0), s = p.selectionForRange($.NSMakeRange(0, p.numberOfCharacters)), b = s.boundsForPage(p);
      pages.push({ text: ObjC.unwrap(p.string), w: m.size.width, h: m.size.height, box: [b.origin.x, b.origin.y, b.origin.x + b.size.width, b.origin.y + b.size.height] }); }
    JSON.stringify({ pages });`;
  return JSON.parse(execFileSync('osascript', ['-l', 'JavaScript', '-e', js], { encoding: 'utf8', maxBuffer: 64e6 }));
}

test('PDF của cuộc họp một giờ: đủ mọi dòng, khổ A4, không chữ nào bị cắt; tên đã ẩn; cửa sổ ẩn đã đóng', async () => {
  await openDialog();
  for (const name of ['transcript', 'redact']) await panel().locator('label.switch', { has: page.locator(`[name="${name}"]`) }).click();
  await panel().locator('[data-save="pdf"]').click();
  await expect(panel()).toHaveCount(0, { timeout: 60_000 });
  const file = path.join(tmp, 'meeting-2026-10-02.pdf');
  await expect.poll(() => app.evaluate(() => (globalThis as any).__saved)).toBe('completed');
  expect(existsSync(file)).toBe(true);
  expect(readFileSync(file).subarray(0, 5).toString()).toBe('%PDF-');
  expect(await windows()).toEqual([]);

  const { pages } = readPdf(file);
  expect(pages.length).toBeGreaterThan(20);
  const edge = 15 * 72 / 25.4; // lề trang là 16 mm, chừa 1 mm cho nét chữ
  for (const [i, p] of pages.entries()) {
    expect(Math.abs(p.w - 595) + Math.abs(p.h - 842), `khổ trang ${i + 1}`).toBeLessThan(3);
    expect(p.box[0], `lề trái trang ${i + 1}`).toBeGreaterThanOrEqual(edge); expect(p.box[1], `lề dưới trang ${i + 1}`).toBeGreaterThanOrEqual(edge);
    expect(p.box[2], `lề phải trang ${i + 1}`).toBeLessThanOrEqual(p.w - edge); expect(p.box[3], `lề trên trang ${i + 1}`).toBeLessThanOrEqual(p.h - edge);
  }
  const flat = (s: string) => s.normalize('NFC').replace(/\s+/g, '');
  const texts = pages.map(p => flat(p.text)); const all = texts.join('');
  // Đầu câu và cuối câu cùng một trang, đúng một lần. Không so cả câu: PDFKit trả các dòng của một câu dài sai thứ tự đọc
  const whole = (i: number) => texts.filter(x => x.includes(flat(`Câu ${i} mở đầu,`)) && x.includes(flat(`hết câu ${i}.`))).length;
  expect(Array.from({ length: COUNT }, (_, i) => i).filter(i => whole(i) !== 1)).toEqual([]);
  expect(all).toContain(flat('Chốt phương án hai.')); expect(all).toContain(flat('<img src=x onerror=alert(1)>'));
  expect(all).toContain(flat('Person 3 trình bày tiến độ.')); expect(all).not.toContain(flat('Nguyễn Lan')); // #357
  expect(all).not.toContain(flat('Chị Hà')); expect(all).not.toContain(flat('Ghi chú riêng của tôi'));
});

test('PDF sau đúng hai lần bấm: Gửi biên bản, PDF; chỉ có bản tóm tắt, không hộp nào mở (#350)', async () => {
  await app.evaluate(() => { (globalThis as any).__saved = ''; });
  await page.locator('.toolbar [data-action="open-share"]').click(); await expect(page.getByRole('menuitem').first()).toHaveText('PDF');
  await page.getByRole('menuitem', { name: 'PDF', exact: true }).click();
  await expect.poll(() => app.evaluate(() => (globalThis as any).__saved), { timeout: 60_000 }).toBe('completed');
  await expect(page.locator('#modal-root')).toBeEmpty(); await expect(panel()).toHaveCount(0);
  const flat = (s: string) => s.normalize('NFC').replace(/\s+/g, ''); const all = flat(readPdf(path.join(tmp, 'hop-voi-chi-ha.pdf')).pages.map(p => p.text).join(''));
  expect(all).toContain(flat('Chốt phương án hai.')); expect(all).not.toContain(flat('mở đầu,')); expect(all).not.toContain(flat('Ghi chú riêng của tôi'));
});

test('in lỗi: báo lỗi, bảng còn mở, cửa sổ ẩn vẫn đóng', async () => {
  await app.evaluate(({ app: a }) => { a.once('web-contents-created', (_e, wc) => { wc.printToPDF = () => Promise.reject(new Error('print failed')); }); });
  await openDialog();
  await panel().locator('[data-save="pdf"]').click();
  await expect(page.locator('#toast-root .toast', { hasText: 'Could not create the file. Try again.' })).toBeVisible();
  await expect(panel()).toBeVisible();
  expect(await windows()).toEqual([]);
  await page.keyboard.press('Escape');
});

test('ảnh nhúng hơn 2 MB vẫn vào PDF (loadURL với data: không nạp được trang cỡ này)', async () => {
  const size = await page.evaluate(async () => {
    const w = 1000, h = 1000; const b = new Uint8Array(54 + w * h * 3); const d = new DataView(b.buffer);
    b.set([66, 77]); d.setUint32(2, b.length, true); d.setUint32(10, 54, true); d.setUint32(14, 40, true); d.setInt32(18, w, true); d.setInt32(22, h, true); d.setUint16(26, 1, true); d.setUint16(28, 24, true);
    for (let i = 54; i < b.length; i++) b[i] = Math.random() * 256;
    const url = await new Promise<string>(r => { const f = new FileReader(); f.onload = () => r(String(f.result)); f.readAsDataURL(new Blob([b], { type: 'image/bmp' })); });
    return [url.length, (await (window as any).tawny.sharePdf(`<img src="${url}">`)).length];
  });
  expect(size[0]).toBeGreaterThan(3_900_000); expect(size[1]).toBeGreaterThan(1_000_000);
});

test('trang nạp trong cửa sổ in không gọi được mạng', async () => {
  const hits: string[] = [];
  const server = createServer((q, r) => { hits.push(q.url || ''); r.end('x'); }); await new Promise<void>(r => { server.listen(0, '127.0.0.1', r); });
  const port = (server.address() as { port: number }).port;
  // Trang không có CSP: chỉ còn lớp chặn của session và javascript: false
  const n = await page.evaluate(async p => (await (window as any).tawny.sharePdf(`<p>x</p><img src="http://127.0.0.1:${p}/a.png"><script>new Image().src="http://127.0.0.1:${p}/b.png"</script>`)).length, port);
  expect(n).toBeGreaterThan(500); expect(hits).toEqual([]); expect(await windows()).toEqual([]);
  await new Promise(r => { server.close(r); });
});
