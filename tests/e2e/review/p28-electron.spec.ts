import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { assertTempUserData, launchApp, ROOT, STORE_KEY, type Launched } from '../electron/launch';
import { around, GREEN, mark } from '../evidence/mark';
import { FAKE_MEDIA_ARGS, PENDING_KEY, recordFor, recordFromHome, watchModals, watchProcBar } from '../recording/helpers';
import { EVIDENCE, markBlank, markShot, median, note, putMetric, round, seedNotes } from './helpers';

/* P28 · thăm dò bản desktop (vỏ Electron, dist/ do webServer build sẵn). Mỗi số đo gộp vào docs/reports/p28/evidence/metrics.json
   theo key electron.*, ảnh vào docs/reports/p28/evidence/E<ca>-<tên>-<rộng>-sang.png.
   Chỉ khẳng định "chạy được tới cuối": lỗi thật của app ghi vào annotation (type p28) và log [P28], không làm test đỏ.
   (a) khởi động 5 lần tới màn chính; (b) 500 ghi chú: render Trang chủ, danh sách, gõ 50 ký tự; (c) JSON hỏng trong STORE_KEY;
   (d) ghi bằng micro giả + helper giả rồi đóng cửa sổ, thoát app, tắt ngang; mở lại xem bản ghi dở; (e) whisper-server giả lỗi/chậm.
   Chạy: npm run test:e2e:review -- tests/e2e/review/p28-electron.spec.ts */

// Đo thời gian: không chạy song song các ca trong file này
test.describe.configure({ mode: 'serial' });

const FAKE_HELPER = path.join(ROOT, 'tests', 'e2e', 'electron', 'fake-helper.mjs');
const BAD_WHISPER = path.join(import.meta.dirname, 'fake-whisper-bad.mjs');
const BASE_ENV = { TAWNY_WHISPER_BIN: 'off' };

type Opened = { app: ElectronApplication; page: Page; firstWindowMs: number; t0: number };
/** Mở lại app trên thư mục dữ liệu có sẵn (launchApp đã biên dịch electron/), không đụng tới dữ liệu */
async function reopen(userData: string, args: string[] = [], env: Record<string, string> = BASE_ENV): Promise<Opened> {
  const t0 = performance.now();
  const app = await electron.launch({ args: ['--use-mock-keychain', ...args, ROOT], cwd: ROOT, env: { ...process.env, TAWNY_USER_DATA: userData, VITE_DEV_SERVER_URL: '', ...env } });
  const page = await app.firstWindow();
  const firstWindowMs = performance.now() - t0;
  await assertTempUserData(app);
  return { app, page, firstWindowMs, t0 };
}
/** Cho micro giả không cần hộp xin quyền; hộp "Tawny đang ghi âm" khi thoát chọn Vẫn đóng */
async function allowMedia(app: ElectronApplication, page: Page) {
  page.on('dialog', d => { d.accept().catch(() => {}); });
  await app.evaluate(({ dialog, session }) => {
    session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === 'media'));
    session.defaultSession.setPermissionCheckHandler((_wc, permission) => permission === 'media');
    dialog.showMessageBoxSync = () => 1;
  });
}
/** Đọc state, sửa bằng `fn` (chạy trong Node), ghi lại rồi tải lại trang */
async function patchState(page: Page, fn: (s: any) => void) {
  const s = await page.evaluate(k => JSON.parse(localStorage.getItem(k) as string), STORE_KEY);
  fn(s);
  await page.evaluate(({ k, s }) => { localStorage.setItem(k, JSON.stringify(s)); }, { k: STORE_KEY, s });
  await page.reload();
  await expect(page.locator('#view h1').first()).toBeVisible();
}
const width = (page: Page) => page.evaluate(() => innerWidth).catch(() => 0);
const quiet = async (p: Promise<unknown>) => { await p.catch(() => {}); };

