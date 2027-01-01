import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { currentNoteId, FAKE_MEDIA_ARGS, noteOf, recordFor, waitRecording } from '../recording/helpers';
import { launchApp, removeTempDir, STORE_KEY, type Launched } from './launch';

/* #361: micro bị ngắt giữa cuộc họp, trên app thật. Micro giả của Chromium kêu bíp ngắt quãng; helper giả phát sóng sin liền cho kênh người khác.
   Rút micro: dừng track thật (kênh micro của đồ thị âm thanh thành im lặng), phát ended, bỏ thiết bị khỏi enumerateDevices rồi phát devicechange.
   Không đụng micro hay quyền thật của máy. */
test.describe.configure({ mode: 'serial' });
test.skip(process.platform !== 'darwin', 'âm thanh của máy qua helper chỉ có trên macOS');

const tmp = mkdtempSync(path.join(tmpdir(), 'tawny-mic-lost-')); const PIDS = path.join(tmp, 'pids');
let run: Launched | null = null;

async function open(source: 'mic' | 'mic-tab') {
  const bin = path.join(tmp, 'whisper-server'); const model = path.join(tmp, 'ggml-test.bin'); const state = path.join(tmp, 'sysaudio');
  writeFileSync(bin, `#!/bin/sh\nexec "${process.execPath}" "${path.join(import.meta.dirname, 'fake-whisper-server.mjs')}" "$@"\n`, { mode: 0o755 }); writeFileSync(model, 'fake model'); writeFileSync(state, 'granted'); writeFileSync(PIDS, '');
  run = await launchApp({ defaultSource: true, args: FAKE_MEDIA_ARGS, env: { TAWNY_HELPER: path.join(import.meta.dirname, 'fake-helper.mjs'), FAKE_SYSAUDIO_FILE: state, FAKE_HELPER_PIDS: PIDS, TAWNY_WHISPER_BIN: bin, TAWNY_WHISPER_MODEL: model, FAKE_WHISPER_TRACKS: '1', FAKE_WHISPER_VARY: '1', FAKE_WHISPER_SPAN: '1', FAKE_WHISPER_MS_PER_S: '50' } });
  const { app, page } = run;
  await app.evaluate(({ dialog, session }) => {
    session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === 'media')); session.defaultSession.setPermissionCheckHandler((_wc, permission) => permission === 'media'); dialog.showMessageBoxSync = () => 1;
  });
  // Chọn đích danh một micro giả. Micro mặc định giả tên "Fake Default Audio Input", không chứa tên thiết bị thật nào như "Default - <tên>" của Chromium,
  // nên app không nhận ra nó khi cắm lại (đúng thiết kế, tests/unit/mic-lost.test.ts kiểm micro mặc định)
  await page.evaluate(async ([k, source]) => {
    const micId = (await navigator.mediaDevices.enumerateDevices()).find(d => d.kind === 'audioinput' && d.deviceId && d.deviceId !== 'default')!.deviceId;
    const s = JSON.parse(localStorage.getItem(k!) as string); Object.assign(s.settings, { autoEnhance: false, language: 'vi', languageFollowsUi: false });
    s.settings.recording = { ...(s.settings.recording || {}), source, micId, countdown: false, precheck: false, noise: false, echo: false, agc: false }; localStorage.setItem(k!, JSON.stringify(s));
  }, [STORE_KEY, source]);
  await page.reload(); await expect(page.locator('#view h1').first()).toBeVisible();
  await page.evaluate(() => {
    const md = navigator.mediaDevices; const list = md.enumerateDevices.bind(md); const get = md.getUserMedia.bind(md); const w = window as any; const opened: MediaStream[] = []; let off = false;
    md.enumerateDevices = async () => (await list()).filter(d => !off || d.kind !== 'audioinput');
    md.getUserMedia = async c => { if (off) throw new DOMException('x', 'NotFoundError'); const s = await get(c); opened.push(s); return s; };
    // Lúc bắt đầu, app mở thử nhiều micro cùng lúc (ensureLiveMic): ngắt mọi luồng còn chạy, không chỉ luồng mở sau cùng
    w.__unplug = () => { off = true; for (const t of opened.flatMap(s => s.getAudioTracks())) if (t.readyState === 'live') { t.stop(); t.dispatchEvent(new Event('ended')); } md.dispatchEvent(new Event('devicechange')); };
    w.__plug = () => { off = false; md.dispatchEvent(new Event('devicechange')); };
  });
  await page.locator('[data-action="new-rec"]').first().click(); await waitRecording(page);
  return { page, id: await currentNoteId(page) };
}
const win = () => run!.app.evaluate(({ BrowserWindow }) => !!BrowserWindow.getAllWindows().find(x => x.webContents.getURL().endsWith('popup.html'))?.isVisible());
/** Sang app khác: cửa sổ chính ẩn, cửa sổ nổi hiện */
async function away(): Promise<Page> {
  await run!.app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows().find(x => x.webContents.getURL().includes('/index.html'))!.close(); });
  await expect.poll(win, { timeout: 10_000 }).toBe(true); return run!.app.windows().find(p => p.url().endsWith('popup.html'))!;
}
const seconds = (page: Page) => page.evaluate(() => { const [m, s] = document.querySelector('[data-rec-timer]')!.textContent!.split(':').map(Number); return m! * 60 + s!; });
/** Rút hay cắm micro. Trả giây của đồng hồ ghi đúng lúc đó: đọc đồng hồ ở lần gọi sau thì máy chậm đọc trễ vài giây */
const call = (page: Page, f: '__unplug' | '__plug') => page.evaluate(x => { const [m, s] = document.querySelector('[data-rec-timer]')!.textContent!.split(':').map(Number); (window as any)[x](); return m! * 60 + s!; }, f);
/** Mức to nhất của từng giây trong file đã lưu, theo kênh: [micro, người khác] */
const levels = (page: Page, id: string) => page.evaluate(async id => {
  const blob = await new Promise<Blob>((ok, no) => { const r = indexedDB.open('tawny-audio'); r.onerror = () => no(r.error); r.onsuccess = () => { const g = r.result.transaction('clips').objectStore('clips').get(id); g.onsuccess = () => ok(g.result?.blob || g.result); g.onerror = () => no(g.error); }; });
  const ctx = new OfflineAudioContext(2, 48000, 48000); const b = await ctx.decodeAudioData(await blob.arrayBuffer());
  return [0, 1].map(c => { const d = b.getChannelData(c); const out: number[] = []; for (let i = 0; i + 48000 <= d.length; i += 48000) { let m = 0; for (let k = i; k < i + 48000; k++) m = Math.max(m, Math.abs(d[k]!)); out.push(Math.round(m * 1000) / 1000); } return out; });
}, id);
/** Khoảng im dài nhất của một kênh trong file: [giây đầu, giây sau cuối). Đồng hồ ghi đếm nhịp setInterval nên máy bận thì chậm hơn file */
const quiet = (ch: number[]): [number, number] => { let best: [number, number] = [0, 0]; for (let i = 0, a = 0; i <= ch.length; i++) if (i === ch.length || ch[i]! >= 0.01) { if (i - a > best[1] - best[0]) best = [a, i]; a = i + 1; } return best; };
/** Khoảng dài nhất (giây) trong [from, to] mà các dòng này không phủ */
const uncovered = (lines: [string, string, number, number][], from: number, to: number) => { let at = from, max = 0; for (const l of [...lines].sort((a, b) => a[2] - b[2])) { max = Math.max(max, Math.min(l[2], to) - at); at = Math.max(at, l[3]); } return Math.max(max, to - at); };
const saved = async (page: Page, id: string) => { await expect.poll(async () => (await noteOf(page, id)).audio?.size || 0, { timeout: 15_000 }).toBeGreaterThan(0); return noteOf(page, id); };

