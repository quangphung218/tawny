import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { median } from '../work';
import { currentNoteId, FAKE_MEDIA_ARGS, noteOf, recordFromHome } from '../recording/helpers';
import { launchApp, relaunchApp, removeTempDir, STORE_KEY, type Launched } from './launch';

/* #328: cửa sổ nổi đi cùng cuộc họp, trên cửa sổ Electron thật. whisper-server giả trả hai câu cố định cho mỗi đoạn.
   Phần chỉ có layout thật mới kiểm được: cỡ chữ, khung nút, kéo và hút góc, chỗ nhớ qua lần mở sau.
   SHOTS_DIR: lưu ảnh mọi trạng thái, hai ngôn ngữ, sáng và tối. */

const tmp = mkdtempSync(path.join(tmpdir(), 'tawny-companion-'));
const PIDS = path.join(tmp, 'pids');
let run: Launched | null = null;

async function open(lang: 'en' | 'vi' = 'en', whisper = false) {
  const env: Record<string, string> = {};
  if (whisper) {
    const bin = path.join(tmp, 'whisper-server'); writeFileSync(bin, `#!/bin/sh\nexec "${process.execPath}" "${path.join(import.meta.dirname, 'fake-whisper-server.mjs')}" "$@"\n`, { mode: 0o755 });
    const model = path.join(tmp, 'ggml-test.bin'); writeFileSync(model, 'fake model');
    Object.assign(env, { TAWNY_WHISPER_BIN: bin, TAWNY_WHISPER_MODEL: model, FAKE_WHISPER_PIDS: PIDS, FAKE_WHISPER_MS_PER_S: '200' });
  }
  run = await launchApp({ args: FAKE_MEDIA_ARGS, env }); const { app, page } = run;
  await app.evaluate(({ dialog, session }) => {
    session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === 'media')); session.defaultSession.setPermissionCheckHandler((_wc, permission) => permission === 'media');
    dialog.showMessageBoxSync = () => 1;
  });
  await page.evaluate(({ k, lang, whisper }) => { const s = JSON.parse(localStorage.getItem(k) as string); s.settings.uiLang = lang; s.settings.autoEnhance = false; if (!whisper) { const c = { provider: 'local-stt', model: '', key: '', endpoint: 'http://127.0.0.1:9' }; s.settings.ai.stt = c; s.settings.ai.profiles = { ...s.settings.ai.profiles, 'local-stt': { ...c } }; } s.settings.recording = { ...(s.settings.recording || {}), source: 'mic', countdown: false, noise: false, echo: false, agc: false }; localStorage.setItem(k, JSON.stringify(s)); }, { k: STORE_KEY, lang, whisper });
  await page.reload(); await expect(page.locator('#view h1').first()).toBeVisible();
  return run;
}
/** Micro giả: sóng 220 Hz có 1,2 giây, nghỉ 1,4 giây; __mute = true thì chỉ còn nhiễu rất nhỏ (số 0 tuyệt đối là micro hỏng, app sẽ cảnh báo) (như live-transcribe.spec.ts) */
const burstMic = (page: Page) => page.evaluate(() => {
  navigator.mediaDevices.getUserMedia = async () => {
    const ctx = new AudioContext(); const osc = ctx.createOscillator(); const gain = ctx.createGain(); osc.frequency.value = 220; gain.gain.value = 0; osc.connect(gain);
    const dest = ctx.createMediaStreamDestination(); gain.connect(dest); osc.start();
    let on = false; const flip = () => { on = !on && !(window as any).__mute; gain.gain.setValueAtTime(on ? 0.3 : 0.0005, ctx.currentTime); setTimeout(flip, on ? 1200 : 1400); }; flip();
    return dest.stream;
  };
});
const win = () => run!.app.evaluate(({ BrowserWindow, screen }) => { const w = BrowserWindow.getAllWindows().find(x => x.webContents.getURL().endsWith('popup.html')); return w ? { visible: w.isVisible(), focused: w.isFocused(), bounds: w.getBounds(), area: screen.getDisplayMatching(w.getBounds()).workArea } : null; });
const visible = async () => !!(await win())?.visible;
/** close: như bấm nút đóng (⌘W), app chỉ ẩn cửa sổ */
const main = (op: 'close' | 'showInactive' | 'focus') => run!.app.evaluate(({ BrowserWindow }, o) => { const w = BrowserWindow.getAllWindows().find(x => x.webContents.getURL().includes('/index.html'))!; if (o === 'focus') w.emit('focus'); else w[o](); }, op);
async function popup(): Promise<Page> {
  await expect.poll(visible, { timeout: 10_000 }).toBe(true); const find = () => run!.app.windows().find(p => p.url().endsWith('popup.html')); await expect.poll(() => !!find()).toBe(true); return find()!;
}
const sheet = async (p: Page) => { const w = (await win())!; const r = await p.locator('.sheet').evaluate(el => { const e = el as HTMLElement; return { x: e.offsetLeft, y: e.offsetTop, width: e.offsetWidth, height: e.offsetHeight }; }); return { ...r, x: r.x + w.bounds.x, y: r.y + w.bounds.y, area: w.area }; };
/** Phần tử tràn khỏi tờ giấy, nút xuống dòng hay bị cắt chữ, hai nút chồng nhau */
const misfits = (p: Page) => p.locator('.sheet').evaluate(card => {
  const c = card.getBoundingClientRect(); const seen = [...card.querySelectorAll<HTMLElement>('strong:not(.s-lines strong), button, .s-sub, .s-note, .s-timer, .s-who, .s-by, .s-say, .s-lines')].filter(e => e.offsetParent && getComputedStyle(e).visibility !== 'hidden');
  const out = seen.filter(e => { const b = e.getBoundingClientRect(); return b.right > c.right + 0.5 || b.left < c.left - 0.5 || b.bottom > c.bottom + 0.5 || b.top < c.top - 0.5 || (e.matches('.btn:not(.btn-icon)') && b.height > 40) || (e.matches('.btn:not(.btn-icon), .s-who, .s-by') && e.scrollWidth > e.clientWidth + 1); }).map(e => `tràn: ${e.className} ${e.textContent}`);
  const btns = seen.filter(e => e.matches('button')); btns.forEach((a, i) => btns.slice(i + 1).forEach(b => { const x = a.getBoundingClientRect(); const y = b.getBoundingClientRect(); if (x.left < y.right - 0.5 && y.left < x.right - 0.5 && x.top < y.bottom - 0.5 && y.top < x.bottom - 0.5) out.push(`chồng: ${a.className} / ${b.className}`); }));
  return out;
});

