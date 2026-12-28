import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { en } from '../../../electron/i18n/en';
import { launchApp, STORE_KEY, type Launched, removeTempDir } from './launch';

/* Vỏ desktop (#90, #73, #76): menu ứng dụng theo ngôn ngữ, menu chuột phải trong ô nhập, ⌘N khi đang gõ, thông báo khi cửa sổ ẩn.
   Menu chuột phải: phát sự kiện context-menu như Chromium, Menu.popup thay bằng hàm ghi lại menu (không mở menu thật).
   Thông báo: Notification.prototype.show ghi lại thay vì hiện lên màn hình. */

test.describe.configure({ mode: 'serial' });

let run: Launched;
let app: ElectronApplication;
let page: Page;

test.beforeAll(async () => {
  test.setTimeout(180_000);
  run = await launchApp();
  ({ app, page } = run);
  await app.evaluate(({ Menu, Notification }) => {
    const g = globalThis as any;
    g.__popups = []; g.__notes = [];
    Menu.prototype.popup = function () { g.__popups.push(this); };
    Notification.prototype.show = function () { g.__notes.push(this); };
  });
});
test.afterAll(async () => { await run?.close(); });

/** Nhãn menu ứng dụng: "Menu [item, item…]" */
const menuLabels = () => app.evaluate(({ Menu }) => {
  const out: string[] = [];
  const walk = (m: Electron.Menu | null | undefined) => m?.items.forEach(i => { if (i.type !== 'separator') out.push(i.label); walk(i.submenu); });
  walk(Menu.getApplicationMenu());
  return out;
});
const firstNoteId = () => page.evaluate(k => (window as any).tawny.notes.load().notes[0].id as string, STORE_KEY);
const noteCount = () => page.evaluate(k => (window as any).tawny.notes.load().notes.length as number, STORE_KEY);

test('menu ứng dụng tiếng Việt khi giao diện tiếng Việt: không còn nhãn tiếng Anh (#90)', async () => {
  const enLabels = new Set(Object.values(en).map(s => s.replace('{app}', 'Tawny')));
  expect(await menuLabels()).toContain('Edit');
  await page.evaluate(() => (window as any).tawny.locale.set('vi'));
  await expect.poll(menuLabels).toContain('Sửa');
  const labels = await menuLabels();
  // Tên định dạng file giống nhau ở hai ngôn ngữ
  const english = labels.filter(l => enLabels.has(l) && l !== 'Markdown (.md)');
  expect(english).toEqual([]);
  // Không có nhãn mặc định tiếng Anh của role Electron (role không có label)
  for (const l of ['Undo', 'Cut', 'Paste', 'Select All', 'Minimize', 'Zoom', 'Toggle Full Screen', 'Actual Size']) expect(labels).not.toContain(l);
  expect(labels).toEqual(expect.arrayContaining(['Hoàn tác', 'Cắt', 'Sao chép', 'Dán', 'Chọn tất cả', 'Thoát Tawny', 'Cài đặt…', 'Ghi chú mới', 'Đi tới', 'Bắt đầu ghi']));
  await page.evaluate(() => (window as any).tawny.locale.set('en'));
  await expect.poll(menuLabels).toContain('Edit');
});

test('menu cấu trúc đủ: Cài đặt ⌘, Tệp, Đi tới ⌘1–3, Ghi âm, Trợ giúp (#73, #189)', async () => {
  const tree = await app.evaluate(({ Menu }) => Menu.getApplicationMenu()!.items.map(i => [i.label, i.submenu!.items.filter(x => x.type !== 'separator').map(x => `${x.label}${x.accelerator ? ' ' + x.accelerator : ''}`)]));
  const sub = Object.fromEntries(tree);
  expect(Object.keys(sub)).toEqual(expect.arrayContaining(['File', 'Edit', 'View', 'Go', 'Recording', 'Window', 'Help']));
  expect(sub.File).toEqual(expect.arrayContaining(['New Note CmdOrCtrl+N', 'Import Recording… CmdOrCtrl+O']));
  expect(sub.Edit).toContain('Find… CmdOrCtrl+F');
  // #189: Đi tới còn ⌘1–3 (Trang chủ, Ghi chú, Việc cần làm); Model AI mở Cài đặt › Model AI, không có phím
  expect(sub.Go).toEqual(expect.arrayContaining(['Home CmdOrCtrl+1', 'Tasks CmdOrCtrl+3', 'AI Models', 'Back CmdOrCtrl+[', 'Quick Open… CmdOrCtrl+K']));
  expect(sub.View).toContain('Toggle Light/Dark Appearance');
  expect(sub.Recording.slice(0, 3)).toEqual(['Start Recording', 'Pause', 'Add Mark']);
  expect(sub.Help).toEqual(['Keyboard Shortcuts', 'User Guide']);
});

