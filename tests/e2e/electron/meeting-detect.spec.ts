import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { median } from '../work';
import { FAKE_MEDIA_ARGS, currentNoteId, noteOf, passPrecheck, recordFromHome, settingsOf, waitRecording } from '../recording/helpers';
import { launchApp, STORE_KEY, todayAt, type Launched, removeTempDir } from './launch';

/* #288: khi vào họp chỉ có một thẻ nổi, bấm Ghi lại thì thẻ thành lời thoại trực tiếp tại chỗ (#328), app họp tắt micro thì hỏi trước khi dừng.
   Helper giả: FAKE_MIC_FILE là danh sách app đang dùng micro, FAKE_EVENTS_FILE là lịch macOS. Đồng hồ chạy từ 10:31 (không đóng băng:
   nghe thử micro trước khi ghi đo theo Date). SHOTS_DIR: lưu ảnh thẻ, lời thoại, câu hỏi kết thúc và Cài đặt ở hai chế độ sáng, tối. */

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
  run = await launchApp({ args: FAKE_MEDIA_ARGS, env: { TAWNY_HELPER: FAKE_HELPER, FAKE_HELPER_MODE: 'mic-users', FAKE_MIC_FILE: micFile, FAKE_EVENTS_FILE: calFile } });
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
    // Không có whisper: trỏ tới cổng đóng, không gọi nhầm server khác đang giữ cổng mặc định 17821 trên máy chạy test
    { const c = { provider: 'local-stt', model: '', key: '', endpoint: 'http://127.0.0.1:9' }; s.settings.ai.stt = c; s.settings.ai.profiles = { ...s.settings.ai.profiles, 'local-stt': { ...c } }; }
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
/** Mọi nút và chữ nằm trong khung tờ giấy, chữ nút không xuống dòng hay bị cắt */
async function expectFits(p: Page) {
  const bad = await p.locator('.sheet').evaluate(card => { const c = card.getBoundingClientRect(); return [...card.querySelectorAll<HTMLElement>('strong, button, .s-sub, .s-note, .s-timer, .s-who, .s-say')]
    .filter(el => el.offsetParent).filter(el => { const b = el.getBoundingClientRect(); return b.right > c.right || b.left < c.left || b.bottom > c.bottom || b.top < c.top || (el.matches('.btn:not(.btn-icon)') && (b.height > 40 || el.scrollWidth > el.clientWidth + 1)); })
    .map(el => `${el.className || el.tagName}: ${el.textContent}`); });
  expect(bad).toEqual([]);
}
/** Khung tờ giấy trên màn hình */
const sheet = async (p: Page) => { const w = (await windows()).popup[0]; const r = await p.locator('.sheet').evaluate(el => { const e = el as HTMLElement; return { x: e.offsetLeft, y: e.offsetTop, width: e.offsetWidth, height: e.offsetHeight }; }); return { ...r, x: r.x + w.bounds.x, y: r.y + w.bounds.y, area: w.area }; };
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
  await expect(p.locator('#popup-title')).toHaveText('Record this meeting?');
  await expect(p.locator('.s-sub')).toHaveText('Google Meet · Sprint review');
  await expect(p.locator('.s-actions button')).toHaveText(['Record', 'Dismiss', 'Always record']);
  await expect(page.locator('#detect-root')).toBeEmpty();
  const { popup: [w], main: [m] } = await windows();
  expect(m.visible).toBe(true);
  expect({ focused: w.focused, focusable: w.focusable, hidden: w.hidden }).toEqual({ focused: false, focusable: false, hidden: true });
  const b = await sheet(p); expect(b.x + b.width).toBe(b.area.x + b.area.width - 12); expect(b.y).toBe(b.area.y + 96); expect(b.y + b.height).toBeLessThanOrEqual(b.area.y + b.area.height * 0.75);
  await expectFits(p); await shots(p, 'card');

  // Luôn ghi trên thẻ đặt lựa chọn trong Cài đặt và ghi luôn cuộc họp này
  await p.locator('[data-act="always"]').click();
  await expect.poll(async () => (await settingsOf(page)).detect.choices).toEqual({ 'Google Meet': 'always' });
  await waitRecording(page); await expect.poll(popupVisible).toBe(false);
});

