import { expect, test, type Browser, type Page } from '@playwright/test';

// Luồng người mới (#190): màn chào một bước, dải dữ liệu mẫu một dòng, xoá mẫu và trạng thái rỗng. Không còn thẻ Bắt đầu 3 bước.
// Mở trang như parity.spec.ts: giờ cố định, vi-VN, giảm chuyển động, mỗi test một context sạch.
const STORE_KEY = 'tawny-v1';
const NOW = new Date('2026-10-02T13:45:00');

async function openPage(browser: Browser, viewport = { width: 1280, height: 800 }) {
  const ctx = await browser.newContext({
    viewport, deviceScaleFactor: 1, reducedMotion: 'reduce', timezoneId: 'Asia/Ho_Chi_Minh', locale: 'vi-VN',
  });
  // Như parity: SpeechRecognition.available làm renderer Chromium headless crash.
  await ctx.addInitScript(() => {
    const w = window as any;
    for (const C of [w.SpeechRecognition, w.webkitSpeechRecognition]) {
      if (C) Object.defineProperty(C, 'available', { value: undefined, configurable: true });
    }
  });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.clock.setFixedTime(NOW);
  return { ctx, page, errors };
}

/** Qua màn chào như người mới: để trống tên, bấm "Bắt đầu dùng Tawny". */
async function onboard(page: Page) {
  await page.goto('/#/home');
  await expect(page.locator('#ob-name')).toBeVisible();
  await page.getByRole('button', { name: 'Start using Tawny' }).click();
  await expect(page.locator('.home-head')).toBeVisible();
}

const banner = (page: Page) => page.getByRole('region', { name: 'Sample data' });

async function expectNoHorizontalScroll(page: Page) {
  const sizes = await page.evaluate(() => [document.documentElement, document.querySelector('.main')!].map(el => [el.scrollWidth, el.clientWidth]));
  expect(sizes[0][0], 'trang cuộn ngang được').toBeLessThanOrEqual(sizes[0][1]);
  expect(sizes[1][0], '.main cuộn ngang được').toBeLessThanOrEqual(sizes[1][1]);
}

test('qua màn chào thì thấy dải dữ liệu mẫu một dòng, không có thẻ Bắt đầu hay danh sách việc', async ({ browser }) => {
  const { ctx, page, errors } = await openPage(browser);
  try {
    await onboard(page);
    const bar = banner(page);
    await expect(bar).toBeVisible();
    await expect(bar).toContainText(/Viewing \d+ sample notes\. Notes you create won’t be deleted\./);
    await expect(bar.getByRole('button', { name: 'Delete sample data' })).toBeVisible();
    // Một dòng: cao không quá hai lần cỡ chữ thân
    const h = (await bar.boundingBox())!.height;
    expect(h).toBeLessThanOrEqual(48);
    await expect(page.locator('.start-card, .start-steps, [data-action="first-run-dismiss"]')).toHaveCount(0);
    // Dải nằm trên đầu màn
    const [barBox, headBox] = await Promise.all([bar.boundingBox(), page.locator('.home-head').boundingBox()]);
    expect(barBox!.y).toBeLessThan(headBox!.y);
    // Đồng ý chính sách ghi là hôm nay
    const s = await page.evaluate(k => JSON.parse(localStorage.getItem(k) as string).settings, STORE_KEY);
    expect(s.policyAccepted).toEqual({ at: NOW.getTime(), version: 1 });
    expect(s.firstRun.done).toEqual({});
    expect(errors).toEqual([]);
  } finally { await ctx.close(); }
});

test('Xoá dữ liệu mẫu: các màn hiện trạng thái rỗng, Hoàn tác đưa ghi chú mẫu về', async ({ browser }) => {
  const { ctx, page, errors } = await openPage(browser);
  try {
    await onboard(page);
    const count = Number((await banner(page).textContent())!.match(/(\d+) sample notes/)![1]);
    expect(count).toBeGreaterThan(0);

    await banner(page).getByRole('button', { name: 'Delete sample data' }).click();
    const dialog = page.getByRole('dialog', { name: 'Delete sample data?' });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText(`Tawny will delete ${count} sample notes, along with their summaries and tasks.`);
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
    await dialog.locator('[data-action="confirm-ok"]').click();
    await expect(dialog).toBeHidden();

    // Trang chủ
    await expect(banner(page)).toHaveCount(0);
    await expect(page.locator('.home-head [data-action="new-rec"]')).toBeFocused();
    const toastEl = page.locator('#toast-root .toast', { hasText: `Deleted ${count} sample notes.` });
    await expect(toastEl).toBeVisible();
    await expect(page.locator('.empty', { hasText: 'No notes yet' })).toBeVisible();
    await expect(page.getByText('No tasks yet', { exact: true })).toBeVisible();

    // Ghi chú
    await page.evaluate(() => { location.hash = '#/notes'; });
    await expect(page.locator('.empty', { hasText: 'No notes yet' })).toBeVisible();
    await expect(page.locator('.empty')).toContainText('Every meeting you record or take notes in is saved here, grouped by date.');

    // Việc cần làm
    await page.evaluate(() => { location.hash = '#/tasks'; });
    await expect(page.locator('.empty', { hasText: 'No action items yet' })).toBeVisible();

    // Hoàn tác (toast vẫn còn trong 4 giây vì đồng hồ trang bị cố định)
    await toastEl.getByRole('button', { name: 'Undo' }).click();
    await expect(page.locator('.empty')).toHaveCount(0);
    await page.evaluate(() => { location.hash = '#/home'; });
    await expect(banner(page)).toContainText(`${count} sample notes`);
    const stored = await page.evaluate(k => JSON.parse(localStorage.getItem(k) as string).notes.length, STORE_KEY);
    expect(stored).toBe(count);
    expect(errors).toEqual([]);
  } finally { await ctx.close(); }
});

