import { expect, test, type Page } from '@playwright/test';
import { expectLayoutSane, watchConsole } from '../audit/guard';
import { launchApp, STORE_KEY, todayAt, type Launched } from './launch';

// T104: kiểm tra chung của tests/e2e/audit/guard.ts trên vỏ Electron (app://tawny): đi qua mọi màn ở giao diện sáng và tối,
// khung app không cuộn lệch, không dải trắng, không lỗi console. whisper-server tắt (TAWNY_WHISPER_BIN=off), không gọi mạng.

test.describe.configure({ mode: 'serial' });

let run: Launched;
let page: Page;
let errs: string[];

test.beforeAll(async () => {
  test.setTimeout(180_000);
  run = await launchApp({ now: todayAt(10, 0) });
  page = run.page;
  errs = watchConsole(page);
  await page.setViewportSize({ width: 1280, height: 800 });
});
test.afterAll(async () => { await run?.close(); });

async function walk() {
  const noteId = await page.evaluate(k => (window as any).tawny.notes.load().notes[0].id, STORE_KEY);
  for (const hash of ['#/home', '#/notes', '#/recordings', '#/tasks', '#/settings/ai', '#/settings', `#/note/${noteId}`]) {
    await page.evaluate(h => { location.hash = h; }, hash);
    await expect(page.locator('#view h1, #view .title-input').first()).toBeVisible();
    await expectLayoutSane(page);
  }
}

test('Electron, giao diện sáng: mọi màn giữ khung app, không lỗi console', async () => {
  await walk();
  expect(errs).toEqual([]);
});

test('Electron, giao diện tối: đổi bằng menu Xem › Đổi giao diện sáng/tối (#189), mọi màn giữ khung app, không lỗi console', async () => {
  // #189: nút đổi giao diện ở thanh bên đã bỏ; đổi bằng menu Xem › Đổi giao diện sáng/tối
  await run.app.evaluate(({ Menu }) => Menu.getApplicationMenu()!.getMenuItemById('toggle-theme')!.click());
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await walk();
  expect(errs).toEqual([]);
});
