import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { closeApp, launchApp, STORE_KEY, type Launched, removeTempDir } from './launch';
import { finishWelcome } from '../onboard-steps';

/* Bản Markdown trong thư mục (#165) trên bản desktop: thư mục tạm, userData tạm. Hộp chọn thư mục native thay bằng hàm trả thư mục tạm.
   Tạo, sửa, đổi tên, xoá ghi chú thì file theo kịp trong 10 giây; file không đổi giữ mtime; kho hỏng thì thư mục giữ nguyên;
   Xoá toàn bộ có ô xoá cả bản Markdown. */

test.describe.configure({ mode: 'serial' });
// Mỗi bước chờ một lượt đồng bộ (hẹn 5 giây sau lần lưu): một test có tới 4 bước
test.setTimeout(90_000);

let run: Launched;
let app: ElectronApplication;
let page: Page;
let tmp = '', dir = '';
const DAY = () => page.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; });
const mds = () => (existsSync(dir) ? readdirSync(dir).filter(n => n.endsWith('.md')).sort() : []);
const SYNC = { timeout: 10_000 };
/** Chờ thư mục tới trạng thái mong đợi. App hẹn đồng bộ 5 giây sau lần lưu (SYNC_DELAY_MS, tests/unit/md-folder.test.ts kiểm con số này). Mỗi lần
    đọc, đồng hồ của trang chạy tới sau lúc hẹn, nên cả hạn 10 giây dành cho phần ghi file: trước đây máy bận chỉ còn 5 giây cho phần đó. */
const synced = <T>(get: () => T) => expect.poll(async () => { await page.clock.runFor(5_000); return get(); }, SYNC);

test.beforeAll(async () => {
  test.setTimeout(180_000);
  tmp = realpathSync(mkdtempSync(path.join(tmpdir(), 'tawny-md-e2e-')));
  dir = path.join(tmp, 'Obsidian vault'); mkdirSync(dir);
  run = await launchApp();
  ({ app, page } = run);
  // Chỉ cài đồng hồ khi mọi cửa sổ đã tải xong; đồng hồ vẫn chạy theo giờ thật giữa các lần runFor
  await Promise.all(app.windows().map(w => w.waitForLoadState())); await page.clock.install();
  await app.evaluate(({ dialog }, d) => { (dialog as any).showOpenDialog = async () => ({ canceled: false, filePaths: [d] }); }, dir);
});
test.afterAll(async () => { await run?.close(); removeTempDir(tmp); });

async function newNote(title: string) {
  await page.evaluate(() => { location.hash = '#/new'; });
  const t = page.locator('#note-title-input');
  await t.waitFor();
  await t.fill(title); await t.blur();
}

test('bật ở Cài đặt › Dữ liệu: chọn thư mục; ghi chú mẫu không được ghi', async () => {
  await page.evaluate(() => { location.hash = '#/settings'; });
  await page.locator('#s-data [data-action="md-folder-pick"]').click();
  await expect(page.locator('#s-data [data-md-folder]')).toContainText(dir);
  await page.waitForTimeout(1000);
  expect(mds()).toEqual([]);
});

