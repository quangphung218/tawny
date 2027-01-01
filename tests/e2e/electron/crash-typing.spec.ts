import { expect, test, type ElectronApplication } from '@playwright/test';
import { launchApp, STORE_KEY, type Launched } from './launch';

/* #71: ô tiêu đề và ô ghi chú tay lưu cả kho theo lưu gộp (400 ms sau phím cuối). Renderer crash (hết bộ nhớ, lỗi GPU) hay
   "Tải lại" khi treo trong quãng chờ đó thì JS không chạy để lưu. Mỗi phím ghi khoá nháp nhỏ (data/save.ts DRAFT_KEY);
   trang tải lại thì load() áp nháp vào ghi chú. Test gõ rồi crash ngay, chữ vừa gõ phải còn. */

const NOTE = 'n-standup-0210';

/** Page của Playwright không dùng lại được sau khi renderer crash: đọc qua webContents.executeJavaScript (xem renderer-crash.spec.ts) */
function js<T>(app: ElectronApplication, code: string): Promise<T> {
  return app.evaluate(({ BrowserWindow }, c) => BrowserWindow.getAllWindows().find(x => x.webContents.getURL().includes('/index.html'))!.webContents.executeJavaScript(c), code) as Promise<T>;
}
async function crash(app: ElectronApplication) {
  await app.evaluate(({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows().find(x => x.webContents.getURL().includes('/index.html'))!;
    (globalThis as any).__loads = 0;
    w.webContents.once('did-finish-load', () => { (globalThis as any).__loads++; });
    w.webContents.forcefullyCrashRenderer();
  });
}
const storedNote = (app: ElectronApplication) => js<any>(app, `window.tawny.notes.load().notes.find(n => n.id === ${JSON.stringify(NOTE)})`);

let run: Launched;
test.afterEach(async () => { await run?.close().catch(() => {}); });

test('gõ tiêu đề và ghi chú tay rồi renderer crash ngay (chưa tới lần lưu gộp): tải lại vẫn còn chữ vừa gõ', async () => {
  run = await launchApp();
  const { app, page } = run;
  await page.evaluate(id => { location.hash = '#/note/' + id; }, NOTE);
  const title = page.locator('#note-title-input');
  await title.click(); await page.keyboard.press('Meta+ArrowDown'); // End không dời con trỏ trên macOS; cửa sổ nhỏ thì cú bấm rơi vào giữa chữ
  await page.keyboard.type(' TIEUDECRASH');
  await page.locator('.mt-tabs [data-value="mine"]').click(); // ghi chú có biên bản mở ở tab Biên bản (#351)
  const area = page.locator('#notes-area');
  await area.click(); await page.keyboard.press('Meta+ArrowDown');
  await page.keyboard.type(' GHICHUCRASH');
  // focusout của ô tiêu đề đã lưu ngay; ô ghi chú tay vẫn đang chờ lưu gộp
  await crash(app);
  await expect.poll(() => app.evaluate(() => (globalThis as any).__loads as number), { timeout: 10_000 }).toBe(1);
  await expect.poll(() => js<boolean>(app, `!!document.querySelector('#view')`), { timeout: 10_000 }).toBe(true);
  const n = await storedNote(app);
  expect(n.title).toMatch(/ TIEUDECRASH$/);
  expect(n.raw).toMatch(/ GHICHUCRASH$/);
});

test('gõ tiêu đề rồi crash khi focus vẫn ở ô tiêu đề: tải lại vẫn còn tiêu đề mới', async () => {
  run = await launchApp();
  const { app, page } = run;
  await page.evaluate(id => { location.hash = '#/note/' + id; }, NOTE);
  const title = page.locator('#note-title-input');
  await title.click(); await page.keyboard.press('Meta+ArrowDown'); // End không dời con trỏ trên macOS; cửa sổ nhỏ thì cú bấm rơi vào giữa chữ
  await page.keyboard.type(' CHIMOTIEUDE');
  await crash(app);
  await expect.poll(() => app.evaluate(() => (globalThis as any).__loads as number), { timeout: 10_000 }).toBe(1);
  await expect.poll(() => js<boolean>(app, `!!document.querySelector('#view')`), { timeout: 10_000 }).toBe(true);
  expect((await storedNote(app)).title).toMatch(/ CHIMOTIEUDE$/);
});
