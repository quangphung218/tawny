import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';
import { reopen } from './strip/meeting';
import { countWork } from './work';

/* #154 phần 1: ô đặt tên người nói gợi ý người dự trong lịch, rồi tên ở ghi chú khác. */
const STORE_KEY = 'tawny-v1';
const NOTE = 'n-cal-speakers';
const AXE = createRequire(import.meta.url).resolve('axe-core/axe.min.js');

async function openNote(page: Page, extra = 0) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  // SpeechRecognition.available({ processLocally }) làm renderer Chromium headless crash (xem parity.spec.ts).
  await page.addInitScript(() => {
    const w = window as any;
    for (const C of [w.SpeechRecognition, w.webkitSpeechRecognition]) if (C) Object.defineProperty(C, 'available', { value: undefined, configurable: true });
  });
  await page.goto('/#/home');
  await page.waitForFunction(k => !!localStorage.getItem(k), STORE_KEY);
  await page.evaluate(([k, id, count]) => {
    const s = JSON.parse(localStorage.getItem(k)!); s.settings.onboarded = true; s.settings.detect = { ...(s.settings.detect || {}), calendar: false };
    const base = { date: '2026-10-01', start: '09:00', end: '10:00', calendar: false, folder: '', tags: [], template: 'general', duration: 0, raw: '', enhanced: null };
    s.notes.unshift(
      { ...base, id, title: 'Weekly sync', calendar: true, attendees: ['me', 'Nguyễn Đức Ánh', 'Zoe Park'], transcript: [['me', 'Hello', 0, 2], ['spk2', 'Hi', 2, 4], ['spk3', 'Morning', 4, 6]], speakers: { spk2: 'Other side 1', spk3: 'Other side 2' } },
      { ...base, id: 'n-old', title: 'Old', attendees: ['me'], transcript: [['spk2', 'Hi', 0, 2]], speakers: { spk2: 'Hana Mori', spk3: 'Other side 2' } });
    for (let i = 0; i < count; i++) s.notes.push({ ...base, id: 'n-x' + i, title: 'Note ' + i, attendees: ['me'], transcript: [], speakers: { spk2: 'Person ' + i } });
    localStorage.setItem(k, JSON.stringify(s));
  }, [STORE_KEY, NOTE, extra] as const);
  await reopen(page, '#/note/' + NOTE);
  await page.locator('#transcript-list .t-line').first().waitFor({ state: 'attached' });
}
async function openSpeakers(page: Page) {
  await page.locator('[data-action="open-note-menu"]:visible').first().click();
  await page.locator('[role="menu"] [data-action="open-speakers"]').click();
  await expect(page.locator('#spk-spk2')).toBeVisible();
}
const speakers = (page: Page) => page.evaluate(([k, id]) => JSON.parse(localStorage.getItem(k)!).notes.find((n: any) => n.id === id).speakers, [STORE_KEY, NOTE] as const);
const pop = (page: Page) => page.locator('.sel-pop[role="listbox"]');
const modal = (page: Page) => page.locator('#modal-root [role="dialog"]');

test('bàn phím: mũi tên xuống mở danh sách, Enter chọn, Esc chỉ đóng danh sách, lưu đúng tên', async ({ page }) => {
  await openNote(page); await openSpeakers(page);
  const a = page.locator('#spk-spk2'); const b = page.locator('#spk-spk3');
  await a.focus();
  await expect(a).toHaveAttribute('role', 'combobox');
  await page.keyboard.press('ArrowDown');
  await expect(pop(page).getByRole('option')).toHaveText(['Nguyễn Đức Ánh', 'Zoe Park', 'Hana Mori']);
  const active = await a.getAttribute('aria-activedescendant');
  await expect(page.locator('#' + active)).toHaveText('Nguyễn Đức Ánh');
  await page.addScriptTag({ path: AXE });
  // region: danh sách nổi của mọi ô chọn (core/select.ts) gắn thẳng vào <body>, ngoài landmark
  expect(await page.evaluate(async () => (await (window as any).axe.run(document, { resultTypes: ['violations'], rules: { region: { enabled: false } } })).violations.map((v: any) => v.id))).toEqual([]);
  // Esc: danh sách đóng, hộp còn, chữ trong ô không đổi
  await page.keyboard.press('Escape');
  await expect(pop(page)).toHaveCount(0); await expect(modal(page)).toBeVisible(); await expect(a).toHaveValue('Other side 1');
  await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter');
  await expect(a).toHaveValue('Nguyễn Đức Ánh'); await expect(a).toBeFocused(); await expect(modal(page)).toBeVisible();
  // Ô kế: tên vừa gán xuống cuối; gõ không dấu vẫn lọc ra
  await b.focus(); await page.keyboard.press('ArrowDown');
  await expect(pop(page).getByRole('option')).toHaveText(['Zoe Park', 'Hana Mori', 'Nguyễn Đức Ánh']);
  await page.keyboard.press('ControlOrMeta+a'); await page.keyboard.type('duc anh');
  await expect(pop(page).getByRole('option')).toHaveText(['Nguyễn Đức Ánh']);
  // Tên mới tự do
  await page.keyboard.press('ControlOrMeta+a'); await page.keyboard.type('Lan Vy');
  await expect(pop(page)).toHaveCount(0);
  await page.locator('[data-action="speakers-save"]').click();
  await expect(modal(page)).toHaveCount(0);
  expect(await speakers(page)).toEqual({ spk2: 'Nguyễn Đức Ánh', spk3: 'Lan Vy' });
});