test('tạo, sửa, đổi tên, xoá: file theo kịp trong 10 giây; ghi chú không đổi giữ mtime', async () => {
  const day = await DAY();
  await newNote('Họp tuần: kế hoạch/Q1');
  await synced(mds).toEqual([`${day} Họp tuần- kế hoạch-Q1.md`]);
  const first = path.join(dir, `${day} Họp tuần- kế hoạch-Q1.md`);
  const text = readFileSync(first, 'utf8');
  expect(text).toMatch(/^---\ntawny_id: "n-[a-z0-9]+"\ntitle: "Họp tuần: kế hoạch\/Q1"\n/);

  await newNote('Gọi khách');
  await synced(mds).toHaveLength(2);
  const mtime = statSync(first).mtimeMs;

  // Sửa ghi chú thứ hai: chỉ file của nó đổi
  await page.locator('#notes-area').fill('Khách cần báo giá trước thứ Sáu');
  await page.locator('#note-title-input').focus();
  const second = path.join(dir, `${day} Gọi khách.md`);
  await synced(() => readFileSync(second, 'utf8')).toContain('Khách cần báo giá trước thứ Sáu');
  expect(statSync(first).mtimeMs).toBe(mtime);

  // Đổi tên
  await page.locator('#note-title-input').fill('Gọi khách Minh'); await page.locator('#note-title-input').blur();
  await synced(mds).toEqual([`${day} Gọi khách Minh.md`, `${day} Họp tuần- kế hoạch-Q1.md`]);

  // Xoá: file chuyển vào .trash
  await page.locator('[data-action="open-note-menu"]').click();
  await page.locator('[data-action="delete-note"]').click();
  await synced(mds).toEqual([`${day} Họp tuần- kế hoạch-Q1.md`]);
  expect(readdirSync(path.join(dir, '.trash'))).toEqual([`${day} Gọi khách Minh.md`]);
  // Khôi phục từ thùng rác của Tawny (#316): ghi lại file; xoá lại thì file vào .trash lần nữa
  await page.locator('[data-action="notes-filter"][data-value="trash"]').click(); await page.locator('[data-action="trash-restore"]').click();
  await synced(mds).toEqual([`${day} Gọi khách Minh.md`, `${day} Họp tuần- kế hoạch-Q1.md`]);
  expect(readFileSync(path.join(dir, `${day} Gọi khách Minh.md`), 'utf8')).toContain('Khách cần báo giá trước thứ Sáu');
  await page.locator('.note-row', { hasText: 'Gọi khách Minh' }).click(); await page.locator('[data-action="open-note-menu"]').click(); await page.locator('[data-action="delete-note"]').click();
  await synced(mds).toEqual([`${day} Họp tuần- kế hoạch-Q1.md`]);
  expect(readdirSync(dir).filter(n => n.startsWith('.tawny-'))).toEqual([]);
});

/* #193: tiêu đề kết thúc bằng "(n)" không bị thêm " (2)"; đổi chỉ hoa/thường đổi tên file tại chỗ (APFS không phân biệt hoa thường:
   readdir trả đúng tên mới, không có bản " (2)"). */
test('tiêu đề "Sprint review (2)": file đúng tên, sửa nội dung không đổi tên; đổi "weekly sync" thành "Weekly sync" đổi tại chỗ', async () => {
  const day = await DAY();
  const before = mds();
  await newNote('Sprint review (2)');
  const want = `${day} Sprint review (2).md`;
  await synced(mds).toEqual([...before, want].sort());
  await page.locator('#notes-area').fill('Demo xong, chốt sprint sau');
  await page.locator('#note-title-input').focus();
  await synced(() => readFileSync(path.join(dir, want), 'utf8')).toContain('Demo xong, chốt sprint sau');
  expect(mds()).toEqual([...before, want].sort());

  await page.locator('#note-title-input').fill('weekly sync'); await page.locator('#note-title-input').blur();
  await synced(mds).toEqual([...before, `${day} weekly sync.md`].sort());
  await page.locator('#note-title-input').fill('Weekly sync'); await page.locator('#note-title-input').blur();
  await synced(mds).toEqual([...before, `${day} Weekly sync.md`].sort());
  expect(readFileSync(path.join(dir, `${day} Weekly sync.md`), 'utf8')).toContain('Demo xong, chốt sprint sau');
});

test('#310: đổi tên file và chuyển vào thư mục con ngoài app: Tawny ghi tiếp đúng file đó, không tạo bản thứ hai; xoá ghi chú thì file vào .trash', async () => {
  const day = await DAY(); const before = mds();
  await newNote('Khách Takara');
  await synced(mds).toEqual([...before, `${day} Khách Takara.md`].sort());
  const sub = path.join(dir, 'Projects'); mkdirSync(sub);
  const moved = path.join(sub, 'Takara.md'); renameSync(path.join(dir, `${day} Khách Takara.md`), moved);
  await page.locator('#notes-area').fill('Chốt báo giá 500 triệu'); await page.locator('#note-title-input').focus();
  await synced(() => readFileSync(moved, 'utf8')).toContain('Chốt báo giá 500 triệu');
  expect(mds()).toEqual(before);
  expect(readdirSync(sub)).toEqual(['Takara.md']);
  await page.locator('[data-action="open-note-menu"]').click();
  await page.locator('[data-action="delete-note"]').click();
  await synced(() => readdirSync(sub)).toEqual([]);
  expect(readdirSync(path.join(dir, '.trash'))).toContain('Takara.md');
  expect(mds()).toEqual(before);
});

