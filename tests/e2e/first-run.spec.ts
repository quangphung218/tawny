import { expect, test, type Browser, type Page } from '@playwright/test';

// Luồng người mới (design/first-run.md): thẻ Bắt đầu, dải dữ liệu mẫu, xoá mẫu và trạng thái rỗng.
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

/** Qua onboarding như người mới: để trống tên, tích đồng ý, "Agree and continue", rồi "Later" ở hai bước Micro và AI. */
async function onboard(page: Page) {
  await page.goto('/#/home');
  await expect(page.locator('#ob-name')).toBeVisible();
  await page.getByRole('button', { name: 'Continue' }).click();
  // Ô tích thật bị ẩn sau .box, bấm vào nhãn như tests/e2e/recording/helpers.ts
  await page.locator('#ob-agree-field label.check').click();
  await expect(page.locator('#ob-agree')).toBeChecked();
  await page.getByRole('button', { name: 'Agree and continue' }).click();
  await page.getByRole('button', { name: 'Later', exact: true }).click();
  await page.getByRole('button', { name: 'Later, start using Tawny' }).click();
  await expect(page.locator('.hero')).toBeVisible();
}

const banner = (page: Page) => page.getByRole('region', { name: 'Sample data' });
const startCard = (page: Page) => page.locator('section.start-card');

async function expectNoHorizontalScroll(page: Page) {
  const sizes = await page.evaluate(() => [document.documentElement, document.querySelector('.main')!].map(el => [el.scrollWidth, el.clientWidth]));
  expect(sizes[0][0], 'trang cuộn ngang được').toBeLessThanOrEqual(sizes[0][1]);
  expect(sizes[1][0], '.main cuộn ngang được').toBeLessThanOrEqual(sizes[1][1]);
}

test('qua onboarding thì thấy dải dữ liệu mẫu và thẻ Bắt đầu 0/3', async ({ browser }) => {
  const { ctx, page, errors } = await openPage(browser);
  try {
    await onboard(page);
    const bar = banner(page);
    await expect(bar).toBeVisible();
    await expect(bar).toContainText('Viewing sample data');
    await expect(bar).toContainText(/\d+ sample notes show you around Tawny\. Notes you create won’t be deleted\./);
    await expect(bar.getByRole('button', { name: 'Delete sample data' })).toBeVisible();

    const card = startCard(page);
    await expect(card).toBeVisible();
    await expect(card.getByRole('heading', { level: 2, name: 'Get started with Tawny' })).toBeVisible();
    await expect(card).toContainText('Try it once to see Tawny turn a meeting into notes and tasks.');
    await expect(card).toContainText('0 of 3 steps done');
    await expect(card.getByRole('button', { name: 'Hide guide' })).toBeVisible();
    const steps = card.locator('ol.start-steps > li');
    await expect(steps).toHaveCount(3);
    await expect(steps.nth(0)).toContainText('Record a test meeting');
    await expect(steps.nth(0)).toContainText('Next');
    await expect(steps.nth(0).getByRole('button', { name: 'Try recording' })).toBeVisible();
    await expect(steps.nth(1)).toContainText('Summarize the note you recorded');
    await expect(steps.nth(1)).toContainText('Finish step 1 first.');
    await expect(steps.nth(2)).toContainText('Review tasks');
    await expect(steps.nth(2).getByRole('link', { name: 'Open Tasks' })).toBeVisible();

    // Dải nằm trên hero, thẻ nằm dưới hero
    const [barBox, heroBox, cardBox] = await Promise.all([bar.boundingBox(), page.locator('.hero').boundingBox(), card.boundingBox()]);
    expect(barBox!.y).toBeLessThan(heroBox!.y);
    expect(cardBox!.y).toBeGreaterThan(heroBox!.y);
    expect(errors).toEqual([]);
  } finally { await ctx.close(); }
});

test('Ẩn hướng dẫn: thẻ biến mất, focus về Ghi âm ngay, tải lại vẫn ẩn', async ({ browser }) => {
  const { ctx, page, errors } = await openPage(browser);
  try {
    await onboard(page);
    await startCard(page).getByRole('button', { name: 'Hide guide' }).click();
    await expect(startCard(page)).toHaveCount(0);
    await expect(page.locator('.hero [data-action="new-rec"]')).toBeFocused();
    await expect(page.locator('#toast-root')).toContainText('Getting started guide hidden.');

    await page.reload();
    await expect(page.locator('.hero')).toBeVisible();
    await expect(startCard(page)).toHaveCount(0);
    // Ẩn thẻ không tắt dải dữ liệu mẫu
    await expect(banner(page)).toBeVisible();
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
    await expect(page.locator('.hero [data-action="new-rec"]')).toBeFocused();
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

test('nhãn Mẫu hiện ở thẻ họp, Ghi chú và Việc cần làm; xoá dữ liệu mẫu thì hết nhãn', async ({ browser }) => {
  const { ctx, page, errors } = await openPage(browser);
  try {
    await onboard(page);
    const sample = page.locator('.badge-sample');
    await expect(page.locator('.meeting-card .badge-sample').first()).toHaveText('Sample');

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
    const recent = page.locator('.home-grid .empty.empty-sm');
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

test('dữ liệu có onboarded=true nhưng không qua ob-finish thì không thấy thẻ và dải', async ({ browser }) => {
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
    await expect(page.locator('.hero')).toBeVisible();
    await expect(startCard(page)).toHaveCount(0);
    await expect(banner(page)).toHaveCount(0);
    await expect(page.locator('.meeting-card').first()).toBeVisible();
    await expect(page.locator('.badge-sample')).toHaveCount(0);
    for (const [hash, row] of [['#/notes', '.note-row'], ['#/tasks', '.task-group-title']]) {
      await page.evaluate(h => { location.hash = h; }, hash);
      await expect(page.locator(row).first()).toBeVisible();
      await expect(page.locator('.badge-sample')).toHaveCount(0);
    }
    expect(errors).toEqual([]);
  } finally { await ctx.close(); }
});

test('mở Việc cần làm thì bước 3 được đánh dấu xong', async ({ browser }) => {
  const { ctx, page, errors } = await openPage(browser);
  try {
    await onboard(page);
    await startCard(page).getByRole('link', { name: 'Open Tasks' }).click();
    await expect(page).toHaveURL(/#\/tasks$/);
    await expect(page.locator('#sr-live')).toContainText('Getting started step 3 of 3 done: Review tasks.');

    await page.evaluate(() => { location.hash = '#/home'; });
    const card = startCard(page);
    await expect(card).toContainText('1 of 3 steps done');
    await expect(card).toContainText('Nice work. 2 steps to go.');
    const step3 = card.locator('ol.start-steps > li').nth(2);
    await expect(step3).toHaveClass(/is-done/);
    await expect(step3).toContainText('Done');
    await expect(step3).toContainText('Opened Tasks.');
    await expect(step3.getByRole('link', { name: 'Open Tasks' })).toHaveCount(0);

    // Đã xong thì giữ sau khi tải lại
    await page.reload();
    await expect(startCard(page)).toContainText('1 of 3 steps done');
    expect(errors).toEqual([]);
  } finally { await ctx.close(); }
});

test('ở 390px thẻ Bắt đầu và dải mẫu không gây cuộn ngang', async ({ browser }) => {
  const { ctx, page, errors } = await openPage(browser, { width: 390, height: 844 });
  try {
    await onboard(page);
    await expect(banner(page)).toBeVisible();
    await expect(startCard(page)).toBeVisible();
    await expectNoHorizontalScroll(page);
    expect(errors).toEqual([]);
  } finally { await ctx.close(); }
});
