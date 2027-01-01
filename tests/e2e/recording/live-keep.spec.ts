import { expect, test, type Page } from '@playwright/test';
import { BASE_SETTINGS, noteOf, openApp, settingsOf, skipToRecording, STORE_KEY, watchFile } from './helpers';
import { fakeTalk, heardAll, loud, say, startLive, stay, still } from './live-helpers';
import { openSide } from '../side-tab';

/* #329, vòng review 1 của PR #346: bắt đầu ghi và làm việc lúc đang ghi không làm mất chữ, focus hay nút nào. */
const ID = 'n-keep';
const NOTE = {
  id: ID, title: 'Họp nhóm', date: '2026-10-02', start: '13:00', end: '', calendar: false, attendees: ['me'], folder: '', tags: [], template: 'general', duration: 0,
  raw: 'Ghi chú tay.', transcript: [], enhanced: { summary: 'Tóm tắt cũ.', points: ['Ý một'], decisions: [], actions: [], questions: [] },
};
/** Mở một ghi chú có sẵn bản tóm tắt, chưa ghi âm */
async function openNote(page: Page, countdown = false) {
  await page.context().grantPermissions(['microphone']); await fakeTalk(page);
  await openApp(page, { clock: 'flow', settings: { ...BASE_SETTINGS, autoEnhance: false, recording: { source: 'mic', countdown, precheck: false, noise: false, echo: false, agc: false }, privacy: { cloudSpeech: 'always' } } });
  await page.evaluate(([k, n]) => { const s = JSON.parse(localStorage.getItem(k) as string); s.notes.unshift(n); localStorage.setItem(k, JSON.stringify(s)); }, [STORE_KEY, NOTE] as const);
  await page.reload(); await page.goto('/#/note/' + ID); await expect(page.locator('#note-title-input')).toHaveValue('Họp nhóm'); await watchFile(page);
}
/** Bắt đầu ghi mà focus vẫn ở ô đang gõ, như menu của app, menubar và phím tắt toàn máy trên bản desktop */
const startKeepingFocus = (page: Page) => page.evaluate(id => { const b = document.createElement('button'); b.dataset.action = 'rec-start'; b.dataset.note = id; document.querySelector('#view .screen')!.append(b); b.click(); b.remove(); }, ID);
/** Bản ghi vẫn chạy, không có dấu, vẫn ở ghi chú này */
async function stillRecording(page: Page) {
  await expect(page.locator('.editor.rl')).toBeVisible(); expect(await page.locator('#marks-row .mark-line').count()).toBe(0); expect(page.url()).toContain(ID);
}
const FIELDS: { name: string; open: (page: Page) => Promise<void>; kept: (page: Page) => Promise<void> }[] = [
  {
    name: 'Hỏi đáp',
    open: async page => { await openSide(page); await page.locator('[data-action="toggle-chat"]').first().click(); await page.locator('#chat-input').click(); await page.keyboard.type('Ai làm phần '); },
    kept: async page => { await openSide(page); await page.locator('[data-action="toggle-chat"]').first().click(); await expect(page.locator('#chat-input')).toHaveValue('Ai làm phần '); },
  },
  {
    name: 'Tóm tắt',
    open: async page => { await page.locator('[data-enh="summary"]').click(); await page.keyboard.press('End'); await page.keyboard.type(' Thêm chữ.'); },
    kept: async page => { expect((await noteOf(page, ID)).enhanced.summary).toBe('Tóm tắt cũ. Thêm chữ.'); },
  },
  {
    name: 'nhãn',
    open: async page => { await page.locator('[data-action="add-tag"]').first().click(); await page.locator('#tag-edit-input').fill('gấp'); },
    kept: async page => { expect((await noteOf(page, ID)).tags).toEqual(['gấp']); },
  },
];
for (const countdown of [false, true]) for (const f of FIELDS) {
  test(`gõ dở ở ${f.name}, bắt đầu ghi${countdown ? ' có đếm ngược' : ''}, gõ tiếp "mrn": vẫn ghi, chữ gõ tiếp vào ô ghi chú, chữ gõ dở còn sau khi dừng`, async ({ page }) => {
    await openNote(page, countdown); await f.open(page); await startKeepingFocus(page); await skipToRecording(page); await loud(page, 'mic', true);
    await expect(page.locator('#notes-area')).toBeFocused(); await page.keyboard.type('mrn'); await page.clock.runFor(1200);
    await stillRecording(page); await expect(page.locator('#notes-area')).toHaveValue('Ghi chú tay.mrn');
    await page.locator('.rec-stop').click(); await expect(page.locator('.editor.rl')).toHaveCount(0);
    await page.locator('#modal-root [role="dialog"]').waitFor(); await page.keyboard.press('Escape'); await expect(page.locator('#modal-root [role="dialog"]')).toHaveCount(0); // hộp Xem lại bản ghi
    await f.kept(page);
  });
}
test('360×560: đang gõ câu hỏi thì bắt đầu ghi: sang tab ghi chú, gõ tiếp ở ô ghi chú', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 560 }); await openNote(page); await page.keyboard.press('c'); await page.locator('#chat-input').fill('Ai chốt?');
  await startKeepingFocus(page); await skipToRecording(page); await expect(page.locator('#notes-area')).toBeVisible(); await expect(page.locator('#notes-area')).toBeFocused();
});
test('đang gõ ghi chú tay thì bắt đầu ghi: con trỏ ở nguyên chỗ', async ({ page }) => {
  await openNote(page); await page.locator('.mt-tabs [data-value="mine"]').click(); const area = page.locator('#notes-area'); await area.click(); await page.keyboard.press('ControlOrMeta+Home'); await area.evaluate((a: HTMLTextAreaElement) => a.setSelectionRange(3, 3));
  await startKeepingFocus(page); await skipToRecording(page); await expect(area).toBeFocused(); await page.keyboard.type('X'); await expect(area).toHaveValue('GhiX chú tay.');
});
test('câu hỏi gửi rồi thì không hiện lại', async ({ page }) => {
  await openNote(page); await openSide(page); await page.locator('[data-action="toggle-chat"]').first().click(); await page.locator('#chat-input').fill('Ai chốt?'); await page.keyboard.press('Enter');
  await expect(page.locator('#chat-input')).toHaveValue(''); 
  // Đóng rồi mở lại khung Hỏi đáp: ô nhập được vẽ mới từ chữ đang giữ
  for (const n of [0, 1]) { await page.locator('#view [data-action="toggle-chat"]').first().dispatchEvent('click'); await expect(page.locator('#chat-input')).toHaveCount(n); }
  await expect(page.locator('#chat-input')).toHaveValue('');
});

