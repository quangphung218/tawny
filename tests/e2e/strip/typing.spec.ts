import { expect, test, type Page } from '@playwright/test';
import { caretEnd, ID, meeting, openNote, soundReady, stored, tab } from './meeting';
import { fakeServers, LLM_READY } from '../ai/helpers';
import { gate } from '../recording/helpers';

/* #351: đang gõ ghi chú hay sửa một dòng lời thoại thì phát, tua, cuộn theo và vẽ lại dải không đụng ô đang gõ (#233: không gỡ node). */
test.use({ viewport: { width: 1280, height: 820 } });
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';
// Chữ gõ trong test ⌘Z là ASCII: Playwright chèn chữ có dấu bằng insertText, Chromium cắt nhóm hoàn tác ở đó
const mine = (page: Page) => tab(page, 'mine');
const area = (page: Page) => page.locator('#notes-area');
const playing = (page: Page) => page.evaluate(() => { const a = document.querySelector('#note-audio') as HTMLAudioElement; return !a.paused && a.currentTime; });

test('gõ ghi chú, bấm cờ, gõ tiếp: con trỏ ở lại, ⌘Z bỏ được hết phần vừa gõ', async ({ page }) => {
  await openNote(page); await soundReady(page); await mine(page); const raw = meeting().raw as string; await area(page).click(); await page.keyboard.press(`${MOD}+End`); await page.keyboard.press('End');
  await page.keyboard.type(' mot'); await page.locator('.strip-flag').nth(1).click(); await expect(area(page)).toBeFocused(); await expect.poll(() => playing(page)).toBeGreaterThan(1449);
  await page.waitForTimeout(500); await page.keyboard.type(' hai'); await page.waitForTimeout(700); await page.keyboard.type(' ba'); await expect(area(page)).toHaveValue(raw + ' mot hai ba'); await expect(page.locator('.t-line.is-playing')).toHaveCount(1);
  // Phát và cuộn theo không cắt nhóm: ' hai' và ' ba' đi cùng một lần ⌘Z; bấm cờ dời cửa sổ lời thoại nên phần trước đó là một nhóm riêng
  await page.keyboard.press(`${MOD}+z`); await expect(area(page)).toHaveValue(raw + ' mot'); await page.keyboard.press(`${MOD}+z`); await expect(area(page)).toHaveValue(raw);
});
test('sửa một dòng lời thoại trong lúc phát: ô sửa còn nguyên, khung không cuộn đi', async ({ page }) => {
  await openNote(page); await soundReady(page); await tab(page, 'side'); await page.locator('#strip-box .strip-play').click(); await expect.poll(() => playing(page)).toBeTruthy();
  await page.locator('#transcript-list .t-line').nth(3).locator('.t-text').dblclick(); const ed = page.locator('.t-text.is-editing'); await expect(ed).toBeFocused(); await caretEnd(page); await page.keyboard.type(' xong'); const top = await page.locator('#transcript-body').evaluate(e => e.scrollTop);
  await page.locator('.strip-flag').nth(2).click(); await page.waitForTimeout(600); await expect(ed).toBeFocused(); await page.keyboard.type(' nhé'); await expect(ed).toHaveText(/ xong nhé$/); expect(await page.locator('#transcript-body').evaluate(e => e.scrollTop)).toBe(top);
  await page.keyboard.press('Enter'); expect((await stored(page)).transcript[3][1]).toMatch(/ xong nhé$/);
});
test('đang phát: mở và đóng Hỏi đáp, đổi tab, đổi thư mục, thêm nhãn thì âm thanh không ngắt; mở ghi chú khác thì dừng', async ({ page }) => {
  await openNote(page, meeting(), { notes: [meeting(), { ...meeting({ id: 'n-2', title: 'Khác' }) }], folders: [{ id: 'kh', name: 'Khách hàng', color: '#D5C2EF' }] }); await soundReady(page); await page.locator('.strip-flag').first().click(); await expect.poll(() => playing(page)).toBeTruthy();
  const node = await page.locator('#note-audio').elementHandle(); const still = async (what: string) => { const a = await playing(page); await page.waitForTimeout(350); expect(await playing(page), what).toBeGreaterThan(a as number); expect(await node!.evaluate(x => x.isConnected), what).toBe(true); };
  await page.keyboard.press('c'); await expect(page.locator('#chat-input')).toBeFocused(); await still('mở Hỏi đáp'); await page.keyboard.press('Escape'); await still('đóng Hỏi đáp'); await mine(page); await still('đổi tab');
  await page.locator('.meta-folder .sel-box').click(); await page.locator('.sel-opt', { hasText: 'Khách hàng' }).click(); await still('đổi thư mục');
  await page.goto('/#/note/n-2'); await expect(page.locator('#note-title-input')).toHaveValue('Khác'); await page.waitForTimeout(300); expect(await playing(page)).toBe(false); expect(await node!.evaluate(x => (x as HTMLAudioElement).paused || !x.isConnected)).toBe(true);
  await expect(page.locator('.strip-needle:visible')).toHaveCount(0);
});
test('đang phát mà đổi cỡ cửa sổ hay bấm dải lúc Hỏi đáp mở: vẫn phát, Hỏi đáp vẫn mở', async ({ page }) => {
  await openNote(page); await soundReady(page); await page.locator('.strip-flag').first().click(); await expect.poll(() => playing(page)).toBeTruthy(); const node = await page.locator('#note-audio').elementHandle();
  for (const [width, height] of [[900, 820], [360, 760], [1280, 820]] as const) { await page.setViewportSize({ width, height }); await page.waitForTimeout(200); expect(await playing(page), `${width}`).toBeTruthy(); expect(await node!.evaluate(x => x.isConnected)).toBe(true); }
  await page.keyboard.press('c'); await expect(page.locator('#chat-input')).toBeVisible(); await page.locator('.strip-flag').nth(1).click(); await expect.poll(() => playing(page)).toBeGreaterThan(1449); await expect(page.locator('#chat-input')).toBeVisible();
});
test('đổi tên người nói và đổi người nói của một dòng: tên và màu trên dải đổi theo', async ({ page }) => {
  await openNote(page); await tab(page, 'side'); const names = page.locator('.strip-name strong'); await expect(names.filter({ hasText: 'Dũng' }).first()).toBeVisible();
  const line = page.locator('#transcript-list .t-line').nth(1); await line.locator('[data-action="t-speaker"]').click(); await page.locator('.menu:not(.is-leaving) [data-action="t-spk-set"][data-who="me"]').click(); await expect(line).toHaveAttribute('data-v', 'me');
  await page.locator('.toolbar [data-action="open-note-menu"]').click(); await page.locator('.menu:not(.is-leaving) [data-action="open-speakers"]').click();
  const inputs = page.locator('#modal-root input'); const k = await inputs.evaluateAll(a => a.findIndex(x => (x as HTMLInputElement).value === 'Trần Quốc Dũng')); await inputs.nth(k).fill('Lê Hoàng Nam'); await page.locator('#modal-root .modal-foot .btn-primary').click();
  await expect(names.filter({ hasText: /Nam$/ }).first()).toBeVisible(); await expect(names.filter({ hasText: 'Dũng' })).toHaveCount(0);
});
test('tự cuộn lời thoại trong lúc phát: không bị kéo về câu đang phát, tới lần bấm kế tiếp', async ({ page }) => {
  await openNote(page); await soundReady(page); await tab(page, 'side'); await page.locator('.strip-flag').first().click(); await expect(page.locator('.t-line.is-playing')).toBeInViewport();
  await page.locator('#transcript-body').hover(); await page.mouse.wheel(0, -3000); await page.waitForTimeout(200); const top = await page.locator('#transcript-body').evaluate(e => e.scrollTop);
  await page.evaluate(() => { (document.querySelector('#note-audio') as HTMLAudioElement).currentTime = 1300; }); await page.waitForTimeout(700); expect(Math.abs(await page.locator('#transcript-body').evaluate(e => e.scrollTop) - top)).toBeLessThan(4);
  await page.locator('.strip-flag').nth(1).click(); await expect(page.locator('.t-line.is-playing')).toBeInViewport();
});

