import { expect, test, type Page } from '@playwright/test';
import { firstBoxGap, firstTextGap, MIN_GAP } from '../top-gap';
import { launchApp, STORE_KEY, todayAt, type Launched } from './launch';

/* #214 trên vỏ Electron: chữ đầu tiên của mỗi màn chính cách đỉnh vùng nội dung ≥ 24px, sáng và tối, cửa sổ 1280×820 và 1024×700.
   Cửa sổ dùng thanh tiêu đề chuẩn (electron/main.ts không đặt titleBarStyle): vùng nội dung bắt đầu dưới thanh tiêu đề,
   nên nút đèn giao thông của macOS và vùng kéo cửa sổ không chồng lên trang. Bản web: tests/e2e/top-spacing.spec.ts. */
test.describe.configure({ mode: 'serial' });

let run: Launched;
let page: Page;

test.beforeAll(async () => {
  test.setTimeout(180_000);
  run = await launchApp({ now: todayAt(10, 0) });
  page = run.page;
});
test.afterAll(async () => { await run?.close(); });

async function sizeWindow(width: number, height: number) {
  await run.app.evaluate(({ BrowserWindow }, [w, h]) => { BrowserWindow.getAllWindows().find(x => x.webContents.getURL().includes('/index.html'))!.setSize(w, h); }, [width, height]);
  await expect.poll(() => page.evaluate(() => window.outerWidth)).toBe(width);
}

async function walk(label: string) {
  const noteId = await page.evaluate(k => (window as any).tawny.notes.load().notes[0].id, STORE_KEY);
  const bad: string[] = [];
  for (const hash of ['#/home', '#/notes', '#/tasks', '#/settings', `#/note/${noteId}`]) {
    await page.evaluate(h => { location.hash = h; }, hash);
    await expect(page.locator('#view h1, #view .title-input').first()).toBeAttached();
    await page.evaluate(() => { (document.querySelector('.main') as HTMLElement).scrollTop = 0; });
    const r = await firstTextGap(page);
    expect(r, hash).not.toBeNull();
    if (r!.gap < MIN_GAP) bad.push(`${label} ${hash}: "${r!.text}" ở ${r!.gap.toFixed(1)}px`);
  }
  // #311: khung Không tìm thấy ghi chú
  await page.evaluate(() => { location.hash = '#/note/khong-co'; });
  await expect(page.locator('#view .note-missing .empty')).toBeVisible();
  const gap = await firstBoxGap(page);
  if (gap < MIN_GAP) bad.push(`${label} #/note/khong-co: khung ở ${gap.toFixed(1)}px`);
  return bad;
}

test('Electron: thanh tiêu đề chuẩn, vùng nội dung nằm dưới nó', async () => {
  test.skip(process.platform !== 'darwin', 'nút đèn giao thông chỉ có trên macOS');
  const b = await run.app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows().find(x => x.webContents.getURL().includes('/index.html'))!; return { win: w.getBounds(), content: w.getContentBounds() }; });
  // Thanh tiêu đề của hệ điều hành chiếm phần trên: nội dung bắt đầu thấp hơn mép trên cửa sổ
  expect(b.content.y).toBeGreaterThan(b.win.y);
});

for (const [w, h] of [[1280, 820], [1024, 700]]) {
  test(`Electron ${w}×${h}: chữ đầu tiên của mỗi màn chính cách đỉnh ≥ ${MIN_GAP}px, sáng và tối`, async () => {
    await sizeWindow(w, h);
    const bad: string[] = [];
    for (const theme of ['light', 'dark']) {
      await page.evaluate(([k, th]) => { const s = JSON.parse(localStorage.getItem(k)!); s.settings.theme = th; localStorage.setItem(k, JSON.stringify(s)); (window as any).__tawnyReloading = true; }, [STORE_KEY, theme]);
      await page.reload();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      bad.push(...await walk(theme));
    }
    expect(bad).toEqual([]);
  });
}
