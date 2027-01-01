import { expect, test, type Page } from '@playwright/test';
import { BASE_SETTINGS, FAKE_MEDIA_ARGS, openApp, recordFromHome } from './recording/helpers';
import { finishWelcome } from './onboard-steps';

/* #392: thông báo không che nút của hộp thoại. Trước đây "Welcome" nằm trên nút Start recording ở cửa sổ mặc định 1280×788. */
test.use({ permissions: ['microphone'], launchOptions: { args: FAKE_MEDIA_ARGS } });
const NOW = new Date('2026-10-02T09:34:00');

/** Nút đóng ở đầu hộp và mọi nút ở chân hộp mà một thông báo che (giao nhau > 0 px); cả hai dải đầu, chân cũng không được giao */
const covered = (page: Page) => page.evaluate(() => {
  const r = (e: Element) => e.getBoundingClientRect(); const toasts = [...document.querySelectorAll('#toast-root .toast')].map(r);
  return [...document.querySelectorAll('.modal .modal-head, .modal .modal-foot, .modal :is(.modal-head, .modal-foot) :is(button, a)')].filter(b => { const x = r(b); return toasts.some(q => q.left < x.right && q.right > x.left && q.top < x.bottom && q.bottom > x.top); }).map(b => b.textContent!.trim());
});
/** Phần tử nhận cú bấm ở giữa nút */
const hit = (page: Page, sel: string) => page.locator(sel).evaluate(b => { const r = b.getBoundingClientRect(); const e = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return b.contains(e); });
const toast = (page: Page) => page.locator('#toast-root .toast');
async function welcome(page: Page, width: number, height: number) {
  await page.setViewportSize({ width, height }); await page.emulateMedia({ reducedMotion: 'reduce' }); await page.clock.setFixedTime(NOW);
  await page.goto('/#/home'); await finishWelcome(page, 'Alex Morgan'); await expect(toast(page)).toContainText('Welcome, Alex Morgan');
}

for (const [width, height] of [[1280, 788], [1024, 640], [390, 780], [360, 560]] as const) {
  test(`${width}×${height}: "Welcome" không che nút nào của hộp Check before recording`, async ({ page }) => {
    await welcome(page, width, height);
    await page.locator('#view [data-action="new-rec"]').first().click(); await expect(page.locator('.modal [data-action="pc-start"]')).toBeVisible();
    // Đồng hồ đứng yên nên thông báo còn đó: hiện ở chỗ trống, hoặc chờ tới khi hộp đóng
    await expect(toast(page)).toHaveCount(1); if (width >= 1280) await expect(toast(page)).toBeInViewport({ ratio: 1 }); expect(await covered(page)).toEqual([]);
    expect(await hit(page, '.modal .modal-head [data-action="close-modal"]')).toBe(true);
    await page.locator('.modal .modal-head [data-action="close-modal"]').click(); await expect(page.locator('.modal')).toHaveCount(0);
    // Hộp đóng: thông báo về góc dưới như cũ
    await expect(toast(page)).toBeInViewport({ ratio: 1 }); await expect.poll(async () => { const b = (await toast(page).boundingBox())!; return b.y > height / 2; }).toBe(true);
  });
}

test('đang ghi, hộp mở trước rồi mới có thông báo: vẫn không che', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 788 }); await openApp(page, { clock: 'flow', settings: BASE_SETTINGS } as any); await recordFromHome(page);
  await page.locator('#view').click({ position: { x: 5, y: 5 } }); await page.keyboard.press('?'); await expect(page.locator('.modal')).toBeVisible();
  // Chỗ gọi toast() nằm trong app; dựng cùng khung như core/toast.ts để đo vị trí
  await page.evaluate(() => { document.querySelector('#toast-root')!.innerHTML = '<div class="toast toast-info" role="status"><span>Long message that needs the full width of the toast to be read</span></div>'; });
  const placed = async () => { const box = (await toast(page).boundingBox())!; expect(box.x).toBeGreaterThan((await page.locator('.modal').boundingBox())!.x + (await page.locator('.modal').boundingBox())!.width); expect(box.height).toBeLessThan(140); expect(await covered(page)).toEqual([]); };
  await placed();
  // Luật đặt đáy mạnh nhất: đang đọc lại lời thoại và có thẻ báo họp (screen-recording-live.css)
  await page.evaluate(() => { document.body.classList.add('has-detect'); document.body.style.setProperty('--detect-clear', '180px'); document.querySelector('.rl')?.classList.add('is-reading'); });
  expect(await page.locator('html.is-rec-live .rl.is-reading').count()).toBe(1); await placed();
  await page.locator('.modal [data-action="close-modal"]').first().click({ trial: true });
});