/* ---------- (a) khởi động ---------- */
test('@p28 (a) khởi động: từ launch tới màn chính, 5 lần, lấy trung vị', async () => {
  test.setTimeout(300_000);
  // Lần đầu: biên dịch electron/ và qua onboarding; các lần sau mở lại trên cùng dữ liệu, như người dùng mở app hằng ngày
  const first = await launchApp();
  const userData = first.userData;
  await first.app.close();
  const runs: Record<string, number | null>[] = [];
  try {
    for (let i = 0; i < 5; i++) {
      const { app, page, firstWindowMs, t0 } = await reopen(userData);
      try {
        await page.locator('#sidebar .nav-item[aria-current="page"]').first().waitFor({ timeout: 30_000 });
        await page.locator('#view h1').first().waitFor({ timeout: 30_000 });
        const mainScreenMs = performance.now() - t0;
        const nav = await page.evaluate(() => {
          const n = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
          const fcp = performance.getEntriesByName('first-contentful-paint')[0];
          return { dclMs: n ? n.domContentLoadedEventEnd : null, loadMs: n ? n.loadEventEnd : null, fcpMs: fcp ? fcp.startTime : null };
        });
        runs.push({ firstWindowMs: round(firstWindowMs), mainScreenMs: round(mainScreenMs), dclMs: round(nav.dclMs), loadMs: round(nav.loadMs), fcpMs: round(nav.fcpMs) });
      } finally { await quiet(app.close()); }
    }
  } finally { rmSync(userData, { recursive: true, force: true }); }
  const med = (k: string) => round(median(runs.map(r => r[k] as number)));
  const result = { runs, median: { firstWindowMs: med('firstWindowMs'), mainScreenMs: med('mainScreenMs'), dclMs: med('dclMs'), fcpMs: med('fcpMs') }, thresholdMs: 2000, workers: test.info().config.workers };
  putMetric('electron.a.startup', result);
  note(`trung vị launch → màn chính: ${result.median.mainScreenMs} ms (ngưỡng 2000 ms)`);
  if ((result.median.mainScreenMs ?? 0) > 2000) note('vượt ngưỡng khởi động 2 giây');
  expect(runs).toHaveLength(5);
});

