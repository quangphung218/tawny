import { expect, test, type Page } from '@playwright/test';
import { BASE_SETTINGS, FAKE_MEDIA_ARGS, gate, LLM_READY, mockOllama, mockWhisper, openApp, recordFromHome, skipToRecording, watchFile, type Wait } from '../recording/helpers';
import { heardAll, loud, say, startLive, still } from '../recording/live-helpers';
import { meeting, openNote } from './meeting';
import recording from '../../../src/i18n/en/recording';

/* #351, bảng "Motion": bấm Dừng ghi thì sóng vừa ghi dời lên thành dải cuộc họp, đúng một lần, và không bao giờ chặn thao tác.
   Mỗi ca đếm số lượt chuyển động (html.is-landing) và xem trang có về đúng trạng thái cuối không. */
test.use({ viewport: { width: 1280, height: 820 }, launchOptions: { args: FAKE_MEDIA_ARGS } });
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';
const landing = (page: Page) => page.locator('html.is-landing');
const runs = (page: Page) => page.evaluate(() => (window as any).__runs as number);
/** Đếm lượt chạy. hold: vừa bắt đầu thì giữ mọi chuyển động đứng yên ở giây đó, để bước sau của test chắc chắn rơi vào giữa lượt */
async function watchRuns(page: Page, hold = -1) {
  await page.evaluate(hold => {
    const w = window as any; w.__runs = 0; let on = false; const html = document.documentElement;
    new MutationObserver(() => { const now = html.classList.contains('is-landing'); if (now && !on) { w.__runs++; if (hold >= 0) for (const a of document.querySelector('.is-meet')!.getAnimations({ subtree: true })) { a.pause(); a.currentTime = hold; } } on = now; }).observe(html, { attributes: true, attributeFilter: ['class'] });
  }, hold);
}
/** Không còn gì đang chạy đè lên trang, bản sao của màn đang ghi không còn thấy */
async function settled(page: Page) {
  await expect(landing(page)).toHaveCount(0); await expect(page.locator('#strip-ghost')).toBeHidden();
  expect(await page.evaluate(() => [...document.querySelectorAll('.pane-notes, .pane-side, .strip-wave, .strip-area, .strip-owl, .strip-flag > *')].filter(e => { const c = getComputedStyle(e); return c.opacity !== '1' || !['none', 'matrix(1, 0, 0, 1, 0, 0)'].includes(c.transform); }).length)).toBe(0);
}
/** Ghi lại vào ghi chú đã có bản ghi: app hỏi thay bản cũ. Chờ qua 1 giây: dừng sớm hơn thì file ghi rỗng, không có dải nên không có chuyển động. */
async function recordAgain(page: Page) { await page.evaluate(() => (document.querySelector('[data-action="rec-start"]') as HTMLElement).click()); await page.locator('#modal-root .modal-foot .btn').last().click(); await skipToRecording(page); await expect(page.locator('.editor.rl')).toBeVisible(); await page.clock.runFor(1100); }
const stop = (page: Page) => page.locator('[data-action="rec-stop"]').click();
/** Chạy tiếp các chuyển động watchRuns đã giữ, từ chỗ gần cuối lượt (1250 ms) */
const finish = (page: Page) => page.evaluate(() => document.querySelector('.is-meet')!.getAnimations({ subtree: true }).forEach(x => { if (x.playState === 'paused') { x.currentTime = Math.max(Number(x.currentTime), 1150); x.play(); } }));
/** Đang ghi, đã có hai câu và có tiếng trên sóng. Có AI (giả, trả lời sau `delay`, mặc định không trả lời) thì ghi chú ở lại tab Ghi chú của tôi */
async function talking(page: Page, { delay = gate().shut, settings = {} }: { delay?: Wait; settings?: Record<string, any> } = {}) {
  await mockOllama(page, delay); const id = await startLive(page, { both: true, settings: { ...LLM_READY, autoEnhance: true, ...settings } });
  await loud(page, 'sys', true); await say(page, 'Hùng kiểm lại hai máy cũ trong chiều nay nhé.'); await heardAll(page, true); await page.clock.runFor(1100); await say(page, 'Cảm ơn em, hẹn cả nhà thứ Sáu.'); await still(page); return id;
}

