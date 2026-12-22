import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { FAKE_MEDIA_ARGS, currentNoteId, noteOf, passPrecheck, recordFromHome, settingsOf, waitRecording } from '../recording/helpers';
import { launchApp, STORE_KEY, todayAt, type Launched, removeTempDir } from './launch';

/* #288: khi vào họp chỉ có một thẻ nổi, bấm Ghi lại thì thẻ thành thanh ghi gọn tại chỗ, app họp tắt micro thì hỏi trước khi dừng.
   Helper giả: FAKE_MIC_FILE là danh sách app đang dùng micro, FAKE_CAL_FILE là lịch macOS. Đồng hồ chạy từ 10:31 (không đóng băng:
   nghe thử micro trước khi ghi đo theo Date). SHOTS_DIR: lưu ảnh thẻ, thanh ghi, câu hỏi kết thúc và Cài đặt ở hai chế độ sáng, tối. */

const FAKE_HELPER = path.join(import.meta.dirname, 'fake-helper.mjs');
const tmp = mkdtempSync(path.join(tmpdir(), 'tawny-meet-'));
const ZOOM = [{ pid: 4242, bundleId: 'us.zoom.xos', name: 'zoom.us' }];
const CHROME = [{ pid: 4343, bundleId: 'com.google.Chrome.helper', name: 'Google Chrome Helper' }];
const SLACK = [{ pid: 4444, bundleId: 'com.tinyspeck.slackmacgap', name: 'Slack' }];
const SPRINT = { id: 'sprint', title: 'Sprint review', start: todayAt(10, 30).toISOString(), end: todayAt(11, 0).toISOString(), allDay: false, calendar: 'Work', attendees: ['Văn Minh', 'Minh Thu', 'Lan Anh'], location: 'https://meet.google.com/abc-defg-hij' };
let run: Launched | null = null;
let micFile = '';
let launches = 0;

const micUsers = (apps: object[]) => writeFileSync(micFile, JSON.stringify(apps));

interface Opts { events?: object[]; ready?: boolean; settings?: Record<string, any>; sys?: string }
/** ready: máy đã qua bước kiểm tra trước khi ghi với đúng micro và nguồn thu này */
async function open(o: Opts = {}) {
  micFile = path.join(tmp, `mic-${++launches}.json`); micUsers([]);
  const calFile = path.join(tmp, `cal-${launches}.json`); writeFileSync(calFile, JSON.stringify(o.events || []));
  run = await launchApp({ args: FAKE_MEDIA_ARGS, env: { TAWNY_HELPER: FAKE_HELPER, FAKE_HELPER_MODE: 'mic-users', FAKE_MIC_FILE: micFile, FAKE_CAL_FILE: calFile } });
  const { app, page } = run;
  await app.context().clock.install({ time: todayAt(10, 31) });
  page.on('dialog', d => { d.accept().catch(() => {}); });
  await app.evaluate(({ dialog, session }) => {
    session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === 'media'));
    session.defaultSession.setPermissionCheckHandler((_wc, permission) => permission === 'media');
    dialog.showMessageBoxSync = () => 1;
  });
  await page.evaluate(({ k, o }) => {
    const s = JSON.parse(localStorage.getItem(k) as string);
    // Ghi chú nằm trong userData/notes/ (#160): xoá hết qua cầu nối
    { const nb = (window as any).tawny.notes; const cur = nb.load(); nb.writeSync({ put: [], del: cur.kind === 'ok' ? cur.notes.map((n: any) => n.id) : [], order: [] }); }
    s.settings.calendars = { google: false, outlook: false, macos: !!o.events };
    s.settings.autoEnhance = false;
    const source = o.sys || 'mic';
    s.settings.recording = { ...(s.settings.recording || {}), source, micId: 'default', countdown: true, noise: false, echo: false, agc: false, ...(o.ready ? { lastOk: { micId: 'default', source, at: 1 } } : {}) };
    for (const [key, v] of Object.entries(o.settings || {})) s.settings[key] = { ...(s.settings[key] || {}), ...(v as object) };
    localStorage.setItem(k, JSON.stringify(s));
  }, { k: STORE_KEY, o });
  await page.reload();
  await expect(page.locator('#view h1').first()).toBeVisible();
  if (o.events?.length) await expect.poll(() => page.evaluate(() => (window as any).tawny.notes.load().notes.filter((n: any) => n.calendar).length)).toBe(o.events.length);
  return run;
}

