import { expect, test, type Page } from '@playwright/test';
import { expectInstantSwitch, settleView, stopFrames, watchFrames } from '../frames';
import { runSidebarFolderScenario } from '../sidebar-folders';
import { launchApp, todayAt, type Launched } from './launch';

// T114 trên vỏ Electron (app://tawny): chuyển qua lại Tất cả và các thư mục ở màn Ghi chú, sáng rồi tối,
// danh sách đổi ngay trong một khung hình, không dòng mờ hay chuyển động chạy lại, ghi chú chung giữ node (xem ../frames.ts).

test.describe.configure({ mode: 'serial' });

let run: Launched;
let page: Page;

test.beforeAll(async () => {
  test.setTimeout(180_000);
  run = await launchApp({ now: todayAt(10, 0) });
  page = run.page;
  await page.setViewportSize({ width: 1280, height: 800 });
});
test.afterAll(async () => { await run?.close(); });

async function switchFolders(label: string) {
  await page.evaluate(() => { location.hash = '#/notes'; });
  await expect(page.locator('#view .note-row').first()).toBeVisible();
  await settleView(page);
  const total = await page.locator('#view .note-row').count();
  for (const [i, id] of ['san-pham', 'all', 'khach-hang', 'all', 'tuyen-dung', 'ca-nhan', 'all', 'khach-hang', 'san-pham', 'all'].entries()) {
    // #191: thư mục bấm ở thanh bên, Tất cả bấm chip thư mục đang lọc của màn Ghi chú
    const want = id === 'all' ? total : Number(await page.locator(`#sidebar [data-folder="${id}"] .small`).textContent());
    await settleView(page);
    await watchFrames(page);
    await page.locator(id === 'all' ? '#view .folder-chip' : `#sidebar [data-action="go-folder"][data-folder="${id}"]`).click();
    await expect(page.locator('#view .note-row')).toHaveCount(want);
    await page.waitForTimeout(450);
    expectInstantSwitch(await stopFrames(page), `${label}, lần ${i + 1}: → ${id}`);
  }
}

test('Electron, giao diện sáng: 10 lần chuyển thư mục đổi ngay, không chớp', async () => {
  await switchFolders('sáng');
});

test('Electron, giao diện tối: 10 lần chuyển thư mục đổi ngay, không chớp', async () => {
  // #189: nút đổi giao diện ở thanh bên đã bỏ; đổi bằng menu Xem › Đổi giao diện sáng/tối
  await run.app.evaluate(({ Menu }) => Menu.getApplicationMenu()!.getMenuItemById('toggle-theme')!.click());
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await switchFolders('tối');
});

// T115: cửa sổ thấp (thanh bên phải cuộn; #189 bỏ 4 mục ở thanh bên nên 1280x700 không còn cuộn, dùng 1280x540), bấm thư mục ở thanh bên trái như trong video (xem ../sidebar-folders.ts)
test('Electron, cửa sổ 1280x540, tối rồi sáng: bấm thư mục ở thanh bên không làm thanh bên tự cuộn, chọn đúng thư mục, danh sách đổi ngay', async () => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1280, height: 540 });
  await runSidebarFolderScenario(page, 'Electron tối');
  // #189: nút đổi giao diện ở thanh bên đã bỏ; đổi bằng menu Xem › Đổi giao diện sáng/tối
  await run.app.evaluate(({ Menu }) => Menu.getApplicationMenu()!.getMenuItemById('toggle-theme')!.click());
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await runSidebarFolderScenario(page, 'Electron sáng');
});