/* ---------- (b) 500 ghi chú ---------- */
test('@p28 (b) 500 ghi chú: render Trang chủ, danh sách ghi chú, gõ 50 ký tự vào ô ghi chú tay', async () => {
  test.setTimeout(180_000);
  const run = await launchApp();
  try {
    const { page } = run;
    const seeded = await page.evaluate(seedNotes, { k: STORE_KEY, count: 500 });
    if (seeded.error) note(`localStorage không nhận 500 ghi chú (${seeded.chars} ký tự): ${seeded.error}; đo trên dữ liệu đang có`);
    const stored = await page.evaluate(k => JSON.parse(localStorage.getItem(k) as string).notes.length, STORE_KEY);

    const tReload = performance.now();
    await page.reload();
    await page.locator('#view h1').first().waitFor({ timeout: 60_000 });
    const reloadToHomeMs = performance.now() - tReload;
    const nav = await page.evaluate(() => {
      const n = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
      const fcp = performance.getEntriesByName('first-contentful-paint')[0];
      return { dclMs: n ? n.domContentLoadedEventEnd : null, fcpMs: fcp ? fcp.startTime : null };
    });
    const dismiss = page.locator('[data-action="detect-dismiss"]');
    if (await dismiss.count()) await dismiss.first().click();

    // Đổi route rồi chờ tới khi `sel` có trong DOM và trình duyệt vẽ xong khung kế tiếp
    const routeMs = (hash: string, sel: string) => page.evaluate(async ({ hash, sel }) => {
      const frame = () => new Promise(r => requestAnimationFrame(() => r(null)));
      const t0 = performance.now();
      location.hash = hash;
      while (!document.querySelector(sel) && performance.now() - t0 < 15_000) await frame();
      const domMs = performance.now() - t0;
      await frame(); await new Promise(r => setTimeout(r));
      return { domMs, paintedMs: performance.now() - t0, rows: document.querySelectorAll('#view .note-row').length };
    }, { hash, sel });
    const notesRuns = []; const homeRuns = [];
    for (let i = 0; i < 3; i++) {
      notesRuns.push(await routeMs('#/notes', '#notes-title'));
      homeRuns.push(await routeMs('#/home', '.hero'));
    }

    // Gõ 50 ký tự: (1) trong trang, mỗi ký tự một sự kiện input như khi gõ, đo thời gian xử lý đồng bộ (gồm save());
    // (2) gõ thật bằng bàn phím của Playwright, đo từ keydown tới khi app xử lý xong input
    await page.evaluate(() => { location.hash = '#/note/n-p28-0'; });
    const area = page.locator('#notes-area');
    const hasArea = await area.waitFor({ state: 'visible', timeout: 10_000 }).then(() => true, () => false);
    let typing: Record<string, unknown> = { skipped: 'không thấy #notes-area' };
    if (hasArea) {
      const text = Array.from('Chốt phương án hai và gửi kế hoạch chi tiết cho cả nhóm.').slice(0, 50).join('');
      const synthetic = await page.evaluate(async text => {
        const el = document.querySelector('#notes-area') as HTMLTextAreaElement; el.focus(); el.setSelectionRange(el.value.length, el.value.length);
        const per: number[] = []; const tAll = performance.now();
        for (const ch of Array.from(text)) {
          const t = performance.now();
          el.value += ch;
          el.dispatchEvent(new InputEvent('input', { bubbles: true, data: ch, inputType: 'insertText' }));
          per.push(performance.now() - t);
        }
        const syncMs = performance.now() - tAll;
        await new Promise(r => requestAnimationFrame(() => setTimeout(r)));
        return { per, syncMs, totalMs: performance.now() - tAll };
      }, text);
      await page.evaluate(() => {
        const w = window as any; w.__kd = 0; w.__keys = [];
        window.addEventListener('keydown', () => { w.__kd = performance.now(); }, true);
        // Nghe ở window (sau listener input của app ở document): thời điểm app xử lý xong
        window.addEventListener('input', () => { if (w.__kd) w.__keys.push(performance.now() - w.__kd); });
      });
      const tType = performance.now();
      await area.press('End');
      await page.keyboard.type(text);
      const keyboardWallMs = performance.now() - tType;
      const keys: number[] = await page.evaluate(() => (window as any).__keys);
      // Ô ghi chú tay lưu gộp sau khi ngừng gõ khoảng 400 ms (#71): chờ tối đa 3 giây
      const saved = await page.waitForFunction(({ k, tail }) => {
        const n = JSON.parse(localStorage.getItem(k) as string).notes.find((x: any) => x.id === 'n-p28-0');
        return !!n && n.raw.endsWith(tail);
      }, { k: STORE_KEY, tail: text }, { timeout: 3000 }).then(() => true, () => false);
      typing = {
        chars: Array.from(text).length,
        syntheticPerKeyMedianMs: round(median(synthetic.per)), syntheticPerKeyMaxMs: round(Math.max(...synthetic.per)), syntheticSyncTotalMs: round(synthetic.syncMs), syntheticTotalMs: round(synthetic.totalMs),
        keyboardPerKeyMedianMs: round(median(keys)), keyboardPerKeyMaxMs: round(Math.max(0, ...keys)), keyboardWallMs: round(keyboardWallMs), savedToStorage: saved,
        thresholdPerKeyMs: 8,
      };
      if ((typing.syntheticPerKeyMedianMs as number) > 8) note(`gõ ô ghi chú tay với ${stored} ghi chú: ${typing.syntheticPerKeyMedianMs} ms mỗi phím (ngưỡng 8 ms)`);
      if (!saved) note('sau khi gõ, localStorage không có chữ vừa gõ (lưu hỏng hoặc đầy)');
    } else note('không mở được ghi chú n-p28-0 để gõ');

    const med = (xs: { domMs: number; paintedMs: number }[]) => ({ domMs: round(median(xs.map(x => x.domMs))), paintedMs: round(median(xs.map(x => x.paintedMs))) });
    const result = {
      requested: 500, stored, jsonChars: seeded.chars, storeError: seeded.error,
      reloadToHomeMs: round(reloadToHomeMs), dclMs: round(nav.dclMs), fcpMs: round(nav.fcpMs),
      notesList: { ...med(notesRuns), rows: notesRuns[0]?.rows ?? 0, runs: notesRuns.map(r => round(r.paintedMs)) },
      home: { ...med(homeRuns), runs: homeRuns.map(r => round(r.paintedMs)) },
      typing,
    };
    putMetric('electron.b.notes500', result);
    note(`${stored} ghi chú: tải lại tới Trang chủ ${result.reloadToHomeMs} ms, danh sách ${result.notesList.paintedMs} ms, Trang chủ ${result.home.paintedMs} ms`);
    expect(stored).toBeGreaterThan(0);
  } finally { await run.close().catch(() => {}); }
});

