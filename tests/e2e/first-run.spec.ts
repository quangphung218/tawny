import { expect, test, type Browser, type Page } from '@playwright/test';

// Luồng người mới (design/first-run.md): thẻ Bắt đầu, dải dữ liệu mẫu, xoá mẫu và trạng thái rỗng.
// Mở trang như parity.spec.ts: giờ cố định, vi-VN, giảm chuyển động, mỗi test một context sạch.
const STORE_KEY = 'hat-ghi-chu-proto-v1';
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

/** Qua onboarding như người mới: để trống tên, tích đồng ý, bấm "Đồng ý và bắt đầu". */
async function onboard(page: Page) {
  await page.goto('/#/home');
  await expect(page.locator('#ob-name')).toBeVisible();
  await page.getByRole('button', { name: 'Tiếp tục' }).click();
  // Ô tích thật bị ẩn sau .box, bấm vào nhãn như tests/e2e/recording/helpers.ts
  await page.locator('#ob-agree-field label.check').click();
  await expect(page.locator('#ob-agree')).toBeChecked();
  await page.getByRole('button', { name: 'Đồng ý và bắt đầu' }).click();
  await expect(page.locator('.hero')).toBeVisible();
}

const banner = (page: Page) => page.getByRole('region', { name: 'Dữ liệu mẫu' });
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
    await expect(bar).toContainText('Đang xem dữ liệu mẫu');
    await expect(bar).toContainText(/\d+ ghi chú mẫu giúp bạn xem thử Cú Nốt\. Ghi chú bạn tự tạo sẽ không bị xoá\./);
    await expect(bar.getByRole('button', { name: 'Xoá dữ liệu mẫu' })).toBeVisible();

    const card = startCard(page);
    await expect(card).toBeVisible();
    await expect(card.getByRole('heading', { level: 2, name: 'Bắt đầu với Cú Nốt' })).toBeVisible();
    await expect(card).toContainText('Làm thử một lần để thấy Cú Nốt biến một cuộc họp thành ghi chú và việc cần làm.');
    await expect(card).toContainText('Đã xong 0/3 bước');
    await expect(card.getByRole('button', { name: 'Ẩn hướng dẫn' })).toBeVisible();
    const steps = card.locator('ol.start-steps > li');
    await expect(steps).toHaveCount(3);
    await expect(steps.nth(0)).toContainText('Ghi âm thử một cuộc họp');
    await expect(steps.nth(0)).toContainText('Tiếp theo');
    await expect(steps.nth(0).getByRole('button', { name: 'Ghi âm thử' })).toBeVisible();
    await expect(steps.nth(1)).toContainText('Tóm tắt ghi chú vừa ghi');
    await expect(steps.nth(1)).toContainText('Cần xong bước 1 trước.');
    await expect(steps.nth(2)).toContainText('Xem việc cần làm');
    await expect(steps.nth(2).getByRole('link', { name: 'Mở Việc cần làm' })).toBeVisible();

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
    await startCard(page).getByRole('button', { name: 'Ẩn hướng dẫn' }).click();
    await expect(startCard(page)).toHaveCount(0);
    await expect(page.locator('.hero [data-action="new-rec"]')).toBeFocused();
    await expect(page.locator('#toast-root')).toContainText('Đã ẩn hướng dẫn Bắt đầu.');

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
    const count = Number((await banner(page).textContent())!.match(/(\d+) ghi chú mẫu/)![1]);
    expect(count).toBeGreaterThan(0);

    await banner(page).getByRole('button', { name: 'Xoá dữ liệu mẫu' }).click();
    const dialog = page.getByRole('dialog', { name: 'Xoá dữ liệu mẫu?' });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText(`Cú Nốt sẽ xoá ${count} ghi chú mẫu, kèm bản tóm tắt và việc cần làm của chúng.`);
    await expect(dialog.getByRole('button', { name: 'Huỷ' })).toBeFocused();
    await dialog.locator('[data-action="confirm-ok"]').click();
    await expect(dialog).toBeHidden();

    // Trang chủ
    await expect(banner(page)).toHaveCount(0);
    await expect(page.locator('.hero [data-action="new-rec"]')).toBeFocused();
    const toastEl = page.locator('#toast-root .toast', { hasText: `Đã xoá ${count} ghi chú mẫu.` });
    await expect(toastEl).toBeVisible();
    await expect(page.locator('.empty', { hasText: 'Chưa có ghi chú nào' })).toBeVisible();
    await expect(page.getByText('Chưa có việc nào', { exact: true })).toBeVisible();

    // Ghi chú
    await page.evaluate(() => { location.hash = '#/notes'; });
    await expect(page.locator('.empty', { hasText: 'Chưa có ghi chú nào' })).toBeVisible();
    await expect(page.locator('.empty')).toContainText('Mỗi cuộc họp bạn ghi âm hoặc gõ ghi chú sẽ được lưu ở đây, nhóm theo ngày.');

    // Việc cần làm
    await page.evaluate(() => { location.hash = '#/tasks'; });
    await expect(page.locator('.empty', { hasText: 'Chưa có việc cần làm' })).toBeVisible();

    // Hoàn tác (toast vẫn còn trong 4 giây vì đồng hồ trang bị cố định)
    await toastEl.getByRole('button', { name: 'Hoàn tác' }).click();
    await expect(page.locator('.empty')).toHaveCount(0);
    await page.evaluate(() => { location.hash = '#/home'; });
    await expect(banner(page)).toContainText(`${count} ghi chú mẫu`);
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
    await expect(page.locator('.meeting-card .badge-sample').first()).toHaveText('Mẫu');

    await page.evaluate(() => { location.hash = '#/notes'; });
    await expect(page.locator('.note-row .badge-sample').first()).toBeVisible();
    // Mỗi hàng ghi chú mẫu đều có nhãn chữ "Mẫu"
    const rows = await page.locator('.note-row').count();
    await expect(page.locator('.note-row .badge-sample')).toHaveCount(rows);
    await expect(page.locator('.note-row').first()).toContainText('Mẫu');

    await page.evaluate(() => { location.hash = '#/tasks'; });
    await expect(page.locator('.task-group-title .badge-sample').first()).toHaveText('Mẫu');

    await page.evaluate(() => { location.hash = '#/home'; });
    await banner(page).getByRole('button', { name: 'Xoá dữ liệu mẫu' }).click();
    await page.getByRole('dialog', { name: 'Xoá dữ liệu mẫu?' }).locator('[data-action="confirm-ok"]').click();
    await expect(banner(page)).toHaveCount(0);
    await expect(sample).toHaveCount(0);
    // Gần đây rỗng theo thiết kế: không mascot, nút nhỏ Ghi chú mới
    const recent = page.locator('.home-grid .empty.empty-sm');
    await expect(recent).toContainText('Chưa có ghi chú nào');
    await expect(recent.locator('.mascot')).toHaveCount(0);
    await expect(recent.getByRole('link', { name: 'Ghi chú mới' })).toHaveAttribute('href', '#/new');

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
    await startCard(page).getByRole('link', { name: 'Mở Việc cần làm' }).click();
    await expect(page).toHaveURL(/#\/tasks$/);
    await expect(page.locator('#sr-live')).toContainText('Xong bước 3 trên 3 của hướng dẫn Bắt đầu: Xem việc cần làm.');

    await page.evaluate(() => { location.hash = '#/home'; });
    const card = startCard(page);
    await expect(card).toContainText('Đã xong 1/3 bước');
    await expect(card).toContainText('Làm tốt lắm! Còn 2 bước nữa.');
    const step3 = card.locator('ol.start-steps > li').nth(2);
    await expect(step3).toHaveClass(/is-done/);
    await expect(step3).toContainText('Xong');
    await expect(step3).toContainText('Đã mở Việc cần làm.');
    await expect(step3.getByRole('link', { name: 'Mở Việc cần làm' })).toHaveCount(0);

    // Đã xong thì giữ sau khi tải lại
    await page.reload();
    await expect(startCard(page)).toContainText('Đã xong 1/3 bước');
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
