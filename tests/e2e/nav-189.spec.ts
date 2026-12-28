import { expect, test, type Page } from '@playwright/test';

/* #189: thanh bên còn Trang chủ, Ghi chú, Việc cần làm + Cài đặt; Model AI, Mẫu ghi chú vào Cài đặt; Ghi âm thành bộ lọc. */
const STORE_KEY = 'tawny-v1';
const AUDIO = (id: string) => ({ id, mime: 'audio/webm', size: 2048, duration: 30, createdAt: 1 });

async function openApp(page: Page, hash = '#/home', { lang = 'vi', audio = [] as string[] } = {}) {
  await page.setViewportSize({ width: 1280, height: 820 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    const w = window as any;
    for (const C of [w.SpeechRecognition, w.webkitSpeechRecognition]) if (C) Object.defineProperty(C, 'available', { value: undefined, configurable: true });
  });
  await page.goto('/#/home');
  await page.waitForFunction(k => !!localStorage.getItem(k), STORE_KEY);
  await page.evaluate(({ k, lang, audio, mk }) => {
    const s = JSON.parse(localStorage.getItem(k)!);
    s.settings.onboarded = true; s.settings.uiLang = lang;
    for (const id of audio) { const n = s.notes.find((x: any) => x.id === id); n.audio = { id: 'a-' + id, mime: mk.mime, size: mk.size, duration: mk.duration, createdAt: 1 }; }
    localStorage.setItem(k, JSON.stringify(s));
  }, { k: STORE_KEY, lang, audio, mk: AUDIO('x') });
  await page.goto('/' + hash);
  await page.reload();
  await page.locator('#view .screen').first().waitFor();
}
const notes = (page: Page) => page.evaluate(k => JSON.parse(localStorage.getItem(k)!).notes as any[], STORE_KEY);

test('thanh bên: 3 mục + Cài đặt ở đáy; 4 thư mục mẫu thấy hết ở 1280×820 mà không cuộn thanh bên', async ({ page }) => {
  await openApp(page);
  await expect(page.locator('#sidebar .nav .nav-item')).toHaveText([/Trang chủ/, /Ghi chú/, /Việc cần làm/]);
  await expect(page.locator('#sidebar .side-foot .nav-item')).toHaveCount(1);
  await expect(page.locator('#sidebar .side-foot .nav-item')).toHaveAccessibleName('Cài đặt');
  await expect(page.locator('#sidebar [data-action="toggle-theme"], #sidebar [data-action="open-shortcuts"], #sidebar .user-chip')).toHaveCount(0);
  const folders = page.locator('#sidebar .side-section .folder-item, #sidebar .side-section [data-action="go-folder"]');
  expect(await folders.count()).toBeGreaterThanOrEqual(4);
  const hidden = await page.evaluate(() => {
    const foot = document.querySelector('#sidebar .side-foot')!.getBoundingClientRect().top;
    return Array.from(document.querySelectorAll<HTMLElement>('#sidebar [data-action="go-folder"]')).filter(el => el.getBoundingClientRect().bottom > Math.min(foot, innerHeight)).map(el => el.textContent);
  });
  expect(hidden).toEqual([]);
  expect(await page.locator('#sidebar').evaluate(el => el.scrollTop)).toBe(0);
  // Dòng Cài đặt dùng phím được
  await page.locator('#sidebar .side-settings').focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#\/settings$/);
  await expect(page.locator('#sidebar .side-settings')).toHaveAttribute('aria-current', 'page');
});