test('tiếng Việt, tên app dài nhất: chữ theo thiết kế, mọi nút nằm trong khung', async () => {
  test.setTimeout(90_000);
  await open({ events: [{ ...SPRINT, title: 'Họp', location: 'https://teams.microsoft.com/l/meetup-join/1' }], ready: true, settings: {} });
  await run!.page.evaluate(k => { const s = JSON.parse(localStorage.getItem(k) as string); s.settings.uiLang = 'vi'; localStorage.setItem(k, JSON.stringify(s)); }, STORE_KEY);
  await run!.page.reload();
  const p = await popup();
  await expect(p.locator('#popup-title')).toHaveText('Ghi lại cuộc họp này?');
  await expect(p.locator('.s-sub')).toHaveText('Microsoft Teams · Họp');
  await expect(p.locator('.s-actions button')).toHaveText(['Ghi lại', 'Bỏ qua', 'Luôn ghi']);
  await expect(p.locator('[data-act="always"]')).toHaveAttribute('aria-label', 'Luôn ghi với Microsoft Teams');
  await expectFits(p); await shots(p, 'card-vi');
});

/** Chờ thẻ trượt vào xong: trial chỉ chờ nút đứng yên và bấm được, không bấm */
const settled = (p: Page) => p.locator('[data-act="rec"]').click({ trial: true });
test('Ghi lại khi cửa sổ chính ẩn: ghi trong 2 giây', { tag: '@perf' }, async () => {
  test.setTimeout(180_000); const ms: number[] = [];
  // Mỗi lần một app vừa mở, như lần ghi đầu trong ngày
  for (let i = 0; i < 5; i++) {
    await run?.close(); await open({ events: [SPRINT], ready: true, sys: 'mic-tab' }); await hideMain(); await expect.poll(mainVisible).toEqual([false]);
    micUsers(CHROME); const p = await popup(); await expect(p.locator('.s-sub')).toHaveText('Google Meet · Sprint review'); await settled(p);
    // Từ cú bấm tới khi đồng hồ ghi có trong trang
    await p.evaluate(() => { const w = window as any; w.__took = new Promise<number>(done => { addEventListener('click', () => { const t0 = performance.now(); const look = new MutationObserver(() => { if (document.querySelector('[data-timer]')) { look.disconnect(); done(performance.now() - t0); } }); look.observe(document.documentElement, { childList: true, subtree: true }); }, { capture: true, once: true }); }); });
    await p.locator('[data-act="rec"]').click(); await expect(timer(p)).toBeVisible(); ms.push(await p.evaluate(() => (window as any).__took as Promise<number>));
  }
  console.log(`bấm Ghi lại tới khi ghi: ${ms.map(Math.round).join(', ')} ms`); expect(median(ms)).toBeLessThanOrEqual(2000); expect(Math.max(...ms), 'lần chậm nhất').toBeLessThan(6000);
});

