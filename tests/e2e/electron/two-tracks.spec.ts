import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { currentNoteId, FAKE_MEDIA_ARGS, noteOf, recordFor, settingsOf, waitRecording } from '../recording/helpers';
import { launchApp, removeTempDir, STORE_KEY, type Launched } from './launch';

/* #284, #285: bản desktop ghi hai kênh mặc định. Helper giả (fake-helper.mjs) đọc trạng thái quyền và tiếng từ FAKE_SYSAUDIO_FILE,
   nên test đổi quyền giữa chừng mà không đụng quyền thật của macOS. shell.openExternal bị thay để không mở Cài đặt hệ thống. */
test.describe.configure({ mode: 'serial' });
test.skip(process.platform !== 'darwin', 'quyền thu âm thanh hệ thống chỉ có trên macOS');

const tmp = mkdtempSync(path.join(tmpdir(), 'tawny-two-tracks-'));
const stateFile = path.join(tmp, 'sysaudio');
type Mode = 'granted' | 'prompt' | 'permission' | 'silent' | 'tone';
const setMode = (m: Mode) => writeFileSync(stateFile, m);
let run: Launched | null = null;

async function open(mode: Mode, env: Record<string, string> = {}, settings: Record<string, unknown> = {}) {
  setMode(mode);
  run = await launchApp({ defaultSource: true, args: FAKE_MEDIA_ARGS, env: { TAWNY_HELPER: path.join(import.meta.dirname, 'fake-helper.mjs'), FAKE_SYSAUDIO_FILE: stateFile, ...env } });
  const { app, page } = run;
  await app.evaluate(({ dialog, session, shell }) => {
    session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === 'media'));
    session.defaultSession.setPermissionCheckHandler((_wc, permission) => permission === 'media');
    dialog.showMessageBoxSync = () => 1;
    const g = globalThis as any; g.__opened = []; shell.openExternal = async (u: string) => { g.__opened.push(u); };
  });
  await page.evaluate(([k, more]) => {
    const s = JSON.parse(localStorage.getItem(k as string) as string); Object.assign(s.settings, more);
    s.settings.autoEnhance = false; s.settings.recording = { ...(s.settings.recording || {}), countdown: false, precheck: false };
    localStorage.setItem(k as string, JSON.stringify(s));
  }, [STORE_KEY, settings] as const);
  await page.reload();
  await expect(page.locator('#view h1').first()).toBeVisible();
  return run;
}
const opened = () => run!.app.evaluate(() => (globalThis as any).__opened as string[]);
const PANE = 'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture';
const newRec = (page: Page) => page.locator('[data-action="new-rec"]').first().click();
/** Dòng "Chỉ ghi giọng bạn" của màn đang ghi, và nhãn người đang nói (#329) */
const solo = (page: Page) => page.locator('.rl-solo');
const label = (page: Page) => page.locator('#rl-label');
const title = (page: Page) => page.locator('.modal #modal-title');
/** Vạch cao nhất của thanh mức âm lúc này */
const peak = (page: Page, sel: string) => page.locator(sel + ' i').evaluateAll(els => Math.max(...els.map(e => +(/scaleY\(([\d.]+)/.exec((e as HTMLElement).style.transform)?.[1] || 0))));
async function stop(page: Page, id: string) {
  await page.locator('[data-action="rec-stop"]').first().click();
  await expect.poll(async () => (await noteOf(page, id)).audio?.size || 0, { timeout: 15_000 }).toBeGreaterThan(0);
  return (await noteOf(page, id)).audio;
}

test.afterEach(async () => { await run?.close().catch(() => {}); run = null; });
test.afterAll(() => { removeTempDir(tmp); });

test('cài mới: nguồn micro và âm thanh máy; lần Ghi âm đầu xin quyền, bật xong quay lại thì ghi hai kênh, không mở lại app', async () => {
  test.setTimeout(90_000);
  const { app, page } = await open('permission');
  const pid = app.process().pid;
  await newRec(page);
  await expect(title(page)).toHaveText('Record the other people too');
  expect((await settingsOf(page)).recording.source).toBe('mic-tab');
  const foot = page.locator('.modal-foot button');
  await expect(foot).toHaveText(['Record only my voice', 'Open Settings']);
  await expect(page.locator('[data-sys-status]')).toHaveText('Not on');
  await page.locator('.modal [data-action="sys-open-settings"]').click();
  await expect.poll(opened).toEqual([PANE]);

  setMode('granted');
  await page.evaluate(() => { window.dispatchEvent(new Event('focus')); });
  await expect(page.locator('[data-sys-status]')).toHaveText('On', { timeout: 2000 });
  await expect(foot).toHaveText(['Start recording']);
  await expect(page.locator('.sys-sheet .is-sys')).not.toHaveClass(/is-quiet/);
  expect(await app.evaluate(() => process.pid)).toBe(pid);

  await foot.click();
  await waitRecording(page);
  await expect(solo(page)).toHaveCount(0);
  // Helper giả phát sóng sin đều: nhãn có người khác
  await expect(label(page)).toContainText(/others/i);
  await recordFor(page, 2);
  const audio = await stop(page, await currentNoteId(page));
  expect(audio.channels).toBe('mic+system'); expect(audio.micOnly).toBeUndefined();
});

test('#287 lời thoại trực tiếp chép riêng Bạn và Người khác; đổi ngôn ngữ của người khác giữa chừng không đụng tới Bạn', async () => {
  test.setTimeout(120_000);
  const bin = path.join(tmp, 'whisper-server'); const model = path.join(tmp, 'ggml-test.bin'); const file = path.join(tmp, 'calls');
  writeFileSync(bin, `#!/bin/sh\nexec "${process.execPath}" "${path.join(import.meta.dirname, 'fake-whisper-server.mjs')}" "$@"\n`, { mode: 0o755 }); writeFileSync(model, 'fake model'); writeFileSync(file, '');
  const calls = () => readFileSync(file, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)).filter(c => c.format === 'verbose_json' && c.file !== 'tawny-warmup.wav');
  // Sóng sin của kênh máy không có khoảng nghỉ: đoạn bị cắt ở 7,5 giây và app bỏ chữ cuối, nên chỉ so bốn chữ đầu
  const { page } = await open('granted', { TAWNY_WHISPER_BIN: bin, TAWNY_WHISPER_MODEL: model, FAKE_WHISPER_CALLS: file, FAKE_WHISPER_TRACKS: '1' }, { language: 'vi', languageFollowsUi: false });
  await newRec(page); await waitRecording(page);
  const id = await currentNoteId(page); const who = async () => new Set(((await noteOf(page, id)).transcript || []).map((l: any) => `${l[0]}: ${l[1].split(' ').slice(0, 4).join(' ')}`));
  await expect.poll(who, { timeout: 40_000 }).toEqual(new Set(['me: Xin chào mọi người,', 'spk2: Hôm nay mình chốt']));
  expect(new Set(calls().map(c => c.lang))).toEqual(new Set(['vi']));
  // Câu đang hiện có màu và tên của người nói câu đó, ở màn đang ghi và ở cửa sổ nổi (#328, #329). Câu nào của ai: xem fake-whisper-server.mjs
  const fits = (r: (string | null | undefined)[]) => expect([['me', 'You', 'Xin chào'], ['them', 'Others', 'Hôm nay']]).toContainEqual([r[0], r[1], r[2]!.slice(0, 8).trim()]);
  /** Người nói, tên và chữ của từng phần tử khớp row (một câu trước, hay vùng câu đang hiện) */
  const said = (p: Page, row: string, by: string, text: string) => p.locator(row).evaluateAll((els, [b, x]) => els.map(e => [(e as HTMLElement).dataset.voice || /is-(me|them)/.exec(e.className)?.[1], e.querySelector(b!)?.textContent, e.querySelector(x!)?.textContent]), [by, text]);
  const both = async (p: Page, row: string, by: string, text: string) => { const all = await said(p, row, by, text); all.forEach(fits); return new Set(all.map(x => x[0])).size; };
  await expect.poll(() => both(page, '#transcript-list .t-line', '.t-spk strong', '.t-text'), { timeout: 30_000 }).toBe(2); await both(page, '.editor.rl', '.rl-who', '.rl-say');
  await run!.app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows().find(x => x.webContents.getURL().includes('/index.html'))!.close(); });
  const popup = () => run!.app.windows().find(p => p.url().endsWith('popup.html')); await expect.poll(() => !!popup()).toBe(true); const pop = popup()!; await expect(pop.locator('[data-by] strong')).toBeVisible({ timeout: 15_000 });
  // Câu đang hiện và các câu trước ở tấm cao, gộp lại phải có cả hai người
  await both(pop, '[data-area]', '[data-by] strong', '[data-say]'); await pop.locator('[data-grip]').click(); await expect.poll(async () => { const now = await said(pop, '[data-area]', '[data-by] strong', '[data-say]'); const old = await said(pop, '.s-line', '.s-at strong', ':scope > :last-child'); [...now, ...old].forEach(fits); return new Set([...now, ...old].map(x => x[0])).size; }, { timeout: 30_000 }).toBe(2);
  await run!.app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows().find(x => x.webContents.getURL().includes('/index.html'))!; w.showInactive(); w.emit('focus'); });

  await page.getByRole('button', { name: 'Take a screenshot or change language' }).click();
  const item = page.getByRole('menuitem', { name: "Others' language" }); await expect(item).toContainText('Vietnamese'); await item.click();
  await page.getByRole('menuitemradio', { name: 'English' }).click();
  const before = calls().length;
  const later = () => calls().slice(before);
  await expect.poll(() => later().some(c => c.track === 'them' && c.lang === 'en') && later().some(c => c.track === 'me'), { timeout: 40_000 }).toBe(true);
  expect(later().filter(c => c.track === 'me').every(c => c.lang === 'vi')).toBe(true);
  const times = (await noteOf(page, id)).transcript.map((l: any) => l[2]); expect(times).toEqual([...times].sort((a: number, b: number) => a - b));
  await stop(page, id);
  expect((await noteOf(page, id)).trackLang.them.at(-1).lang).toBe('en');
});