test.afterEach(async () => { await run?.close().catch(() => {}); run = null; });
test.afterAll(() => { removeTempDir(tmp); });

test('hai nguồn: mất micro thì ghi tiếp người khác, cửa sổ nổi báo; cắm lại thì nối tiếp; file và lời thoại liền mạch, đúng giờ', async () => {
  test.setTimeout(150_000);
  const { page, id } = await open('mic-tab'); await recordFor(page, 9);
  const p = await away(); const cut = await call(page, '__unplug');
  const warn = p.locator('.s-note.is-warn'); await expect(warn).toHaveText('Microphone disconnected. Tawny records only the other people.', { timeout: 2000 });
  await expect(page.locator('#view [data-mic-gone]')).toHaveCount(1); await expect(page.locator('#modal-root .modal')).toHaveCount(0);
  await expect.poll(() => seconds(page), { timeout: 30_000 }).toBeGreaterThanOrEqual(cut + 11);
  // Không ai bấm đóng: thông báo còn nguyên
  await expect(warn).toBeVisible();
  const back = await call(page, '__plug'); await expect(warn).toHaveCount(0, { timeout: 5000 });
  await expect.poll(() => seconds(page), { timeout: 30_000 }).toBeGreaterThanOrEqual(back + 6);
  await p.locator('.sheet').hover(); await p.locator('[data-act="stop"]').click();
  const n = await saved(page, id); expect(n.audio.channels).toBe('mic+system'); expect(n.audio.micOnly).toBeUndefined();

  const [me, them] = await levels(page, n.audio.id);
  expect(them!.length).toBeGreaterThanOrEqual(back + 5); expect(them!.every(x => x > 0.2), `người khác liền mạch: ${them}`).toBe(true);
  // Micro im ít nhất 9 giây (rút 11 giây, giây đầu và giây cuối có thể lẫn tiếng), có tiếng ở cả trước và sau
  const [off, on] = quiet(me!); expect(on - off, `micro: ${me}`).toBeGreaterThanOrEqual(9); expect(off, `micro: ${me}`).toBeGreaterThanOrEqual(cut - 1);
  const max = (from: number, to: number) => Math.max(...me!.slice(from, to));
  expect(max(1, off), `micro: ${me}`).toBeGreaterThan(0.05); expect(max(on, me!.length), `micro: ${me}`).toBeGreaterThan(0.05);

  await expect.poll(async () => (await noteOf(page, id)).tsource, { timeout: 30_000 }).toBe('whisper-local');
  const lines = (await noteOf(page, id)).transcript as [string, string, number, number][]; const of = (w: string) => lines.filter(l => l[0] === w);
  // App bỏ câu trùng nguyên văn câu ngay trước của cùng người (câu whisper bịa hay lặp), nên server giả trả mỗi request một câu khác, dài bằng âm thanh đã gửi:
  // người khác nói liền từ đầu tới cuối thì các dòng của họ phủ cả bản ghi, kể cả lúc không có micro
  expect(uncovered(of('spk2'), 1, them!.length - 1), JSON.stringify(lines)).toBeLessThan(2);
  // Micro giả kêu bíp mỗi giây từ đầu bản ghi
  expect(of('me')[0]![2], JSON.stringify(lines)).toBeLessThan(3); expect(of('me').filter(l => l[2] > off + 1 && l[2] < on - 1)).toEqual([]);
  const at = lines.map(l => l[2]); expect(at).toEqual([...at].sort((a, b) => a - b)); expect(Math.max(...lines.map(l => l[3]))).toBeLessThanOrEqual(n.audio.duration + 1);
});

