import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { DONE_ID, STORE_KEY, modal, openApp, openNote, toastWith } from '../ai/helpers';
import { INTERVIEW_ID } from '../recording/helpers';

/* P10 · b2: menu Xuất file trên trình soạn (src/screens/editor.ts exportMenu, định dạng ở src/export).
   DONE_ID (Standup nhóm sản phẩm) đã tóm tắt, có lời thoại; INTERVIEW_ID chưa tóm tắt, chưa có lời thoại. */
test.use({ permissions: ['clipboard-read', 'clipboard-write'] });

const ITEMS = ['Sao chép để dán Slack', 'Sao chép Markdown', 'Tải bản tóm tắt (.md)', 'Ghi chú đầy đủ (.md)', 'Lời thoại (.txt)', 'Phụ đề (.srt)', 'File ghi âm'];
const exportBtn = (page: Page) => page.locator('.toolbar [data-action="open-share"]');
const menu = (page: Page) => page.getByRole('menu', { name: 'Xuất file' });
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
  await expect(exportBtn(page)).toContainText('Xuất file');
  await expect(exportBtn(page)).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('#modal-root')).toBeEmpty();
  await expect(menu(page).locator('.menu-item-text')).toHaveText(ITEMS);
  for (const name of ITEMS.slice(0, 3)) await expect(item(page, name)).not.toHaveAttribute('aria-disabled', 'true');
  // Ghi chú mẫu không có file ghi âm
  await expect(item(page, 'File ghi âm')).toHaveAttribute('aria-disabled', 'true');
  await expect(hint(page, 'File ghi âm')).toHaveText('Chưa có file ghi âm');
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

test('(2) Sao chép để dán Slack: chép cả text/html lẫn text/plain dạng mrkdwn, có thông báo', async ({ page }) => {
  await openApp(page);
  await openExport(page, DONE_ID);
  await item(page, 'Sao chép để dán Slack').click();
  await expect(toastWith(page, 'Đã sao chép, dán vào Slack là xong.')).toBeVisible();
  await expect(menu(page)).toHaveCount(0);
  const clip = await clipboard(page);
  expect(clip.types).toEqual(['text/html', 'text/plain']);
  expect(clip.text).toMatch(/^\*Standup nhóm sản phẩm\*\n/);
  expect(clip.text).toMatch(/[☐☑] /);
  expect(clip.html).toContain('<h3>Standup nhóm sản phẩm</h3>');
  expect(clip.text).toContain('*Tổng quan*');
  expect(clip.text).toContain('• API xuất file Markdown đã xong, chờ review PR');
  expect(clip.text).toContain('*Việc cần làm*');
  expect(clip.html).toContain('<ul>');
  expect(clip.html).toContain('<li>API xuất file Markdown đã xong, chờ review PR</li>');
});

test('(2b) clipboard bị chặn hẳn: Sao chép để dán Slack báo lỗi, không báo đã sao chép', async ({ page }) => {
  await page.addInitScript(() => {
    const deny = () => Promise.reject(new DOMException('Write permission denied.', 'NotAllowedError'));
    Object.defineProperty(navigator.clipboard, 'write', { value: deny, configurable: true });
    Object.defineProperty(navigator.clipboard, 'writeText', { value: deny, configurable: true });
    document.execCommand = () => false;
  });
  await openApp(page);
  await openExport(page, DONE_ID);
  await item(page, 'Sao chép để dán Slack').click();
  await expect(toastWith(page, 'Trình duyệt chặn sao chép. Hãy chọn chữ và sao chép tay.')).toBeVisible();
  await expect(toastWith(page, 'Đã sao chép, dán vào Slack là xong.')).toHaveCount(0);
  await expect(menu(page)).toHaveCount(0);
});