test('#363 cài đặt mặc định, máy tiếng Anh, người khác nói tiếng Việt: app tự nhận tiếng của họ, Bạn vẫn theo ngôn ngữ app; ghi chú ghi cả hai', async () => {
  test.setTimeout(120_000);
  const bin = path.join(tmp, 'whisper-server'); const model = path.join(tmp, 'ggml-test.bin'); const file = path.join(tmp, 'calls-default');
  writeFileSync(bin, `#!/bin/sh\nexec "${process.execPath}" "${path.join(import.meta.dirname, 'fake-whisper-server.mjs')}" "$@"\n`, { mode: 0o755 }); writeFileSync(model, 'fake model'); writeFileSync(file, '');
  const langs = (track: string) => readFileSync(file, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)).filter(c => c.format === 'verbose_json' && c.file !== 'tawny-warmup.wav' && c.track === track).map(c => c.lang);
  const { page } = await open('granted', { TAWNY_WHISPER_BIN: bin, TAWNY_WHISPER_MODEL: model, FAKE_WHISPER_CALLS: file, FAKE_WHISPER_TRACKS: '1', FAKE_WHISPER_HEARS: 'me=en,them=vi' });
  expect(await settingsOf(page)).toMatchObject({ language: 'en', languageFollowsUi: true });
  await newRec(page); await waitRecording(page); const id = await currentNoteId(page);
  // Đoạn đầu được gửi bằng ngôn ngữ app, nghe ra tiếng Việt thì gửi lại; các đoạn sau gửi thẳng
  await expect.poll(() => langs('them').slice(0, 3), { timeout: 40_000 }).toEqual(['en', 'vi', 'vi']);
  await expect.poll(() => langs('me').length, { timeout: 40_000 }).toBeGreaterThan(0);
  const plus = page.getByRole('button', { name: 'Take a screenshot or change language' }); await plus.click();
  await expect(page.getByRole('menuitem', { name: "Others' language" })).toContainText('Automatic'); await expect(page.getByRole('menuitem', { name: 'Your language' })).toContainText('English'); await page.keyboard.press('Escape');
  await stop(page, id); await expect.poll(async () => (await noteOf(page, id)).tsource, { timeout: 40_000 }).toBe('whisper-local');
  expect(new Set(langs('me'))).toEqual(new Set(['en'])); expect((await noteOf(page, id)).trackLang).toEqual({ them: [{ from: 0, lang: 'vi', auto: true }] });
  await page.keyboard.press('Escape'); await expect(page.locator('#modal-root .modal')).toHaveCount(0);
  await expect(page.locator('.t-lang')).toContainText('Language: you English, others Vietnamese');
});

