import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { DONE_ID, openApp, openNote, toastWith } from './ai/helpers';

/* P10 · Xuất file: menu sổ ngay cạnh nút (không hộp thoại), mục chưa dùng được thì khoá kèm lý do,
   Sao chép để dán Slack chép cả HTML lẫn chữ thường. n-standup-0210 đã tóm tắt, có lời thoại, không có file ghi âm;
   n-interview-lananh chưa tóm tắt, chưa có lời thoại. */
const EMPTY_ID = 'n-interview-lananh';
const exportBtn = (page: Page) => page.locator('.toolbar [data-action="open-share"]');
const menu = (page: Page) => page.getByRole('menu', { name: 'Xuất file' });
const item = (page: Page, name: string) => menu(page).locator('[role="menuitem"]', { hasText: name });

test('Xuất file mở menu sổ, không hộp thoại; Esc đóng và trả focus về nút', async ({ page }) => {
  await openApp(page);
  await openNote(page, DONE_ID);
  await expect(exportBtn(page)).toContainText('Xuất file');
  await exportBtn(page).click();
  await expect(menu(page)).toBeVisible();
  await expect(page.locator('#modal-root')).toBeEmpty();
  await expect(menu(page).locator('.menu-item-text')).toHaveText(['Sao chép để dán Slack', 'Sao chép Markdown', 'Tải bản tóm tắt (.md)', 'Ghi chú đầy đủ (.md)', 'Lời thoại (.txt)', 'Phụ đề (.srt)', 'File ghi âm']);
  await expect(item(page, 'Sao chép để dán Slack')).toBeFocused();
  await expect(item(page, 'File ghi âm')).toHaveAttribute('aria-disabled', 'true');
  await expect(item(page, 'File ghi âm').locator('.menu-item-hint')).toHaveText('Chưa có file ghi âm');
  // Menu nằm ngay dưới nút
  const b = (await exportBtn(page).boundingBox())!; const m = (await menu(page).boundingBox())!;
  expect(m.y).toBeGreaterThanOrEqual(b.y + b.height);
  expect(m.y - (b.y + b.height)).toBeLessThan(12);
  await page.keyboard.press('Escape');
  await expect(menu(page)).toHaveCount(0);
  await expect(exportBtn(page)).toBeFocused();
});

test('ghi chú chưa tóm tắt, chưa có lời thoại: các mục khoá kèm lý do, bấm không làm gì', async ({ page }) => {
  await openApp(page);
  await openNote(page, EMPTY_ID);
  await exportBtn(page).click();
  for (const name of ['Sao chép để dán Slack', 'Sao chép Markdown', 'Tải bản tóm tắt (.md)']) {
    await expect(item(page, name)).toHaveAttribute('aria-disabled', 'true');
    await expect(item(page, name).locator('.menu-item-hint')).toHaveText('Chưa tóm tắt');
  }
  for (const name of ['Lời thoại (.txt)', 'Phụ đề (.srt)']) await expect(item(page, name).locator('.menu-item-hint')).toHaveText('Chưa có lời thoại');
  await expect(item(page, 'Ghi chú đầy đủ (.md)')).not.toHaveAttribute('aria-disabled', 'true');
  await item(page, 'Sao chép để dán Slack').click({ force: true });
  await expect(menu(page)).toBeVisible();
  await expect(page.locator('#toast-root .toast')).toHaveCount(0);
});

test('Sao chép để dán Slack: clipboard có text/html và text/plain dạng mrkdwn', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openApp(page);
  await openNote(page, DONE_ID);
  await exportBtn(page).click();
  await item(page, 'Sao chép để dán Slack').click();
  await expect(toastWith(page, 'Đã sao chép, dán vào Slack là xong.')).toBeVisible();
  await expect(menu(page)).toHaveCount(0);
  const clip = await page.evaluate(async () => {
    const [it] = await navigator.clipboard.read();
    return { types: [...it.types].sort(), html: await (await it.getType('text/html')).text(), text: await (await it.getType('text/plain')).text() };
  });
  expect(clip.types).toEqual(['text/html', 'text/plain']);
  expect(clip.text).toMatch(/^\*Standup nhóm sản phẩm\*\n/);
  expect(clip.text).toContain('*Việc cần làm*');
  expect(clip.text).toMatch(/[☐☑] /);
  expect(clip.html).toContain('<h3>Standup nhóm sản phẩm</h3>');
});

test('Tải bản tóm tắt (.md): chỉ bản tóm tắt, không kèm lời thoại', async ({ page }) => {
  await openApp(page);
  await openNote(page, DONE_ID);
  await exportBtn(page).click();
  const [dl] = await Promise.all([page.waitForEvent('download'), item(page, 'Tải bản tóm tắt (.md)').click()]);
  expect(dl.suggestedFilename()).toBe('standup-nhom-san-pham-tom-tat.md');
  const md = readFileSync((await dl.path())!, 'utf8');
  expect(md).toMatch(/^# Standup nhóm sản phẩm\n/);
  expect(md).toContain('## Tổng quan');
  expect(md).not.toContain('## Lời thoại');
});
