import { skipSetupSteps } from '../onboard-steps';
import { expect, test, type Page } from '@playwright/test';
import { SHORT_ID, SHORT_TITLE, enhancedTab, freshStart, openNote } from '../ai/helpers';
import { BASE_SETTINGS, CAL_ON, FAKE_MEDIA_ARGS, LLM_READY, mockOllama, noteOf, openApp, recordFromHome, seedCalendarMeeting, settingsOf } from '../recording/helpers';

// P3: người dùng thật ngày đầu. Giờ đóng băng 2026-10-02 13:45; ghi chú mẫu "Frontend interview – Lena Novak" trong lịch lúc 14:00.
test.use({ permissions: ['microphone'], launchOptions: { args: FAKE_MEDIA_ARGS } });

const detectCard = (page: Page) => page.locator('#detect-root .detect-card');
const SCREENS = ['#/notes', '#/tasks', '#/settings', '#/home']; // #189: thanh bên không còn Ghi âm

/** Đi qua các màn bằng thanh bên, màn nào cũng không có thẻ Sắp họp */
async function walkWithoutCard(page: Page) {
  for (const hash of SCREENS) {
    await page.locator(`#sidebar .nav-item[href="${hash}"]`).click();
    await expect(page).toHaveURL(new RegExp(hash + '$'));
    await expect(page.locator('#view h1').first()).toBeVisible();
    await expect(detectCard(page)).toHaveCount(0);
  }
}
/** Bật một công tắc ở Cài đặt như người dùng (bấm vào nhãn, ô tích thật bị ẩn) */
async function switchOn(page: Page, key: string) {
  await page.locator(`#sidebar .nav-item[href="#/settings"]`).click();
  const input = page.locator(`input[data-key="${key}"]`);
  await page.locator('label.switch', { has: input }).click();
  await expect(input).toBeChecked();
}

test('OB-02 onboarding nhập "Quang Phùng": lời thoại của "me" trong ghi chú mẫu hiện tên đó, không còn "Alex Morgan"', async ({ page }) => {
  await freshStart(page);
  await page.locator('#ob-name').fill('Quang Phùng');
  await page.locator('[data-form="ob-name"] button[type="submit"]').click();
  await page.locator('#ob-agree-field label.check').click();
  await skipSetupSteps(page);
  await expect(page.locator('#home-title')).toContainText('Quang Phùng');
  expect((await settingsOf(page)).name).toBe('Quang Phùng');

  await openNote(page, SHORT_ID);
  const who = page.locator('#transcript-list .t-who strong');
  await expect(who).toHaveText(['Quang Phùng', 'Ben Carter', 'Quang Phùng', 'Ben Carter', 'Quang Phùng', 'Ben Carter']);
  await expect(page.locator('#transcript-list .t-line .avatar').first()).toHaveAttribute('aria-label', 'Quang Phùng');
  await expect(page.locator('#view')).not.toContainText('Alex Morgan');
});

test('OB-07 sau onboarding: Cài đặt › Lịch hai công tắc đều tắt; 13:50 không có thẻ Sắp họp cho ghi chú mẫu', async ({ page }) => {
  await openApp(page, { settings: BASE_SETTINGS });
  await page.goto('/#/settings#calendar');
  await expect(page.locator('input[data-key="calendars.google"]')).not.toBeChecked();
  await expect(page.locator('input[data-key="calendars.outlook"]')).not.toBeChecked();
  expect((await settingsOf(page)).calendars).toEqual({ google: false, outlook: false });

  await page.clock.setFixedTime(new Date('2026-10-02T13:50:00'));
  await page.goto('/#/home');
  await page.reload();
  await expect(page.locator('#home-title')).toBeVisible();
  await expect(page.locator('#view .hero .eyebrow')).toContainText('13:50');
  await expect(detectCard(page)).toHaveCount(0);
  await expect(page.locator('#detect-root')).toBeEmpty();
});