test('kho hỏng (mở bằng dữ liệu mẫu): thư mục Markdown giữ nguyên, không file nào vào .trash', async () => {
  const before = mds(); const trash = readdirSync(path.join(dir, '.trash'));
  await page.evaluate(k => { localStorage.setItem(k, '{hỏng'); }, STORE_KEY);
  await page.reload();
  // App mở bằng dữ liệu mẫu (kho cũ chép sang tawny-v1-corrupt-*), cài đặt về mặc định nên hiện onboarding. Người dùng đi hết onboarding rồi
  // vào Cài đặt chọn lại thư mục Markdown ngay trong phiên đó: không đồng bộ dữ liệu dự phòng, ghi chú thật trong thư mục không vào .trash
  await finishWelcome(page);
  await page.evaluate(() => { location.hash = '#/settings'; });
  await page.locator('#s-data [data-action="md-folder-pick"]').click();
  await expect(page.locator('#s-data [data-md-folder]')).toContainText(dir);
  await page.clock.runFor(5_000); // qua lúc hẹn đồng bộ
  await page.waitForTimeout(7000);
  expect(mds()).toEqual(before);
  expect(readdirSync(path.join(dir, '.trash'))).toEqual(trash);
});

test('Xoá toàn bộ, chọn xoá cả bản Markdown: file app đã ghi bị xoá, file khác và thư mục giữ; chỉ mục trong userData không còn', async () => {
  // Mở lại dữ liệu bình thường có thư mục Markdown
  await page.evaluate(k => { localStorage.removeItem(k); }, STORE_KEY);
  await page.reload();
  await page.evaluate(k => { const s = JSON.parse(localStorage.getItem(k) as string); s.settings.onboarded = true; localStorage.setItem(k, JSON.stringify(s)); }, STORE_KEY);
  await page.reload();
  await page.evaluate(() => { location.hash = '#/settings'; });
  await page.locator('#s-data [data-action="md-folder-pick"]').click();
  await newNote('Ghi chú sẽ xoá');
  await synced(() => mds().length).toBeGreaterThan(0);
  expect(existsSync(path.join(run.userData, 'md-folder.json'))).toBe(true);
  await page.evaluate(() => { location.hash = '#/settings'; });
  await page.locator('#s-data [data-action="wipe-all"]').click();
  await page.locator('#wipe-md-files').check();
  await page.locator('#modal-root [data-action="confirm-ok"]').click();
  await expect(page.locator('#toast-root')).toContainText('All data deleted.');
  expect(mds()).toEqual([]);
  expect(existsSync(dir)).toBe(true);
  expect(existsSync(path.join(run.userData, 'md-folder.json'))).toBe(false);
});

/** Giữ lần ghi dở dang, máy nhanh hay chậm cũng vậy: FREE file đầu ghi xong, các file tạm sau đã mở nhưng chờ __release().
    App ghi bằng open() của node:fs/promises (electron/md-folder-core.ts); syncBuiltinESMExports đổi cả bản mà app đã import. */
const FREE = 30;
async function holdWrites() {
  await app.evaluate((_, free) => {
    const g = globalThis as any; const fsp = process.getBuiltinModule('node:fs/promises') as any; const sync = process.getBuiltinModule('node:module').syncBuiltinESMExports; const open = fsp.open;
    let opened = 0; g.__held = 0; let go = () => {}; const gate = new Promise<void>(r => { go = r; });
    fsp.open = async (file: unknown, ...rest: unknown[]) => { const wait = /[\\/]\.tawny-[^\\/]*\.tmp$/.test(String(file)) && ++opened > free; const fh = await open(file, ...rest); if (wait) { g.__held++; await gate; } return fh; };
    sync(); g.__release = () => { fsp.open = open; sync(); go(); };
  }, FREE);
}
/** Chờ tới khi đủ 8 file tạm (WRITE_WINDOW) đang bị giữ: app không mở thêm file nào nữa */
const heldAll = () => expect.poll(() => app.evaluate(() => (globalThis as any).__held as number), SYNC).toBe(8);

