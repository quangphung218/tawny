import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { DONE_ID, modal, openApp, openNote, toastWith } from '../ai/helpers';
import { INTERVIEW_ID } from '../recording/helpers';

/* P10 · b2: menu Xuất file trên trình soạn (src/screens/editor.ts exportMenu, định dạng ở src/export).
   DONE_ID (Product team standup) đã tóm tắt, có lời thoại; INTERVIEW_ID chưa tóm tắt, chưa có lời thoại. */
test.use({ permissions: ['clipboard-read', 'clipboard-write'] });

const ITEMS = ['Copy for Slack', 'Copy Markdown', 'Download summary (.md)', 'Share as a page (.html)…', 'Full note (.md)', 'Markdown with images (.zip)', 'Transcript (.txt)', 'Subtitles (.srt)', 'Recording'];
const exportBtn = (page: Page) => page.locator('.toolbar [data-action="open-share"]');
const menu = (page: Page) => page.getByRole('menu', { name: 'Export' });
const item = (page: Page, name: string) => menu(page).getByRole('menuitem', { name });
const hint = (page: Page, name: string) => item(page, name).locator('.menu-item-hint');

async function openExport(page: Page, id: string) {
  await openNote(page, id);
  await exportBtn(page).click();
  await expect(menu(page)).toBeVisible();
}
/** Bấm một mục trong menu, chờ trình duyệt tải file về; trả về tên gợi ý và nội dung. */
async function downloadFrom(page: Page, name: string) {
  const [dl] = await Promise.all([page.waitForEvent('download'), item(page, name).click()]);
  return { name: dl.suggestedFilename(), text: readFileSync((await dl.path())!, 'utf8') };
}
const clipboard = (page: Page) => page.evaluate(async () => {
  const [it] = await navigator.clipboard.read();
  const read = async (t: string) => (it.types.includes(t) ? (await it.getType(t)).text() : null);
  return { types: [...it.types].sort(), html: await read('text/html'), text: await read('text/plain') };
});

test('(1) ghi chú đã tóm tắt: Xuất file mở menu sổ ngay dưới nút, mũi tên đi giữa các mục, Esc đóng và trả focus về nút', async ({ page }) => {
  await openApp(page);
  await openExport(page, DONE_ID);
  await expect(exportBtn(page)).toContainText('Export');
  await expect(exportBtn(page)).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('#modal-root')).toBeEmpty();
  await expect(menu(page).locator('.menu-item-text')).toHaveText(ITEMS);
  for (const name of ITEMS.slice(0, 3)) await expect(item(page, name)).not.toHaveAttribute('aria-disabled', 'true');
  // Ghi chú mẫu không có file ghi âm
  await expect(item(page, 'Recording')).toHaveAttribute('aria-disabled', 'true');
  await expect(hint(page, 'Recording')).toHaveText('No recording yet');
  // Menu nằm ngay dưới nút
  const b = (await exportBtn(page).boundingBox())!; const m = (await menu(page).boundingBox())!;
  expect(m.y).toBeGreaterThanOrEqual(b.y + b.height);
  expect(m.y - (b.y + b.height)).toBeLessThan(12);

  await expect(item(page, ITEMS[0])).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(item(page, ITEMS[1])).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(item(page, ITEMS[2])).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(item(page, ITEMS[1])).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(item(page, ITEMS[0])).toBeFocused();
  // Đầu danh sách: mũi tên lên vòng xuống mục cuối
  await page.keyboard.press('ArrowUp');
  await expect(item(page, ITEMS[ITEMS.length - 1])).toBeFocused();

  await page.keyboard.press('Escape');
  await expect(menu(page)).toHaveCount(0);
  await expect(exportBtn(page)).toBeFocused();
  await expect(exportBtn(page)).not.toHaveAttribute('aria-expanded', 'true');
});

test('(2) Copy for Slack: chép cả text/html lẫn text/plain dạng mrkdwn, có thông báo', async ({ page }) => {
  await openApp(page);
  await openExport(page, DONE_ID);
  await item(page, 'Copy for Slack').click();
  await expect(toastWith(page, 'Copied. Paste it into Slack.')).toBeVisible();
  await expect(menu(page)).toHaveCount(0);
  const clip = await clipboard(page);
  expect(clip.types).toEqual(['text/html', 'text/plain']);
  expect(clip.text).toMatch(/^\*Product team standup\*\n/);
  expect(clip.text).toMatch(/[☐☑] /);
  expect(clip.html).toContain('<h3>Product team standup</h3>');
  expect(clip.text).toContain('*Overview*');
  expect(clip.text).toContain('• Markdown export API is done and waiting for PR review');
  expect(clip.text).toContain('*Tasks*');
  expect(clip.html).toContain('<ul>');
  expect(clip.html).toContain('<li>Markdown export API is done and waiting for PR review</li>');
});

test('(2b) clipboard bị chặn hẳn: Copy for Slack báo lỗi, không báo đã sao chép', async ({ page }) => {
  await page.addInitScript(() => {
    const deny = () => Promise.reject(new DOMException('Write permission denied.', 'NotAllowedError'));
    Object.defineProperty(navigator.clipboard, 'write', { value: deny, configurable: true });
    Object.defineProperty(navigator.clipboard, 'writeText', { value: deny, configurable: true });
    document.execCommand = () => false;
  });
  await openApp(page);
  await openExport(page, DONE_ID);
  await item(page, 'Copy for Slack').click();
  await expect(toastWith(page, 'The browser blocked copying. Select the text and copy it manually.')).toBeVisible();
  await expect(toastWith(page, 'Copied. Paste it into Slack.')).toHaveCount(0);
  await expect(menu(page)).toHaveCount(0);
});

