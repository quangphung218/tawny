import { expect, test, type Page } from '@playwright/test';
import { expectInstantSwitch, settleView, stopFrames, watchFrames } from './frames';

// Vẽ lại từng phần (src/core/morph.ts): sau một thao tác, node không đổi vẫn là node cũ,
// vị trí cuộn và focus giữ nguyên, mascot không bị gắn lại. Đổi bộ lọc thì danh sách đổi ngay, không chuyển động dòng (T114).
const STORE_KEY = 'tawny-v1';

// Cửa sổ thấp để màn nào cũng cuộn được
test.use({ viewport: { width: 1280, height: 520 } });

async function openApp(page: Page, hash: string) {
  await page.clock.setFixedTime(new Date('2026-10-02T13:45:00'));
  // SpeechRecognition.available({ processLocally }) làm renderer Chromium headless crash (xem parity.spec.ts).
  await page.addInitScript(() => {
    const w = window as any;
    for (const C of [w.SpeechRecognition, w.webkitSpeechRecognition]) {
      if (C) Object.defineProperty(C, 'available', { value: undefined, configurable: true });
    }
  });
  await page.goto('/#/home');
  await page.waitForFunction(k => !!localStorage.getItem(k), STORE_KEY);
  await page.evaluate(k => {
    const s = JSON.parse(localStorage.getItem(k) as string);
    s.settings.onboarded = true;
    localStorage.setItem(k, JSON.stringify(s));
  }, STORE_KEY);
  await page.goto('/' + hash);
  await page.reload();
  await page.locator('#view .screen').first().waitFor();
  // Ghi lại mọi lần mascot bị gắn lại (thay con của .mascot-slot)
  await page.evaluate(() => {
    const w = window as any; w.__marks = {}; w.__mascotMounts = 0;
    const mo = new MutationObserver(list => { for (const m of list) if ((m.target as Element).classList?.contains('mascot-slot')) w.__mascotMounts++; });
    document.querySelectorAll('.mascot-slot').forEach(s => mo.observe(s, { childList: true }));
  });
}
/** Đánh dấu node đang khớp selector để sau thao tác so xem có còn là chính nó. */
async function mark(page: Page, name: string, selector: string) {
  const ok = await page.evaluate(([n, s]) => { const el = document.querySelector(s); (window as any).__marks[n] = el; return !!el; }, [name, selector]);
  expect(ok, `có ${selector}`).toBe(true);
}
async function sameNode(page: Page, name: string, selector: string) {
  return page.evaluate(([n, s]) => { const old = (window as any).__marks[n]; return !!old && old.isConnected && document.querySelector(s) === old; }, [name, selector]);
}
/** Vùng cuộn của màn: .main khi nó tự cuộn, không thì cả trang. */
async function scrollTo(page: Page, y: number) {
  return page.evaluate(v => { const m = document.querySelector('.main') as HTMLElement; const el = m && getComputedStyle(m).overflowY === 'auto' ? m : document.scrollingElement!; el.scrollTop = v; return el.scrollTop; }, y);
}
async function scrollNow(page: Page) {
  return page.evaluate(() => { const m = document.querySelector('.main') as HTMLElement; const el = m && getComputedStyle(m).overflowY === 'auto' ? m : document.scrollingElement!; return el.scrollTop; });
}