test('(3) Sao chép Markdown: bản tóm tắt có việc cần làm dạng ô tích, không kèm lời thoại', async ({ page }) => {
  await openApp(page);
  await openExport(page, DONE_ID);
  await item(page, 'Sao chép Markdown').click();
  await expect(toastWith(page, 'Đã sao chép bản tóm tắt dạng Markdown.')).toBeVisible();
  const { text } = await clipboard(page);
  expect(text).toMatch(/^# Standup nhóm sản phẩm\n/);
  expect(text).toContain('## Việc cần làm');
  expect(text).toContain('- [ ] Review PR xuất file Markdown');
  expect(text).toContain('- [x] Hỗ trợ Hà sửa lỗi mic trên máy test');
  expect(text).not.toContain('## Lời thoại');
  expect(text).not.toContain('Hôm qua mình đã xong phần API');
});

test('(4) Tải bản tóm tắt (.md): tên file theo slug tiêu đề, nội dung là bản tóm tắt', async ({ page }) => {
  await openApp(page);
  await openExport(page, DONE_ID);
  const { name, text } = await downloadFrom(page, 'Tải bản tóm tắt (.md)');
  await expect(toastWith(page, 'Đang tải bản tóm tắt.')).toBeVisible();
  expect(name).toBe('standup-nhom-san-pham-tom-tat.md');
  expect(text).toMatch(/^# Standup nhóm sản phẩm\n/);
  for (const sec of ['Tổng quan', 'Điểm chính', 'Quyết định', 'Việc cần làm', 'Câu hỏi còn mở']) expect(text).toContain(`\n## ${sec}\n`);
  expect(text).toContain('Standup 14 phút với bốn người.');
  expect(text).toContain('- Chốt flow chia sẻ ghi chú lúc 15h hôm nay giữa Tuấn Anh và Thu');
  expect(text).toContain('- [ ] Review PR xuất file Markdown');
  expect(text).toContain('- Có cần hỗ trợ xuất PDF ngay trong sprint này không?');
  expect(text).not.toContain('## Lời thoại');
  expect(text).not.toContain('## Ghi chú của tôi');
});

test('(5) ghi chú chưa tóm tắt, chưa có lời thoại: mục tương ứng bị khoá, nhãn phụ nói lý do', async ({ page }) => {
  await openApp(page);
  await openExport(page, INTERVIEW_ID);
  for (const name of ['Sao chép để dán Slack', 'Sao chép Markdown', 'Tải bản tóm tắt (.md)']) {
    await expect(item(page, name)).toHaveAttribute('aria-disabled', 'true');
    await expect(hint(page, name)).toHaveText('Chưa tóm tắt');
  }
  for (const name of ['Lời thoại (.txt)', 'Phụ đề (.srt)']) {
    await expect(item(page, name)).toHaveAttribute('aria-disabled', 'true');
    await expect(hint(page, name)).toHaveText('Chưa có lời thoại');
  }
  await expect(item(page, 'File ghi âm')).toHaveAttribute('aria-disabled', 'true');
  await expect(hint(page, 'File ghi âm')).toHaveText('Chưa có file ghi âm');
  await expect(item(page, 'Ghi chú đầy đủ (.md)')).not.toHaveAttribute('aria-disabled', 'true');
  // Bấm mục bị khoá: không chép, không thông báo, menu vẫn mở
  await item(page, 'Sao chép để dán Slack').click({ force: true });
  await expect(menu(page)).toBeVisible();
  await expect(page.locator('#toast-root .toast')).toHaveCount(0);
});

test('(6) đổi tên người nói rồi xuất ghi chú đầy đủ: lời thoại dùng tên mới', async ({ page }) => {
  await openApp(page);
  // "Đặt tên người nói" chỉ có khi ghi chú có file ghi âm: gắn thông tin file (không cần dữ liệu âm thanh)
  await page.evaluate(({ k, id }) => {
    const s = JSON.parse(localStorage.getItem(k) as string);
    const n = s.notes.find((x: any) => x.id === id);
    n.audio = { id: 'a-export-e2e', mime: 'audio/webm', size: 120_000, duration: 840, createdAt: Date.now() };
    localStorage.setItem(k, JSON.stringify(s));
  }, { k: STORE_KEY, id: DONE_ID });
  await page.reload();
  await openNote(page, DONE_ID);

  await page.locator('.toolbar [data-action="open-note-menu"]').click();
  await page.getByRole('menu', { name: 'Tuỳ chọn ghi chú' }).getByRole('menuitem', { name: 'Đặt tên người nói' }).click();
  await expect(modal(page).locator('#modal-title')).toHaveText('Xem lại bản ghi');
  await modal(page).locator('#spk-minh').fill('Minh Béo');
  await modal(page).locator('[data-action="review-save"][data-then="none"]').click();
  await expect(page.locator('#modal-root')).toBeEmpty();

  await exportBtn(page).click();
  const { name, text } = await downloadFrom(page, 'Ghi chú đầy đủ (.md)');
  expect(name).toBe('standup-nhom-san-pham.md');
  expect(text).toContain('## Lời thoại');
  expect(text).toContain('**Minh Béo:** Hôm qua mình đã xong phần API xuất file Markdown');
  expect(text).not.toContain('Văn Minh');
  // Người nói không đổi tên giữ tên cũ
  expect(text).toContain('**Minh Thu:** Mình đã mock xong màn chia sẻ ghi chú');
});