test('chạy đúng một lần: sóng đi từ hàng chấm lên dải, thanh ghi và câu lớn mờ đi; vẽ lại và mở lại ghi chú thì không chạy', async ({ page }) => {
  const id = await talking(page); const from = await page.evaluate(() => { const r = (s: string) => document.querySelector(s)!.getBoundingClientRect(); const w = r('.rl-wave'); return { line: w.top + w.height / 2, notes: r('.rl-notes').left, owl: r('.rl-owl').left, rail: r('#sidebar').width }; });
  await watchRuns(page, 0); await stop(page); await expect(landing(page)).toHaveCount(1);
  const at = (t: number) => page.evaluate(t => {
    for (const a of document.querySelector('.is-meet')!.getAnimations({ subtree: true })) if (a.playState === 'paused') a.currentTime = t; const q = (s: string) => document.querySelector(s) as HTMLElement; const o = (s: string) => +getComputedStyle(q(s)).opacity; const box = q('.strip-in'); const m = new DOMMatrix(getComputedStyle(q('.strip-wave')).transform);
    return { line: Math.round(box.getBoundingClientRect().top + parseFloat(box.style.getPropertyValue('--mid')) + m.f), notes: Math.round(q('.pane-notes').getBoundingClientRect().left), owl: Math.round(q('.strip-owl').getBoundingClientRect().left), rail: q('#sidebar').getBoundingClientRect().width, bar: o('.strip-ghost .rec-toolbar'), say: o('.strip-ghost .rl-now'), area: o('.strip-area'), wave: o('.strip-wave') };
  }, t);
  expect(await page.evaluate(() => getComputedStyle(document.querySelector('#strip-bar')!).visibility)).toBe('hidden');
  const a = await at(0); expect(a).toMatchObject({ bar: 1, say: 1, area: 0, wave: 0, rail: from.rail }); expect(Math.abs(a.line - from.line)).toBeLessThan(2); expect(Math.abs(a.notes - from.notes)).toBeLessThan(2); expect(Math.abs(a.owl - from.owl)).toBeLessThan(2);
  const b = await at(400); expect(b).toMatchObject({ bar: 0, say: 0, area: 0 }); expect(b.line).toBeLessThan(a.line - 40); expect(b.notes).toBeLessThan(a.notes - 200);
  const c = await at(800); expect(c).toMatchObject({ area: 0, wave: 1, rail: from.rail }); expect(c.line).toBeLessThan(b.line); const d = await at(1249); expect(d.area).toBeGreaterThan(0.95); expect(d).toMatchObject({ line: c.line, notes: c.notes, owl: c.owl });
  await finish(page); await settled(page); expect(await runs(page)).toBe(1); await expect(page.locator('#strip-ghost > *')).toHaveCount(0);
  // Vẽ lại màn, sang màn khác rồi về, tải lại app
  await page.evaluate(() => { dispatchEvent(new Event('hashchange')); }); await page.evaluate(() => { location.hash = '#/notes'; }); await expect(page.locator('.is-meet')).toHaveCount(0); await page.evaluate(x => { location.hash = `#/note/${x}`; }, id); await expect(page.locator('.is-meet .strip-area').first()).toBeAttached(); await page.clock.runFor(200); expect(await runs(page)).toBe(1); await settled(page);
});

test('đúng thời lượng của bảng Motion; dải dựng lại giữa chừng thì chạy tiếp, không chạy lại từ đầu', async ({ page }) => {
  await talking(page); await watchRuns(page);
  await page.evaluate(() => { const w = window as any; new MutationObserver(() => { const on = document.documentElement.classList.contains('is-landing'); if (on) w.__t0 = performance.now(); else w.__t1 = performance.now(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] }); });
  await stop(page); await expect(landing(page)).toHaveCount(1);
  // Chờ ngay trong trang: máy chậm cũng không lỡ mất lượt chạy
  const now = await page.evaluate(async () => { const clock = document.querySelector('.pane-notes')!.getAnimations()[0]!; while (Number(clock.currentTime) < 200) await new Promise(r => setTimeout(r, 10)); (document.querySelector('#strip-box') as any)._html = ''; dispatchEvent(new Event('hashchange')); const t = (s: string) => document.querySelector(s)!.getAnimations().map(a => Number(a.currentTime)); return { wave: t('.strip-wave'), notes: t('.pane-notes') }; });
  expect(now.wave).toHaveLength(2); for (const t of now.wave) expect(Math.abs(t - now.notes[0]!)).toBeLessThan(40); expect(now.notes[0]).toBeGreaterThan(150);
  await settled(page); expect(await runs(page)).toBe(1); const took = await page.evaluate(() => (window as any).__t1 - (window as any).__t0); console.log(`#351 đo: cả lượt ${Math.round(took)} ms (không có cờ)`); expect(took).toBeGreaterThan(1200); expect(took).toBeLessThan(3000);
});

