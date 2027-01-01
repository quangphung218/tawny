import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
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
const MM = 72 / 25.4;
/* #350: 15 việc, 12 người, tên dài: đầu và cuối mỗi việc có dấu riêng để biết việc đó có bị chia giữa hai trang không */
const PEOPLE = ['Trần Quốc Dũng', 'Minh Thu', 'Việt Hùng', 'Nguyễn Hoàng Phương Thảo', 'Văn Minh', 'Thu Hà', 'Lê Thị Ngọc Ánh', 'Phạm Đức Long', 'Hoàng Mai', 'Đỗ Quang Huy', 'Vũ Khánh Linh', 'Bùi Gia Bảo'];
const LONG = 'Họp rà soát tiến độ quý 4 và chuẩn bị phát hành bản 2.0 cùng VinaTech và phòng dự án';
const BIG_FILE = 'hop-ra-soat-tien-do-quy-4-va-chuan-bi-phat-hanh-ban-2-0-cung-vinatech-va-phong-du-an.pdf';
const TALK = (count: number, step: number) => Array.from({ length: count }, (_, i) => [i % 2 ? 'spk2' : 'me', line(i), i * step]);
const big = { id: 'n-share-big', title: LONG, date: '2026-12-24', start: '15:00', end: '17:00', calendar: false, attendees: PEOPLE, folder: '', tags: ['riêng'], template: 'general', duration: 120, raw: 'Ghi chú riêng của tôi', speakers: { spk2: 'Chị Hà' }, tsource: 'whisper-local',
  enhanced: { summary: 'VinaTech đồng ý lịch phát hành bản 2.0 và nhận dùng thử với một phòng ban.', points: ['Còn hai ngày kiểm thử', 'Bản in đen trắng phải rõ', 'Lỗi trùng tên sẽ sửa trước'], decisions: ['Phát hành vào thứ Sáu', 'Slack để tháng 1', 'Dùng thử với 20 người trước', 'Gửi biên bản trong ngày', 'Báo giá theo số người dùng'], questions: ['Có cần bản tiếng Nhật không?'], times: { decisions: [600, 2400, 4000, 5000, 6500] },
    actions: Array.from({ length: 15 }, (_, i) => ({ text: `Đầu việc ${i + 1}: chuẩn bị tài liệu và gửi cho phòng dự án của khách xem trước, cuối việc ${i + 1}.`, owner: PEOPLE[i % 12], done: false, ...(i % 4 ? { due: `2026-12-${25 + i % 6}` } : {}) })) } };
const ja = { ...big, id: 'n-share-ja', title: 'VinaTech様 スプリントレビュー', attendees: ['トゥアン・アイン'], enhanced: { summary: 'VinaTech様はリリース日程に合意し、一部署で試用を始めます。', points: ['出力機能は完成済み'], decisions: ['今回はPDF出力を優先する'], questions: ['日本語版が必要かどうか'], actions: [{ text: '未解決の不具合一覧を送る', owner: 'トゥアン・アイン', due: '2026-12-28', done: false }] } };
/* Mọi việc của một người (AI không ghi ai làm thì việc thuộc về người dùng): nhóm dài hơn phần còn lại của trang 1 */
const mine = (count: number, times = 1) => Array.from({ length: count }, (_, i) => ({ text: `Đầu việc ${i + 1}: ${'chuẩn bị tài liệu và gửi cho phòng dự án của khách xem trước, '.repeat(times)}cuối việc ${i + 1}.`, owner: 'me', done: false }));
const one = { ...big, id: 'n-share-one', title: 'Mot nguoi', enhanced: { ...big.enhanced, actions: mine(14) } };
/** Tóm tắt nhiều dòng đẩy mục việc xuống dần, để tiêu đề của mục rơi vào quanh cuối trang 1 */
const LINES = [6, 8, 10, 12, 20];
const low = LINES.map(k => ({ ...big, id: `n-share-low-${k}`, title: `Cuoi trang ${k}`, attendees: ['me'], enhanced: { ...big.enhanced, decisions: [], summary: Array.from({ length: k }, (_, i) => `Dòng ${i}`).join('\n'), actions: mine(6, 3) } }));
/** Tên dài hai dòng, mỗi người một việc một dòng: tên cao hơn việc. Số dòng tóm tắt đẩy chỗ ngắt trang đi từng dòng một */
const SHIFT = [1, 2, 3, 4, 5, 6];
const many = SHIFT.map(k => ({ ...big, id: `n-share-many-${k}`, title: `Nhieu nguoi ${k}`, attendees: ['me'], enhanced: { ...big.enhanced, decisions: [], points: [], questions: [], summary: Array.from({ length: k }, (_, i) => `Dòng ${i}`).join('\n'), actions: Array.from({ length: 24 }, (_, i) => ({ text: `Việc ngắn ${i + 1}.`, owner: `Ngọc${i + 1}a Đặng Trần Phương Uyên${i + 1}b`, done: false })) } }));
const line = (i: number) => `Câu ${i} mở đầu, ${i % 7 === 0 ? 'đoạn này dài để xuống nhiều dòng trên giấy, '.repeat(6) : ''}bàn về kế hoạch phát hành, hết câu ${i}.`;
let run: Launched; let app: ElectronApplication; let page: Page; let tmp = '';

