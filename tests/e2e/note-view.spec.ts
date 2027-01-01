import { expect, test, type Page } from '@playwright/test';
import { expectVersion } from './ai/helpers';
import { openSide } from './side-tab';

/* #186: màn ghi chú có một đầu trang yên, bản tóm tắt lên trước.
   · 1280×820: quyết định đầu tiên thấy ngay dưới dải cuộc họp, không cần cuộn (#351).
   · Trên hàng tab: tối đa 5 nút, nút chính chỉ khi có đúng một bước tiếp (ghi chú trống: Ghi âm; có nội dung, chưa tóm tắt:
     Tóm tắt); ghi chú đã tóm tắt không có nút chính.
   · Thư mục, nhãn, Mẫu, Tóm tắt lại, Thử model khác: tối đa 2 lần bấm, dùng được bằng bàn phím.
   · Chọn phiên bản ở ⋯ › Summary versions (#351): hiện bản đang xem kèm model, đổi được bản.
   · Khung Lời thoại: một dòng nguồn, không nhãn viền; Hỏi về cuộc họp ở đầu khung.
   axe của màn này (sáng, tối, tab Tóm tắt) ở a11y.spec.ts. */
const STORE_KEY = 'tawny-v1';
const DONE_ID = 'n-standup-0210';

test.use({ viewport: { width: 1280, height: 820 } });

/** Mở app (đã qua onboarding, tiếng Anh), sửa kho bằng prep (chạy trong trang với biến s là kho) rồi mở hash. */
async function open(page: Page, hash: string, prep = '', theme: 'light' | 'dark' = 'light') {
  await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
  // SpeechRecognition.available({ processLocally }) làm renderer Chromium headless crash (xem parity.spec.ts).
  await page.addInitScript(() => {
    const w = window as any;
    for (const C of [w.SpeechRecognition, w.webkitSpeechRecognition]) if (C) Object.defineProperty(C, 'available', { value: undefined, configurable: true });
  });
  await page.goto('/#/home');
  await page.waitForFunction(k => !!localStorage.getItem(k), STORE_KEY);
  await page.evaluate(([k, prep]) => {
    const s = JSON.parse(localStorage.getItem(k) as string);
    s.settings.onboarded = true; s.settings.uiLang = 'en';
    new Function('s', prep)(s);
    localStorage.setItem(k, JSON.stringify(s));
  }, [STORE_KEY, prep]);
  await page.goto('/' + hash);
  await page.reload();
  await page.locator('#view .screen').first().waitFor();
  await page.evaluate(() => document.fonts.ready);
}
/** Nút (kiểu .btn) nằm phía trên hàng tab */
function controlsAboveTabs(page: Page) {
  return page.evaluate(() => {
    // #394: có biên bản thì hàng tab cùng hàng với các nút
    const bar = document.querySelector('.mt-tabs'); const top = bar ? document.querySelector('.editor-grid')!.getBoundingClientRect().top : document.querySelector('.pane-notes .tabs')!.getBoundingClientRect().top;
    return [...document.querySelectorAll('#view .btn')].filter(b => { const r = b.getBoundingClientRect(); return r.width > 0 && r.bottom <= top + 1; })
      .map(b => ({ action: (b as HTMLElement).dataset.action || b.getAttribute('href') || '', primary: b.classList.contains('btn-primary') }));
  });
}
const summaryTab = (page: Page) => page.locator('[data-action="note-tab"][data-value="enhanced"]');

for (const theme of ['light', 'dark'] as const) {
  test(`ghi chú đã tóm tắt: tên, dải rồi biên bản đều thấy ngay, nút chính là Gửi biên bản (${theme})`, async ({ page }) => {
    await open(page, '#/note/' + DONE_ID, '', theme);
    await summaryTab(page).click();
    const first = page.locator('.enhanced .dec-text').first();
    await expect(first).toBeInViewport({ ratio: 1 });
    const ctl = await controlsAboveTabs(page);
    expect(ctl.filter(c => c.primary).map(c => c.action)).toEqual(['open-share']); // #350
    // #351: Ghi âm mới nằm trong ⋯
    expect(ctl.map(c => c.action)).toEqual(['#/notes', 'open-share', 'open-note-menu']);
    await page.locator('.toolbar [data-action="open-note-menu"]').click();
    await expect(page.locator('.menu [data-action="rec-start"]')).toHaveText('Record again');
    // Nhãn khớp việc nút làm: ghi mới thay bản cũ, hộp xác nhận cùng chữ (recording/capture.ts askReplace)
    await page.locator('.menu [data-action="rec-start"]').click();
    await expect(page.locator('#modal-title')).toHaveText('Record again?');
    await page.keyboard.press('Escape');
    await expect(page.locator('#modal-title')).toHaveCount(0);
    // Không còn thẻ phiên bản và dòng gợi ý đứng trước bản tóm tắt
    await expect(page.locator('.ver-bar')).toHaveCount(0);
  });
}