test('Ghi lại khi cửa sổ chính ẩn: lời thoại hiện ở đúng chỗ thẻ, có tên người nói; app họp tắt micro thì hỏi; Dừng ghi không mở cửa sổ chính', async () => {
  test.setTimeout(120_000);
  const { page } = await open({ events: [SPRINT], ready: true, sys: 'mic-tab' });
  await hideMain(); await expect.poll(mainVisible).toEqual([false]);
  micUsers(CHROME);
  const p = await popup(); await expect(p.locator('.s-sub')).toHaveText('Google Meet · Sprint review');
  await settled(p);
  const at = (await windows()).popup[0].bounds;
  await p.locator('[data-act="rec"]').click();
  await expect(timer(p)).toBeVisible();
  const w = (await windows()).popup[0];
  expect([w.bounds.x, w.bounds.y, w.bounds.width]).toEqual([at.x, at.y, at.width]);
  expect(await mainVisible()).toEqual([false]);

  // Micro giả và helper giả đều có tiếng: có tên người nói và sóng có vẽ; đồng hồ chạy
  await expect(p.locator('[data-who]')).toHaveText(/^(You|Others|You and others)$/, { timeout: 8000 });
  await expect.poll(() => p.evaluate(() => (window as any).__wave.frames)).toBeGreaterThan(3);
  await expect(p.locator('.s-note')).toHaveText('Remember to tell everyone you’re recording.');
  await expect(timer(p)).not.toHaveText('00:00');
  await expect(p.getByText('Remember to tell everyone')).toHaveCount(0, { timeout: 15_000 });
  // Quá 10 giây tự ẩn của thẻ: lời thoại vẫn còn
  expect(await popupVisible()).toBe(true);
  await expectFits(p); await shots(p, 'live');
  await page.evaluate(() => { document.querySelector<HTMLElement>('[data-action="rec-toggle-pause"]')!.click(); });
  await expect(p.locator('.s-paused')).toHaveText('Paused'); await expect(p.locator('.s-paused')).toBeVisible(); await expect(p.locator('[data-who]')).toBeHidden();
  await expectFits(p); await shots(p, 'live-paused');
  await page.evaluate(() => { document.querySelector<HTMLElement>('[data-action="rec-toggle-pause"]')!.click(); });
  await expect(p.locator('.s-paused')).toBeHidden();

  micUsers([]); const t1 = Date.now();
  await expect(p.locator('.is-end strong')).toHaveText('Did the meeting end?', { timeout: 6000 });
  expect(Date.now() - t1).toBeGreaterThanOrEqual(2900);
  await expect(p.locator('.is-end .s-sub')).toHaveText('Tawny is still recording.');
  await expectFits(p); await shots(p, 'end');
  // App bật lại micro: câu hỏi tự mất. Tắt lần nữa rồi Ghi tiếp: vẫn ghi
  micUsers(CHROME); await expect(p.locator('.is-end')).toHaveCount(0);
  micUsers([]); await p.locator('[data-act="keep"]').click({ timeout: 6000 });
  await expect(p.locator('.is-end')).toHaveCount(0); await expect(timer(p)).toBeVisible();

  await p.locator('[data-act="stop"]').click();
  // Không mở cửa sổ chính; tự tóm tắt đang tắt nên kết quả là lời thoại hay bản ghi, mở ghi chú từ đó
  await expect(p.locator('.is-after')).toBeVisible(); expect(await mainVisible()).toEqual([false]);
  await p.locator('[data-act="open"]').click({ timeout: 15_000 });
  await expect.poll(mainVisible).toEqual([true]);
  await expect(page).toHaveURL(/#\/note\/cal-/);
  await expect(page.locator('#note-title-input')).toHaveValue('Sprint review');
  await expect.poll(popupVisible).toBe(false);
  await expect.poll(async () => !!(await noteOf(page, await currentNoteId(page))).audio).toBe(true);
});

/* #398: A (Zoom) hết giờ đúng lúc B (Google Meet) bắt đầu, người dùng vào B khi app chưa thấy A kết thúc */
const PLAN_A = { ...SPRINT, id: 'plan-a', title: 'Họp kế hoạch A', start: todayAt(10, 0).toISOString(), end: todayAt(10, 31).toISOString(), location: 'https://zoom.us/j/123456789' };
const CLIENT_B = { ...SPRINT, id: 'client-b', title: 'Họp khách hàng B', start: todayAt(10, 31).toISOString() };
const byTitle = (page: Page, title: string) => page.evaluate(x => (window as any).tawny.notes.load().notes.find((n: any) => n.title === x), title);
async function recordPlanA() {
  const { page } = await open({ events: [PLAN_A, CLIENT_B], ready: true }); await hideMain(); micUsers(ZOOM); const p = await popup();
  await expect(p.locator('.s-sub')).toHaveText('Zoom · Họp kế hoạch A'); await p.waitForTimeout(400); await p.locator('[data-act="rec"]').click(); await expect(timer(p)).toBeVisible({ timeout: 5000 }); await p.waitForTimeout(2000);
  return { page, p };
}
test('vào B bằng trình duyệt khi còn ở Zoom: hỏi trong 10 giây, có tên B; Dừng và ghi B cho hai ghi chú, cửa sổ chính không mở', async () => {
  test.setTimeout(90_000);
  const { page, p } = await recordPlanA(); const t0 = Date.now(); micUsers([...ZOOM, ...CHROME]); await p.waitForTimeout(4000); micUsers(CHROME);
  const go = p.locator('[data-act="switch"]'); await expect(go).toHaveText('Stop and record “Họp khách hàng B”', { timeout: 10_000 }); const took = Date.now() - t0;
  test.info().annotations.push({ type: 'note', description: `vào B tới khi hỏi: ${took} ms` }); console.log(`vào B tới khi hỏi: ${took} ms`); expect(took).toBeLessThan(10_000);
  await expectFits(p); await shots(p, 'end-next'); await go.click();
  await expect(p.locator('.is-end')).toHaveCount(0); await expect(timer(p)).toHaveText(/^00:0[0-4]$/, { timeout: 5000 }); await expect.poll(async () => !!(await byTitle(page, 'Họp kế hoạch A')).audio).toBe(true);
  expect(await mainVisible()).toEqual([false]); expect((await byTitle(page, 'Họp khách hàng B')).audio).toBeFalsy();
  await p.waitForTimeout(1500); await p.locator('[data-act="stop"]').click(); await expect.poll(async () => !!(await byTitle(page, 'Họp khách hàng B')).audio, { timeout: 10_000 }).toBe(true);
});
test('rời Zoom 1,5 giây rồi vào B cũng bằng Zoom, không trả lời: ghi chú A có mốc giờ và tên B', async () => {
  test.setTimeout(90_000);
  const { page, p } = await recordPlanA(); micUsers([]); await p.waitForTimeout(1500); const t0 = Date.now(); micUsers(ZOOM);
  await expect(p.locator('[data-act="switch"]')).toBeVisible({ timeout: 10_000 }); console.log(`vào lại Zoom tới khi hỏi: ${Date.now() - t0} ms`);
  await p.waitForTimeout(1000); await p.locator('[data-act="stop"]').click(); await expect.poll(async () => !!(await byTitle(page, 'Họp kế hoạch A')).audio, { timeout: 10_000 }).toBe(true);
  const a = await byTitle(page, 'Họp kế hoạch A'); expect(a.marks).toHaveLength(1); expect(a.marks[0].label).toContain('Họp khách hàng B');
  await page.evaluate(id => { location.hash = '#/note/' + id; }, a.id); await page.keyboard.press('Escape'); const row = page.locator('[data-next-mark]'); await expect(row).toContainText('“Họp khách hàng B” may start here'); await expect(row.locator('[data-action="seek"]')).toHaveText(/^00:0[1-9]$/);
});

test('chưa qua bước kiểm tra: Ghi lại mở cửa sổ chính cho đúng bước đó, xong thì ghi', async () => {
  test.setTimeout(90_000);
  const { page } = await open();
  await hideMain(); await expect.poll(mainVisible).toEqual([false]);
  micUsers(ZOOM);
  const p = await popup();
  await expect(p.locator('.s-sub')).toHaveText('Zoom');
  await p.locator('[data-act="rec"]').click();
  await expect.poll(mainVisible).toEqual([true]);
  await expect.poll(popupVisible).toBe(false);
  await expect(page.locator('.modal #modal-title')).toHaveText('Check before recording');
  await passPrecheck(page); await waitRecording(page);
  // Người dùng đang ở cửa sổ chính; chuyển đi thì lời thoại hiện
  expect(await popupVisible()).toBe(false); await hideMain(); await expect(timer(await popup())).toBeVisible();
});

test('Luôn ghi với Zoom: không có thẻ, vào thẳng lời thoại. Không ghi với Slack: không có gì', async () => {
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

  await hideMain(); micUsers(SLACK); await page.waitForTimeout(1500);
  expect(await popupVisible()).toBe(false);
  micUsers([...SLACK, ...ZOOM]);
  const p = await popup();
  await expect(timer(p)).toBeVisible(); await expect(p.locator('.s-actions')).toHaveCount(0);
});

test('renderer crash khi đang ghi: cửa sổ nổi ẩn, không còn báo đang ghi', async () => {
  test.setTimeout(90_000);
  const { app } = await open({ ready: true, settings: { detect: { choices: { Zoom: 'always' } } } });
  await hideMain(); micUsers(ZOOM); await expect(timer(await popup())).toBeVisible();
  // Không cho tải lại trang, để chỉ còn tiến trình chính ẩn được thanh
  await app.evaluate(({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows().find(x => x.webContents.getURL().includes('/index.html'))!;
    w.reload = () => {}; w.webContents.forcefullyCrashRenderer();
  });
  await expect.poll(popupVisible, { timeout: 5000 }).toBe(false);
});

test('micro im lặng: cửa sổ nổi báo khi cửa sổ chính ẩn; chữ chỉ ghi micro không bị cắt, cả sau 1 giờ', async () => {
  test.setTimeout(90_000);
  const { page } = await open({ ready: true, settings: { detect: { choices: { Zoom: 'always' } } } });
  await page.evaluate(() => { const md = navigator.mediaDevices, g = md.getUserMedia.bind(md); (window as any).__streams = []; md.getUserMedia = async c => { const s = await g(c); (window as any).__streams.push(s); return s; }; });
  await hideMain(); micUsers(ZOOM);
  const p = await popup(); await expect(p.locator('.s-note')).toHaveText('Only your voice', { timeout: 15_000 }); // sau dòng nhắc 10 giây đầu
  await p.evaluate(() => { document.querySelector('[data-timer]')!.textContent = '1:00:00'; }); await expectFits(p);
  await shots(p, 'live-solo');
  // Tắt track: Chromium gửi toàn số 0 như micro bị tắt tiếng.
  const mute = (on: boolean) => page.evaluate(v => { (window as any).__streams.flatMap((s: MediaStream) => s.getAudioTracks()).forEach((t: MediaStreamTrack) => { t.enabled = !v; }); }, on);
  await mute(true);
  await expect(p.locator('.s-note.is-warn')).toHaveText('The microphone is sending pure silence', { timeout: 5000 });
  expect(await mainVisible()).toEqual([false]); await expectFits(p); await shots(p, 'live-silent');
  await mute(false); await expect(p.locator('.s-note.is-warn')).toHaveCount(0, { timeout: 5000 });
});

test('thẻ dùng được bằng bàn phím: phím đóng thẻ chỉ có khi thẻ hiện; Luôn ghi thì ghi ngay', async () => {
  test.setTimeout(90_000);
  const KEY = 'CommandOrControl+Alt+Shift+X';
  const held = () => run!.app.evaluate(({ globalShortcut }, k) => globalShortcut.isRegistered(k), KEY);
  const { page } = await open({ ready: true });
  expect(await held()).toBe(false); await hideMain();
  micUsers(ZOOM); const p = await popup(); await expect.poll(held).toBe(true);
  await p.locator('[data-act="always"]').click();
  await expect.poll(async () => (await settingsOf(page)).detect.choices).toEqual({ Zoom: 'always' });
  await expect(timer(p)).toBeVisible({ timeout: 5000 });
  expect(await held()).toBe(false);
});

test('thẻ tự ẩn sau 10 giây, rê chuột thì ở lại; tới giờ họp có thẻ cả khi cửa sổ chính ẩn', async () => {
  test.setTimeout(120_000);
  const { page } = await open({ ready: true });
  await hideMain();
  micUsers(ZOOM); const p = await popup(); const t0 = Date.now();
  await p.waitForTimeout(4000);
  await p.locator('.sheet').dispatchEvent('mousemove');
  await p.waitForTimeout(9000); expect(await popupVisible()).toBe(true);
  await p.locator('body').dispatchEvent('mousemove'); const left = Date.now();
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
  await hideMain(); await app.evaluate(() => { (globalThis as any).__notes[0].emit('action', { actionIndex: 0 }, 0); });
  await expect(timer(await popup())).toBeVisible();
  await expect(page.locator('.rec-pill')).toBeAttached();
  expect(await notes()).toHaveLength(1);
});

test('ghi từ Trang chủ: Zoom bật micro không hiện gì; Zoom tắt micro thì cửa sổ nổi hiện để hỏi, Ghi tiếp thì ẩn lại', async () => {
  test.setTimeout(90_000);
  const { page } = await open({ settings: { recording: { countdown: false } } });
  await recordFromHome(page);
  micUsers(ZOOM); await page.waitForTimeout(1500);
  expect(await popupVisible()).toBe(false); await expect(page.locator('#detect-root')).toBeEmpty();
  micUsers([]);
  const p = await popup(); await expect(p.locator('.is-end strong')).toHaveText('Did the meeting end?');
  await p.locator('[data-act="keep"]').click();
  await expect.poll(popupVisible).toBe(false);
  await expect(page.locator('[data-action="rec-stop"]').first()).toBeVisible();
});