const inside = (page: Page, sel: string) => page.evaluate(s => { const b = document.querySelector(s)!.getBoundingClientRect(); return b.height > 0 && b.left >= 0 && b.top >= 0 && b.right <= innerWidth && b.bottom <= innerHeight; }, sel);
for (const [w, h] of [[1280, 820], [360, 560]] as const) {
  test(`${w}×${h}: người khác im quá một phút, ở màn khác vẫn thấy dòng nhắc`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h }); await startLive(page, { both: true }); await loud(page, 'mic', true); await heardAll(page, true);
    await page.evaluate(() => { location.hash = '#/home'; }); await page.clock.runFor(66_000);
    await expect(page.locator('#recbar-root [data-other-warn]')).toBeVisible(); expect(await inside(page, '#recbar-root [data-other-warn]')).toBe(true);
    expect(await inside(page, '#recbar-root [data-action="other-warn-close"]')).toBe(true);
  });
}

test('đóng thanh tìm: focus về chỗ đứng trước khi mở; ô đó đã mất thì về câu đang nói', async ({ page }) => {
  await startLive(page); await say(page, 'Một câu có chữ cần tìm.'); const area = page.locator('#notes-area');
  await area.click(); await page.keyboard.press('ControlOrMeta+f'); await expect(page.locator('#t-find-q')).toBeFocused();
  await page.keyboard.press('Escape'); await expect(page.locator('#t-find-q')).toHaveCount(0); await expect(area).toBeFocused();
  await area.evaluate((a: HTMLElement) => a.blur()); await page.keyboard.press('ControlOrMeta+f'); await expect(page.locator('#t-find-q')).toBeFocused(); await page.keyboard.press('Escape');
  await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('#rl-now, #transcript-list'))).toBe(true);
});
test('360×560: mở rồi đóng thanh tìm lúc đang gõ ghi chú thì về lại tab ghi chú, vẫn ở ô đang gõ', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 560 }); await startLive(page); await say(page, 'Một câu.'); await page.locator('.rl-tabs button').nth(1).click(); const area = page.locator('#notes-area'); await area.click();
  await page.keyboard.press('ControlOrMeta+f'); await expect(page.locator('#t-find-q')).toBeFocused(); await page.keyboard.press('Escape'); await expect(area).toBeVisible(); await expect(area).toBeFocused();
});