test.afterEach(async () => { await run?.close().catch(() => {}); run = null; for (const pid of existsSync(PIDS) ? readFileSync(PIDS, 'utf8').split('\n').filter(Boolean).map(Number) : []) { try { process.kill(pid, 'SIGKILL'); } catch { /* đã thoát */ } } });
test.afterAll(() => { removeTempDir(tmp); });

test('đang ghi: rời cửa sổ chính thì lời thoại hiện trong 1 giây', { tag: '@perf' }, async () => {
  test.setTimeout(120_000);
  const { app, page } = await open('en', true); await burstMic(page); await main('focus'); await recordFromHome(page); expect(await visible()).toBe(false);
  const ms: number[] = [];
  for (let i = 0; i < 6; i++) {
    ms.push(await app.evaluate(({ BrowserWindow }) => new Promise<number>(done => {
      const at = (end: string) => BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes(end));
      const t0 = performance.now(); at('/index.html')!.close(); const look = setInterval(() => { if (at('popup.html')?.isVisible()) { clearInterval(look); done(performance.now() - t0); } }, 5);
    })));
    await main('showInactive'); await main('focus'); await expect.poll(visible).toBe(false);
  }
  // Lần đầu app còn tạo cửa sổ nổi
  console.log(`rời cửa sổ chính tới khi hiện: ${ms.map(Math.round).join(', ')} ms`); expect(median(ms.slice(1))).toBeLessThan(1000); expect(Math.max(...ms), 'lần chậm nhất').toBeLessThan(5000);
});