test('bấm giữa chừng: nút đang dời nhận đúng cú bấm, dải nhận bấm ở chỗ cuối, chuyển động kết thúc', async ({ page }) => {
  await talking(page); await watchRuns(page, 150); await stop(page); await expect(landing(page)).toHaveCount(1);
  // Nút Huỷ nằm trong tờ ghi chú đang dời: nhấn và nhả ở chỗ đang thấy, cách nhau 120 ms
  const b = (await page.locator('#sum-state [data-action="proc-cancel"]').boundingBox())!; await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.down(); await page.waitForTimeout(120); await expect(landing(page)).toHaveCount(1); await page.mouse.up();
  await settled(page); await expect(page.locator('#sum-state')).toBeHidden(); expect((await page.locator('#sum-state').count())).toBe(1); expect(await runs(page)).toBe(1);
});
test('bấm nút phát còn chưa hiện: phát ngay', async ({ page }) => {
  await talking(page); await watchRuns(page, 150); await stop(page); await expect(landing(page)).toHaveCount(1); await page.waitForFunction(() => (document.querySelector('#note-audio') as HTMLAudioElement | null)?.readyState! >= 1);
  const p = await page.evaluate(() => { const r = document.querySelector('#strip-box .strip-play')!.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }); await page.mouse.click(p[0]!, p[1]!);
  await settled(page); await expect(page.locator('#strip-box')).toHaveClass(/is-playing/);
});
test('bấm đúp vào ô ghi chú đang dời: con trỏ ở lại ô đó, lần nhấn thứ hai không bấm trúng phần tử khác; lần bấm sau có tác dụng như thường', async ({ page }) => {
  await talking(page); await watchRuns(page, 100); await stop(page); await expect(landing(page)).toHaveCount(1); const area = page.locator('#notes-area');
  // Khi trang về chỗ cuối, chỗ này thuộc dải: bấm trúng là phát file ghi âm
  const b = (await area.boundingBox())!; const at = [b.x + 90, b.y + 40] as const; const under = () => page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest('#notes-area'), at); expect(await under()).toBe(true);
  await page.evaluate(() => { const w = window as any; w.__hits = []; document.addEventListener('click', e => w.__hits.push((e.target as HTMLElement).id)); });
  await page.mouse.dblclick(...at); await settled(page); expect(await under()).toBe(false); await expect(area).toBeFocused(); expect(await page.evaluate(() => (window as any).__hits)).toEqual(['notes-area']);
  await page.keyboard.type('Nam ra soat'); await expect(area).toHaveValue(/Nam ra soat/); await page.locator('[data-action="t-find-open"]').click(); await expect(page.locator('#t-find-q')).toBeFocused();
});
test('bấm vào ô ghi chú đang dời rồi bấm phần tử khác: chỗ khác ngay sau đó, hay cùng chỗ sau một giây, đều có tác dụng', async ({ page }) => {
  await talking(page, { settings: { autoEnhance: true } }); await watchRuns(page, 100);
  for (const late of [false, true]) {
    if (late) await recordAgain(page); await stop(page); await expect(landing(page)).toHaveCount(1); const b = (await page.locator('#notes-area').boundingBox())!; await page.mouse.click(b.x + 90, b.y + 40); await settled(page); await expect(page.locator('#notes-area')).toBeFocused();
    if (late) { await page.clock.runFor(1000); await page.mouse.click(b.x + 90, b.y + 40); await expect(page.locator('#notes-area')).not.toBeFocused(); }
    else { await page.locator('[data-action="t-find-open"]').click(); await expect(page.locator('#t-find-q')).toBeFocused(); await page.locator('[data-action="t-find-close"]').click(); }
  }
});
test('bấm đúp vào một từ khi ô ghi chú đã gần tới chỗ cuối: từ đó được chọn như thường', async ({ page }) => {
  await talking(page); await page.evaluate(() => { const a = document.querySelector('#notes-area') as HTMLTextAreaElement; a.focus(); a.value = 'phathanh '.repeat(80); a.dispatchEvent(new Event('input', { bubbles: true })); a.blur(); });
  await watchRuns(page, 790); await stop(page); await expect(landing(page)).toHaveCount(1); const area = page.locator('#notes-area'); const b = (await area.boundingBox())!; await page.mouse.dblclick(b.x + 60, b.y + 70); await settled(page); await expect(area).toBeFocused();
  expect((await area.evaluate((e: HTMLTextAreaElement) => e.value.slice(e.selectionStart, e.selectionEnd))).trim()).toBe('phathanh');
});