test('12 dấu: danh sách cao tối đa 3 hàng, dấu mới nhất thấy được, cuộn được bằng phím', async ({ page }) => {
  await startLive(page); const row = page.locator('#marks-row');
  for (let i = 0; i < 12; i++) { await page.locator('.rec-toolbar [data-action="rec-mark"]').click(); await page.clock.runFor(1000); }
  await expect(row.locator('.mark-line')).toHaveCount(12); expect((await row.boundingBox())!.height).toBeLessThanOrEqual(100);
  expect(await row.evaluate(r => { const b = r.getBoundingClientRect(); const l = r.lastElementChild!.getBoundingClientRect(); return l.top >= b.top - 1 && l.bottom <= b.bottom + 1; })).toBe(true);
  await row.focus(); await expect(row).toBeFocused();
});

test('menu "+" khi đang ghi: Tìm và Sao chép lời thoại, chỉ khi đã có câu', async ({ page }) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']); await startLive(page); const plus = page.locator('#view [data-action="rec-capture-menu"]'); const item = (a: string) => page.locator(`.menu [data-action="${a}"]`);
  await plus.click(); await expect(item('media-shot')).toBeVisible(); await expect(item('t-find-open')).toHaveCount(0); await expect(item('copy-transcript')).toHaveCount(0); await page.keyboard.press('Escape');
  await say(page, 'Câu để sao chép.'); await plus.click(); await expect(item('copy-transcript')).toHaveText(/Copy transcript/); await item('copy-transcript').click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain('Câu để sao chép.');
  await expect(page.locator('.menu')).toHaveCount(0); await plus.click(); await item('t-find-open').click(); await expect(page.locator('#t-find-q')).toBeFocused(); await page.keyboard.press('Escape'); await expect(plus).toBeFocused();
});

for (const [w, h] of [[1280, 820], [900, 700], [360, 560]] as const) {
  test(`${w}×${h}: đang đọc lại, thông báo và thẻ họp không che dải Về câu đang nói`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h }); await startLive(page); await say(page, ...Array.from({ length: 60 }, (_, i) => `Câu ${i + 1}.`)); await stay(page);
    const b = (await page.locator('.rl-talk').boundingBox())!; await page.mouse.move(b.x + b.width / 3, b.y + b.height * .3); await page.mouse.wheel(0, -600); await expect(page.locator('.rl.is-reading')).toBeVisible();
    const gap = () => page.evaluate(() => { const s = document.querySelector('.rl-strip')!.getBoundingClientRect(); return [...document.querySelectorAll('.toast, .detect-card')].map(e => Math.round(s.top - e.getBoundingClientRect().bottom)); });
    await page.keyboard.press('m'); await expect(page.locator('.toast').first()).toBeVisible(); await still(page);
    let g = await gap(); expect(g.length).toBeGreaterThan(0); expect(Math.min(...g)).toBeGreaterThanOrEqual(0);
    await page.evaluate(() => { document.querySelector('.detect-root')!.innerHTML = '<div class="detect-card"><strong>Meeting</strong><p>Zoom</p></div>'; }); await still(page); g = await gap(); expect(Math.min(...g)).toBeGreaterThanOrEqual(0);
  });
}
test('câu hỏi gõ dở của ghi chú này không sang ghi chú khác', async ({ page }) => {
  await openNote(page); await FIELDS[0]!.open(page); const other = await page.evaluate(([k, id]) => JSON.parse(localStorage.getItem(k) as string).notes.find((n: { id: string }) => n.id !== id).id, [STORE_KEY, ID] as const);
  await page.goto('/#/note/' + other); if (!(await page.locator('#chat-input').count())) { await openSide(page); await page.locator('[data-action="toggle-chat"]').first().click(); }
  await expect(page.locator('#chat-input')).toHaveValue(''); expect((await settingsOf(page)).onboarded).toBe(true);
});