test.describe('viết biên bản', () => {
  const bare = () => meeting({ enhanced: null, transcript: meeting().transcript.slice(0, 40) });
  const state = (page: Page) => page.locator('#sum-state');
  test('đang viết: "Đang viết biên bản…", giờ và Huỷ; ghi chú vẫn thấy, vẫn gõ được; xong thì ⌘Z còn đủ', async ({ page }) => {
    const srv = await fakeServers(page, { failIf: () => true }); await openNote(page, bare(), { settings: LLM_READY }); await page.locator('.toolbar [data-action="enhance"]').click(); await expect(state(page)).toHaveAttribute('data-state', 'fail'); await page.locator('#modal-root [data-action="close-modal"]').first().click();
    const reply = gate(); srv.failIf = undefined; srv.delay = reply.shut; await state(page).locator('[data-action="sum-retry"]').click();
    await expect(state(page)).toHaveAttribute('data-state', 'busy'); await expect(state(page).locator('h2')).toHaveText('Đang viết biên bản…'); await expect(page.locator('#proc-time')).toHaveCount(1); await expect(page.locator('.recbar.is-proc')).toHaveCount(0); await expect(state(page).locator('[data-action="proc-cancel"]')).toBeVisible();
    await area(page).click(); await page.keyboard.press(`${MOD}+End`); await page.keyboard.type(' them mot'); await page.waitForTimeout(300); await page.keyboard.type(' y'); const raw = bare().raw + ' them mot y';
    reply.open(); await expect(page.locator('.mt-tabs')).toBeVisible({ timeout: 8000 }); await expect(page.locator('.mt-tabs [data-value="mine"]')).toHaveAttribute('aria-selected', 'true'); await expect(state(page)).toBeHidden(); await expect(area(page)).toBeFocused(); await expect(area(page)).toHaveValue(raw);
    // Màn vẽ lại lúc có biên bản nên phần gõ trước đó là một nhóm riêng: hai lần ⌘Z về đúng chữ ban đầu, không mất phần nào
    await page.keyboard.type(' nua'); await page.keyboard.press(`${MOD}+z`); await expect(area(page)).toHaveValue(raw); await page.keyboard.press(`${MOD}+z`); await expect(area(page)).toHaveValue(bare().raw);
  });
  // Vòng sửa 1 của #394: chưa có biên bản thì hai khung cạnh nhau, khung đã chọn có thể khác khung đang gõ. Biên bản xong thì chỉ còn một khung.
  // Gõ chậm qua lúc đó: chữ nào rơi ra ngoài ô sẽ thành phím tắt (c mở Hỏi đáp, n tạo ghi chú mới)
  const SAID = ' mot hai ba bon nam sau bay tam chin muoi';
  const places: Record<string, { open: (page: Page) => Promise<unknown>; box: string; tab: 'mine' | 'side'; kept?: (page: Page) => Promise<string> }> = {
    'Ghi chú của tôi, khung đã chọn là Lời thoại': { open: async page => { await page.evaluate(() => (document.querySelector('.pane-switch [data-value="side"]') as HTMLElement).click()); await expect(page.locator('.editor-grid')).toHaveAttribute('data-pane', 'side'); await area(page).click(); }, box: '#notes-area', tab: 'mine', kept: async page => (await stored(page)).raw },
    'Ghi chú của tôi, trước đó xem biên bản của ghi chú khác': { open: async page => { await page.goto('/#/note/n-2'); await expect(page.locator('.mt-tabs [data-value="enhanced"]')).toHaveAttribute('aria-selected', 'true'); await page.goto('/#/note/' + ID); await area(page).click(); }, box: '#notes-area', tab: 'mine', kept: async page => (await stored(page)).raw },
    'một dòng lời thoại': { open: async page => { await page.locator('#transcript-list .t-line').nth(3).locator('.t-text').dblclick(); }, box: '.t-text.is-editing', tab: 'side', kept: async page => { await page.keyboard.press('Enter'); return (await stored(page)).transcript[3][1]; } },
    'ô tìm trong lời thoại': { open: page => page.locator('#side-pane [data-action="t-find-open"]').click(), box: '#t-find-q', tab: 'side' },
    'ô Hỏi đáp': { open: page => page.locator('#side-pane [data-action="toggle-chat"]').click(), box: '#chat-input', tab: 'side' },
  };
  for (const [name, p] of Object.entries(places)) test(`đang gõ ở ${name} thì biên bản xong: đủ chữ, con trỏ ở nguyên, không phím nào thành phím tắt`, async ({ page }) => {
    const srv = await fakeServers(page, { failIf: () => true }); const note = bare(); await openNote(page, note, { settings: LLM_READY, notes: [note, meeting({ id: 'n-2', title: 'Khác' })] });
    await page.locator('.toolbar [data-action="enhance"]').click(); await expect(state(page)).toHaveAttribute('data-state', 'fail'); await page.locator('#modal-root [data-action="close-modal"]').first().click();
    const reply = gate(); srv.failIf = undefined; srv.delay = reply.shut; await state(page).locator('[data-action="sum-retry"]').click(); await expect(state(page)).toHaveAttribute('data-state', 'busy');
    await p.open(page); const box = page.locator(p.box); await expect(box).toBeFocused(); if (p.box === '#notes-area') await page.keyboard.press(`${MOD}+End`); else if (p.box.startsWith('.t-text')) await caretEnd(page);
    const text = () => box.evaluate(e => (e as HTMLInputElement).value ?? e.textContent!); const was = await text();
    // Server trả lời giữa lúc đang gõ; gõ tiếp, không nghỉ, tới khi biên bản đã vào ghi chú rồi gõ nốt
    let n = 0; const key = () => page.keyboard.type(SAID[n++]!, { delay: 30 }); while (n < 8) await key(); reply.open();
    while (!(await stored(page)).enhanced) { expect(n, 'biên bản xong trước khi gõ hết').toBeLessThan(SAID.length - 8); await key(); }
    while (n < SAID.length) await key();
    await expect(box).toBeFocused(); expect(await text()).toBe(was + SAID);
    await expect(page.locator(`.mt-tabs [data-value="${p.tab}"]`)).toHaveAttribute('aria-selected', 'true'); expect(new URL(page.url()).hash).toBe('#/note/' + ID); if (p.kept) await expect.poll(() => p.kept!(page)).toBe(was + SAID);
  });
  test('đang đọc Lời thoại của ghi chú khác thì biên bản xong: màn đang đọc giữ nguyên', async ({ page }) => {
    const srv = await fakeServers(page, { failIf: () => true }); const note = bare(); await openNote(page, note, { settings: LLM_READY, notes: [note, meeting({ id: 'n-2', title: 'Khác' })] });
    await page.locator('.toolbar [data-action="enhance"]').click(); await expect(state(page)).toHaveAttribute('data-state', 'fail'); await page.locator('#modal-root [data-action="close-modal"]').first().click();
    const reply = gate(); srv.failIf = undefined; srv.delay = reply.shut; await state(page).locator('[data-action="sum-retry"]').click(); await expect(state(page)).toHaveAttribute('data-state', 'busy');
    await page.goto('/#/note/n-2'); await tab(page, 'side'); await expect(page.locator('.editor-grid')).toHaveAttribute('data-pane', 'side');
    reply.open(); await expect.poll(async () => !!(await stored(page)).enhanced, { timeout: 10_000 }).toBe(true); await page.waitForTimeout(300); await expect(page.locator('.editor-grid')).toHaveAttribute('data-pane', 'side');
    // Mở lại ghi chú vừa xong: thấy Biên bản
    await page.goto('/#/note/' + ID); await expect(page.locator('.mt-tabs [data-value="enhanced"]')).toHaveAttribute('aria-selected', 'true');
  });
  test('viết lỗi: "Chưa viết được biên bản", Thử lại, Tóm tắt nhanh; Huỷ thì về như chưa viết', async ({ page }) => {
    const srv = await fakeServers(page, { down: true }); await openNote(page, bare(), { settings: LLM_READY }); await page.locator('.toolbar [data-action="enhance"]').click(); await expect(page.locator('#modal-root .modal')).toBeVisible(); await page.locator('#modal-root [data-action="close-modal"]').first().click();
    await expect(state(page).locator('h2')).toHaveText('Chưa viết được biên bản'); expect((await stored(page)).sumFail).toBe(true); await expect(page.locator('.toolbar [data-action="enhance"]:visible')).toHaveCount(0); await expect(area(page)).toBeVisible();
    await page.reload(); await expect(state(page)).toHaveAttribute('data-state', 'fail'); // mở lại app vẫn biết
    srv.down = false; srv.delay = gate().shut; await state(page).locator('[data-action="sum-retry"]').click(); await expect(state(page)).toHaveAttribute('data-state', 'busy'); await state(page).locator('[data-action="proc-cancel"]').click(); await expect(state(page)).toBeHidden(); await expect(page.locator('.toolbar [data-action="enhance"]')).toBeVisible(); await expect(page.locator('#modal-root .modal')).toHaveCount(0);
    srv.down = true; await page.locator('.toolbar [data-action="enhance"]').click(); await expect(state(page)).toHaveAttribute('data-state', 'fail'); await page.locator('#modal-root [data-action="close-modal"]').first().click();
    await state(page).locator('[data-action="sum-local"]').click(); await expect(page.locator('.enhanced')).toBeVisible(); expect((await stored(page)).sumFail).toBeUndefined(); expect(ID).toBeTruthy();
  });
});