/* ---------- (c) JSON hỏng ---------- */
test('@p28 (c) mở app với dữ liệu hỏng trong STORE_KEY: JSON bị cắt, thiếu settings', async () => {
  test.setTimeout(180_000);
  const first = await launchApp();
  const userData = first.userData;
  await first.app.close();
  const cases: Record<string, unknown>[] = [];
  try {
    for (const [kind, label] of [['cut', 'json-hong'], ['no-settings', 'thieu-settings']] as const) {
      // Ghi dữ liệu hỏng lúc app đang mở rồi thoát (app không lưu khi thoát), mở lại như người dùng
      const w = await reopen(userData);
      await w.page.locator('#view h1').first().waitFor({ timeout: 30_000 }).catch(() => {});
      const before = await w.page.evaluate(({ k, kind }) => {
        const s = JSON.parse(localStorage.getItem(k) as string);
        s.notes.unshift({ ...s.notes[0], id: 'n-p28-mine', title: 'Ghi chú của tôi (P28)' });
        if (s.settings) s.settings.name = 'Người thử P28';
        const full = JSON.stringify(s);
        if (kind === 'cut') localStorage.setItem(k, full.slice(0, -20));
        else { delete s.settings; localStorage.setItem(k, JSON.stringify(s)); }
        return { chars: full.length, notes: s.notes.length };
      }, { k: STORE_KEY, kind });
      await quiet(w.app.close());

      const { app, page } = await reopen(userData);
      const errors: string[] = [];
      page.on('pageerror', e => errors.push(e.message));
      page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
      try {
        const h1 = await page.locator('#view h1, .onboarding h1, h1').first().waitFor({ timeout: 8000 }).then(() => true, () => false);
        await page.waitForTimeout(1000);
        const after = await page.evaluate(k => {
          const raw = localStorage.getItem(k) || '';
          let parsed: any = null; try { parsed = JSON.parse(raw); } catch { parsed = null; }
          return {
            parses: !!parsed, notes: parsed?.notes?.length ?? null, keptMine: !!parsed?.notes?.some((n: any) => n.id === 'n-p28-mine'),
            name: parsed?.settings?.name ?? null, onboarded: parsed?.settings?.onboarded ?? null,
            keys: Object.keys(localStorage), h1: document.querySelector('h1')?.textContent?.trim() || null,
            bodyText: (document.body.innerText || '').trim().slice(0, 120),
          };
        }, STORE_KEY);
        const shot = `Ec-${label}-${await width(page)}-sang.png`;
        // D1 mở ra màn chào: khoanh cả khối chào, nhãn nằm trên (khoảng trống dưới linh vật) để không đè phụ đề
        if (h1) await markShot(page, shot, [kind === 'cut'
          ? { el: page.locator('.onboard-card .od-stack').first(), text: 'D1 · JSON hỏng: mở như người mới, dữ liệu cũ bị thay' }
          : { el: page.locator('h1'), text: 'D2 · thiếu settings', below: true }]);
        else await markBlank(page, shot, kind === 'cut' ? 'D1 · JSON hỏng: trắng màn' : 'D2 · thiếu settings: trắng màn, app không mở được');
        const behavior = !h1 ? 'trắng màn (không có tiêu đề nào)' : after.keptMine ? 'giữ được ghi chú của người dùng' : `mất ghi chú của người dùng, đang hiện "${after.h1}"`;
        note(`${label}: ${behavior}; khoá còn: ${after.keys.join(', ')}`);
        cases.push({ kind, before, rendered: h1, after, errors: errors.slice(0, 5), behavior, shot });
      } finally { await quiet(app.close()); }
    }
  } finally { rmSync(userData, { recursive: true, force: true }); }
  putMetric('electron.c.corruptStore', { cases });
  expect(cases).toHaveLength(2);
});

/* ---------- (d) bản ghi dở khi đóng cửa sổ, thoát app, tắt ngang ---------- */
const REC_ENV = { TAWNY_WHISPER_BIN: 'off', TAWNY_HELPER: FAKE_HELPER };
/** Không có lịch họp chen thẻ, không hỏi gửi âm thanh lên Google, ghi ngay không hộp kiểm tra và đếm ngược */
const recSettings = (source: string, autoEnhance: boolean) => (s: any) => {
  s.notes = s.notes.filter((n: any) => !n.calendar);
  s.settings.calendars = { google: false, outlook: false, macos: false };
  s.settings.autoEnhance = autoEnhance;
  s.settings.privacy = { ...(s.settings.privacy || {}), cloudSpeech: 'never' };
  s.settings.recording = { ...(s.settings.recording || {}), source, precheck: false, countdown: false };
};