const CASES = [
  { from: '#/ai', to: /#\/settings#ai$/, check: (p: Page) => expect(p.locator('#s-ai')).toBeInViewport() },
  { from: '#/templates', to: /#\/settings#templates$/, check: (p: Page) => expect(p.locator('#s-templates [data-tpl-card]').first()).toBeInViewport() },
  { from: '#/recordings', to: /#\/notes$/, check: (p: Page) => expect(p.locator('[data-action="notes-filter"][data-value="audio"]')).toHaveAttribute('aria-pressed', 'true') },
];
for (const c of CASES) {
  test(`${c.from}: mở thẳng vào địa chỉ cũ thì tới chỗ mới`, async ({ page }) => {
    await openApp(page, c.from);
    await expect(page).toHaveURL(c.to);
    await c.check(page);
  });
  test(`${c.from}: đổi địa chỉ trong app thì tới chỗ mới; Back về màn trước, không quay lại địa chỉ cũ`, async ({ page }) => {
    await openApp(page, '#/tasks');
    await page.evaluate(h => { location.hash = h; }, c.from);
    await expect(page).toHaveURL(c.to);
    await c.check(page);
    await page.goBack();
    await expect(page).toHaveURL(/#\/tasks$/);
    await expect(page.locator('#tasks-title')).toBeVisible();
  });
}

test('đang lọc một thư mục rồi mở #/recordings: chỉ còn lọc Có ghi âm, thấy mọi ghi chú có ghi âm', async ({ page }) => {
  await openApp(page, '#/home', { audio: ['n-standup-0210', 'n-retro'] });
  await page.locator('#sidebar [data-action="go-folder"]').last().click();
  await expect(page).toHaveURL(/#\/notes$/);
  await page.evaluate(() => { location.hash = '#/recordings'; });
  await expect(page.locator('[data-action="notes-filter"][data-value="audio"]')).toHaveAttribute('aria-pressed', 'true');
  // Không còn lọc thư mục: màn không có chip thư mục (#191), thanh bên không đánh dấu thư mục nào
  await expect(page.locator('#view .folder-chip')).toHaveCount(0);
  await expect(page.locator('#sidebar [data-action="go-folder"][aria-current]')).toHaveCount(0);
  await expect(page.locator('.note-row')).toHaveCount(2);
  await expect(page.locator('[data-action="notes-filter"][data-value="audio"] .chip-count')).toHaveText('2');
  // Nút tải file lên nằm ở đầu màn Ghi chú
  await expect(page.locator('.screen-head [data-action="import-audio"]')).toBeVisible();
});

test('lọc Có ghi âm khi chưa có file: chỗ trống mời ghi âm hoặc tải file lên', async ({ page }) => {
  await openApp(page, '#/recordings', { lang: 'en' });
  await expect(page.locator('#view .empty h2')).toHaveText('No recordings yet');
  await expect(page.locator('#view .empty [data-action="import-audio"]')).toBeVisible();
  await expect(page.locator('#view .empty [data-action="new-rec"]')).toBeVisible();
});

// File ghi âm giả chỉ có trong kho ghi chú, không có trong IndexedDB: dải cuộc họp ghi "Không có file ghi âm" nhưng vẫn xoá được
test('xoá một bản ghi âm trong ghi chú (kể cả khi file đã mất): ghi chú còn, bản ghi khác còn nguyên', async ({ page }) => {
  await openApp(page, '#/note/n-standup-0210', { audio: ['n-standup-0210', 'n-retro'] });
  const more = page.locator('.toolbar [data-action="open-note-menu"]'); const del = page.locator('.menu:not(.is-leaving) [data-action="delete-audio"]'); // #351: xoá file ghi âm nằm trong ⋯
  await more.click(); await del.click();
  await page.locator('#modal-root [data-action="confirm-ok"]').click();
  await more.click(); await expect(page.locator('.menu:not(.is-leaving)')).toBeVisible(); await expect(del).toHaveCount(0);
  const all = await notes(page);
  expect(all.find(n => n.id === 'n-standup-0210')).toBeTruthy();
  expect(all.find(n => n.id === 'n-standup-0210').audio).toBeFalsy();
  expect(all.find(n => n.id === 'n-retro').audio).toMatchObject({ id: 'a-n-retro' });
});

test('Cài đặt › Model AI: một trạng thái mỗi dòng; Đổi nhà cung cấp mở bằng phím, link Cài đặt quay về', async ({ page }) => {
  await openApp(page, '#/settings#ai', { lang: 'en' });
  for (const slot of ['stt', 'llm']) await expect(page.locator(`[data-ai-row="${slot}"] .badge`), slot).toHaveCount(1);
  await page.locator('#ai-change').focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#\/settings\/ai$/);
  await expect(page).toHaveTitle('AI models · Tawny');
  const radio = page.locator('[data-action="ai-provider"][data-slot="llm"]').first();
  await radio.focus();
  await expect(radio).toBeFocused();
  // Mỗi thẻ nhà cung cấp một trạng thái
  for (const slot of ['stt', 'llm']) await expect(page.locator(`section[aria-labelledby="ai-${slot}-title"] .ai-slot-head .badge`)).toHaveCount(1);
  await page.locator('.back-link').click();
  await expect(page).toHaveURL(/#\/settings#ai$/);
  await expect(page.locator('#s-ai')).toBeInViewport();
});

test('đổi giao diện ở Cài đặt › Chung; ? mở bảng phím tắt', async ({ page }) => {
  await openApp(page, '#/settings');
  await page.locator('#theme-select').selectOption('dark');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.locator('#theme-select').selectOption('light');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.locator('#sidebar :is(.nav-item, .rail-btn)[href="#/tasks"]').focus();
  await page.keyboard.press('?');
  await expect(page.locator('#modal-root [role="dialog"]')).toContainText('Phím tắt');
});

test('360px: không cuộn ngang ở Cài đặt, trang Model AI và Ghi chú lọc Có ghi âm', async ({ page }) => {
  await openApp(page, '#/settings');
  await page.setViewportSize({ width: 360, height: 780 });
  for (const h of ['#/settings', '#/settings/ai', '#/recordings']) {
    await page.evaluate(x => { location.hash = x; }, h);
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), h).toBeLessThanOrEqual(0);
  }
  await expect(page.locator('#bottom-nav .bn-item')).toHaveCount(4);
});