/* Hộp cao gần hết cửa sổ, thông báo hai dòng (vòng sửa 1 của #409): trước đây thông báo nằm trên nút X, cú bấm xuyên qua làm đóng hộp và mất chữ */
const TWO = 'Created the transcript in 00:41. Open the note to read it now, then check the names of the speakers.';
for (const [width, height] of [[1280, 788], [1024, 640], [390, 780], [360, 560]] as const) for (const undo of [false, true]) {
  test(`${width}×${height}, hộp New template, thông báo hai dòng${undo ? ' có Hoàn tác' : ''}: không giao đầu hộp, chân hộp, ô đang gõ`, async ({ page }) => {
    await page.setViewportSize({ width, height }); await page.emulateMedia({ reducedMotion: 'reduce' }); await openApp(page, { clock: 'flow', settings: BASE_SETTINGS } as any);
    await page.evaluate(() => { location.hash = '#/templates'; }); await page.locator('#view [data-action="tpl-new"]').first().click(); await expect(page.locator('.modal')).toBeVisible();
    const field = page.locator('.modal input, .modal textarea').first(); await field.fill('Họp khách hàng');
    await page.evaluate(([text, u]) => { document.querySelector('#toast-root')!.innerHTML = `<div class="toast toast-info" role="status"${u ? ' data-undo="1"' : ''}><svg class="icon"></svg><span>${text}</span>${u ? '<button class="btn btn-sm" type="button" data-toast-undo>Undo</button><button class="btn btn-icon btn-sm btn-ghost" type="button" data-toast-close>x</button>' : ''}</div>`; }, [TWO, undo] as const);
    await page.waitForTimeout(200); expect(await covered(page)).toEqual([]);
    const seen = await toast(page).isVisible(); if (undo || width >= 1280) expect(seen).toBe(true);
    if (seen) {
      await expect(toast(page)).toBeInViewport({ ratio: 1 });
      const over = await field.evaluate(f => { const a = f.getBoundingClientRect(), b = document.querySelector('.toast')!.getBoundingClientRect(); return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top; }); expect(over).toBe(false);
      // Bấm vào chữ của thông báo: thông báo nhận chuột, hộp và chữ đã gõ còn nguyên
      await toast(page).locator('span').click(); await expect(page.locator('.modal')).toBeVisible(); await expect(field).toHaveValue('Họp khách hàng');
      if (undo) expect(await hit(page, '.toast [data-toast-undo]')).toBe(true);
    }
    expect(await hit(page, '.modal .modal-head [data-action="close-modal"]')).toBe(true); await page.locator('.modal .modal-head [data-action="close-modal"]').click();
    await expect(page.locator('.modal')).toHaveCount(0); await expect(toast(page)).toBeInViewport({ ratio: 1 });
  });
}

test('09:34: cuộc họp mẫu 10:30 không nằm ở "Vừa họp xong"', async ({ page }) => {
  await welcome(page, 1280, 788); const day = page.locator('#day-list'); await expect(day).toContainText('10:30');
  await expect(page.locator('.home-results .result-at', { hasText: '10:30' })).toHaveCount(0);
});

/* CI macOS của #409: cửa sổ thấp, thân hộp cuộn. Nhấn vào mục cuối thì thông báo tính lại chỗ và nhảy vào dưới con trỏ trước khi nhả chuột, cú bấm bị mất */
for (const height of [600, 640]) test(`1024×${height}, thân hộp cuộn: bấm mục nào trong hộp cũng nhận, thông báo không đổi chỗ giữa cú bấm`, async ({ page }) => {
  await page.setViewportSize({ width: 1024, height }); await page.emulateMedia({ reducedMotion: 'reduce' }); await openApp(page, { clock: 'flow', settings: BASE_SETTINGS } as any);
  await page.evaluate(() => { location.hash = '#/templates'; }); await page.locator('#view [data-action="tpl-new"]').first().click(); await expect(page.locator('.modal')).toBeVisible();
  await page.evaluate(text => {
    document.querySelector('.modal .modal-body')!.innerHTML = [1, 2, 3, 4, 5, 6].map(i => `<button type="button" class="option-card" data-pick="${i}" style="display:block;width:100%;height:70px;margin-top:8px">${i}</button>`).join('');
    document.querySelectorAll('[data-pick]').forEach(b => b.addEventListener('click', () => b.classList.toggle('is-selected')));
    document.querySelector('#toast-root')!.innerHTML = `<div class="toast toast-success" role="status" data-undo="1"><span>${text}</span></div>`;
  }, TWO);
  for (const i of [6, 1, 5, 2, 6]) {
    const pick = page.locator(`[data-pick="${i}"]`); const was = await pick.evaluate(b => b.classList.contains('is-selected')); await pick.click(); // cuộn tới mục đó rồi bấm
    expect([i, await pick.evaluate(b => b.classList.contains('is-selected'))]).toEqual([i, !was]);
  }
});