test('nhãn Mẫu hiện ở Ghi chú và Việc cần làm (Trang chủ đã có dải mẫu); xoá dữ liệu mẫu thì hết nhãn', async ({ browser }) => {
  const { ctx, page, errors } = await openPage(browser);
  try {
    await onboard(page);
    const sample = page.locator('.badge-sample');
    // #188: khối Hôm nay không lặp nhãn Mẫu ở từng dòng
    await expect(page.locator('.today-row').first()).toBeVisible();
    await expect(page.locator('.today-row .badge-sample')).toHaveCount(0);

    await page.evaluate(() => { location.hash = '#/notes'; });
    await expect(page.locator('.note-row .badge-sample').first()).toBeVisible();
    // Mỗi hàng ghi chú mẫu đều có nhãn chữ "Mẫu"
    const rows = await page.locator('.note-row').count();
    await expect(page.locator('.note-row .badge-sample')).toHaveCount(rows);
    await expect(page.locator('.note-row').first()).toContainText('Sample');

    await page.evaluate(() => { location.hash = '#/tasks'; });
    await expect(page.locator('.task-group-title .badge-sample').first()).toHaveText('Sample');

    await page.evaluate(() => { location.hash = '#/home'; });
    await banner(page).getByRole('button', { name: 'Delete sample data' }).click();
    await page.getByRole('dialog', { name: 'Delete sample data?' }).locator('[data-action="confirm-ok"]').click();
    await expect(banner(page)).toHaveCount(0);
    await expect(sample).toHaveCount(0);
    // Gần đây rỗng theo thiết kế: không mascot, nút nhỏ Ghi chú mới
    const recent = page.locator('section[aria-labelledby="recent-title"] .empty.empty-sm');
    await expect(recent).toContainText('No notes yet');
    await expect(recent.locator('.mascot')).toHaveCount(0);
    await expect(recent.getByRole('link', { name: 'New note' })).toHaveAttribute('href', '#/new');

    // Ghi chú tự tạo sau khi xoá mẫu không có nhãn
    await page.evaluate(() => { location.hash = '#/new'; });
    await page.waitForURL(/#\/note\//);
    for (const hash of ['#/notes', '#/tasks']) {
      await page.evaluate(h => { location.hash = h; }, hash);
      await expect(page.locator('.screen')).toBeVisible();
      await expect(sample).toHaveCount(0);
    }
    expect(errors).toEqual([]);
  } finally { await ctx.close(); }
});

test('dữ liệu có onboarded=true nhưng không qua ob-finish thì không thấy dải mẫu và nhãn Mẫu', async ({ browser }) => {
  const { ctx, page, errors } = await openPage(browser);
  try {
    await page.goto('/#/home');
    await page.waitForFunction(k => !!localStorage.getItem(k), STORE_KEY);
    await page.evaluate(k => {
      const s = JSON.parse(localStorage.getItem(k) as string);
      s.settings.onboarded = true;
      localStorage.setItem(k, JSON.stringify(s));
    }, STORE_KEY);
    await page.reload();
    await expect(page.locator('.home-head')).toBeVisible();
    await expect(banner(page)).toHaveCount(0);
    await expect(page.locator('.today-row').first()).toBeVisible();
    await expect(page.locator('.badge-sample')).toHaveCount(0);
    for (const [hash, row] of [['#/notes', '.note-row'], ['#/tasks', '.task-group-title']]) {
      await page.evaluate(h => { location.hash = h; }, hash);
      await expect(page.locator(row).first()).toBeVisible();
      await expect(page.locator('.badge-sample')).toHaveCount(0);
    }
    expect(errors).toEqual([]);
  } finally { await ctx.close(); }
});

test('mở Việc cần làm thì firstRun.done.tasks được ghi, không báo gì trên màn', async ({ browser }) => {
  const { ctx, page, errors } = await openPage(browser);
  try {
    await onboard(page);
    await page.evaluate(() => { location.hash = '#/tasks'; });
    await expect(page.locator('.screen')).toBeVisible();
    await expect.poll(() => page.evaluate(k => JSON.parse(localStorage.getItem(k) as string).settings.firstRun.done.tasks, STORE_KEY)).toBe(true);
    await expect(page.locator('#sr-live')).not.toContainText('Getting started');
    expect(errors).toEqual([]);
  } finally { await ctx.close(); }
});

test('ở 390px dải mẫu và Trang chủ không gây cuộn ngang', async ({ browser }) => {
  const { ctx, page, errors } = await openPage(browser, { width: 390, height: 844 });
  try {
    await onboard(page);
    await expect(banner(page)).toBeVisible();
    await expectNoHorizontalScroll(page);
    expect(errors).toEqual([]);
  } finally { await ctx.close(); }
});
