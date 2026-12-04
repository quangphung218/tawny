import { rmSync } from 'node:fs';
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { assertTempUserData, launchApp, ROOT, STORE_KEY } from '../electron/launch';
import { FAKE_MEDIA_ARGS, PENDING_KEY, recordFor, recordFromHome } from '../recording/helpers';
import { median, note, seedNotes } from './helpers';

/* P28 · cổng nghiệm thu cho các lỗi P0 và U11 trong docs/reports/p28/tong-hop.md. Mỗi ca khẳng định hành vi ĐÚNG mong muốn;
   lỗi chưa sửa thì ca đỏ, nên đánh dấu test.fail() (như it.fails trong tests/KNOWN_ISSUES.md). Sửa xong mã nào thì bỏ test.fail
   của ca đó, ca phải xanh. Riêng ca R14 không tái hiện được khi chạy 1 worker nên không có test.fail. Không ghi ảnh hay metrics.json.
   Chạy: npm run test:e2e:review -- tests/e2e/review/p28-gate.spec.ts */

// Chạy lần lượt trong một worker để đo khung hình U11 không bị các ca Electron chen tải; ca đỏ không bỏ qua ca sau (khác serial)
test.describe.configure({ mode: 'default' });

const MINE = 'Ghi chú của tôi (P28 gate)';
const REC_ENV = { TAWNY_WHISPER_BIN: 'off', TAWNY_HELPER: `${ROOT}/tests/e2e/electron/fake-helper.mjs` };

/** Mở lại app trên thư mục dữ liệu có sẵn, không qua launchApp (launchApp tạo thư mục mới và bỏ onboarding) */
async function reopen(userData: string, args: string[] = [], env: Record<string, string> = { TAWNY_WHISPER_BIN: 'off' }) {
  const app = await electron.launch({ args: ['--use-mock-keychain', ...args, ROOT], cwd: ROOT, env: { ...process.env, TAWNY_USER_DATA: userData, VITE_DEV_SERVER_URL: '', ...env } });
  await assertTempUserData(app);
  return { app, page: await app.firstWindow() };
}
const quiet = async (p: Promise<unknown>) => { await p.catch(() => {}); };

/** Thêm ghi chú MINE rồi làm hỏng khoá theo `kind`, đóng app, mở lại trên cùng dữ liệu */
async function corruptAndReopen(kind: 'cut' | 'no-templates' | 'no-settings') {
  const first = await launchApp();
  await first.page.locator('#view h1').first().waitFor({ timeout: 30_000 });
  await first.page.evaluate(({ k, kind, title }) => {
    const s = JSON.parse(localStorage.getItem(k) as string);
    s.notes.unshift({ ...s.notes[0], id: 'n-p28-gate', title });
    if (kind === 'no-templates') delete s.templates;
    if (kind === 'no-settings') delete s.settings;
    const json = JSON.stringify(s);
    localStorage.setItem(k, kind === 'cut' ? json.slice(0, -20) : json);
  }, { k: STORE_KEY, kind, title: MINE });
  await quiet(first.app.close());
  return { userData: first.userData, ...(await reopen(first.userData)) };
}
/** Mọi khoá localStorage có chứa ghi chú MINE (khoá chính hay bản sao lưu) */
const keysWithMine = (page: Page) => page.evaluate(title => Object.keys(localStorage).filter(k => (localStorage.getItem(k) || '').includes(title)), MINE);
const mainHasMine = (page: Page) => page.evaluate(({ k, title }) => {
  try { return JSON.parse(localStorage.getItem(k) as string).notes.some((n: any) => n.title === title); } catch { return false; }
}, { k: STORE_KEY, title: MINE });

/* ---------- D1 ---------- */
test('@p28-gate D1 JSON hỏng: mở lại vẫn còn ghi chú cũ (khoá chính hay bản sao lưu)', async () => {
  // P28: bỏ test.fail khi sửa D1
  test.fail();
  test.setTimeout(120_000);
  const { app, page, userData } = await corruptAndReopen('cut');
  try {
    await page.waitForTimeout(1500);
    expect(await keysWithMine(page)).not.toEqual([]);
  } finally { await quiet(app.close()); rmSync(userData, { recursive: true, force: true }); }
});