test('Việc cần làm: tick một việc, dòng khác, màn và mascot giữ nguyên node, cuộn không nhảy', async ({ page }) => {
  await openApp(page, '#/tasks');
  const rows = page.locator('#view .task-row');
  const before = await rows.count();
  expect(before).toBeGreaterThan(2);
  const keepText = (await rows.nth(1).locator('.check-text-main').textContent())!;
  await page.evaluate(() => { (window as any).__marks.row = document.querySelectorAll('#view .task-row')[1]; });
  await mark(page, 'screen', '#view .screen');
  await mark(page, 'mascot', '#sidebar .brand .mascot-slot svg');
  await mark(page, 'nav', '#sidebar nav');
  const navCount = page.locator('#sidebar :is(.nav-item, .rail-btn)[href="#/tasks"] .nav-count');
  const openBefore = Number(await navCount.textContent());
  // Nhỏ hơn một dòng, để danh sách ngắn đi thì trình duyệt không phải kẹp vị trí cuộn
  const y = await scrollTo(page, 20);
  expect(y).toBe(20);

  // Tick việc cuối: phần phía trên vùng đang xem không đổi nên vị trí cuộn phải giữ đúng số cũ
  // Bấm bằng bàn phím, focus không cuộn, để chỉ lần vẽ lại mới có thể làm đổi vị trí cuộn
  await page.evaluate(() => { const r = document.querySelectorAll('#view .task-row'); (r[r.length - 1].querySelector('input') as HTMLInputElement).focus({ preventScroll: true }); });
  await page.keyboard.press('Space');
  // Bộ lọc Đang mở: việc vừa xong rời danh sách sau khi vẽ lại
  await expect(rows).toHaveCount(before - 1);
  await expect(navCount).toHaveText(String(openBefore - 1));

  // Dòng thứ 2 vẫn là chính node đó, không bị vẽ lại
  expect(await page.evaluate(t => {
    const old = (window as any).__marks.row as Element;
    return old.isConnected && old.querySelector('.check-text-main')!.textContent === t;
  }, keepText)).toBe(true);
  expect(await sameNode(page, 'screen', '#view .screen')).toBe(true);
  expect(await sameNode(page, 'mascot', '#sidebar .brand .mascot-slot svg')).toBe(true);
  expect(await sameNode(page, 'nav', '#sidebar nav')).toBe(true);
  expect(await page.evaluate(() => (window as any).__mascotMounts)).toBe(0);
  expect(await scrollNow(page)).toBe(y);
});

test('Việc cần làm: đổi bộ lọc Đang mở / Đã xong / Tất cả thì danh sách đổi ngay trong một khung hình, việc chung giữ node', async ({ page }) => {
  await openApp(page, '#/tasks');
  await settleView(page);
  // Đánh dấu xong một việc để Đã xong có dòng
  await page.locator('#view .task-row').last().locator('label.check').click();
  await page.waitForTimeout(600);
  for (const [i, id] of ['done', 'all', 'open', 'all', 'done', 'open'].entries()) {
    await settleView(page);
    await watchFrames(page);
    await page.locator(`.filters [data-action="tasks-status"][data-value="${id}"]`).click();
    await expect(page.locator(`.filters [data-action="tasks-status"][data-value="${id}"]`)).toHaveAttribute('aria-pressed', 'true');
    await page.waitForTimeout(450);
    expectInstantSwitch(await stopFrames(page), `lần ${i + 1}: → ${id}`);
  }
});

test('Model AI: chọn nhà cung cấp khác, thẻ vừa bấm giữ node và focus, cuộn giữ nguyên', async ({ page }) => {
  await openApp(page, '#/settings/ai');
  const pick = '[data-action="ai-provider"][data-slot="llm"][data-value="oai-local"]';
  await mark(page, 'card', pick);
  await mark(page, 'other', '[data-action="ai-provider"][data-slot="llm"][data-value="ollama"]');
  await mark(page, 'stt', 'section[aria-labelledby="ai-stt-title"]');
  await mark(page, 'mascot', '#sidebar .brand .mascot-slot svg');
  await page.locator(pick).scrollIntoViewIfNeeded();
  const y = await scrollNow(page);
  expect(y).toBeGreaterThan(0);

  // Bấm ở đáy thẻ: thanh đầu màn (sticky) có thể che tâm thẻ, khi đó Playwright tự cuộn lại trước khi bấm và vị trí cuộn
  // đổi vì lý do khác với việc vẽ lại (che hay không tuỳ độ dài chữ của thanh đầu).
  const box = (await page.locator(pick).boundingBox())!;
  await page.locator(pick).click({ position: { x: box.width / 2, y: box.height - 12 } });
  await expect(page.locator(pick)).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('#view')).toContainText('Not applied');

  expect(await sameNode(page, 'card', pick)).toBe(true);
  expect(await sameNode(page, 'other', '[data-action="ai-provider"][data-slot="llm"][data-value="ollama"]')).toBe(true);
  expect(await sameNode(page, 'stt', 'section[aria-labelledby="ai-stt-title"]')).toBe(true);
  expect(await sameNode(page, 'mascot', '#sidebar .brand .mascot-slot svg')).toBe(true);
  expect(await page.evaluate(() => document.activeElement === (window as any).__marks.card)).toBe(true);
  expect(await page.evaluate(() => (window as any).__mascotMounts)).toBe(0);
  expect(await scrollNow(page)).toBe(y);
});