test('PH-02 lịch tắt: cuộc họp của mình lúc 14:00 không bật thẻ ở màn nào; bật Google Calendar thì thẻ hiện', async ({ page }) => {
  await openApp(page, { settings: BASE_SETTINGS });
  await seedCalendarMeeting(page);
  expect((await settingsOf(page)).calendars).toEqual({ google: false, outlook: false });
  await walkWithoutCard(page);

  // Đối chứng: cùng dữ liệu, chỉ bật lịch thì thẻ hiện, nên phần trên không đạt nhờ thiếu dữ liệu
  await switchOn(page, 'calendars.google');
  await page.locator(`#sidebar .nav-item[href="#/home"]`).click();
  await expect(detectCard(page)).toBeVisible();
});

test('PH-03 lịch bật nhưng tắt "Meetings in your calendar": không có thẻ ở màn nào; bật lại thì thẻ hiện', async ({ page }) => {
  await openApp(page, { settings: { ...BASE_SETTINGS, ...CAL_ON, detect: { calendar: false } } });
  await seedCalendarMeeting(page);
  const s = await settingsOf(page);
  expect(s.calendars.google).toBe(true);
  expect(s.detect.calendar).toBe(false);
  await walkWithoutCard(page);

  await switchOn(page, 'detect.calendar');
  await page.locator(`#sidebar .nav-item[href="#/home"]`).click();
  await expect(detectCard(page)).toBeVisible();
});

test('Trang chủ: Ghi âm ngay, Dừng, về Trang chủ thì mục Hôm nay có ghi chú vừa ghi', async ({ page }) => {
  await mockOllama(page);
  await openApp(page, { settings: { ...BASE_SETTINGS, ...LLM_READY } });
  const id = await recordFromHome(page);
  // Chờ có lời thoại (lời thoại mẫu khi không có whisper.cpp) để bước tóm tắt sau khi dừng có nội dung, như GA-27
  await expect(page.locator('#transcript-list .t-line').first()).toBeVisible({ timeout: 10_000 });
  await page.locator('[data-action="rec-stop"]').first().click();
  await expect(page.locator('[data-action="rec-stop"]')).toHaveCount(0);
  await expect(enhancedTab(page)).toHaveAttribute('aria-selected', 'true', { timeout: 15_000 });
  const { title } = await noteOf(page, id);

  await page.locator(`#sidebar .nav-item[href="#/home"]`).click();
  await expect(page.locator('#home-title')).toBeVisible();
  // Khối Hôm nay: ghi chú tự ghi là thẻ meeting-card trong timeline, cùng chỗ với thẻ lịch
  const card = page.locator('.home-grid .timeline article.meeting-card', { has: page.locator(`a[href="#/note/${id}"]`) });
  await expect(card).toHaveCount(1);
  await expect(card).toBeVisible();
  await expect(card.locator('h3')).toHaveText(title);
  // Dừng ghi đã tự tóm tắt (bước trên chờ tab Đã tóm tắt), nên thẻ có nút Xem ghi chú và nhãn khớp
  await expect(card.locator(`a.btn[href="#/note/${id}"]`)).toContainText('View note');
  await expect(card.locator('.badge')).toContainText('Summarized');
  await expect(card).not.toContainText('Summarize meeting');
  // Không lẫn sang Gần đây
  await expect(page.locator(`.home-grid .section-gap ~ .list a[href="#/note/${id}"]`)).toHaveCount(0);
});

test('Tìm kiếm theo lời thoại: "two hours a day" ở ô tìm ghi chú và ở ⌘K đều ra "1:1 with Ben"', async ({ page }) => {
  await openApp(page, { settings: BASE_SETTINGS });
  await page.locator(`#sidebar .nav-item[href="#/notes"]`).click();
  await page.locator('#notes-search').fill('two hours a day');
  const rows = page.locator('#view a.note-row');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText(SHORT_TITLE);
  // #74: kết quả tìm mở ghi chú kèm từ khoá để đến đúng dòng lời thoại khớp
  await expect(rows.first()).toHaveAttribute('href', `#/note/${SHORT_ID}?q=two%20hours%20a%20day`);

  await page.locator(`#sidebar .nav-item[href="#/home"]`).click();
  await expect(page.locator('#home-title')).toBeVisible();
  await page.keyboard.press('ControlOrMeta+KeyK');
  await expect(page.locator('#palette-input')).toBeFocused();
  await page.locator('#palette-input').fill('two hours a day');
  await expect(page.locator('#palette-list .palette-item', { hasText: SHORT_TITLE })).toBeVisible();
});