test('@p28-gate D1 thiếu templates: giữ ghi chú, bổ sung mẫu mặc định', async () => {
  // P28: bỏ test.fail khi sửa D1
  test.fail();
  test.setTimeout(120_000);
  const { app, page, userData } = await corruptAndReopen('no-templates');
  try {
    await expect(page.locator('#view h1').first()).toBeVisible({ timeout: 15_000 });
    expect(await mainHasMine(page)).toBe(true);
    expect(await page.evaluate(k => JSON.parse(localStorage.getItem(k) as string).templates?.length ?? 0, STORE_KEY)).toBeGreaterThan(0);
  } finally { await quiet(app.close()); rmSync(userData, { recursive: true, force: true }); }
});

/* ---------- D2 ---------- */
test('@p28-gate D2 thiếu settings: app mở được tới màn chính và giữ ghi chú', async () => {
  // P28: bỏ test.fail khi sửa D2
  test.fail();
  test.setTimeout(120_000);
  const { app, page, userData } = await corruptAndReopen('no-settings');
  try {
    await expect(page.locator('#view h1').first()).toBeVisible({ timeout: 15_000 });
    expect(await mainHasMine(page)).toBe(true);
  } finally { await quiet(app.close()); rmSync(userData, { recursive: true, force: true }); }
});

/* ---------- R14: thoát app khi đang ghi; R13: tắt ngang khi đang ghi ---------- */
/** Cho micro giả không cần hộp xin quyền; hộp "Tawny đang ghi âm" khi thoát chọn Vẫn đóng */
async function allowMedia(app: ElectronApplication, page: Page) {
  page.on('dialog', d => { d.accept().catch(() => {}); });
  await app.evaluate(({ dialog, session }) => {
    session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === 'media'));
    session.defaultSession.setPermissionCheckHandler((_wc, permission) => permission === 'media');
    dialog.showMessageBoxSync = () => 1;
  });
}
/** Mở app, ghi `sec` giây chỉ bằng micro giả, không hộp kiểm tra, không đếm ngược, không tự xử lý */
async function startRecording(sec: number) {
  const run = await launchApp({ args: FAKE_MEDIA_ARGS, env: REC_ENV });
  await allowMedia(run.app, run.page);
  await run.page.evaluate(k => {
    const s = JSON.parse(localStorage.getItem(k) as string);
    s.notes = s.notes.filter((n: any) => !n.calendar);
    s.settings.calendars = { google: false, outlook: false, macos: false };
    s.settings.autoEnhance = false;
    s.settings.privacy = { ...(s.settings.privacy || {}), cloudSpeech: 'never' };
    s.settings.recording = { ...(s.settings.recording || {}), source: 'mic', precheck: false, countdown: false };
    localStorage.setItem(k, JSON.stringify(s));
  }, STORE_KEY);
  await run.page.reload();
  await expect(run.page.locator('#view h1').first()).toBeVisible();
  const id = await recordFromHome(run.page, { precheck: false });
  await recordFor(run.page, sec);
  return { run, id };
}
/** Mở lại sau khi app tắt: bản ghi không mất nếu có hộp khôi phục, hoặc ghi chú đã có file ghi âm */
async function expectNotLost(userData: string, id: string) {
  const { app, page } = await reopen(userData, FAKE_MEDIA_ARGS, REC_ENV);
  try {
    await page.locator('#view h1').first().waitFor({ timeout: 30_000 }).catch(() => {});
    const shown = await expect(page.locator('#modal-root #modal-title')).toHaveText('Khôi phục bản ghi dang dở?', { timeout: 8000 }).then(() => true, () => false);
    const hasAudio = await page.evaluate(({ k, id }) => !!JSON.parse(localStorage.getItem(k) as string).notes.find((n: any) => n.id === id)?.audio, { k: STORE_KEY, id });
    expect(shown || hasAudio, `bản ghi ${id}: không có hộp khôi phục, ghi chú không có file`).toBe(true);
  } finally { await quiet(app.close()); }
}