test('không có quyền: Chỉ ghi giọng tôi ghi một kênh, thanh báo và có nút Bật, ghi chú có dòng báo; cùng ngày không hỏi lại', async () => {
  test.setTimeout(90_000);
  const { page } = await open('permission');
  await newRec(page);
  await page.locator('[data-action="sys-sheet-mic"]').click();
  await waitRecording(page);
  await expect(solo(page).locator('[data-only-you]')).toHaveText('Only your voice is recorded', { timeout: 2000 });
  await solo(page).getByRole('button', { name: 'Turn on the system audio permission' }).click();
  await expect.poll(opened).toEqual([PANE]);
  const id = await currentNoteId(page);
  await recordFor(page, 2);
  const audio = await stop(page, id);
  expect(audio.channels).toBeUndefined(); expect(audio.micOnly).toBe(true);
  await page.keyboard.press('Escape');
  await expect(page.locator('#modal-root .modal')).toHaveCount(0);
  await expect(page.locator('[data-audio-only-you]')).toHaveText('This recording has only your voice.');

  await page.evaluate(() => { location.hash = '#/home'; });
  await newRec(page);
  await waitRecording(page);
  await expect(solo(page).locator('[data-only-you]')).toBeVisible();
  await expect(title(page)).toHaveCount(0);
});

