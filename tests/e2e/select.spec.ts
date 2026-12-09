import { expect, test, type Locator, type Page } from '@playwright/test';
import { OLLAMA_MODELS, fakeServers, openApp, settingsOf } from './ai/helpers';

// Ô chọn tự vẽ (src/core/select.ts): combobox + listbox theo style app thay cho popup của hệ điều hành.

const box = (page: Page, id: string) => page.locator(`#${id}-cb`);
const pop = (page: Page) => page.locator('.sel-pop[role="listbox"]');
const activeText = (page: Page, b: Locator) => b.evaluate(el => document.getElementById(el.getAttribute('aria-activedescendant') || '')?.textContent || '');

/** Tâm dọc của mũi tên lệch bao nhiêu px so với tâm ô. Đo ô và mũi tên trong cùng một lần: hai lần boundingBox riêng
    có thể rơi vào hai bên một lần vẽ lại làm ô dời chỗ. */
async function chevronOffset(b: Locator) {
  return b.evaluate(el => {
    const r = el.getBoundingClientRect(); const c = el.querySelector('.sel-chev')!.getBoundingClientRect();
    return Math.abs((c.y + c.height / 2) - (r.y + r.height / 2));
  });
}

test('chuột: bấm ô mở danh sách tự vẽ, bấm mục thì chọn và lưu, bấm ra ngoài thì đóng', async ({ page }) => {
  await openApp(page);
  await page.goto('/#/settings');
  const b = box(page, 'theme-select');
  await expect(b).toHaveAttribute('role', 'combobox');
  await expect(page.locator('select#theme-select')).toHaveCSS('pointer-events', 'none'); // không còn bấm trúng select gốc

  await b.click();
  await expect(b).toHaveAttribute('aria-expanded', 'true');
  await expect(pop(page).getByRole('option')).toHaveText(['System', 'Light', 'Dark']);
  await expect(pop(page).getByRole('option', { name: 'System' })).toHaveAttribute('aria-selected', 'true');
  await pop(page).getByRole('option', { name: 'Dark' }).click();

  await expect(pop(page)).toHaveCount(0);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  expect((await settingsOf(page)).theme).toBe('dark');
  await expect(box(page, 'theme-select')).toBeFocused();
  await expect(box(page, 'theme-select').locator('.sel-val')).toHaveText('Dark');

  await box(page, 'lang-select').click();
  await expect(pop(page)).toBeVisible();
  await page.locator('#view h1').first().click();
  await expect(pop(page)).toHaveCount(0);
  await expect(box(page, 'lang-select')).toHaveAttribute('aria-expanded', 'false');
});

test('bàn phím: Enter/Space mở, mũi tên đi, Enter chọn và lưu, Esc đóng, focus luôn về ô', async ({ page }) => {
  // Giao diện tiếng Việt, ngôn ngữ lời thoại tiếng Việt: phần gõ chữ cần hai mục cùng chữ đầu (Tiếng Việt, Tự nhận diện)
  // để thử đi vòng; bản English (Tiếng Việt, English, Detect automatically) không có cặp nào như vậy.
  await openApp(page, { settings: { uiLang: 'vi', language: 'vi' } });
  await page.goto('/#/settings');
  const b = box(page, 'lang-select');
  await b.focus();

  await page.keyboard.press('Enter');
  await expect(b).toHaveAttribute('aria-expanded', 'true');
  expect(await activeText(page, b)).toBe('Tiếng Việt');
  await page.keyboard.press('ArrowDown');
  expect(await activeText(page, b)).toBe('English');
  await page.keyboard.press('Enter');
  await expect(pop(page)).toHaveCount(0);
  await expect(b).toBeFocused();
  await expect(page.locator('select#lang-select')).toHaveValue('en');
  expect((await settingsOf(page)).language).toBe('en');

  await page.keyboard.press('Space');
  await expect(pop(page)).toBeVisible();
  await page.keyboard.press('End');
  expect(await activeText(page, b)).toBe('Tự nhận diện');
  await page.keyboard.press('Home');
  expect(await activeText(page, b)).toBe('Tiếng Việt');
  await page.keyboard.press('Escape');
  await expect(pop(page)).toHaveCount(0);
  await expect(b).toBeFocused();
  expect((await settingsOf(page)).language).toBe('en'); // Esc không đổi giá trị

  // Gõ chữ để nhảy; phím chữ không chạy phím tắt của app (N = ghi chú mới)
  await page.keyboard.press('t');
  expect(await activeText(page, b)).toBe('Tự nhận diện'); // mục chữ t kế tiếp sau English
  await page.keyboard.press('t');
  expect(await activeText(page, b)).toBe('Tiếng Việt'); // gõ lại cùng chữ: đi vòng
  await page.keyboard.press('Escape');
  await page.keyboard.press('n');
  await expect(page).toHaveURL(/#\/settings/);
});

test('mũi tên căn giữa dọc (lệch ≤ 1px), chữ dài cắt bằng … không đè mũi tên, sáng và tối', async ({ page }) => {
  await openApp(page);
  for (const theme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: theme });
    await page.goto('/#/settings');
    const boxes = page.locator('#view .sel-box');
    expect(await boxes.count()).toBeGreaterThan(5);
    for (const b of await boxes.all()) {
      if (!(await b.isVisible())) continue;
      expect(await chevronOffset(b), `${await b.getAttribute('id')} (${theme})`).toBeLessThanOrEqual(1);
      const gap = await b.evaluate(el => el.querySelector('.sel-chev')!.getBoundingClientRect().left - el.querySelector('.sel-text')!.getBoundingClientRect().right);
      expect(gap, `${await b.getAttribute('id')}: chữ không chạm mũi tên`).toBeGreaterThanOrEqual(8);
    }
  }
  // Chữ dài hơn ô: cắt bằng …
  const b = box(page, 'mic-select');
  await b.evaluate(el => { (el as HTMLElement).style.width = '160px'; });
  await page.locator('select#mic-select').evaluate(s => { (s as HTMLSelectElement).options[0].textContent = 'Micro rất rất dài của tai nghe không dây'; });
  await expect(b.locator('.sel-val')).toHaveText('Micro rất rất dài của tai nghe không dây');
  expect(await b.locator('.sel-val').evaluate(el => el.scrollWidth > el.clientWidth && getComputedStyle(el).textOverflow === 'ellipsis')).toBe(true);
});