interface Win { visible: boolean; focused: boolean; focusable: boolean; hidden: boolean; bounds: { x: number; y: number; width: number; height: number }; area: { x: number; y: number; width: number; height: number } }
/** Cửa sổ chính và cửa sổ nổi, đọc trong tiến trình chính. hidden: không có trong ảnh chụp và chia sẻ màn hình */
const windows = () => run!.app.evaluate(({ BrowserWindow, screen }) => {
  const pathOf = (u: string) => { try { return new URL(u).pathname; } catch { return ''; } };
  const pick = (end: string): Win[] => BrowserWindow.getAllWindows().filter(w => !w.isDestroyed() && pathOf(w.webContents.getURL()).endsWith(end)).map(w => ({
    visible: w.isVisible(), focused: w.isFocused(), focusable: w.isFocusable(), hidden: w.isContentProtected(), bounds: w.getBounds(), area: screen.getDisplayMatching(w.getBounds()).workArea,
  }));
  return { main: pick('index.html'), popup: pick('popup.html') };
});
const popupVisible = async () => (await windows()).popup.some(w => w.visible);
/** Trang cửa sổ nổi, sau khi nó đã hiện */
async function popup(): Promise<Page> {
  await expect.poll(popupVisible, { timeout: 10_000 }).toBe(true);
  // Cửa sổ hiện trước khi Playwright biết URL của trang
  const find = () => run!.app.windows().find(p => URL.canParse(p.url()) && new URL(p.url()).pathname.endsWith('popup.html'));
  await expect.poll(() => !!find()).toBe(true);
  return find()!;
}
const hideMain = () => run!.app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows().find(w => URL.canParse(w.webContents.getURL()) && new URL(w.webContents.getURL()).pathname.endsWith('index.html'))?.close(); });
const mainVisible = async () => (await windows()).main.map(w => w.visible);
const timer = (p: Page) => p.locator('[data-timer]');
/** Mọi chữ của thẻ trên một dòng và không bị cắt; ngoại lệ: tên cuộc họp dài cắt bằng dấu … */
async function expectOneLine(p: Page) {
  const bad = await p.locator('.popup-card').evaluate(card => [...card.querySelectorAll<HTMLElement>('strong, .popup-sub, .popup-solo, button, .popup-always > span:last-child, .rec-meter')]
    .filter(el => { const r = document.createRange(); r.selectNodeContents(el); const lines = new Set([...r.getClientRects()].filter(c => c.width > 1 && c.height > 8).map(c => Math.round(c.bottom / 12))); const b = el.getBoundingClientRect(), c = card.getBoundingClientRect(); return lines.size > 1 || el.scrollWidth > el.clientWidth + 1 || b.right > c.right - 12 || b.left < c.left; })
    .map(el => `${el.className || el.tagName}: ${el.textContent}`));
  expect(bad).toEqual([]);
  expect(await p.locator('.popup-card').evaluate(el => (el as HTMLElement).offsetWidth)).toBe(380);
}
/** Ảnh cho báo cáo và PR, sáng rồi tối */
async function shots(p: Page, name: string, sel = 'body') {
  const dir = process.env.SHOTS_DIR; if (!dir) return;
  for (const theme of ['light', 'dark']) {
    await p.evaluate(v => { document.documentElement.dataset.theme = v; }, theme);
    await p.waitForTimeout(250); await p.locator(sel).first().screenshot({ path: path.join(dir, `${name}-${theme}.png`) });
  }
  await p.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
}

test.afterEach(async () => { await run?.close().catch(() => {}); run = null; });
test.afterAll(() => { removeTempDir(tmp); });