test('kênh người khác im lặng 60 giây: nhắc dưới thanh; có tiếng lại thì hết; ở 360 px mọi nút của thanh còn đủ', async () => {
  test.setTimeout(150_000);
  const { app, page } = await open('silent');
  await newRec(page);
  await waitRecording(page);
  // Micro giả kêu từng tiếng bíp, kênh máy im: nhãn chỉ có Bạn
  await expect(label(page)).toHaveText('You are speaking', { timeout: 10_000 });
  await recordFor(page, 55);
  // Đang gõ ghi chú khi dòng nhắc hiện rồi mất: chữ, con trỏ và hoàn tác còn nguyên
  const area = page.locator('#notes-area');
  await area.click(); await page.keyboard.type('Chốt phương án hai'); await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowLeft');
  const typed = () => area.evaluate((e: HTMLTextAreaElement) => [e.value, e.selectionStart, document.activeElement === e]);
  const before = await typed();
  await expect(page.locator('[data-other-warn]')).toHaveCount(0);
  const warn = page.locator('.other-warn.is-pane');
  await expect(warn).toHaveText('No sound from the other people for 1 minute. Check the speaker or the meeting app.', { timeout: 15_000 });
  expect(await typed()).toEqual(before);

  // App mất focus lúc chạy test thì có thêm cửa sổ nổi: chọn đúng cửa sổ chính
  await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows().find(w => !w.webContents.getURL().includes('popup.html'))!.setContentSize(360, 760); });
  await expect.poll(() => page.evaluate(() => window.innerWidth)).toBeLessThanOrEqual(360);
  await expect(warn).toBeVisible();
  const cut = await page.locator('.rec-toolbar button:visible, .other-warn button').evaluateAll(els => els.filter(e => { const r = e.getBoundingClientRect(); return r.left < 0 || r.right > innerWidth + 0.5 || e.scrollWidth > e.clientWidth + 1; }).map(e => e.outerHTML.slice(0, 80)));
  expect(cut).toEqual([]);

  setMode('tone');
  await expect(warn).toHaveCount(0, { timeout: 5000 });
  expect(await typed()).toEqual(before);
  await page.keyboard.press('Meta+z');
  expect((await typed())[0]).not.toBe(before[0]);
});

test('Cài đặt › Ghi âm: trạng thái theo quyền, ghi thử 10 giây đo hai kênh rồi tự dừng, không để lại file', async () => {
  test.setTimeout(90_000);
  const { page } = await open('prompt');
  await page.evaluate(() => { location.hash = '#/settings'; });
  const row = page.locator('#sys-status');
  await expect(row.locator('.badge')).toHaveText('Not on');
  await expect(row.locator('button')).toHaveText('Open Settings');
  await expect(page.locator('#s-mic')).not.toContainText('Source');
  setMode('granted');
  await page.evaluate(() => { window.dispatchEvent(new Event('focus')); });
  await expect(row.locator('.badge')).toHaveText('On', { timeout: 2000 });
  await expect(row.locator('button')).toHaveCount(0);

  const btn = page.locator('[data-action="mic-test"]');
  await btn.click();
  await expect(btn).toHaveText('Stop test');
  await expect.poll(() => peak(page, '[data-test-ch="sys"]')).toBeGreaterThan(0.3);
  // Micro giả của Chromium phát tiếng bíp ngắt quãng: hỏi dày để trúng tiếng bíp
  await expect.poll(() => peak(page, '[data-test-ch="mic"]'), { intervals: [50], timeout: 8000 }).toBeGreaterThan(0.3);
  await expect(btn).toHaveText('10-second test', { timeout: 13_000 });
  const clips = await page.evaluate(() => new Promise<number>(res => { const r = indexedDB.open('tawny-audio', 1); r.onsuccess = () => { if (!r.result.objectStoreNames.contains('clips')) return res(0); const c = r.result.transaction('clips').objectStore('clips').count(); c.onsuccess = () => res(c.result); }; r.onerror = () => res(-1); }));
  expect(clips).toBe(0);
});