test('(3) Copy Markdown: bản tóm tắt có việc cần làm dạng ô tích, không kèm lời thoại', async ({ page }) => {
  await openApp(page);
  await openExport(page, DONE_ID);
  await item(page, 'Copy Markdown').click();
  await expect(toastWith(page, 'Summary copied as Markdown.')).toBeVisible();
  const { text } = await clipboard(page);
  expect(text).toMatch(/^# Product team standup\n/);
  expect(text).toContain('## Tasks');
  expect(text).toContain('- [ ] Review the Markdown export PR');
  expect(text).toContain('- [x] Help Hannah fix the mic on the test machine');
  expect(text).not.toContain('## Transcript');
  expect(text).not.toContain('Yesterday I finished the Markdown export API');
});

test('(4) Download summary (.md): tên file theo slug tiêu đề, nội dung là bản tóm tắt', async ({ page }) => {
  await openApp(page);
  await openExport(page, DONE_ID);
  const { name, text } = await downloadFrom(page, 'Download summary (.md)');
  await expect(toastWith(page, 'Downloading summary.')).toBeVisible();
  expect(name).toBe('product-team-standup-summary.md');
  expect(text).toMatch(/^# Product team standup\n/);
  for (const sec of ['Overview', 'Key points', 'Decisions', 'Tasks', 'Open questions']) expect(text).toContain(`\n## ${sec}\n`);
  expect(text).toContain('A 14-minute standup with four people.');
  expect(text).toContain('- Alex and Mia settle the note sharing flow at 3 pm today');
  expect(text).toContain('- [ ] Review the Markdown export PR');
  expect(text).toContain('- Do we need PDF export in this sprint?');
  expect(text).not.toContain('## Transcript');
  expect(text).not.toContain('## My notes');
});

test('(5) ghi chú chưa tóm tắt, chưa có lời thoại: mục tương ứng bị khoá, nhãn phụ nói lý do', async ({ page }) => {
  await openApp(page);
  await openExport(page, INTERVIEW_ID);
  for (const name of ['Copy for Slack', 'Copy Markdown', 'Download summary (.md)']) {
    await expect(item(page, name)).toHaveAttribute('aria-disabled', 'true');
    await expect(hint(page, name)).toHaveText('Not summarized yet');
  }
  for (const name of ['Transcript (.txt)', 'Subtitles (.srt)']) {
    await expect(item(page, name)).toHaveAttribute('aria-disabled', 'true');
    await expect(hint(page, name)).toHaveText('No transcript yet');
  }
  await expect(item(page, 'Recording')).toHaveAttribute('aria-disabled', 'true');
  await expect(hint(page, 'Recording')).toHaveText('No recording yet');
  await expect(item(page, 'Full note (.md)')).not.toHaveAttribute('aria-disabled', 'true');
  // Bấm mục bị khoá: không chép, không thông báo, menu vẫn mở
  await item(page, 'Copy for Slack').click({ force: true });
  await expect(menu(page)).toBeVisible();
  await expect(page.locator('#toast-root .toast')).toHaveCount(0);
});

test('(6) đổi tên người nói rồi xuất ghi chú đầy đủ: lời thoại dùng tên mới', async ({ page }) => {
  await openApp(page);
  // "Name speakers" mở hộp Người nói, có cả khi ghi chú không còn file ghi âm (#153)
  await openNote(page, DONE_ID);

  await page.locator('.toolbar [data-action="open-note-menu"]').click();
  await page.getByRole('menu', { name: 'Note options' }).getByRole('menuitem', { name: 'Name speakers' }).click();
  await expect(modal(page).locator('#modal-title')).toHaveText('Speakers');
  await modal(page).locator('#spk-minh').fill('Minh Béo');
  await modal(page).locator('[data-action="speakers-save"]').click();
  await expect(page.locator('#modal-root')).toBeEmpty();

  await exportBtn(page).click();
  const { name, text } = await downloadFrom(page, 'Full note (.md)');
  expect(name).toBe('product-team-standup.md');
  expect(text).toContain('## Transcript');
  expect(text).toContain('**Minh Béo:** Yesterday I finished the Markdown export API');
  expect(text).not.toContain('Ben Carter');
  // Người nói không đổi tên giữ tên cũ
  expect(text).toContain('**Mia Chen:** I\'ve mocked the note sharing screen');
});

// #274: nhãn phụ (lý do mục khoá) không được cắt nhãn chính; không đủ chỗ thì nhãn phụ xuống dòng. Kiểm mọi mục, mọi cỡ cửa sổ.
for (const size of [{ width: 1280, height: 820 }, { width: 360, height: 560 }]) {
  test(`(274) ${size.width} px: không mục nào bị cắt nhãn, kể cả mục khoá có lý do`, async ({ page }) => {
    await page.setViewportSize(size);
    await openApp(page);
    await openExport(page, DONE_ID);
    await expect(hint(page, 'Markdown with images (.zip)')).toHaveText('No images in this note');
    const cut = await menu(page).locator('.menu-item').evaluateAll(els => els.flatMap(el => [...el.querySelectorAll<HTMLElement>('.menu-item-text, .menu-item-hint')]
      .filter(s => s.scrollWidth > s.clientWidth + 1 || s.getBoundingClientRect().right > el.getBoundingClientRect().right + 1).map(s => s.textContent)));
    expect(cut).toEqual([]);
  });
}