test('#216: lần ghi lớn không chặn tiến trình chính; tắt (stop qua preload) dừng lần ghi, không ghi thêm file', async () => {
  const dir2 = path.join(tmp, 'Vault lớn'); mkdirSync(dir2);
  await app.evaluate(({ dialog }, d) => { (dialog as any).showOpenDialog = async () => ({ canceled: false, filePaths: [d] }); }, dir2);
  expect(await page.evaluate(() => (window as any).tawny.mdFolder.pick())).toEqual({ dir: dir2 });
  const count = () => readdirSync(dir2).filter(n => n.endsWith('.md')).length;
  const N = 600; await holdWrites();
  // Gọi thẳng IPC như lần gửi nội dung của renderer: N ghi chú, mỗi ghi chú một file
  await page.evaluate(([d, n]) => {
    const notes = Array.from({ length: n }, (_, i) => ({ id: 'big' + i, date: '2026-12-10', title: 'Ghi chú ' + i, hash: 'h' + i, content: '# x\n' + 'lorem '.repeat(200) }));
    (window as any).__mdBig = (window as any).tawny.mdFolder.sync(d, notes);
  }, [dir2, N] as const);
  // Lần ghi đang chờ ổ đĩa mà tiến trình chính vẫn trả lời. Bản cũ ghi đồng bộ: câu trả lời đầu tới khi đã đủ N file
  await heldAll(); expect(count()).toBe(FREE);
  await page.evaluate(() => (window as any).tawny.mdFolder.stop()); await app.evaluate(() => (globalThis as any).__release());
  expect(await page.evaluate(() => (window as any).__mdBig)).toEqual({ ok: false, kind: 'not-picked' });
  expect(count()).toBe(FREE);
  await page.waitForTimeout(500);
  expect(count()).toBe(FREE);
  expect(readdirSync(dir2).filter(n => n.startsWith('.tawny-'))).toEqual([]);
});

test('#216: thoát app giữa lần ghi lớn: chỉ mục được lưu (mọi file đã ghi có hash), không còn file tạm', async () => {
  const dir3 = path.join(tmp, 'Vault thoát'); mkdirSync(dir3);
  await app.evaluate(({ dialog }, d) => { (dialog as any).showOpenDialog = async () => ({ canceled: false, filePaths: [d] }); }, dir3);
  expect(await page.evaluate(() => (window as any).tawny.mdFolder.pick())).toEqual({ dir: dir3 });
  const N = 600; await holdWrites();
  await page.evaluate(([d, n]) => {
    const notes = Array.from({ length: n }, (_, i) => ({ id: 'q' + i, date: '2026-12-10', title: 'Thoát ' + i, hash: 'h' + i, content: '# x\n' + 'lorem '.repeat(200) }));
    void (window as any).tawny.mdFolder.sync(d, notes);
  }, [dir3, N] as const);
  const mdFiles = () => readdirSync(dir3).filter(n => n.endsWith('.md'));
  await heldAll();
  // Thoát như ⌘Q (before-quit → flushMdFolder) khi còn 8 file tạm trên đĩa
  await closeApp(app, { userData: run.userData });
  const written = mdFiles();
  expect(written.length).toBe(FREE);
  expect(readdirSync(dir3).filter(n => n.startsWith('.tawny-'))).toEqual([]);
  const idx = JSON.parse(readFileSync(path.join(run.userData, 'md-folder.json'), 'utf8'));
  expect(idx.dir).toBe(dir3);
  const named = new Map(Object.values<{ name: string; hash: string }>(idx.files).map(e => [e.name, e.hash]));
  for (const f of written) expect(named.get(f), f).toBeTruthy();
});