test('mất micro, người dùng đóng thông báo, rồi âm thanh của máy cũng dừng: lưu, cửa sổ nổi nói lý do và ở lại', async () => {
  test.setTimeout(90_000);
  const { page, id } = await open('mic-tab'); await recordFor(page, 3); const p = await away(); await call(page, '__unplug');
  await p.locator('[data-act="warn-close"]').click(); await expect(p.locator('.s-note')).toHaveText('Only the other people'); await expect(page.locator('#view [data-mic-gone]')).toHaveCount(0);
  // Dừng đúng tiến trình helper giả của bản ghi này
  process.kill(Number(readFileSync(PIDS, 'utf8').trim().split('\n').at(-1)), 'SIGTERM');
  await expect(p.locator('#popup-title')).toHaveText('No microphone and no system audio, recording stopped', { timeout: 10_000 }); await expect(p.locator('.s-sub')).toHaveText('The recording is saved.', { timeout: 15_000 });
  await expect(page.locator('#modal-root #modal-title')).toHaveText('Recording stopped'); expect((await saved(page, id)).audio.duration).toBeGreaterThanOrEqual(3);
  await p.waitForTimeout(3000); await expect(p.locator('#popup-title')).toBeVisible(); await p.locator('[data-act="later"]').click(); await expect.poll(win).toBe(false);
});