test('đang ghi: rời cửa sổ chính thì lời thoại hiện, không lấy focus, quay lại thì ẩn; câu chép xong hiện ở thẻ và tấm cao (check 1, 6)', async () => {
  test.setTimeout(120_000);
  const { page } = await open('en', true); await burstMic(page); await main('focus'); const id = await recordFromHome(page); expect(await visible()).toBe(false);
  await main('close'); const p = await popup();
  expect((await win())!.focused).toBe(false); await expect(p.locator('.is-card')).toBeVisible();
  await expect(p.locator('[data-say]')).toContainText('Hôm nay mình chốt phương án hai', { timeout: 20_000 });
  expect(await misfits(p)).toEqual([]);
  // Một nguồn âm thanh: không có tên người nói
  await expect(p.locator('[data-who]')).not.toHaveText(/You|Others/);
  // Tấm cao có các câu trước
  await expect.poll(async () => (await noteOf(page, id)).transcript.length, { timeout: 20_000 }).toBeGreaterThan(2);
  await p.locator('[data-grip]').click(); await expect(p.locator('.is-panel')).toBeVisible(); await expect(p.locator('.s-line').first()).toBeVisible(); expect(await misfits(p)).toEqual([]);
  const s = await sheet(p); expect(s.y + s.height).toBeLessThanOrEqual(s.area.y + s.area.height); await p.locator('[data-grip]').click(); await expect(p.locator('.is-card')).toBeVisible();
  // Im lặng: 0 khung sóng, 12 giây thì thành viên
  // Con trỏ ở trên thì cửa sổ không thu: đưa chuột ra phần trong suốt
  await page.evaluate(() => { (window as any).__mute = true; }); await p.mouse.move(2, 2); await expect(p.locator('.is-pill')).toBeVisible({ timeout: 30_000 });
  const frames = () => p.evaluate(() => (window as any).__wave.frames as number); const f = await frames(); await p.waitForTimeout(2000); expect(await frames()).toBe(f); expect(await misfits(p)).toEqual([]);
  // Quay lại cửa sổ chính thì ẩn, trang không còn giữ lời thoại
  await main('showInactive'); await main('focus'); await expect.poll(visible).toBe(false); await expect(p.locator('.sheet')).toHaveCount(0);
  await main('close'); await popup();
  await p.locator('.s-open').or(p.locator('.is-card .s-timer')).first().hover(); await p.locator('[data-act="stop"]').click();
  await expect(p.locator('.is-after')).toBeVisible(); await expect(p.locator('[data-act="open"]')).toBeVisible({ timeout: 20_000 }); await p.locator('[data-act="open"]').click();
  await expect.poll(visible).toBe(false); expect(await currentNoteId(page)).toBe(id);
});

test('cửa sổ chính bị cửa sổ khác che kín rồi mới đóng: lời thoại vẫn hiện', async () => {
  test.setTimeout(60_000);
  const { page, app } = await open(); await recordFromHome(page);
  // macOS phát 'hide' lúc bị che, không phát nữa lúc đóng. Báo focus để app coi như người dùng vẫn ở Tawny
  await app.evaluate(async ({ BrowserWindow }) => {
    const m = BrowserWindow.getAllWindows().find(x => x.webContents.getURL().includes('/index.html'))!; const b = m.getBounds();
    const cover = new BrowserWindow({ x: b.x - 40, y: b.y - 40, width: b.width + 80, height: b.height + 80, enableLargerThanScreen: true, show: false, alwaysOnTop: true, frame: false }); await cover.loadURL('data:text/html,cover'); cover.showInactive(); await new Promise(r => setTimeout(r, 1500));
  });
  await main('focus'); await expect.poll(visible).toBe(false);
  await main('close'); await popup();
});