test('Cài đặt: bật/tắt một công tắc rồi màn vẽ lại, công tắc giữ focus, mục khác và ô dung lượng giữ node, cuộn giữ nguyên', async ({ page }) => {
  await openApp(page, '#/settings');
  // #275: công tắc Chỉ trên máy (công tắc duy nhất tự vẽ lại màn) đã bỏ; vẽ lại như khi một thao tác khác gọi render()
  const toggle = '[data-action="setting-toggle"][data-key="autoEnhance"]';
  await mark(page, 'toggle', toggle);
  await mark(page, 'account', '#s-general');
  await mark(page, 'storage', '[data-storage]');
  await mark(page, 'advanced', '#s-advanced');
  await page.locator(toggle).scrollIntoViewIfNeeded();
  const y = await scrollNow(page);
  expect(y).toBeGreaterThan(0);
  const was = await page.locator(toggle).isChecked();

  await page.locator('label.switch', { has: page.locator(toggle) }).click();
  await expect(page.locator(toggle)).toBeChecked({ checked: !was });
  await page.evaluate(() => window.dispatchEvent(new HashChangeEvent('hashchange')));
  await expect(page.locator(toggle)).toBeChecked({ checked: !was });

  for (const [n, s] of [['toggle', toggle], ['account', '#s-general'], ['storage', '[data-storage]'], ['advanced', '#s-advanced']]) {
    expect(await sameNode(page, n, s), n).toBe(true);
  }
  expect(await page.evaluate(() => document.activeElement === (window as any).__marks.toggle)).toBe(true);
  expect(await scrollNow(page)).toBe(y);
});

test('Sửa ghi chú: đang gõ mà màn vẽ lại thì ô ghi chú giữ node, chữ, con trỏ và cuộn bên trong', async ({ page }) => {
  await openApp(page, '#/note/n-standup-0210');
  await page.locator('.pane-notes [data-value="mine"]').click();
  const area = page.locator('#notes-area');
  await area.click();
  await area.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(el.value.length, el.value.length));
  await page.keyboard.type('\nÝ mới đang gõ');
  await mark(page, 'area', '#notes-area');
  await mark(page, 'title', '#note-title-input');
  await mark(page, 'strip', '#strip-box .strip-wave');
  const caret = await area.evaluate((el: HTMLTextAreaElement) => { el.scrollTop = 20; el.setSelectionRange(5, 9); return { s: el.selectionStart, e: el.selectionEnd, top: el.scrollTop }; });

  // Vẽ lại cùng màn như khi một thao tác khác gọi render()
  await page.evaluate(() => window.dispatchEvent(new HashChangeEvent('hashchange')));

  expect(await sameNode(page, 'area', '#notes-area')).toBe(true);
  expect(await sameNode(page, 'title', '#note-title-input')).toBe(true);
  expect(await sameNode(page, 'strip', '#strip-box .strip-wave')).toBe(true);
  await expect(area).toBeFocused();
  await expect(area).toHaveValue(/Ý mới đang gõ$/);
  expect(await area.evaluate((el: HTMLTextAreaElement) => ({ s: el.selectionStart, e: el.selectionEnd, top: el.scrollTop }))).toEqual(caret);
  expect(await page.evaluate(() => (window as any).__mascotMounts)).toBe(0);
});