test('cửa sổ chính: đang gõ ghi chú lúc mất rồi có lại micro thì chữ, con trỏ và ⌘Z còn nguyên; hai cảnh báo nằm gọn ở màn rộng và hẹp', async () => {
  test.setTimeout(90_000);
  const { page } = await open('mic-tab'); const area = page.locator('#notes-area'); await area.click(); await page.keyboard.type('một hai'); await page.keyboard.press('ArrowLeft');
  await call(page, '__unplug'); await expect(page.locator('#view [data-mic-gone]')).toBeVisible(); await call(page, '__plug'); await expect(page.locator('#view [data-mic-gone]')).toHaveCount(0);
  await expect(area).toBeFocused(); await page.keyboard.type('X'); await expect(area).toHaveValue('một haXi'); for (let i = 0; i < 12; i++) await page.keyboard.press('Meta+z'); await expect(area).toHaveValue('');
  await call(page, '__unplug'); await expect(page.locator('#view [data-mic-gone]')).toBeVisible(); const dir = process.env.SHOTS_DIR;
  for (const [hash, box] of [['', '#view .rl-warn'], ['#/home', '#recbar-root']] as const) {
    if (hash) await page.evaluate(h => { location.hash = h; }, hash);
    for (const w of [1280, 390]) {
      await page.setViewportSize({ width: w, height: 800 }); const warn = page.locator(`${box} [data-mic-gone]`); await expect(warn).toBeVisible();
      const r = await warn.evaluate(e => { const b = e.getBoundingClientRect(); const bar = document.querySelector('#recbar-root .recbar')?.getBoundingClientRect(); return { left: b.left, right: b.right, over: e.scrollWidth - e.clientWidth, hit: !!bar && b.bottom > bar.top }; });
      expect(r.left, `${hash} ${w}`).toBeGreaterThanOrEqual(0); expect(r.right, `${hash} ${w}`).toBeLessThanOrEqual(w); expect(r.over).toBeLessThanOrEqual(0); expect(r.hit, `${hash} ${w}: đè lên thanh ghi`).toBe(false);
      if (dir) await page.screenshot({ path: path.join(dir, `main-${hash ? 'bar' : 'pane'}-${w}.png`) });
    }
  }
});

test('chỉ ghi micro: dừng và lưu; cửa sổ nổi nói micro bị ngắt, không nói đang viết biên bản', async () => {
  test.setTimeout(90_000);
  const { page, id } = await open('mic'); await recordFor(page, 3); const p = await away(); await call(page, '__unplug');
  await expect(p.locator('#popup-title')).toHaveText('Microphone disconnected, recording stopped', { timeout: 5000 }); await expect(p.locator('.is-after')).not.toContainText('Writing');
  await expect(page.locator('#modal-root #modal-title')).toHaveText('Microphone disconnected'); expect((await saved(page, id)).audio.duration).toBeGreaterThanOrEqual(3); await expect(p.locator('.s-sub')).toHaveText('The recording is saved.', { timeout: 15_000 });
});