test('nhấn chuột mà không có lần nhả (menu chuột phải của macOS, sang app khác): không đứng giữa chừng', async ({ page }) => {
  for (const [k, type] of ['contextmenu', 'blur'].entries()) {
    if (k) await recordAgain(page); else { await talking(page, { settings: { autoEnhance: false } }); await watchRuns(page); }
    await stop(page); await expect(landing(page)).toHaveCount(1); await page.evaluate(() => { document.querySelector('#notes-area')!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 2 })); }); await page.waitForTimeout(1500); await expect(landing(page)).toHaveCount(1);
    await page.evaluate(t => { (t === 'blur' ? window : document.querySelector('#notes-area')!).dispatchEvent(new Event(t, { bubbles: t !== 'blur' })); }, type); await settled(page); expect(await runs(page)).toBe(k + 1);
    await page.locator('.modal').getByRole('button', { name: 'Save', exact: true }).click(); await expect(page.locator('#modal-root .modal')).toHaveCount(0);
  }
});
test('cuộn, đổi cỡ cửa sổ, cửa sổ bị ẩn giữa chừng: kết thúc ngay; bản sao không có nút nào trùng', async ({ page }) => {
  for (const [k, act] of [() => page.mouse.wheel(0, 40), () => page.setViewportSize({ width: 1200, height: 820 }), () => page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); })].entries()) {
    if (k) await recordAgain(page); else { await talking(page, { settings: { autoEnhance: false } }); await watchRuns(page, 150); }
    await stop(page); await expect(landing(page)).toHaveCount(1); expect(await page.locator('#strip-ghost [id], #strip-ghost [data-action]').count()).toBe(0); await act(); await settled(page); expect(await runs(page)).toBe(k + 1);
    await page.locator('.modal').getByRole('button', { name: 'Save', exact: true }).click(); await expect(page.locator('#modal-root .modal')).toHaveCount(0);
  }
});
test('tắt tự xử lý: hộp Xem lại mở trên màn đang chuyển, bấm trong hộp có tác dụng ngay', async ({ page }) => {
  await talking(page, { settings: { autoEnhance: false } }); await watchRuns(page, 200); await stop(page); await expect(landing(page)).toHaveCount(1); await page.locator('.modal').getByRole('button', { name: 'Save', exact: true }).click(); await expect(page.locator('#modal-root .modal')).toHaveCount(0); await settled(page); expect(await runs(page)).toBe(1);
});
test('chưa có câu nào, chỉ có file ghi âm: sóng thành hàng chấm, lời thoại tới sau hiện như thường', async ({ page }) => {
  await page.context().grantPermissions(['microphone']); const reply = gate(); await mockWhisper(page, reply.shut); await openApp(page, { clock: 'flow', settings: { ...BASE_SETTINGS, recording: { countdown: false }, ai: { stt: { provider: 'local-stt', model: '', endpoint: 'http://127.0.0.1:17821' } } } }); const id = await recordFromHome(page, { started: skipToRecording }); await page.clock.runFor(2100); await watchRuns(page); await stop(page); await expect(landing(page)).toHaveCount(1);
  await expect(page.locator('#strip-box .strip-play')).toBeAttached(); await settled(page); reply.open(); await expect(page.locator('#transcript-list .t-line').first()).toBeAttached({ timeout: 10_000 }); await settled(page); expect(await runs(page)).toBe(1); expect(id).toBeTruthy();
});