test('menu Ghi âm theo trạng thái ghi: đang ghi thì Dừng ghi, Tạm dừng bật (#73)', async () => {
  const rec = () => app.evaluate(({ Menu }) => Menu.getApplicationMenu()!.items.find(i => i.label === 'Recording')!.submenu!.items.slice(0, 3).map(i => [i.label, i.enabled]));
  // Renderer báo trạng thái ghi qua tawny:rec-state mỗi giây (src/desktop/menubar.ts): báo thẳng một trạng thái
  await app.evaluate(({ ipcMain, BrowserWindow }) => { const wc = BrowserWindow.getAllWindows()[0].webContents; ipcMain.emit('tawny:rec-state', { sender: wc, senderFrame: { url: wc.getURL() } }, { active: true, paused: true, seconds: 3, title: 'x' }); });
  await expect.poll(rec).toEqual([['Stop Recording', true], ['Resume', true], ['Add Mark', false]]);
  await app.evaluate(({ ipcMain, BrowserWindow }) => { const wc = BrowserWindow.getAllWindows()[0].webContents; ipcMain.emit('tawny:rec-state', { sender: wc, senderFrame: { url: wc.getURL() } }, { active: false, paused: false, seconds: 0, title: '' }); });
  await expect.poll(rec).toEqual([['Start Recording', true], ['Pause', false], ['Add Mark', false]]);
});

test('phím chụp màn hình ⌘⌥⇧S chỉ đăng ký khi đang ghi, gỡ khi dừng; trạng thái tới mỗi giây không đổi phím (#58)', async () => {
  const send = (s: object) => app.evaluate(({ ipcMain, BrowserWindow }, st) => { const wc = BrowserWindow.getAllWindows()[0].webContents; ipcMain.emit('tawny:rec-state', { sender: wc, senderFrame: { url: wc.getURL() } }, st); }, s);
  const held = () => app.evaluate(({ globalShortcut }) => globalShortcut.isRegistered('CommandOrControl+Alt+Shift+S'));
  expect(await held()).toBe(false);
  await send({ active: true, paused: false, seconds: 1, title: 'x' });
  await expect.poll(held).toBe(true);
  await send({ active: true, paused: false, seconds: 2, title: 'x' });
  expect(await held()).toBe(true);
  await send({ active: false, paused: false, seconds: 0, title: '' });
  await expect.poll(held).toBe(false);
});

test('chuột phải trong ô ghi chú: menu Cắt/Sao chép/Dán tiếng Việt, Dán chèn chữ trong clipboard (#90)', async () => {
  await page.evaluate(() => (window as any).tawny.locale.set('vi'));
  const id = await firstNoteId();
  await page.evaluate(i => { location.hash = '#/note/' + i; }, id);
  await page.locator('.pane-notes [data-action="note-tab"][data-value="mine"]').click(); // ghi chú có biên bản mở ở tab Biên bản (#351)
  const area = page.locator('#notes-area');
  await expect(area).toBeVisible();
  await area.click();
  await page.keyboard.press('End');
  await app.evaluate(({ clipboard, BrowserWindow }) => {
    clipboard.writeText(' dán từ clipboard');
    const wc = BrowserWindow.getAllWindows()[0].webContents;
    wc.emit('context-menu', { preventDefault() {} }, {
      isEditable: true, selectionText: '', misspelledWord: '', dictionarySuggestions: [],
      editFlags: { canUndo: false, canRedo: false, canCut: false, canCopy: false, canPaste: true, canSelectAll: true },
    });
  });
  const labels = await app.evaluate(() => (globalThis as any).__popups.at(-1).items.map((i: any) => i.label).filter(Boolean));
  expect(labels).toEqual(['Hoàn tác', 'Làm lại', 'Cắt', 'Sao chép', 'Dán', 'Chọn tất cả']);
  await app.evaluate(() => (globalThis as any).__popups.at(-1).items.find((i: any) => i.label === 'Dán').click());
  await expect(area).toHaveValue(/ dán từ clipboard/);
  await page.evaluate(() => (window as any).tawny.locale.set('en'));
});