test('Chrome bật micro lúc Sprint review: một thẻ Google Meet · Sprint review, đúng chỗ, không lấy focus, không có trong chia sẻ màn hình', async () => {
  test.setTimeout(90_000);
  const { page } = await open({ events: [SPRINT], ready: true });
  // Thẻ theo lịch đã hiện lúc 10:30: app bật micro không thêm thẻ thứ hai
  micUsers(CHROME);
  const p = await popup();
  await expect(p.locator('#popup-title')).toHaveText('Google Meet · Sprint review');
  await expect(p.locator('.popup-sub')).toHaveText('From the calendar at 10:30 · 4 people');
  await expect(p.locator('.btn-primary')).toHaveText(['Record']);
  await expect(p.locator('.popup-always')).toHaveText('Always record Google Meet');
  await expect(page.locator('#detect-root')).toBeEmpty();
  const { popup: [w], main: [m] } = await windows();
  expect(m.visible).toBe(true);
  expect({ focused: w.focused, focusable: w.focusable, hidden: w.hidden }).toEqual({ focused: false, focusable: false, hidden: true });
  await expect.poll(async () => { const b = (await windows()).popup[0]; return b.bounds.y + b.bounds.height <= b.area.y + b.area.height * 0.75 && b.bounds.x >= b.area.x && b.bounds.y >= b.area.y && b.bounds.x + b.bounds.width <= b.area.x + b.area.width; }).toBe(true);
  await expectOneLine(p); await shots(p, 'card');

  // Luôn ghi trên thẻ đặt lựa chọn trong Cài đặt
  await p.locator('.popup-always').click();
  await expect.poll(async () => (await settingsOf(page)).detect.choices).toEqual({ 'Google Meet': 'always' });
  await p.locator('.popup-always').click();
  await expect.poll(async () => (await settingsOf(page)).detect.choices).toEqual({});
});

test('tiếng Việt, tên app dài nhất: chữ theo thiết kế, mỗi chữ một dòng ở 380px', async () => {
  test.setTimeout(90_000);
  await open({ events: [{ ...SPRINT, title: 'Họp', location: 'https://teams.microsoft.com/l/meetup-join/1' }], ready: true, settings: {} });
  await run!.page.evaluate(k => { const s = JSON.parse(localStorage.getItem(k) as string); s.settings.uiLang = 'vi'; localStorage.setItem(k, JSON.stringify(s)); }, STORE_KEY);
  await run!.page.reload();
  const p = await popup();
  await expect(p.locator('#popup-title')).toHaveText('Microsoft Teams · Họp');
  await expect(p.locator('.popup-sub')).toHaveText('Theo lịch lúc 10:30 · 4 người');
  await expect(p.locator('.popup-actions button')).toHaveText(['Bỏ qua', 'Ghi lại']);
  await expect(p.locator('.popup-always')).toHaveText('Luôn ghi với Microsoft Teams');
  await expectOneLine(p); await shots(p, 'card-vi');
});