test('@p28-gate R14 đang ghi, thoát app (⌘Q, Vẫn đóng) 3 lần: lần nào mở lại cũng còn bản ghi', async () => {
  // Không đánh dấu test.fail: chạy 1 worker thì giữ được bản ghi 12/12 lần, chỉ mất khi máy tải nặng (5/9 lần với 4 worker
  // song song ở p28-electron.spec.ts). Ca này chặn hồi quy; đỏ ở đây là R14 vừa tái hiện
  test.setTimeout(420_000);
  for (let i = 0; i < 3; i++) {
    const { run, id } = await startRecording(12);
    try {
      await quiet(run.app.close());
      await expectNotLost(run.userData, id);
    } finally { rmSync(run.userData, { recursive: true, force: true }); }
  }
});

test('@p28-gate R13 đang ghi, app bị tắt ngang (SIGKILL): mở lại có hộp khôi phục', async () => {
  // P28: bỏ test.fail khi sửa R13
  test.fail();
  test.setTimeout(180_000);
  const { run, id } = await startRecording(12);
  try {
    expect(await run.page.evaluate(k => localStorage.getItem(k), PENDING_KEY)).not.toBeNull();
    run.app.process().kill('SIGKILL');
    await new Promise(r => setTimeout(r, 1500));
    await expectNotLost(run.userData, id);
  } finally { rmSync(run.userData, { recursive: true, force: true }); }
});

/* ---------- U11: gõ tìm khi có 200 ghi chú (bản web) ---------- */
test('@p28-gate U11 gõ "họp" vào ô tìm với 200 ghi chú: khung hình lớn nhất ≤ 50 ms (trung vị 3 lần đo)', async ({ page }) => {
  // P28: bỏ test.fail khi sửa U11
  test.fail();
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/#/home');
  await page.waitForFunction(k => !!localStorage.getItem(k), STORE_KEY);
  await page.evaluate(k => {
    const s = JSON.parse(localStorage.getItem(k) as string);
    s.settings.onboarded = true;
    localStorage.setItem(k, JSON.stringify(s));
  }, STORE_KEY);
  expect((await page.evaluate(seedNotes, { k: STORE_KEY, count: 200 })).error).toBeNull();
  await page.reload();
  await expect(page.locator('#view h1').first()).toBeVisible();
  const dismiss = page.locator('[data-action="detect-dismiss"]');
  if (await dismiss.count()) await dismiss.first().click();

  const maxFrames: number[] = [];
  for (let i = 0; i < 3; i++) {
    await page.evaluate(() => { location.hash = '#/notes'; });
    const search = page.locator('#notes-search');
    await expect(search).toBeVisible();
    await search.fill('');
    await page.waitForTimeout(800);
    await page.evaluate(() => {
      const w = window as any; w.__frames = []; w.__on = true;
      let last = performance.now();
      const tick = (t: number) => { w.__frames.push(t - last); last = t; if (w.__on) requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
    });
    await search.click();
    await search.pressSequentially('họp', { delay: 150 });
    await page.waitForTimeout(800); // hết 220 ms chờ của ô tìm và lần vẽ lại
    const frames: number[] = await page.evaluate(() => { const w = window as any; w.__on = false; return w.__frames.slice(1); });
    maxFrames.push(Math.max(0, ...frames));
  }
  // In số đo ra output: ca test.fail đỏ đúng chỗ thì Playwright không in thông báo của expect
  note(`U11 khung hình lớn nhất mỗi lần đo: ${maxFrames.map(Math.round).join(', ')} ms; trung vị ${Math.round(median(maxFrames))} ms`);
  expect(median(maxFrames), `khung hình lớn nhất mỗi lần đo: ${maxFrames.map(Math.round).join(', ')} ms`).toBeLessThanOrEqual(50);
});