test('đang gõ lúc dừng, gõ tiếp giữa chừng: con trỏ, chữ và ⌘Z còn nguyên; phím kết thúc chuyển động', async ({ page }) => {
  await talking(page); const area = page.locator('#notes-area'); await area.click(); await page.keyboard.type('mot hai'); for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowLeft');
  await watchRuns(page, 150); await page.evaluate(() => (document.querySelector('[data-action="rec-stop"]') as HTMLElement).click()); await expect(landing(page)).toHaveCount(1); const caret = () => area.evaluate((e: HTMLTextAreaElement) => [document.activeElement === e, e.selectionStart]);
  expect(await caret()).toEqual([true, 3]); await page.keyboard.type(' ba'); await settled(page); await expect(area).toHaveValue('mot ba hai'); expect(await caret()).toEqual([true, 6]);
  // Kết thúc giữa lúc gõ không gỡ node nào: cả cụm vừa gõ là một nhóm hoàn tác
  await page.keyboard.type(' bon'); await expect(area).toHaveValue('mot ba bon hai'); await page.keyboard.press(`${MOD}+z`); await expect(area).toHaveValue('mot hai'); await page.keyboard.press(`${MOD}+z`); await expect(area).toHaveValue(''); expect(await runs(page)).toBe(1);
});
test('đang gõ mà để chuyển động tự xong: gõ trước và sau lúc xong vẫn là một nhóm hoàn tác', async ({ page }) => {
  await talking(page); const area = page.locator('#notes-area'); await area.click(); await watchRuns(page, 200); await page.evaluate(() => (document.querySelector('[data-action="rec-stop"]') as HTMLElement).click()); await expect(landing(page)).toHaveCount(1);
  // Chữ vào ô mà không qua phím (đọc chính tả, bộ gõ): không có keydown nên chuyển động chạy tiếp
  const cdp = await page.context().newCDPSession(page); await cdp.send('Input.insertText', { text: 'abc' }); await expect(landing(page)).toHaveCount(1); await finish(page); await settled(page); await expect(area).toHaveValue('abc'); await expect(area).toBeFocused(); expect(await page.locator('#strip-ghost > *').count()).toBe(1);
  await page.keyboard.press(`${MOD}+z`); await expect(area).toHaveValue('');
});

test('đổi màn và ghi lại giữa chừng: có tác dụng ngay, không để lại gì', async ({ page }) => {
  const id = await talking(page); await watchRuns(page, 150); await stop(page); await expect(landing(page)).toHaveCount(1);
  await page.evaluate(() => { location.hash = '#/tasks'; }); await expect(landing(page)).toHaveCount(0); await expect(page.locator('#strip-ghost')).toHaveCount(0);
  await page.evaluate(x => { location.hash = `#/note/${x}`; }, id); await expect(page.locator('.is-meet')).toBeVisible(); await settled(page); expect(await runs(page)).toBe(1);
  // Ghi thêm vào ghi chú này rồi dừng: một lượt mới; bấm Ghi âm mới giữa lượt đó thì vào thẳng màn đang ghi
  await recordAgain(page); await stop(page); await expect(landing(page)).toHaveCount(1); expect(await runs(page)).toBe(2);
  await recordAgain(page); await expect(landing(page)).toHaveCount(0); await expect(page.locator('.rl-now')).toHaveCount(1);
});

test('Giảm chuyển động: mọi thứ có ngay tại chỗ', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' }); await talking(page); await watchRuns(page); await stop(page); await expect(page.locator('.is-meet .strip-area').first()).toBeAttached(); await settled(page); expect(await runs(page)).toBe(0);
});
test('app tự dừng, hay cửa sổ đang ẩn: hiện trạng thái cuối', async ({ page }) => {
  // Hết giờ ghi tối đa: maxMin 1 phút, đồng hồ của trang tua qua
  await talking(page, { settings: { recording: { source: 'mic-tab', countdown: false, precheck: false, maxMin: 1 } } }); await watchRuns(page); await page.clock.runFor(61_000); await expect(page.locator('.is-meet')).toBeVisible({ timeout: 10_000 }); await settled(page); expect(await runs(page)).toBe(0);
  await recordAgain(page); await page.evaluate(() => { document.documentElement.classList.add('is-window-hidden'); (document.querySelector('[data-action="rec-stop"]') as HTMLElement).click(); });
  await expect(page.locator('.is-meet')).toBeVisible(); await page.evaluate(() => document.documentElement.classList.remove('is-window-hidden')); await settled(page); expect(await runs(page)).toBe(0);
});
test('dừng khi đang ở màn khác rồi mở ghi chú: không chạy', async ({ page }) => {
  const id = await talking(page); await watchRuns(page); await page.evaluate(() => { location.hash = '#/home'; }); await page.locator('#recbar-root [data-action="rec-stop"]').click(); await expect(page.locator('#recbar-root [data-action="rec-stop"]')).toHaveCount(0); await page.evaluate(x => { location.hash = `#/note/${x}`; }, id); await expect(page.locator('.is-meet')).toBeVisible(); await page.clock.runFor(200); expect(await runs(page)).toBe(0);
});

