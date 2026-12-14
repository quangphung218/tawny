import { expect, test, type Page } from '@playwright/test';
import { BASE_SETTINGS, FAKE_MEDIA_ARGS, STORE_KEY, currentNoteId, noteOf, openApp, passPrecheck, waitRecording } from './helpers';

/* #232: Ghi âm ngay (Trang chủ, ⌘K) tạo ghi chú trước hộp Check before recording. Huỷ hộp (Cancel, Esc, nút đóng) thì không còn
   ghi chú rỗng nào, quay lại màn trước; Start recording vẫn tạo ghi chú và ghi như cũ. */
test.use({ permissions: ['microphone'], launchOptions: { args: FAKE_MEDIA_ARGS } });

const noteCount = (page: Page) => page.evaluate(k => JSON.parse(localStorage.getItem(k) as string).notes.length, STORE_KEY);
const precheck = (page: Page) => expect(page.locator('.modal #modal-title')).toHaveText('Check before recording');
const closed = (page: Page) => expect(page.locator('#modal-root .modal')).toHaveCount(0);

test('Trang chủ › Record now › Cancel, rồi › Esc, rồi › nút đóng: không thêm ghi chú, quay về Trang chủ, nút Quay lại không mở ghi chú đã xoá', async ({ page }) => {
  await openApp(page, { settings: BASE_SETTINGS });
  const before = await noteCount(page);
  for (const close of [
    () => page.locator('#modal-root .modal-foot [data-action="close-modal"]').click(),
    () => page.keyboard.press('Escape'),
    () => page.locator('#modal-root .modal-head [data-action="close-modal"]').click(),
  ]) {
    await page.locator('[data-action="new-rec"]').first().click();
    await expect(page).toHaveURL(/#\/note\/n-/);
    const id = await currentNoteId(page);
    await precheck(page);
    await close();
    await closed(page);
    await expect(page).toHaveURL(/#\/home$/);
    expect(await noteOf(page, id)).toBeUndefined();
    expect(await noteCount(page)).toBe(before);
    await expect(page.locator('#view')).not.toContainText(/Recording \d/);
  }
  // Lịch sử: mục của ghi chú đã xoá được thay, Quay lại không về ghi chú đó
  await page.goBack();
  await expect(page).not.toHaveURL(/#\/note\//);
});

test('⌘K › Record now › Esc: không thêm ghi chú, quay về màn đang mở', async ({ page }) => {
  await openApp(page, { settings: BASE_SETTINGS });
  await page.goto('/#/tasks');
  await expect(page.locator('#view h1').first()).toBeVisible();
  const before = await noteCount(page);
  await page.keyboard.press('ControlOrMeta+k');
  await page.locator('#palette-input').fill('record now');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#\/note\/n-/);
  await precheck(page);
  await page.keyboard.press('Escape');
  await closed(page);
  await expect(page).toHaveURL(/#\/tasks$/);
  expect(await noteCount(page)).toBe(before);
});

test('Record now › Start recording: ghi chú được giữ và đang ghi', async ({ page }) => {
  await openApp(page, { settings: BASE_SETTINGS });
  const before = await noteCount(page);
  await page.locator('[data-action="new-rec"]').first().click();
  await expect(page).toHaveURL(/#\/note\/n-/);
  const id = await currentNoteId(page);
  await passPrecheck(page);
  await waitRecording(page);
  expect(await noteOf(page, id)).toBeTruthy();
  expect(await noteCount(page)).toBe(before + 1);
});