test('một bước tiếp rõ ràng: ghi chú trống thì Ghi âm là nút chính, có ghi chú mà chưa tóm tắt thì Tóm tắt', async ({ page }) => {
  await open(page, '#/note/n-a186', `s.notes.unshift({ id: 'n-a186', title: 'Blank', date: '2026-12-09', start: '10:00', end: '', calendar: false, attendees: ['me'], folder: '', tags: [], template: 'general', duration: 0, raw: '', transcript: [], enhanced: null });
    s.notes.unshift({ id: 'n-b186', title: 'Typed', date: '2026-12-09', start: '11:00', end: '', calendar: false, attendees: ['me'], folder: '', tags: [], template: 'general', duration: 0, raw: 'Budget moves to Q2', transcript: [], enhanced: null });`);
  let ctl = await controlsAboveTabs(page);
  expect(ctl.filter(c => c.primary).map(c => c.action)).toEqual(['rec-start']);
  await expect(page.locator('.toolbar [data-action="enhance"]')).toHaveCount(0);
  await expect(page.locator('.toolbar [data-action="rec-start"]')).toHaveText('Record');

  await page.evaluate(() => { location.hash = '#/note/n-b186'; });
  await expect(page.locator('#note-title-input')).toHaveValue('Typed');
  ctl = await controlsAboveTabs(page);
  expect(ctl.filter(c => c.primary).map(c => c.action)).toEqual(['enhance']);
  expect(ctl.length).toBeLessThanOrEqual(5);
  await expect(page.locator('.toolbar [data-action="rec-start"]')).not.toHaveClass(/btn-primary/);
});

test('Tóm tắt lại, Thử model khác, Mẫu ở menu ⋯; thư mục và nhãn mở bằng bàn phím', async ({ page }) => {
  await open(page, '#/note/' + DONE_ID, "s.settings.ai = { ...(s.settings.ai || {}), pstatus: { ollama: { ok: true, models: ['qwen2.5:7b'], at: 0 } } };");
  const more = page.locator('.toolbar [data-action="open-note-menu"]');
  await more.focus();
  await page.keyboard.press('Enter');
  const menu = page.locator('[role="menu"]');
  await expect(menu.locator('[data-action="enhance"]')).toHaveText('Summarize again');
  await expect(menu.locator('[data-action="ver-redo"]')).toHaveText('Try another model');
  await expect(menu.locator('[data-action="open-template-picker"]')).toContainText('Template');
  await menu.locator('[data-action="open-template-picker"]').click();
  await expect(page.locator('#modal-title')).toHaveText('Insert template');
  await page.keyboard.press('Escape');
  await expect(page.locator('#modal-root')).toBeEmpty();

  // Thư mục: chữ trên dòng meta, Enter mở danh sách thư mục
  const folder = page.locator('#folder-select-cb');
  await folder.focus();
  await page.keyboard.press('Enter');
  await expect(folder).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await expect(folder).toHaveAttribute('aria-expanded', 'false');
  // Nhãn: #nhãn là chữ không viền; "Add tag" mở ô nhập
  const tag = page.locator('.meta-row .tag').first();
  expect(await tag.evaluate(el => getComputedStyle(el).borderTopStyle === 'none' || parseFloat(getComputedStyle(el).borderTopWidth) === 0)).toBe(true);
  await page.locator('.meta-row [data-action="add-tag"]').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.meta-row [data-tag-edit]')).toBeFocused();
});

