import { expect, test, type Page } from '@playwright/test';
import { BASE_SETTINGS, FAKE_MEDIA_ARGS, INTERVIEW_ID, noteOf, openApp, passPrecheck, STORE_KEY, waitRecording } from './recording/helpers';

test.use({ permissions: ['microphone'], launchOptions: { args: FAKE_MEDIA_ARGS } });

/* #276: họp lặp. Trang chủ hiện việc còn mở của buổi trước ở thẻ trong vùng màu (#352); bắt đầu ghi thì ghi chú mới có mục
   "From last time". openApp: giờ cố định 2026-10-02 13:45, dữ liệu mẫu. Cuộc họp tiếp theo là ghi chú lịch 14:00 (INTERVIEW_ID):
   đổi thành "Weekly product sync" và thêm buổi tuần trước cùng tiêu đề, cùng người dự, đã tóm tắt. */
const PREV = 'n-weekly-prev';
const TITLE = 'Weekly product sync';
async function seedWeekly(page: Page, actions: { text: string; done: boolean }[]) {
  await page.evaluate(({ k, id, prev, title, actions }) => {
    const s = JSON.parse(localStorage.getItem(k) as string);
    const next = s.notes.find((n: any) => n.id === id);
    Object.assign(next, { title, attendees: ['me', 'thu', 'lananh'] });
    s.notes.push({ ...next, id: prev, date: '2026-09-25', duration: 30, raw: '', transcript: [],
      enhanced: { summary: 'Last week', points: [], decisions: [], questions: [], actions: actions.map(a => ({ ...a, owner: 'me' })) } });
    localStorage.setItem(k, JSON.stringify(s));
  }, { k: STORE_KEY, id: INTERVIEW_ID, prev: PREV, title: TITLE, actions });
  await page.reload();
  await expect(page.locator('#home-title')).toBeVisible();
}
const ITEMS = [
  { text: 'Send the pricing draft to the team', done: false },
  { text: 'Book the larger room for the demo', done: true },
  { text: 'Check the login bug on Android tablets with the QA team before Friday', done: false },
  { text: 'Share last sprint numbers', done: false },
];
const box = (page: Page) => page.locator('#view .home-hero .last-open');

test('Trang chủ hiện "Still open from last time" với 3 việc; tích một việc thì cả hai danh sách và ghi chú cũ cùng đổi', async ({ page }) => {
  await openApp(page);
  await seedWeekly(page, ITEMS);
  await expect(box(page).locator('h2')).toHaveText('Still open from last time');
  await expect(box(page).locator('.check-text-main')).toHaveText([ITEMS[0].text, ITEMS[2].text, ITEMS[3].text]);
  await expect(box(page).locator('h2 a')).toHaveAttribute('href', `#/note/${PREV}`);
  await box(page).locator('label.check').first().click();
  await expect(box(page).locator('input').first()).toBeChecked();
  await expect(page.locator(`.home-side input[data-note="${PREV}"][data-index="0"]`)).toBeChecked();
  await expect.poll(async () => (await noteOf(page, PREV)).enhanced.actions[0].done).toBe(true);
  // Tải lại: đã lưu, khối vẽ lại với 2 việc
  await page.reload();
  await expect(box(page).locator('.check-text-main')).toHaveText([ITEMS[2].text, ITEMS[3].text]);
});

test('buổi trước không còn việc mở: không có khối', async ({ page }) => {
  await openApp(page);
  await seedWeekly(page, ITEMS.map(a => ({ ...a, done: true })));
  await expect(page.locator('#view .home-hero')).toBeVisible();
  await expect(box(page)).toHaveCount(0);
});

test('bắt đầu ghi từ vùng màu: ghi chú mới có mục "From last time", một lần', async ({ page }) => {
  await openApp(page, { clock: 'flow', settings: BASE_SETTINGS });
  await seedWeekly(page, ITEMS);
  await page.locator('#view .home-hero a.btn[href*="rec=1"]').click();
  await passPrecheck(page);
  await waitRecording(page);
  const area = page.locator('#notes-area');
  await expect(area).toHaveValue(/^From last time\n- Send the pricing draft to the team\n- Check the login bug/m);
  await page.locator('[data-action="rec-stop"]').first().click();
  await expect.poll(async () => (await noteOf(page, INTERVIEW_ID))?.fromLast).toBe(PREV);
  const raw: string = (await noteOf(page, INTERVIEW_ID)).raw;
  expect(raw.match(/From last time/g)).toHaveLength(1);
});

test('360px: khối nằm trong màn, chữ xuống dòng, không bị cắt', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 760 });
  await openApp(page);
  await seedWeekly(page, ITEMS);
  await expect(box(page)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  const b = await box(page).boundingBox();
  expect(b!.x).toBeGreaterThanOrEqual(0);
  expect(b!.x + b!.width).toBeLessThanOrEqual(360);
  const clipped = await box(page).evaluate(root => [...root.querySelectorAll<HTMLElement>('h2, a, .check-text-main')]
    .filter(el => el.scrollWidth > el.clientWidth + 1 || el.getBoundingClientRect().right > root.getBoundingClientRect().right + 1).map(el => el.textContent));
  expect(clipped).toEqual([]);
});