test.beforeAll(async () => {
  test.setTimeout(180_000);
  tmp = realpathSync(mkdtempSync(path.join(tmpdir(), 'tawny-pdf-e2e-')));
  run = await launchApp(); ({ app, page } = run);
  await waitBooted(page);
  await editStore(page, s => {
    s.notes.unshift({ ...big, transcript: TALK(2400, 3) }, { ...ja, transcript: TALK(20, 3) }, { ...one, transcript: TALK(20, 3) }, ...[...low, ...many].map(n => ({ ...n, transcript: TALK(20, 3) })), { id: ID, title: 'Họp với Chị Hà', date: '2026-10-02', start: '09:00', end: '', calendar: false, attendees: ['me', 'spk2', 'Nguyễn Lan'], folder: '', tags: [], template: 'general', duration: 60, raw: 'Ghi chú riêng của tôi',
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
async function openDialog(id = ID) {
  await page.evaluate(x => { location.hash = `#/note/${x}`; }, id);
  await expect(page.locator('.toolbar [data-action="open-share"]')).toHaveAttribute('data-note', id);
  await page.locator('.toolbar [data-action="open-share"]').click();
  await page.getByRole('menuitem', { name: 'Choose the parts…' }).click();
  await expect(panel()).toBeVisible();
}
/** Chữ từng trang, khung bao của chữ so với khổ giấy, và chữ nằm trong 17 mm cuối trang (chỗ của chân trang), đọc bằng PDFKit */
function readPdf(file: string): { pages: { text: string; foot: string; w: number; h: number; box: [number, number, number, number] }[] } {
  const js = `ObjC.import('PDFKit'); ObjC.import('Foundation');
    const d = $.PDFDocument.alloc.initWithURL($.NSURL.fileURLWithPath(${JSON.stringify(file)})); const pages = [];
    for (let i = 0; i < d.pageCount; i++) { const p = d.pageAtIndex(i), m = p.boundsForBox(0), s = p.selectionForRange($.NSMakeRange(0, p.numberOfCharacters)), b = s.boundsForPage(p);
      const f = p.selectionForRect($.NSMakeRect(0, 0, m.size.width, ${17 * MM}));
      pages.push({ text: ObjC.unwrap(p.string), foot: f.isNil() ? '' : ObjC.unwrap(f.string), w: m.size.width, h: m.size.height, box: [b.origin.x, b.origin.y, b.origin.x + b.size.width, b.origin.y + b.size.height] }); }
    JSON.stringify({ pages });`;
  return JSON.parse(execFileSync('osascript', ['-l', 'JavaScript', '-e', js], { encoding: 'utf8', maxBuffer: 64e6 }));
}

const flat = (s: string) => s.normalize('NFC').replace(/\s+/g, '');
/** Khổ A4, không chữ nào ra ngoài lề (trên 15 mm, hai bên 11 mm, dưới 18 mm; chừa 1 mm cho nét chữ), chân trang ghi tên, ngày và số trang */
function paper(pages: ReturnType<typeof readPdf>['pages'], name: string) {
  for (const [i, p] of pages.entries()) {
    expect(Math.abs(p.w - 595) + Math.abs(p.h - 842), `khổ trang ${i + 1}`).toBeLessThan(3);
    expect(p.box[0], `lề trái trang ${i + 1}`).toBeGreaterThanOrEqual(10 * MM); expect(p.box[1], `chân trang ${i + 1}`).toBeGreaterThanOrEqual(5 * MM);
    expect(p.box[2], `lề phải trang ${i + 1}`).toBeLessThanOrEqual(p.w - 10 * MM); expect(p.box[3], `lề trên trang ${i + 1}`).toBeLessThanOrEqual(p.h - 14 * MM);
    expect(flat(p.foot), `chân trang ${i + 1}`).toBe(flat(`${name}${i + 1}/${pages.length}`));
  }
}
/** Lưu PDF từ hộp chọn. ms: từ lúc bấm Lưu tới khi file nằm trên đĩa */
async function save(id: string, name: string, turnOn: string[] = []) {
  await openDialog(id); for (const x of turnOn) await panel().locator('label.switch', { has: page.locator(`[name="${x}"]`) }).click();
  await app.evaluate(() => { (globalThis as any).__saved = ''; }); const from = Date.now(); await panel().locator('[data-save="pdf"]').click(); await expect(panel()).toHaveCount(0, { timeout: 60_000 });
  await expect.poll(() => app.evaluate(() => (globalThis as any).__saved)).toBe('completed'); const ms = Date.now() - from; return { pages: readPdf(path.join(tmp, name)).pages, ms };
}

test('PDF mặc định của cuộc họp hai giờ (#350): 15 việc, 12 người vừa 2 trang, không hàng nào bị chia; không có lời thoại, nhãn, ghi chú tay', async () => {
  const { pages } = await save('n-share-big', BIG_FILE); expect(pages.length).toBe(2); paper(pages, `${LONG}, 24/12/2026`);
  const texts = pages.map(p => flat(p.text)); const all = texts.join('');
  for (let i = 1; i <= 15; i++) expect(texts.filter(x => x.includes(flat(`Đầu việc ${i}:`)) && x.includes(flat(`cuối việc ${i}.`))).length, `việc ${i}`).toBe(1);
  for (const x of ['Đã chốt', 'Ai làm gì', 'Tóm tắt', 'Chi tiết', 'Còn để ngỏ', 'Chưa có hạn', ...big.enhanced.decisions, ...PEOPLE]) expect(all, x).toContain(flat(x));
  for (const x of ['mở đầu', 'Ghi chú riêng', 'riêng', 'Lời thoại']) expect(all, x).not.toContain(flat(x));
});
test('PDF mặc định của cuộc họp hai giờ (#350): dưới 3 giây', { tag: '@perf' }, async () => {
  const { ms } = await save('n-share-big', BIG_FILE); console.log(`PDF 2h: ${Math.round(ms)} ms`); expect(ms).toBeLessThan(3000);
});

/** Trang (từ 0) chứa đoạn chữ, -1 khi không có */
const pageOf = (pages: { text: string }[], s: string) => pages.findIndex(p => flat(p.text).includes(flat(s)));
test('một người 14 việc: việc bắt đầu ngay ở trang 1, trang 1 không để trống, không hàng nào bị chia', async () => {
  const { pages } = await save('n-share-one', 'mot-nguoi.pdf'); expect(pages.length).toBe(2); const at = Array.from({ length: 14 }, (_, i) => pageOf(pages, `Đầu việc ${i + 1}:`));
  expect(at).toEqual(Array.from({ length: 14 }, (_, i) => pageOf(pages, `cuối việc ${i + 1}.`))); expect(at.filter(x => x === 0).length).toBeGreaterThanOrEqual(5); expect(at.every(x => x >= 0)).toBe(true);
});
test('mục việc rơi vào cuối trang: tiêu đề và tên người ở cùng trang với việc đầu tiên', async () => {
  const seen: number[] = [];
  for (const k of LINES) { const { pages } = await save(`n-share-low-${k}`, `cuoi-trang-${k}.pdf`); const first = pageOf(pages, 'Đầu việc 1:'); expect([pageOf(pages, 'Ai làm gì'), pageOf(pages, 'cuối việc 1.')], `${k} dòng`).toEqual([first, first]); seen.push(first); }
  expect(new Set(seen).size, 'phải có ca ở trang 1 và ca sang trang 2').toBe(2);
});

test('24 người tên hai dòng, mỗi người một việc ngắn: tên luôn ở cùng trang với việc của người đó', async () => {
  for (const k of SHIFT) {
    const { pages } = await save(`n-share-many-${k}`, `nhieu-nguoi-${k}.pdf`); expect(pages.length).toBeGreaterThan(1);
    const at = (f: (i: number) => string) => Array.from({ length: 24 }, (_, i) => pageOf(pages, f(i + 1))); const task = at(i => `Việc ngắn ${i}.`); expect(task).not.toContain(-1);
    expect([at(i => `Ngọc${i}a`), at(i => `Uyên${i}b`)], `${k} dòng tóm tắt`).toEqual([task, task]);
  }
});
test('tên cuộc họp rất dài: chân trang cắt tên, ngày và số trang còn đủ', async () => {
  const html = `<head><title>${'Họp rà soát tiến độ '.repeat(12)}</title><meta name="footer" content=", 24/12/2026"><style></style></head><p>x</p>`;
  const bytes = await page.evaluate(async h => [...new Uint8Array(await (window as any).tawny.sharePdf(h))], html); const file = path.join(tmp, 'chan-trang.pdf'); writeFileSync(file, Buffer.from(bytes));
  const p = readPdf(file).pages[0]!; expect(flat(p.foot)).toMatch(/24\/12\/20261\/1$/); expect(p.box[2]).toBeLessThanOrEqual(p.w - 10 * MM);
});

test('bật Ghi chú của tôi thì PDF có mục đó', async () => {
  const { pages } = await save('n-share-big', BIG_FILE, ['notes']); expect(flat(pages.map(p => p.text).join(''))).toContain(flat('Ghi chú riêng của tôi'));
});

test('PDF tiếng Nhật: nhãn và ngày tiếng Nhật, đọc lại được đúng chữ, chân trang có tên và ngày', async () => {
  const { pages } = await save('n-share-ja', 'vinatech.pdf'); expect(pages.length).toBe(1); paper(pages, 'VinaTech様 スプリントレビュー 2026/12/24');
  const all = flat(pages[0]!.text.normalize('NFKC')); for (const x of ['決定事項', '担当と期限', '今回はPDF出力を優先する', '未解決の不具合一覧を送る', '12月28日', '2026年12月24日']) expect(all, x).toContain(flat(x.normalize('NFKC')));
});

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
  paper(pages, 'Họp với Người 2, 02/10/2026');
  const texts = pages.map(p => flat(p.text)); const all = texts.join('');
  // Đầu câu và cuối câu cùng một trang, đúng một lần. Không so cả câu: PDFKit trả các dòng của một câu dài sai thứ tự đọc
  const whole = (i: number) => texts.filter(x => x.includes(flat(`Câu ${i} mở đầu,`)) && x.includes(flat(`hết câu ${i}.`))).length;
  expect(Array.from({ length: COUNT }, (_, i) => i).filter(i => whole(i) !== 1)).toEqual([]);
  expect(all).toContain(flat('Chốt phương án hai.')); expect(all).toContain(flat('<img src=x onerror=alert(1)>'));
  expect(all).toContain(flat('Người 3 trình bày tiến độ.')); expect(all).not.toContain(flat('Nguyễn Lan')); // #357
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