/** Mở app, bắt đầu ghi bằng micro giả (+ âm thanh máy qua helper giả), ghi `sec` giây (bản lưu tạm chép 5 giây một lần) */
async function startRecording(sec: number) {
  const run = await launchApp({ args: FAKE_MEDIA_ARGS, env: REC_ENV });
  await allowMedia(run.app, run.page);
  await patchState(run.page, recSettings('mic-tab', false));
  let id = '';
  try { id = await recordFromHome(run.page, { precheck: false }); } catch {
    note('không bắt đầu ghi được với nguồn Micro + máy (helper giả): thử lại chỉ micro');
    await patchState(run.page, recSettings('mic', false));
    id = await recordFromHome(run.page, { precheck: false });
  }
  await recordFor(run.page, sec);
  const pending = await run.page.evaluate(k => localStorage.getItem(k), PENDING_KEY);
  return { run, id, pendingBefore: pending ? JSON.parse(pending) : null };
}
/** Mở lại app trên cùng dữ liệu: có hộp Khôi phục bản ghi dang dở không, bấm Khôi phục thì ghi chú có file không */
async function checkRecovery(userData: string, id: string, label: string) {
  const { app, page } = await reopen(userData, FAKE_MEDIA_ARGS, REC_ENV);
  try {
    await page.locator('#view h1').first().waitFor({ timeout: 30_000 }).catch(() => {});
    const title = page.locator('#modal-root #modal-title');
    const shown = await expect(title).toHaveText('Khôi phục bản ghi dang dở?', { timeout: 8000 }).then(() => true, () => false);
    const state = await page.evaluate(async ({ k, pk, id }) => {
      const parts: string[] = await new Promise(res => {
        const r = indexedDB.open('tawny-audio');
        r.onerror = () => res([]);
        r.onsuccess = () => {
          const db = r.result;
          if (!db.objectStoreNames.contains('clips')) { db.close(); res([]); return; }
          const q = db.transaction('clips').objectStore('clips').getAllKeys();
          q.onsuccess = () => { res((q.result as IDBValidKey[]).map(String).filter(x => x.startsWith('pending'))); db.close(); };
          q.onerror = () => { res([]); db.close(); };
        };
      });
      const n = JSON.parse(localStorage.getItem(k) as string).notes.find((x: any) => x.id === id);
      return { pendingMeta: localStorage.getItem(pk), pendingParts: parts, noteExists: !!n, noteAudio: n?.audio ? { size: n.audio.size, duration: n.audio.duration } : null };
    }, { k: STORE_KEY, pk: PENDING_KEY, id });
    const modalText = shown ? (await page.locator('#modal-root .modal').innerText()).replace(/\s+/g, ' ').trim() : null;
    const shot = `Ed-${label}-${await width(page)}-sang.png`;
    // Có hộp: lần này đạt, khoanh xanh, nhãn dưới hộp để không đè nút ở hero. Không có hộp: khoanh đỏ thẻ ghi chú ở Trang chủ (nhãn Trống)
    await markShot(page, shot, [shown
      ? { el: page.locator('#modal-root .modal'), text: `${label}: có hộp khôi phục, lần này đạt`, color: GREEN, below: true }
      : { el: page.locator('#view .meeting-card').first(), text: `${label}: không có hộp khôi phục, ghi chú không có file (${state.pendingParts.length ? `${state.pendingParts.length} mẩu tạm còn trong IndexedDB` : 'mẩu tạm đã bị xoá'})` }]);
    let recovered: unknown = null;
    if (shown) {
      await page.locator('[data-action="recover-save"]').click();
      await page.waitForTimeout(1500);
      recovered = await page.evaluate(({ k, id }) => {
        const notes = JSON.parse(localStorage.getItem(k) as string).notes;
        const n = notes.find((x: any) => x.id === id) || notes[0];
        return { noteId: n?.id, audio: n?.audio ? { size: n.audio.size, duration: n.audio.duration } : null, toast: document.querySelector('#toast-root')?.textContent?.trim() || '' };
      }, { k: STORE_KEY, id });
    }
    return { recoveryShown: shown, modalText, ...state, recovered, shot };
  } finally { await quiet(app.close()); }
}