test('kéo thì hút vào góc gần nhất, đổi cỡ giữ góc đó; mở lại app thì hiện đúng chỗ cũ (check 7)', async () => {
  test.setTimeout(120_000);
  const r = await open(); const show = (page: Page) => page.evaluate(() => (window as any).tawny.popup.show({ kind: 'bar', title: 'Họp', live: true, other: 'on', quiet: false, remind: false, end: '', warn: '', theme: 'light' }));
  await show(r.page); let p = await popup(); await p.waitForTimeout(400); const s0 = await sheet(p); expect([s0.x + s0.width, s0.y]).toEqual([s0.area.x + s0.area.width - 12, s0.area.y + 96]);
  /** Kéo bằng pointer event với toạ độ màn hình: chuột của Playwright tính theo cửa sổ, mà cửa sổ đang đi theo chuột */
  const drag = (dx: number, dy: number) => p.locator('.s-head').evaluate(async (el, d) => {
    const fire = (type: string, x: number, y: number) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, pointerId: 99, screenX: x, screenY: y })); fire('pointerdown', 500, 500);
    for (let i = 1; i <= 8; i++) { fire('pointermove', 500 + d.dx * i / 8, 500 + d.dy * i / 8); await new Promise(f => setTimeout(f, 16)); } fire('pointerup', 500 + d.dx, 500 + d.dy);
  }, { dx, dy });
  await p.evaluate(() => { HTMLElement.prototype.setPointerCapture = () => {}; });
  await drag(-(s0.area.width - 400), s0.area.height * 0.5); await expect(p.locator('#popup-root')).toHaveAttribute('data-corner', 'bl'); await p.waitForTimeout(500);
  const s1 = await sheet(p); expect(s1.x).toBe(s1.area.x + 12); expect(s1.y + s1.height).toBeLessThanOrEqual(s1.area.y + s1.area.height * 0.75);
  await p.locator('[data-grip]').click(); await expect(p.locator('.is-panel')).toBeVisible(); const s2 = await sheet(p); expect([s2.x, s2.y + s2.height]).toEqual([s1.x, s1.y + s1.height]); expect(s2.y).toBeGreaterThanOrEqual(s2.area.y);
  const file = path.join(r.userData, 'popup-place.json'); await expect.poll(() => existsSync(file)).toBe(true); expect(JSON.parse(readFileSync(file, 'utf8')).corner).toBe('bl');
  await r.app.close(); const again = await relaunchApp(r.userData); run = { ...r, ...again }; await show(again.page); p = await popup(); await expect(p.locator('#popup-root')).toHaveAttribute('data-corner', 'bl'); expect((await sheet(p)).x).toBe(s1.x);
});

