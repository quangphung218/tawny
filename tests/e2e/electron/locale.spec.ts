import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { FAKE_MEDIA_ARGS, waitRecording } from '../recording/helpers';
import { closeApp, compileElectron, launchApp, relaunchApp, removeTempDir, STORE_KEY, type Launched } from './launch';

/* Đổi ngôn ngữ ở tiến trình chính (electron/i18n.ts): chọn Tiếng Việt ở Cài đặt → renderer gửi tawny:set-locale →
   main ghi userData/ui-locale.json, dựng lại menu menubar (refreshTray) và hộp hỏi khi thoát lúc đang ghi dùng chữ tiếng Việt.
   Tray chỉ có trên macOS: test bắt menu qua Tray.prototype.setContextMenu. Hộp thoát (will-prevent-unload) thay bằng hàm ghi lại
   tham số rồi bấm Ở lại, lần sau bấm Vẫn đóng để app thoát được. */

test.describe.configure({ mode: 'serial' });

let run: Launched | null = null;
test.afterEach(async () => { await run?.close().catch(() => {}); run = null; });

test('chọn Tiếng Việt ở Cài đặt: lưu ui-locale.json, menu menubar và hộp thoát khi đang ghi dùng tiếng Việt', async () => {
  test.skip(process.platform !== 'darwin', 'Menu menubar chỉ có trên macOS');
  test.setTimeout(120_000);
  run = await launchApp({ args: FAKE_MEDIA_ARGS });
  const { app, page, userData } = run;
  page.on('dialog', d => { d.accept().catch(() => {}); });
  await app.evaluate(({ dialog, session, Tray }) => {
    session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === 'media'));
    session.defaultSession.setPermissionCheckHandler((_wc, permission) => permission === 'media');
    const g = globalThis as any;
    g.__trayMenus = []; g.__quitAsks = []; g.__quitAnswer = 0;
    const set = Tray.prototype.setContextMenu;
    Tray.prototype.setContextMenu = function (m) { g.__trayMenus.push(m ? m.items.filter(i => i.type !== 'separator').map(i => i.label) : []); return set.call(this, m); };
    dialog.showMessageBoxSync = ((_w: unknown, o: Electron.MessageBoxSyncOptions) => { g.__quitAsks.push(o); return g.__quitAnswer; }) as typeof dialog.showMessageBoxSync;
  });
  await page.evaluate(k => {
    const s = JSON.parse(localStorage.getItem(k) as string);
    s.settings.recording = { ...(s.settings.recording || {}), source: 'mic', countdown: false };
    s.settings.autoEnhance = false;
    localStorage.setItem(k, JSON.stringify(s));
  }, STORE_KEY);
  await page.reload();
  const lastTray = () => app.evaluate(() => { const m = (globalThis as any).__trayMenus; return (m[m.length - 1] ?? []) as string[]; });

  // Chọn Tiếng Việt như người dùng
  await page.evaluate(() => { location.hash = '#/settings'; });
  const select = page.locator('#ui-lang-select');
  await expect(select).toBeVisible();
  await select.selectOption('vi');

  // Menu menubar dựng lại bằng tiếng Việt, không chờ mở lại app
  await expect.poll(lastTray).toEqual(expect.arrayContaining(['Bắt đầu ghi', 'Mở Tawny', 'Thoát Tawny']));
  expect(await lastTray()).not.toContain('Start recording');
  // Lưu để hộp thoại hiện trước khi renderer báo (lần mở sau) vẫn đúng ngôn ngữ
  await expect.poll(() => { try { return JSON.parse(readFileSync(path.join(userData, 'ui-locale.json'), 'utf8')); } catch { return null; } }).toEqual({ locale: 'vi' });

  // Bắt đầu ghi từ trang chủ, qua hộp kiểm tra (chữ tiếng Việt nên bấm theo selector)
  await page.evaluate(() => { location.hash = '#/home'; });
  await page.locator('[data-action="new-rec"]').first().click();
  await expect(page).toHaveURL(/#\/note\/n-/);
  await expect(page.locator('.modal #modal-title')).toBeVisible();
  await page.locator('#pc-consent-field label.check').click();
  await page.locator('[data-action="pc-start"]').click();
  await waitRecording(page);
  await expect.poll(lastTray).toContain('Dừng ghi');

  // Thoát khi đang ghi: hộp hỏi lại bằng tiếng Việt; Ở lại thì app vẫn chạy và vẫn ghi
  await app.evaluate(({ app: a }) => { a.quit(); });
  await expect.poll(() => app.evaluate(() => (globalThis as any).__quitAsks.length)).toBe(1);
  const ask = await app.evaluate(() => (globalThis as any).__quitAsks[0]);
  expect(ask.message).toBe('Tawny đang ghi âm');
  expect(ask.buttons).toEqual(['Ở lại', 'Vẫn đóng']);
  expect(ask.detail).not.toMatch(/recording/i);
  await expect(page.locator('[data-action="rec-stop"]').first()).toBeVisible();

  await app.evaluate(() => { (globalThis as any).__quitAnswer = 1; });
});

/* #318: lần mở đầu với userData trống. Khoảng trước khi renderer báo ngôn ngữ do tests/unit/main-locale.test.ts kiểm. */
for (const c of [
  { lang: 'vi', ui: 'vi', hello: 'Chào bạn, mình là Tawny', menu: 'Tệp' },
  { lang: 'en-US', ui: 'en', hello: 'Hi, I’m Tawny', menu: 'File' },
]) {
  test(`cài mới trên máy ${c.lang}: màn chào, menu và ngôn ngữ cuộc họp cùng ngôn ngữ; mở lại trên máy khác ngôn ngữ thì giữ`, async () => {
    test.setTimeout(120_000);
    compileElectron();
    const userData = mkdtempSync(path.join(tmpdir(), 'tawny-e2e-lang-'));
    const langs = (r: Awaited<ReturnType<typeof relaunchApp>>) => r.page.evaluate(k => { const s = JSON.parse(localStorage.getItem(k) as string).settings; return [s.uiLang, s.language]; }, STORE_KEY);
    const menus = (r: Awaited<ReturnType<typeof relaunchApp>>) => r.app.evaluate(({ Menu }) => Menu.getApplicationMenu()!.items.map(i => i.label));
    let r = await relaunchApp(userData, {}, c.lang);
    try {
      await expect(r.page.locator('#ob-title')).toHaveText(c.hello);
      expect(await langs(r)).toEqual([c.ui, c.ui]);
      expect(await menus(r)).toContain(c.menu);
      await closeApp(r.app, { userData });
      r = await relaunchApp(userData, {}, c.ui === 'vi' ? 'en-US' : 'vi');
      await expect(r.page.locator('#ob-title')).toHaveText(c.hello);
      expect(await langs(r)).toEqual([c.ui, c.ui]);
      expect(await menus(r)).toContain(c.menu);
    } finally { await closeApp(r.app, { userData }).catch(() => {}); removeTempDir(userData); }
  });
}