test('@p28 (d1) đang ghi, đóng cửa sổ chính: app còn ghi không, mở lại cửa sổ thấy gì', async () => {
  test.setTimeout(180_000);
  const { run, id, pendingBefore } = await startRecording(8);
  try {
    const { app, page } = run;
    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows().find(w => { try { return new URL(w.webContents.getURL()).pathname.endsWith('index.html'); } catch { return false; } })?.close();
    });
    await page.waitForTimeout(4000);
    const hidden = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().filter(w => !w.isDestroyed()).map(w => ({ visible: w.isVisible() })));
    await app.evaluate(({ app }) => { app.emit('activate'); });
    await page.waitForTimeout(1000);
    const stillRecording = await page.locator('[data-action="rec-stop"]').first().isVisible().catch(() => false);
    const timer = await page.locator('[data-rec-timer]').first().textContent().catch(() => null);
    const shot = `Ed-dong-cua-so-${await width(page)}-sang.png`;
    // Vẫn ghi là hành vi đúng: khung xanh "đạt" như ca S… của p28-shots, không khoanh đỏ như lỗi
    if (stillRecording) {
      const stop = page.locator('[data-action="rec-stop"]').first();
      await stop.scrollIntoViewIfNeeded().catch(() => {});
      await mark(page, [await around(stop, GREEN, `Đóng cửa sổ: vẫn ghi (${timer}), đạt`)]);
      mkdirSync(EVIDENCE, { recursive: true });
      await page.screenshot({ path: path.join(EVIDENCE, shot), caret: 'hide' });
    } else await markShot(page, shot, [{ el: page.locator('#view h1'), text: 'Đóng cửa sổ: đã dừng ghi' }]);
    note(`đóng cửa sổ chính khi đang ghi: ${stillRecording ? `vẫn ghi, đồng hồ ${timer}` : 'không còn ghi'}`);
    putMetric('electron.d1.closeWindow', { platform: process.platform, noteId: id, pendingBefore, windowsAfterClose: hidden, stillRecording, timer });
  } finally { await run.close().catch(() => {}); }
});

test('@p28 (d2) đang ghi, thoát app (⌘Q, chọn Vẫn đóng): mở lại có khôi phục bản ghi dở không', async () => {
  test.setTimeout(180_000);
  const { run, id, pendingBefore } = await startRecording(12);
  try {
    await quiet(run.app.close());
    const r = await checkRecovery(run.userData, id, 'thoat-app');
    note(`thoát app khi đang ghi rồi mở lại: ${r.recoveryShown ? 'có hộp khôi phục' : r.noteAudio ? 'không có hộp, ghi chú đã có file' : 'không khôi phục được, mất bản ghi'}`);
    putMetric('electron.d2.quitApp', { noteId: id, pendingBefore, ...r });
  } finally { rmSync(run.userData, { recursive: true, force: true }); }
});

test('@p28 (d3) đang ghi, app bị tắt ngang (SIGKILL): mở lại có khôi phục bản ghi dở không', async () => {
  test.setTimeout(180_000);
  const { run, id, pendingBefore } = await startRecording(12);
  try {
    run.app.process().kill('SIGKILL');
    await new Promise(r => setTimeout(r, 1500));
    const r = await checkRecovery(run.userData, id, 'tat-ngang');
    note(`tắt ngang khi đang ghi rồi mở lại: ${r.recoveryShown ? 'có hộp khôi phục' : 'không khôi phục được, mất bản ghi'}; meta trước khi tắt: ${pendingBefore ? `${pendingBefore.parts} mẩu, ${pendingBefore.seconds} giây` : 'chưa có'}`);
    putMetric('electron.d3.killApp', { noteId: id, pendingBefore, ...r });
  } finally { rmSync(run.userData, { recursive: true, force: true }); }
});