test('⌘N (Ghi chú mới) khi đang gõ trong ô ghi chú: tạo ghi chú mới (#73)', async () => {
  // Phím giả của Playwright (CDP) không có NSEvent nên không tới menu macOS; bấm đúng item mang phím ⌘N như khi phím không bị trang giữ lại
  const before = await noteCount();
  const id = await firstNoteId();
  await page.evaluate(i => { location.hash = '#/note/' + i; }, id);
  await page.locator('.pane-notes [data-action="note-tab"][data-value="mine"]').click(); // ghi chú có biên bản mở ở tab Biên bản (#351)
  await page.locator('#notes-area').click();
  const item = await app.evaluate(({ Menu }) => { const i = Menu.getApplicationMenu()!.getMenuItemById('new-note')!; i.click(); return i.accelerator; });
  expect(item).toBe('CmdOrCtrl+N');
  await expect.poll(noteCount).toBe(before + 1);
  await expect(page).toHaveURL(/#\/note\//);
});

test('Tìm… ở màn Ghi chú focus ô tìm; Đi tới › Model AI mở Cài đặt › Model AI (#73, #189)', async () => {
  const click = (id: string) => app.evaluate(({ Menu }, i) => Menu.getApplicationMenu()!.getMenuItemById(i)!.click(), id);
  await click('go-notes');
  await expect(page).toHaveURL(/#\/notes$/);
  await click('find');
  await expect(page.locator('#notes-search')).toBeFocused();
  await click('go-ai');
  await expect(page).toHaveURL(/#\/settings#ai$/);
  await expect(page.locator('#s-ai')).toBeVisible();
});

test('#177 menu: Xuất, Tóm tắt, Hỏi về ghi chú, Chuyển ghi chú/lời thoại tắt khi không mở ghi chú; popup không đổi được', async () => {
  const enabled = () => app.evaluate(({ Menu }) => {
    const m = Menu.getApplicationMenu()!;
    const exp = m.items.find(i => i.label === 'File')!.submenu!.items.find(i => i.label === 'Export Note')!;
    return { export: exp.enabled, summarize: m.getMenuItemById('summarize')!.enabled, chat: m.getMenuItemById('chat')!.enabled, jump: m.getMenuItemById('jump')!.enabled, newNote: m.getMenuItemById('new-note')!.enabled };
  });
  const OFF = { export: false, summarize: false, chat: false, jump: false, newNote: true };
  const ON = { export: true, summarize: true, chat: true, jump: true, newNote: true };
  await page.evaluate(() => { location.hash = '#/home'; });
  await expect.poll(enabled).toEqual(OFF);
  const id = await firstNoteId();
  await page.evaluate(n => { location.hash = '#/note/' + n; }, id);
  await expect.poll(enabled).toEqual(ON);
  await page.evaluate(() => { location.hash = '#/notes'; });
  await expect.poll(enabled).toEqual(OFF);
  // Tin từ trang popup (popup.html) bị bỏ qua
  await app.evaluate(({ ipcMain }) => { ipcMain.emit('tawny:menu-context', { sender: {}, senderFrame: { url: 'app://tawny/popup.html' } }, { note: true }); });
  await page.waitForTimeout(200);
  expect(await enabled()).toEqual(OFF);
  // Trang nạp lại khi đang mở ghi chú rồi về Home: menu theo trang mới
  await page.evaluate(n => { location.hash = '#/note/' + n; }, id);
  await expect.poll(enabled).toEqual(ON);
  await page.evaluate(() => { history.replaceState(null, '', '#/home'); });
  await page.reload();
  await expect(page.locator('#view h1').first()).toBeVisible();
  await expect.poll(enabled).toEqual(OFF);
});

test('thông báo xử lý xong: cửa sổ đang dùng thì không báo; ẩn thì báo, bấm mở ghi chú và xoá số trên Dock (#76)', async () => {
  const id = await firstNoteId();
  await page.evaluate(() => { location.hash = '#/home'; });
  const show = () => page.evaluate(n => (window as any).tawny.notify.show({ noteId: n, title: 'Summary ready', body: 'Họp quý' }), id);
  await app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows()[0]; w.show(); w.focus(); });
  await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isFocused())).toBe(true);
  expect(await show()).toBe(false);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].hide());
  expect(await show()).toBe(true);
  const shown = await app.evaluate(() => (globalThis as any).__notes.map((n: any) => [n.title, n.body]));
  expect(shown).toEqual([['Summary ready', 'Họp quý']]);
  if (process.platform === 'darwin') expect(await app.evaluate(({ app: a }) => a.getBadgeCount())).toBe(1);
  await app.evaluate(() => (globalThis as any).__notes.at(-1).emit('click'));
  await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isVisible())).toBe(true);
  await expect(page).toHaveURL(new RegExp(`#/note/${id}$`));
  await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0].emit('focus'); });
  expect(await app.evaluate(({ app: a }) => a.getBadgeCount())).toBe(0);
});

test('file thả lên Dock (open-file): tạo ghi chú mới có file đó; file không phải âm thanh thì báo (#75)', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'tawny-open-'));
  try {
    // WAV 0,1 giây im lặng
    const n = 800; const b = Buffer.alloc(44 + n, 128);
    b.write('RIFF', 0); b.writeUInt32LE(36 + n, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
    b.writeUInt32LE(8000, 24); b.writeUInt32LE(8000, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write('data', 36); b.writeUInt32LE(n, 40);
    const wav = path.join(dir, 'Gọi điện thoại.wav'); writeFileSync(wav, b);
    const pdf = path.join(dir, 'bao-cao.pdf'); writeFileSync(pdf, '%PDF');
    const before = await noteCount();
    await app.evaluate(({ app: a }, f) => { a.emit('open-file', { preventDefault() {} }, f); }, wav);
    await expect.poll(noteCount).toBe(before + 1);
    await expect(page).toHaveURL(/#\/note\//);
    await expect(page.locator('#view .title-input')).toHaveValue('Gọi điện thoại');
    await app.evaluate(({ app: a }, f) => { a.emit('open-file', { preventDefault() {} }, f); }, pdf);
    await expect(page.locator('#toast-root')).toContainText('Tawny can’t import this file');
    expect(await noteCount()).toBe(before + 1);
  } finally { removeTempDir(dir); }
});