test('chọn phiên bản ở ⋯: hiện bản và model, đổi bản, dùng bản cũ', async ({ page }) => {
  const prep = `const n = s.notes.find(x => x.id === '${DONE_ID}');
    const old = JSON.parse(JSON.stringify(n.enhanced)); old.summary = 'Older summary text.';
    n.versions = [{ id: 'v-old', at: 1765000000000, provider: 'ollama', model: 'llama3.1:8b', seconds: 4, edited: false, data: old },
      { id: 'v-new', at: 1765100000000, provider: 'ollama', model: 'qwen2.5:7b', seconds: 5, edited: false, data: null }];
    n.vActive = 'v-new'; n.enhanced.by = { provider: 'ollama', model: 'qwen2.5:7b', at: 1765100000000 };`;
  await open(page, '#/note/' + DONE_ID, prep);
  await summaryTab(page).click();
  await expectVersion(page, 'Version 2/2', 'qwen2.5:7b');
  const more = page.locator('.toolbar [data-action="open-note-menu"]'); await more.click();
  await page.locator('.menu:not(.is-leaving) [role^="menuitem"]', { hasText: 'Summary versions' }).click();
  const menu = page.locator('.menu:not(.is-leaving)');
  await expect(menu.locator('[data-action="ver-view"]')).toHaveCount(2);
  await expect(menu.locator('[data-action="ver-view"][aria-checked="true"]')).toContainText('qwen2.5:7b');
  await expect(menu.locator('[data-action="ver-compare"]')).toBeVisible();
  await menu.locator('[data-action="ver-view"][data-id="v-old"]').click();
  await expect(more).toBeFocused();
  await expectVersion(page, 'Version 1/2', 'llama3.1:8b');
  await expect(page.locator('.enhanced [data-enh="summary"]')).toHaveText('Older summary text.');
  await expect(page.locator('.ver-old')).toContainText('Older version, view only.');
  await page.locator('.ver-old [data-action="ver-use"]').click();
  await expectVersion(page, 'Version 1/2');
  await expect(page.locator('.ver-old')).toHaveCount(0);
  await expect(page.locator('.enhanced [data-enh="summary"]')).toHaveText('Older summary text.');
});

test('dòng gợi ý của bản tóm tắt chỉ hiện lần đầu', async ({ page }) => {
  await open(page, '#/note/' + DONE_ID);
  await summaryTab(page).click();
  await expect(page.locator('.enh-hint')).toContainText('Click text to edit.');
  await page.reload();
  await summaryTab(page).click();
  await expect(page.locator('.enhanced [data-enh="summary"]')).toBeVisible();
  await expect(page.locator('.enh-hint')).toHaveCount(0);
});

for (const theme of ['light', 'dark'] as const) {
  // #211: kẻ dòng trở lại thành lựa chọn (mặc định Dòng chấm); giấy Trơn giữ đúng nền trơn của #191. Các kiểu khác: note-paper.spec.ts
  test(`#191 giấy Trơn: Ghi chú của tôi nền trơn, không kẻ dòng (${theme})`, async ({ page }) => {
    await open(page, '#/note/' + DONE_ID, 's.settings.notePaper = "plain";', theme);
    await page.locator('[data-action="note-tab"][data-value="mine"]').click();
    const area = page.locator('.notes-area');
    await expect(area).toBeVisible();
    const bg = await area.evaluate(el => { const cs = getComputedStyle(el); return { image: cs.backgroundImage, color: cs.backgroundColor }; });
    expect(bg.image).toBe('none');
    // #351: ô ghi chú trong suốt, nền trơn là nền của tờ giấy
    expect(await page.locator('.pane-notes').evaluate(el => { const cs = getComputedStyle(el); return cs.backgroundImage + ' ' + cs.backgroundColor; })).toMatch(/^none (?!rgba\(0, 0, 0, 0\))/);
  });
}

test('khung Lời thoại: một dòng nguồn không nhãn viền, Hỏi về cuộc họp ở đầu khung', async ({ page }) => {
  await open(page, '#/note/' + DONE_ID);
  const side = page.locator('#side-pane');
  await expect(side.locator('.t-source')).toHaveCount(1);
  await expect(side.locator('.t-source')).toHaveText('5 segments · Source: Built-in sample data');
  await expect(page.locator('.meta-src')).toHaveText('No audio file'); // #351: báo thiếu file ghi âm ở dòng dưới tên
  await expect(side.locator('.badge, .audio-empty')).toHaveCount(0);
  await expect(page.locator('.toolbar [data-action="toggle-chat"]')).toHaveCount(0);
  await openSide(page); await side.locator('[data-action="toggle-chat"]').click();
  await expect(page.locator('#chat-input')).toBeFocused();
  await side.locator('[data-action="toggle-chat"]').click();
  await expect(side.locator('.t-source')).toBeVisible();
});

test('360px: ghi chú chưa tóm tắt không cuộn ngang, nút chính còn chữ', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await open(page, '#/note/n-1on1-minh');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(page.locator('.toolbar [data-action="enhance"]')).toHaveText('Summarize meeting');
  const bar = (await page.locator('.note-crumb > .toolbar').boundingBox())!;
  expect(bar.x + bar.width).toBeLessThanOrEqual(360);
});

test('360px: không cuộn ngang, tab không bị bóp chữ', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await open(page, '#/note/' + DONE_ID);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(page.locator('.pane-switch .tab:visible')).toHaveCount(3);
  for (const tab of await page.locator('.pane-switch .tab').all()) {
    const h = (await tab.boundingBox())!.height;
    expect(h).toBeLessThanOrEqual(48);
  }
});