/* ---------- (e) whisper-server giả lỗi hoặc chậm ---------- */
for (const mode of ['error', 'slow'] as const) {
  test(`@p28 (e) whisper-server giả ${mode === 'error' ? 'trả lỗi 500' : 'không trả lời'}: giao diện báo gì sau khi dừng ghi`, async () => {
    test.setTimeout(180_000);
    const tmp = mkdtempSync(path.join(tmpdir(), 'tawny-p28-whisper-'));
    const bin = path.join(tmp, 'whisper-server');
    writeFileSync(bin, `#!/bin/sh\nexec "${process.execPath}" "${BAD_WHISPER}" "$@"\n`, { mode: 0o755 });
    const model = path.join(tmp, 'ggml-test.bin');
    writeFileSync(model, 'fake model');
    let run: Launched | null = null;
    try {
      run = await launchApp({ args: FAKE_MEDIA_ARGS, env: { TAWNY_WHISPER_BIN: bin, TAWNY_WHISPER_MODEL: model, FAKE_WHISPER_MODE: mode, FAKE_WHISPER_DELAY_MS: '120000' } });
      const { app, page } = run;
      await allowMedia(app, page);
      // Tự xử lý sau khi ghi (mặc định), chưa chọn model tóm tắt như người mới
      await patchState(page, recSettings('mic', true));
      const id = await recordFromHome(page, { precheck: false });
      await recordFor(page, 3);
      await watchModals(page);
      await watchProcBar(page);
      await page.evaluate(() => {
        const w = window as any; w.__toasts = [];
        new MutationObserver(() => document.querySelectorAll('#toast-root .toast').forEach(t => { const s = (t.textContent || '').trim(); if (s && !w.__toasts.includes(s)) w.__toasts.push(s); }))
          .observe(document.getElementById('toast-root') as HTMLElement, { childList: true, subtree: true, characterData: true });
      });
      const tStop = performance.now();
      await page.locator('[data-action="rec-stop"]').first().click();
      // Chờ tới 20 giây cho tới khi có hộp hay toast báo và thanh xử lý đã tắt
      const reported = await page.waitForFunction(() => { const w = window as any; return (w.__modals?.length || 0) + (w.__toasts?.length || 0) > 0 && !document.querySelector('#recbar-root .recbar.is-proc'); }, null, { timeout: 20_000 }).then(() => true, () => false);
      const afterMs = performance.now() - tStop;
      const ui = await page.evaluate(() => {
        const w = window as any;
        const bar = document.querySelector('#recbar-root .recbar.is-proc') as HTMLElement | null;
        return {
          modals: w.__modals as string[], toasts: w.__toasts as string[], stages: w.__stages as string[],
          procBar: bar ? bar.innerText.replace(/\s+/g, ' ').trim() : null,
          procBarButtons: bar ? Array.from(bar.querySelectorAll('button')).map(b => (b.textContent || b.getAttribute('aria-label') || '').trim()) : [],
          modalText: (document.querySelector('#modal-root .modal') as HTMLElement | null)?.innerText.replace(/\s+/g, ' ').trim() || null,
        };
      });
      const n = await page.evaluate(({ k, id }) => { const x = JSON.parse(localStorage.getItem(k) as string).notes.find((y: any) => y.id === id); return x ? { tsource: x.tsource, lines: x.transcript.length, audio: !!x.audio } : null; }, { k: STORE_KEY, id });
      const target = ui.modalText ? '#modal-root .modal' : ui.procBar ? '#recbar-root .recbar' : '#toast-root';
      const shot = `Ee-whisper-${mode}-${await width(page)}-sang.png`;
      await markShot(page, shot, [{ el: page.locator(target), text: mode === 'error' ? 'whisper lỗi 500: app báo thế này' : `whisper không trả lời sau ${Math.round(afterMs / 1000)} giây` }]);
      if (mode === 'slow' && ui.procBar && !ui.procBarButtons.length) note('whisper treo: thanh xử lý không có nút huỷ, không có hạn chờ');
      if (mode === 'error' && !reported) note('whisper lỗi 500: sau 20 giây chưa có báo lỗi rõ ràng');
      note(`hộp: ${ui.modals.join(' | ') || 'không'}; toast: ${ui.toasts.join(' | ') || 'không'}; giai đoạn: ${(ui.stages || []).join(' → ') || 'không'}`);
      putMetric(`electron.e.whisper-${mode}`, { reported, observedMs: round(afterMs), ...ui, note: n, shot });
      expect(n).not.toBeNull();
    } finally {
      await run?.close().catch(() => {});
      rmSync(tmp, { recursive: true, force: true });
    }
  });
}