/* Mọi trạng thái, chữ dài nhất: gửi thẳng qua cầu nối, không cần ghi thật */
const LONG = 'Mình nghĩ quý này nên chốt phương án hai trước, sau đó mới bàn tới ngân sách cho đợt ra mắt ở Đà Nẵng và Cần Thơ, vì nhóm thiết kế còn đang chờ phản hồi của khách hàng về bản mẫu. ';
const TITLE = 'Weekly product sync with the Dawnlight Co. design and engineering leads, Q1 roadmap review';
const bar = (x: object = {}) => ({ kind: 'bar', title: `Google Meet · ${TITLE}`, live: true, other: 'on', quiet: false, remind: false, end: '', warn: '', ...x });
const after = (state: string, x: object = {}) => ({ kind: 'after', state, title: TITLE, line: '', kept: '', step: 1, ...x });
const live = (x: object = {}) => ({ seconds: 4325, paused: false, mic: 0, sys: 0, who: 'them', writing: false, ...x });
/** by: người nói của từng câu (#328 mảnh 5); thiếu thì trung tính, như bản ghi một nguồn âm thanh */
const STATES: { name: string; view: object; live?: object; lines?: string[]; by?: ('me' | 'them' | '')[]; then?: string }[] = [
  { name: 'ask', view: { kind: 'card', app: 'Microsoft Teams', title: TITLE, always: true } },
  { name: 'listening', view: bar(), live: live({ who: '', seconds: 4 }) },
  { name: 'line-short', view: bar(), live: live(), lines: ['Mình chốt phương án hai nhé.'], by: ['them'] },
  { name: 'line-long', view: bar(), live: live({ who: 'me' }), lines: [LONG], by: ['me'] },
  { name: 'line-other-voice', view: bar(), live: live({ who: 'me' }), lines: ['Mình chốt phương án hai nhé.'], by: ['them'] },
  { name: 'pill', view: bar(), live: live(), lines: ['Mình chốt phương án hai nhé.'], by: ['them'], then: 'pill' },
  { name: 'line-longest', view: bar({ other: 'off' }), live: live({ who: '' }), lines: [LONG.repeat(3)] },
  { name: 'both', view: bar(), live: live({ who: 'both' }), lines: ['Đúng rồi, em cũng thấy vậy, để em gửi lại bản mới trong chiều nay.'] },
  { name: 'writing', view: bar(), live: live({ writing: true }), lines: ['Mình chốt phương án hai nhé.'] },
  { name: 'paused', view: bar(), live: live({ paused: true }), lines: ['Mình chốt phương án hai nhé.'] },
  { name: 'remind', view: bar({ remind: true }), live: live({ who: '' }) },
  { name: 'mic-silent', view: bar({ warn: 'zero' }), live: live({ who: '' }) },
  { name: 'others-silent', view: bar({ quiet: true }), live: live({ who: '' }), lines: ['Mình chốt phương án hai nhé.'] },
  { name: 'mic-gone', view: bar({ warn: 'lost', other: 'them' }), live: live(), lines: [LONG] },
  { name: 'mic-gone-others-silent', view: bar({ warn: 'lost', other: 'them', quiet: true }), live: live({ who: '' }), lines: ['Mình chốt phương án hai nhé.'] },
  { name: 'mic-gone-closed', view: bar({ other: 'them' }), live: live(), lines: ['Mình chốt phương án hai nhé.'] },
  { name: 'disk-low', view: bar({ disk: 'low' }), live: live(), lines: [LONG] },
  { name: 'disk-fail', view: bar({ disk: 'fail' }), live: live(), lines: [LONG] },
  { name: 'disk-fail-mic-gone', view: bar({ disk: 'fail', warn: 'lost', other: 'them', quiet: true }), live: live({ who: '' }), lines: ['Mình chốt phương án hai nhé.'] },
  { name: 'panel', view: bar(), live: live(), lines: [LONG, 'Đồng ý.', LONG, 'Vậy thứ Năm mình gặp lại.', LONG, LONG, 'Mình chốt phương án hai nhé.'], by: ['them', 'me', 'them', 'me', '', 'them', 'me'], then: '[data-grip]' },
  { name: 'end', view: bar({ end: 'Zoom' }), live: live() },
  { name: 'end-disk-fail', view: bar({ end: 'Zoom', disk: 'fail' }), live: live() },
  { name: 'end-next', view: bar({ end: 'Zoom', next: 'Họp khách hàng B' }), live: live() },
  { name: 'end-next-long', view: bar({ end: 'Zoom', next: TITLE }), live: live() },
  { name: 'busy', view: after('busy') },
  { name: 'notes', view: after('notes', { step: 2, line: LONG }) },
  { name: 'transcript', view: after('transcript') },
  { name: 'lost-mic', view: after('lost-mic', { kept: 'audio', step: 0 }) },
  { name: 'lost-both', view: after('lost-both', { step: 0 }) },
  ...['stop-error', 'stop-max', 'stop-silence', 'stop-calendar', 'stop-sleep'].map(name => ({ name, view: after(name, { kept: 'audio', step: 0 }) })),
  { name: 'saved', view: after('saved', { kept: 'audio', step: 0 }) },
  { name: 'failed', view: after('failed', { kept: 'all' }) },
  { name: 'unsaved', view: after('unsaved') },
  { name: 'unsaved-why', view: { ...after('unsaved'), why: 'lost-both' } },
];
for (const lang of ['en', 'vi'] as const) test(`${lang}: mọi trạng thái, sáng và tối: nút và chữ nằm trong tờ giấy, thẻ không quá 75% màn hình (check 11)`, async () => {
  test.setTimeout(180_000);
  const { page } = await open(lang); const dir = process.env.SHOTS_DIR; const bad: string[] = [];
  for (const theme of dir ? ['light', 'dark'] : ['light']) for (const s of STATES) {
    // Ẩn hẳn rồi mới hiện trạng thái sau, để cỡ và câu của trạng thái trước không còn
    await page.evaluate(() => (window as any).tawny.popup.hide()); await expect.poll(visible).toBe(false); await page.waitForTimeout(250);
    await page.evaluate(({ s, theme, names }) => { const a = (window as any).tawny.popup; a.show({ kind: 'card', app: 'x', title: '', always: false, theme }); a.show({ ...s.view, theme }); if (s.live) { a.live({ ...s.live, seconds: 0 }); a.live(s.live); } a.lines((s.lines || []).map((text: string, id: number) => { const voice = s.by?.[id] || ''; return { id, text, t: id * 9, voice, who: voice && names[voice], tr: '' }; })); }, { s, theme, names: lang === 'vi' ? { me: 'Bạn', them: 'Người khác' } : { me: 'You', them: 'Others' } });
    const p = await popup(); await p.waitForTimeout(350);
    if ((s.live as any)?.who) { await page.evaluate(l => { for (let i = 0; i < 45; i++) (window as any).tawny.popup.live({ ...l, mic: l.who === 'them' ? 0 : 0.2 + 0.6 * Math.abs(Math.sin(i)), sys: l.who === 'me' ? 0 : 0.2 + 0.6 * Math.abs(Math.sin(i * 1.7)) }); }, s.live as any); await p.waitForTimeout(80); }
    if (s.then === 'pill') { await p.locator('[data-grip]').evaluate(g => { const f = (t: string, y: number) => g.dispatchEvent(new PointerEvent(t, { bubbles: true, button: 0, pointerId: 99, screenX: 0, screenY: y })); HTMLElement.prototype.setPointerCapture = () => {}; f('pointerdown', 300); f('pointermove', 240); f('pointerup', 240); }); await expect(p.locator('.is-pill')).toBeVisible(); } else if (s.then) await p.locator(s.then).click();
    // Màu và tên của câu đang hiện là của người nói câu đó, không theo tiếng đang nghe
    if (s.by && s.then !== 'pill') { const v = s.by.at(-1); const got = await p.locator('[data-area]').evaluate(e => { const x = document.createElement('i'); x.style.background = `var(--voice-${(e as HTMLElement).dataset.voice})`; e.append(x); const want = getComputedStyle(x).backgroundColor; x.remove(); return [(e as HTMLElement).dataset.voice, getComputedStyle(e).backgroundColor === want, e.querySelector('[data-by] strong')?.textContent]; }); if (JSON.stringify(got) !== JSON.stringify([v, true, lang === 'vi' ? (v === 'me' ? 'Bạn' : 'Người khác') : v === 'me' ? 'You' : 'Others'])) bad.push(`${s.name}: người nói ${got}`); }
    for (const hover of [false, true]) {
      await p.locator('.sheet').evaluate((e, on) => { e.classList.toggle('is-over', on); }, hover); await p.waitForTimeout(60);
      bad.push(...(await misfits(p)).map(x => `${s.name}${hover ? ' (rê chuột)' : ''}: ${x}`));
      if (dir && (!hover || s.name === 'line-short')) await p.screenshot({ path: path.join(dir, `${s.name}${hover ? '-hover' : ''}-${lang}-${theme}.png`), clip: await p.locator('.sheet').evaluate(e => { const b = e.getBoundingClientRect(); return { x: Math.max(0, b.x - 10), y: Math.max(0, b.y - 32), width: b.width + 20, height: b.height + 44 }; }), omitBackground: true });
    }
    if (s.name.startsWith('unsaved') && await p.locator('.s-sub').evaluate(e => e.scrollHeight > e.clientHeight)) bad.push(`${s.name}: chữ bị cắt`);
    const b = await sheet(p); if (!s.then && b.y + b.height > b.area.y + b.area.height * 0.75) bad.push(`${s.name}: quá 75% màn hình`);
    if (s.lines && !s.then) { const n = await p.locator('[data-say]').evaluate(e => Math.round(e.clientHeight / parseFloat(getComputedStyle(e).lineHeight))); if (n > 5) bad.push(`${s.name}: ${n} dòng`); }
  }
  expect(bad).toEqual([]);
});