test('Ghi lại khi cửa sổ chính ẩn: ghi trong 2 giây, thanh gọn ở đúng chỗ thẻ, có mức âm; app họp tắt micro thì hỏi; Dừng ghi mở ghi chú', async () => {
  test.setTimeout(120_000);
  const { page } = await open({ events: [SPRINT], ready: true, sys: 'mic-tab' });
  await hideMain(); await expect.poll(mainVisible).toEqual([false]);
  micUsers(CHROME);
  const p = await popup(); await expect(p.locator('#popup-title')).toHaveText('Google Meet · Sprint review');
  await p.waitForTimeout(400);
  const at = (await windows()).popup[0].bounds;
  const t0 = Date.now();
  await p.locator('[data-act="rec"]').click();
  await expect(timer(p)).toBeVisible({ timeout: 5000 });
  const took = Date.now() - t0; test.info().annotations.push({ type: 'note', description: `bấm Ghi lại tới khi ghi: ${took} ms` });
  expect(took).toBeLessThanOrEqual(2000);
  const w = (await windows()).popup[0];
  expect([w.bounds.x, w.bounds.y, w.bounds.width]).toEqual([at.x, at.y, at.width]);
  expect(await mainVisible()).toEqual([false]);

  // Micro giả và helper giả đều có tiếng: cả hai thanh cao hơn mức im lặng; đồng hồ chạy
  await expect(p.locator('.rec-meter')).toHaveText(['You', 'Others']);
  for (const ch of ['mic', 'sys']) await expect.poll(() => p.locator(`.lvl[data-ch="${ch}"] i`).nth(2).evaluate(el => Number((el as HTMLElement).style.transform.replace(/[^\d.]/g, ''))), { timeout: 8000, intervals: [70] }).toBeGreaterThan(0.2); // micro giả kêu ngắn mỗi giây: đo dày để không lệch nhịp
  await expect(p.locator('.popup-remind')).toHaveText('Remember to tell everyone you’re recording.');
  await expect(timer(p)).not.toHaveText('00:00');
  await expect(p.locator('.popup-remind')).toHaveCount(0, { timeout: 15_000 });
  // Quá 10 giây tự ẩn của thẻ: thanh gọn vẫn còn
  expect(await popupVisible()).toBe(true);
  await expectOneLine(p); await shots(p, 'bar');

  micUsers([]); const t1 = Date.now();
  await expect(p.locator('.popup-end strong')).toHaveText('Did the meeting end?', { timeout: 6000 });
  expect(Date.now() - t1).toBeGreaterThanOrEqual(2900);
  await expect(p.locator('.popup-end .popup-sub')).toHaveText('Google Meet turned off the microphone.');
  await expectOneLine(p); await shots(p, 'end');
  // App bật lại micro: câu hỏi tự mất. Tắt lần nữa rồi Ghi tiếp: vẫn ghi
  micUsers(CHROME); await expect(p.locator('.popup-end')).toHaveCount(0);
  micUsers([]); await p.locator('[data-act="keep"]').click({ timeout: 6000 });
  await expect(p.locator('.popup-end')).toHaveCount(0); await expect(timer(p)).toBeVisible();

  await p.locator('[data-act="stop"]').click();
  await expect.poll(mainVisible).toEqual([true]);
  await expect(page).toHaveURL(/#\/note\/cal-/);
  await expect(page.locator('#note-title-input')).toHaveValue('Sprint review');
  await expect.poll(popupVisible).toBe(false);
  await expect.poll(async () => !!(await noteOf(page, await currentNoteId(page))).audio).toBe(true);
});

test('chưa qua bước kiểm tra: Ghi lại mở cửa sổ chính cho đúng bước đó, xong thì hiện thanh gọn', async () => {
  test.setTimeout(90_000);
  const { page } = await open();
  await hideMain(); await expect.poll(mainVisible).toEqual([false]);
  micUsers(ZOOM);
  const p = await popup();
  await expect(p.locator('#popup-title')).toHaveText('Zoom');
  await expect(p.locator('.popup-sub')).toHaveText('Looks like you are joining a meeting');
  await p.locator('[data-act="rec"]').click();
  await expect.poll(mainVisible).toEqual([true]);
  await expect.poll(popupVisible).toBe(false);
  await expect(page.locator('.modal #modal-title')).toHaveText('Check before recording');
  await passPrecheck(page); await waitRecording(page);
  await expect(timer(await popup())).toBeVisible();
});

test('Luôn ghi với Zoom: không có thẻ, vào thẳng thanh ghi gọn. Không ghi với Slack: không có gì', async () => {
  test.setTimeout(90_000);
  const { page } = await open({ ready: true });
  await page.evaluate(() => { location.hash = '#/settings'; });
  const row = page.locator('#meet-ask');
  await expect(row).toContainText('Ask when a meeting starts');
  await expect(row.locator('.meet-ask-row > label')).toHaveText(['Google Meet', 'Zoom', 'Microsoft Teams', 'Slack', 'Calendar meetings', 'Show as']);
  const choose = async (label: string, option: string) => {
    await row.locator('.meet-ask-row', { hasText: label }).locator('.sel-box').click();
    await page.getByRole('option', { name: option, exact: true }).click();
  };
  await choose('Zoom', 'Always record'); await choose('Slack', 'Never record');
  await expect.poll(async () => (await settingsOf(page)).detect.choices).toEqual({ Zoom: 'always', Slack: 'never' });
  if (process.env.SHOTS_DIR) await expect(page.locator('#toast-root .toast')).toHaveCount(0, { timeout: 8000 });
  await shots(page, 'settings', '#meet-ask');

  micUsers(SLACK); await page.waitForTimeout(1500);
  expect(await popupVisible()).toBe(false);
  micUsers([...SLACK, ...ZOOM]);
  const p = await popup();
  await expect(timer(p)).toBeVisible(); await expect(p.locator('.popup-actions')).toHaveCount(0);
});

test('renderer crash khi đang ghi: thanh ghi gọn ẩn, không còn báo đang ghi', async () => {
  test.setTimeout(90_000);
  const { app } = await open({ ready: true, settings: { detect: { choices: { Zoom: 'always' } } } });
  micUsers(ZOOM); await expect(timer(await popup())).toBeVisible();
  // Không cho tải lại trang, để chỉ còn tiến trình chính ẩn được thanh
  await app.evaluate(({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows().find(x => x.webContents.getURL().includes('/index.html'))!;
    w.reload = () => {}; w.webContents.forcefullyCrashRenderer();
  });
  await expect.poll(popupVisible, { timeout: 5000 }).toBe(false);
});

test('thẻ tự ẩn sau 10 giây, rê chuột thì ở lại; tới giờ họp có thẻ cả khi cửa sổ chính ẩn', async () => {
  test.setTimeout(120_000);
  const { page } = await open({ ready: true });
  await hideMain();
  micUsers(ZOOM); const p = await popup(); const t0 = Date.now();
  await p.waitForTimeout(4000);
  await p.locator('#popup-root').dispatchEvent('mouseenter');
  await p.waitForTimeout(9000); expect(await popupVisible()).toBe(true);
  await p.locator('#popup-root').dispatchEvent('mouseleave'); const left = Date.now();
  await expect.poll(popupVisible, { timeout: 14_000 }).toBe(false);
  expect(Date.now() - left).toBeGreaterThanOrEqual(9500); expect(Date.now() - t0).toBeGreaterThan(20_000);
  await expect(page.locator('#detect-root')).toBeEmpty();
  // Hết giờ không phải Bỏ qua
  expect((await settingsOf(page)).detect.dismissed?.ids || []).toEqual([]);
});

test('Thông báo macOS thay cho thẻ nổi: một thông báo có Ghi lại và Bỏ qua, Ghi lại đi cùng luồng', async () => {
  test.setTimeout(90_000);
  const { app, page } = await open({ events: [SPRINT], ready: true, settings: { detect: { popup: false, choices: { calendar: 'never' } } } });
  // Không gửi thông báo thật trên máy chạy test: thay show, giữ đối tượng để bấm nút
  await app.evaluate(({ Notification }) => { const g = globalThis as any; g.__notes = []; Notification.prototype.show = function () { g.__notes.push(this); }; });
  micUsers(CHROME);
  const notes = () => app.evaluate(() => (globalThis as any).__notes.map((n: any) => ({ title: n.title, body: n.body, actions: n.actions.map((a: any) => a.text) })));
  await expect.poll(notes).toEqual([{ title: 'Google Meet · Sprint review', body: 'Record this meeting?', actions: ['Record', 'Dismiss'] }]);
  expect(await popupVisible()).toBe(false);
  await app.evaluate(() => { (globalThis as any).__notes[0].emit('action', { actionIndex: 0 }, 0); });
  await expect(timer(await popup())).toBeVisible();
  await expect(page.locator('.rec-pill')).toBeAttached();
  expect(await notes()).toHaveLength(1);
});

test('ghi từ Trang chủ: Zoom bật micro không hiện gì; Zoom tắt micro thì thanh gọn hiện để hỏi, Ghi tiếp thì ẩn lại', async () => {
  test.setTimeout(90_000);
  const { page } = await open({ settings: { recording: { countdown: false } } });
  await recordFromHome(page);
  micUsers(ZOOM); await page.waitForTimeout(1500);
  expect(await popupVisible()).toBe(false); await expect(page.locator('#detect-root')).toBeEmpty();
  micUsers([]);
  const p = await popup(); await expect(p.locator('.popup-end .popup-sub')).toHaveText('Zoom turned off the microphone.');
  await p.locator('[data-act="keep"]').click();
  await expect.poll(popupVisible).toBe(false);
  await expect(page.locator('[data-action="rec-stop"]').first()).toBeVisible();
});