test('ghi âm cho ghi chú đã có quyết định: từng lá cờ rơi, sau vùng màu', async ({ page }) => {
  // Ghi chú có biên bản mà chưa có bản ghi; ba quyết định là ba câu đầu của bản ghi mới (lời thoại mẫu tiếng Anh)
  const note = meeting({ audio: null, transcript: [], tsource: null }); note.enhanced.times = null; note.enhanced.decisions = [1, 2, 3].map(i => recording[`sampleScript.${i}` as keyof typeof recording]);
  await page.clock.install(); await page.context().grantPermissions(['microphone']); await openNote(page, note, { motion: 'no-preference', lang: 'en', sound: false, settings: { autoEnhance: false, privacy: { cloudSpeech: 'never' }, recording: { source: 'mic', countdown: false, precheck: false } } });
  await watchFile(page); await page.keyboard.press('r'); await skipToRecording(page);
  await expect(async () => { await page.clock.runFor(500); await expect(page.locator('#transcript-list .t-line')).toHaveCount(3, { timeout: 50 }); }).toPass({ intervals: [20], timeout: 20_000 }); await watchRuns(page, 0); await stop(page); await expect(landing(page)).toHaveCount(1);
  const flags = (t: number) => page.evaluate(t => { for (const a of document.querySelector('.is-meet')!.getAnimations({ subtree: true })) if (a.playState === 'paused') a.currentTime = t; return [...document.querySelectorAll('.strip-flag > span')].map(e => Math.round(+getComputedStyle(e).opacity * 10) / 10); }, t);
  expect(await flags(1249)).toEqual([0, 0, 0]); expect(await flags(1250 + 230)).toEqual([1, 0, 0]); expect(await flags(1250 + 460)).toEqual([1, 1, 0]); expect(await flags(1250 + 689)).toEqual([1, 1, 1]);
  await finish(page); await settled(page); expect(await runs(page)).toBe(1);
});
test('biên bản xong giữa lúc chuyển động: cờ của nó hiện ngay, không rơi, không chạy lại', async ({ page }) => {
  await talking(page, { delay: 300 }); await say(page, 'Mình dùng phương án hai nhé.'); await watchRuns(page, 100); await stop(page); await expect(page.locator('.strip-flag')).toHaveCount(1); await expect(landing(page)).toHaveCount(1);
  expect(await page.evaluate(() => [...document.querySelectorAll('.strip-flag > *')].map(e => [getComputedStyle(e).opacity, e.getAnimations().length]))).toEqual([['1', 0], ['1', 0]]); expect(await runs(page)).toBe(1); await page.keyboard.press('Shift'); await settled(page);
});

for (const [width, height] of [[900, 820], [380, 760]] as const) test(`cửa sổ ${width} px: chạy xong về đúng trạng thái cuối, trang không cuộn ngang`, async ({ page }) => {
  await page.setViewportSize({ width, height }); await talking(page); await watchRuns(page, 100); await stop(page); await expect(landing(page)).toHaveCount(1); expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await finish(page); await settled(page); expect(await runs(page)).toBe(1);
});
test('đang đọc lại lúc dừng: không có sóng để dời, dải hiện dần tại chỗ', async ({ page }) => {
  await talking(page); await page.locator('.rl-now').focus(); await page.keyboard.press('ArrowUp'); await expect(page.locator('.editor.rl.is-reading')).toBeVisible(); await watchRuns(page, 100); await stop(page); await expect(landing(page)).toHaveCount(1);
  expect(await page.evaluate(() => getComputedStyle(document.querySelector('.strip-wave')!).transform)).toBe('none'); await page.keyboard.press('Shift'); await settled(page);
});