test('Model AI: chọn model bằng danh sách tự vẽ và lưu như cũ; ảnh sáng/tối khi mở', async ({ page }, testInfo) => {
  await fakeServers(page);
  await openApp(page);
  await page.goto('/#/settings/ai');
  const slot = page.locator('section.ai-slot[aria-labelledby="ai-llm-title"]');
  await slot.locator('[data-action="ai-test"]').click();
  const b = box(page, 'ai-llm-model');
  // Ô khoá (đang kiểm tra hay chưa kết nối) cũng ghi "Choose a model…": chờ kết nối xong, ô mở, rồi mới đo
  await expect(b).not.toHaveAttribute('aria-disabled', 'true');
  // Không tự chọn model sau khi kết nối: ô hiện "Choose a model…"
  await expect(b.locator('.sel-val')).toHaveText('Choose a model…');
  expect(await chevronOffset(b)).toBeLessThanOrEqual(1);

  for (const theme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: theme });
    await b.click();
    await expect(pop(page).getByRole('option')).toHaveText(['Choose a model…', ...OLLAMA_MODELS]);
    await testInfo.attach(`model-dropdown-${theme}`, { body: await page.screenshot(), contentType: 'image/png' });
    await page.keyboard.press('Escape');
  }

  await b.click();
  await pop(page).getByRole('option', { name: 'gemma2:9b' }).click();
  await expect(page.locator('select#ai-llm-model')).toHaveValue('gemma2:9b');
  await slot.locator('button[type="submit"]').click();
  await expect.poll(async () => (await settingsOf(page)).ai.llm.model).toBe('gemma2:9b');
});

test('gần đáy cửa sổ thì danh sách lật lên trên, nằm trọn trong cửa sổ', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 600 });
  // Tắt thẻ Sắp họp: khi có thẻ, màn chừa đáy nên cuộn tới ô chọn dừng phía trên thẻ, không sát đáy cửa sổ
  await openApp(page, { settings: { detect: { calendar: false } } });
  await page.goto('/#/settings');
  const b = box(page, 'lang-select');
  await b.evaluate(el => el.scrollIntoView({ block: 'end' }));
  await b.click();
  const p = pop(page);
  await expect(p).toHaveClass(/is-up/);
  const pr = (await p.boundingBox())!; const br = (await b.boundingBox())!;
  expect(pr.y + pr.height).toBeLessThanOrEqual(br.y);
  expect(pr.y).toBeGreaterThanOrEqual(0);
});

test('vẽ lại màn khi đang mở: danh sách vẫn mở, focus và mục đang đứng giữ nguyên', async ({ page }) => {
  // Ngôn ngữ lời thoại tiếng Việt (mục đầu) để mũi tên xuống đứng ở English như trước; cài mới English mặc định là English
  await openApp(page, { settings: { language: 'vi' } });
  await page.goto('/#/settings');
  const b = box(page, 'lang-select');
  await b.focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowDown');
  const node = await b.elementHandle();
  await page.evaluate(() => window.dispatchEvent(new HashChangeEvent('hashchange')));
  await page.waitForTimeout(200);
  expect(await node!.evaluate(el => el.isConnected && el === document.activeElement)).toBe(true);
  await expect(b).toHaveAttribute('aria-expanded', 'true');
  await expect(pop(page)).toBeVisible();
  expect(await activeText(page, b)).toBe('English');
});
