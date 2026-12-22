import { expect, test } from '@playwright/test';
import { BASE_SETTINGS, CAL_ID, CAL_ON, CAL_TITLE, FAKE_MEDIA_ARGS, openApp, seedCalendarMeeting, settingsOf } from './helpers';

// 10.5 Tự phát hiện. Giờ đóng băng 13:45, nhắc trước 15 phút. Sau onboarding lịch mô phỏng tắt và ghi chú mẫu không bật thẻ (OB-07),
// nên mỗi ca bật Google Calendar và nạp cuộc họp "Review thiết kế màn chia sẻ" lúc 14:00 của chính người dùng.
test.use({ permissions: ['microphone'], launchOptions: { args: FAKE_MEDIA_ARGS } });

test('PH-01 lịch → hiện thẻ Sắp họp kèm giờ, câu nhắc báo mọi người và 3 nút', async ({ page }) => {
  await openApp(page, { settings: { ...BASE_SETTINGS, ...CAL_ON } });
  await seedCalendarMeeting(page);
  const s = await settingsOf(page);
  expect(s.calendars.google).toBe(true);
  expect(s.detect).toEqual(expect.objectContaining({ on: true, choices: {}, lead: 15 }));

  const card = page.locator('#detect-root .detect-card');
  await expect(card).toHaveAttribute('role', 'region');
  await expect(card.locator('#detect-title')).toHaveText(`Meeting soon: ${CAL_TITLE}`);
  await expect(card).toContainText('Starts at 14:00 · in 15 minutes');
  await expect(card.locator('.detect-consent')).toHaveText('Remember to tell everyone before recording.');
  await expect(card.locator('.detect-actions button')).toHaveText(['Dismiss', `Open note for ${CAL_TITLE}`, 'Record']);
  await expect(page.locator('#sr-live')).toHaveText(`Meeting soon: ${CAL_TITLE}, at 14:00. There’s a Record button in the corner of the screen.`);
});

test('PH-05 thẻ lịch → Ghi âm: thẻ đóng, mở đúng ghi chú và vào luồng ghi âm', async ({ page }) => {
  await openApp(page, { settings: { ...BASE_SETTINGS, ...CAL_ON } });
  await seedCalendarMeeting(page);
  const card = page.locator('#detect-root .detect-card');
  await card.locator('[data-action="detect-rec"]').click();

  await expect(page.locator('#detect-root')).toBeEmpty();
  await expect(page).toHaveURL(new RegExp(`#/note/${CAL_ID}$`));
  await expect(page.locator('#note-title-input')).toHaveValue(CAL_TITLE);
  // Lần ghi đầu: luồng 4.1 mở hộp Check before recording
  await expect(page.locator('.modal #modal-title')).toHaveText('Check before recording');
});

test('PH-07 thẻ lịch → Bỏ qua: thẻ đóng và không hiện lại cho cuộc họp này khi đi qua các màn', async ({ page }) => {
  await openApp(page, { settings: { ...BASE_SETTINGS, ...CAL_ON } });
  await seedCalendarMeeting(page);
  const root = page.locator('#detect-root');
  await expect(root.locator('.detect-card')).toBeVisible();
  await root.locator('[data-action="detect-dismiss"]').click();
  await expect(root).toBeEmpty();

  for (const hash of ['#/notes', '#/tasks', '#/settings', '#/home']) { // #189: thanh bên không còn Ghi âm
    await page.locator(`#sidebar .nav-item[href="${hash}"]`).click();
    await expect(page).toHaveURL(new RegExp(hash + '$'));
    await expect(root).toBeEmpty();
  }
  await page.reload();
  await expect(page.locator('#view h1').first()).toBeVisible();
  await expect(root).toBeEmpty();
  expect((await settingsOf(page)).detect.dismissed.ids).toEqual([CAL_ID]);
});

test('PH-21 cắm micro mới khi rảnh: tự chuyển sang micro mới, Hoàn tác thì về micro cũ', async ({ page }) => {
  await openApp(page, { settings: BASE_SETTINGS });
  await page.goto('/#/settings#recording');
  const sel = page.locator('#mic-select');
  await expect(sel).toHaveValue('default');
  // Đã cấp quyền: trình duyệt trả tên thiết bị
  expect(await page.evaluate(async () => (await navigator.mediaDevices.enumerateDevices()).some(d => d.kind === 'audioinput' && !!d.label))).toBe(true);

  await page.evaluate(() => (window as any).__plug({ id: 'usb-1', label: 'Tai nghe USB' }));
  const toast = page.locator('#toast-root .toast', { hasText: 'Switched to the new microphone' });
  await expect(toast).toContainText('Switched to the new microphone: “Tai nghe USB”.');
  await expect(sel).toHaveValue('usb-1');
  expect((await settingsOf(page)).recording.micId).toBe('usb-1');

  await toast.locator('[data-toast-undo]').click();
  await expect(page.locator('#toast-root .toast', { hasText: 'Using “' })).toContainText('Using “System default” again.');
  await expect(sel).toHaveValue('default');
  expect((await settingsOf(page)).recording.micId).toBe('default');
});