test('Người nói mới: Enter chọn gợi ý không gửi form, Enter lần nữa mới lưu', async ({ page }) => {
  await openNote(page);
  await page.locator('#transcript-list .t-line[data-i="1"]').focus(); await page.keyboard.press('s');
  await page.locator('[role="menu"] [data-action="t-spk-new"]').click();
  const name = page.locator('#t-spk-name'); await expect(name).toBeFocused();
  await page.keyboard.type('zoe'); await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter');
  await expect(name).toHaveValue('Zoe Park'); await expect(modal(page)).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(modal(page)).toHaveCount(0);
  expect(Object.values(await speakers(page))).toContain('Zoe Park');
});

test('cửa sổ 360×560: danh sách nằm trọn trong cửa sổ, không bị hộp thoại cắt', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 560 });
  await openNote(page); await openSpeakers(page);
  for (const id of ['#spk-me', '#spk-spk3']) {
    await page.locator(id).focus(); await page.locator(id).scrollIntoViewIfNeeded(); await page.keyboard.press('ArrowDown');
    await expect(pop(page)).toHaveCSS('opacity', '1'); // hiệu ứng mở xong mới đo
    const r = (await pop(page).boundingBox())!;
    expect(r.x).toBeGreaterThanOrEqual(0); expect(r.x + r.width).toBeLessThanOrEqual(360);
    expect(r.y).toBeGreaterThanOrEqual(0); expect(r.y + r.height).toBeLessThanOrEqual(560);
    // Mục đầu nằm trên cùng tại chính chỗ nó vẽ
    expect(await pop(page).getByRole('option').first().evaluate(el => { const b = el.getBoundingClientRect(); return el.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)); })).toBe(true);
    if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/360${id.replace('#', '-')}.png` });
    await page.keyboard.press('Escape');
  }
});

test('kho 5.000 ghi chú: mở hộp Người nói chỉ đọc mỗi ghi chú một lượt', async ({ page }) => {
  await openNote(page, 5000); await page.locator('[data-action="open-note-menu"]:visible').first().click();
  const work = await countWork(page); await page.locator('[role="menu"] [data-action="open-speakers"]').click(); await expect(page.locator('#spk-spk2')).toBeVisible();
  const n = await work.take(); console.log(`open speakers, 5000 notes: ${n} calls`);
  // Đo được khoảng 12 lời gọi hàm mỗi ghi chú
  expect(n).toBeGreaterThan(5000); expect(n).toBeLessThan(5000 * 20);
});

test('kho 5.000 ghi chú: mở hộp Người nói không chậm thấy được', { tag: '@perf' }, async ({ page }) => {
  await openNote(page, 5000);
  await page.locator('[data-action="open-note-menu"]:visible').first().click();
  const ms = await page.evaluate(() => {
    const b = document.querySelector<HTMLElement>('[role="menu"] [data-action="open-speakers"]')!;
    const t0 = performance.now(); b.click(); document.querySelector('#spk-spk2')!.getBoundingClientRect(); return performance.now() - t0;
  });
  console.log(`open speakers, 5000 notes: ${ms.toFixed(1)} ms`);
  expect(ms).toBeLessThan(300);
});
