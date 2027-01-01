import { expect, test, type Page } from '@playwright/test';
import { caretEnd, ID, meeting, openNote, soundReady, sourcesAt, stored, tab } from './meeting';

/* #351, bảng "What to remove, and where it goes": thứ cũ không còn, và việc của nó vẫn làm được ở chỗ mới. */
test.use({ viewport: { width: 1280, height: 820 } });
const more = (page: Page) => page.locator('.toolbar [data-action="open-note-menu"]').click();
const item = (page: Page, sel: string) => page.locator(`.menu:not(.is-leaving) ${sel}`);
const enh = (o: object) => ({ ...meeting().enhanced, ...o });
const VERSIONS = () => { const a = enh({ decisions: ['Bản cũ chốt A', 'Bản cũ chốt B'], times: { decisions: [100, 1500] }, sources: sourcesAt([100, 1500]) }); const b = meeting().enhanced; const { summary, points, decisions, actions, questions, times } = b;
  return { vActive: 'v2', enhanced: b, versions: [{ id: 'v1', at: 1, provider: 'ollama', model: 'qwen', data: a }, { id: 'v2', at: 2, provider: 'ollama', model: 'gemma', data: { summary, points, decisions, actions, questions, times } }] }; };

test('trình phát cũ → dải; tải và xoá file ghi âm ở ⋯', async ({ page }) => {
  await openNote(page); await soundReady(page); await expect(page.locator('.audio-strip, audio[controls]')).toHaveCount(0); await expect(page.locator('audio')).toHaveCount(1);
  await more(page); const dl = item(page, '[data-action="download-audio"]'); await expect(dl).toContainText('.wav'); const got = page.waitForEvent('download'); await dl.click(); expect((await got).suggestedFilename()).toMatch(/\.wav$/);
  await more(page); await item(page, '[data-action="delete-audio"]').click(); await page.locator('#modal-root .modal-foot .btn').last().click(); await expect(page.locator('.strip-play')).toHaveCount(0); expect((await stored(page)).audio).toBeUndefined(); await expect(page.locator('.meta-src')).toHaveText('Không có file ghi âm');
});
test('tab Phân tích → ⋯ › Phân tích', async ({ page }) => {
  await openNote(page); await expect(page.locator('[role="tab"][data-value="analysis"]')).toHaveCount(0);
  await more(page); await item(page, '[data-action="open-analysis"]').click(); await expect(page.locator('#modal-root .analysis')).toBeVisible(); await expect(page.locator('#modal-root .ana-stats')).toBeVisible();
  await page.keyboard.press('Escape'); await expect(page.locator('#modal-root .modal')).toHaveCount(0); await expect(page.locator('.mt-tabs [data-value="enhanced"]')).toHaveAttribute('aria-selected', 'true');
});
test('nút Xuất file → Gửi biên bản; ghi chú chưa có biên bản giữ Xuất file', async ({ page }) => {
  await openNote(page); await expect(page.locator('.toolbar > .btn:visible')).toHaveCount(2); await page.locator('.toolbar [data-action="open-share"]').click(); await expect(page.locator('.menu .menu-title, .menu-title')).toHaveText('Gửi phần đang sáng');
  await openNote(page, meeting({ enhanced: null })); await expect(page.locator('.toolbar [data-action="open-share"]')).toHaveText('Xuất file'); await expect(page.locator('.toolbar [data-action="enhance"]')).toBeVisible();
});
test('Mẫu, Tóm tắt lại, Ghi âm mới, Tạo lại lời thoại, chép lại bằng tiếng khác: đều ở ⋯', async ({ page }) => {
  await openNote(page); await more(page);
  for (const a of ['open-template-picker', 'enhance', 'rec-start']) await expect(item(page, `[data-action="${a}"]`), a).toHaveCount(1);
  await expect(item(page, '[data-action="whisper-run"]')).toHaveText(['Tạo lại lời thoại', 'Chép lại bằng tiếng Anh', 'Chép lại bằng tiếng Nhật']); await item(page, '[data-action="open-template-picker"]').click(); await expect(page.locator('#modal-root .modal')).toBeVisible();
});
test('phiên bản → ⋯ › Phiên bản tóm tắt: xem bản cũ thì cờ theo bản đó, dùng lại được, so sánh được', async ({ page }) => {
  await openNote(page, meeting(VERSIONS())); await expect(page.locator('.strip-flag')).toHaveCount(3);
  const versions = async () => { await more(page); await page.locator('.menu button', { hasText: 'Phiên bản tóm tắt' }).click(); };
  await versions(); await expect(item(page, '[data-action="ver-compare"]')).toBeVisible(); await item(page, '[data-action="ver-view"][data-id="v1"]').click();
  await expect(page.locator('.ver-old')).toBeVisible(); await expect(page.locator('.dec-text')).toHaveText(['Bản cũ chốt A', 'Bản cũ chốt B']); await expect(page.locator('.strip-flag')).toHaveCount(2); await expect(page.locator('.dec-text').first()).toHaveAttribute('contenteditable', 'false'); await expect(page.locator('.owner-select')).toHaveCount(0);
  await expect(page.locator('.toolbar [data-action="open-note-menu"]')).toBeFocused();
  await page.locator('[data-action="ver-use"]').click(); await expect(page.locator('.ver-old')).toHaveCount(0); expect((await stored(page)).vActive).toBe('v1');
  await versions(); await item(page, '[data-action="ver-compare"]').click(); await expect(page.locator('#modal-root .modal')).toBeVisible();
});
test('tên người nói và từ vựng: vẫn ở dòng lời thoại', async ({ page }) => {
  await openNote(page); await tab(page, 'side'); const line = page.locator('#transcript-list .t-line').nth(1); await line.locator('[data-action="t-speaker"]').click(); await expect(page.locator('.menu')).toBeVisible(); await page.keyboard.press('Escape');
  await line.locator('.t-text').dblclick(); await expect(page.locator('#transcript-list .t-text.is-editing')).toBeVisible();
});
test('dấu đã đánh → ngôi sao trên dải, đọc được bằng bàn phím', async ({ page }) => {
  await openNote(page); await soundReady(page); await expect(page.locator('.marks')).toHaveCount(0); const stars = page.locator('.strip-star'); await expect(stars).toHaveCount(2); await expect(stars.nth(1)).toHaveAttribute('aria-label', 'Nghe Ngân sách ở 34:30');
  await stars.nth(1).focus(); await page.keyboard.press('Enter'); await expect.poll(() => page.evaluate(() => (document.querySelector('#note-audio') as HTMLAudioElement).currentTime)).toBeGreaterThanOrEqual(2070);
  // Nhiều dấu sát cờ: không dấu nào mất
  await openNote(page, meeting({ marks: [740, 750, 755, 760, 770, 2300].map(t => ({ t })) })); await expect(stars).toHaveCount(6);
});
test('thư mục và nhãn: dòng dưới tên, bấm để sửa', async ({ page }) => {
  await openNote(page, meeting(), { folders: [{ id: 'kh', name: 'Khách hàng', color: '#D5C2EF' }] }); const meta = page.locator('.meta-row'); expect((await meta.boundingBox())!.y).toBeGreaterThan((await page.locator('#note-title-input').boundingBox())!.y);
  await meta.locator('.meta-folder .sel-box').click(); await page.locator('.sel-opt', { hasText: 'Khách hàng' }).click(); await expect(meta.locator('.sel-val')).toHaveText('Khách hàng'); expect((await stored(page)).folder).toBe('kh');
  await meta.locator('[data-action="add-tag"]').click(); await page.keyboard.type('q4'); await page.keyboard.press('Enter'); await expect.poll(async () => (await stored(page)).tags).toEqual(['vinatech', 'q4']);
});
test('người làm và hạn của việc: chọn và sửa ngay trên tờ', async ({ page }) => {
  await openNote(page); const row = { nth: (i: number) => page.locator('.action-row', { has: page.locator(`[data-index="${i}"]`) }) }; await expect(page.locator('.task-name')).toHaveText(['Minh Thu', 'Việt Hùng', 'Bạn', 'Trần Quốc Dũng']); await expect(row.nth(3).locator('.sel-val')).toHaveText('Trần Quốc Dũng'); await expect(row.nth(3).locator('.task-due')).toHaveAttribute('data-ph', 'chưa có hạn');
  await row.nth(0).hover(); await row.nth(0).locator('.task-more').click(); await row.nth(0).locator('.sel-box').click(); await page.locator('.sel-opt', { hasText: 'Chưa giao' }).click(); await expect(page.locator('.task-name')).toHaveText(['Việt Hùng', 'Bạn', 'Trần Quốc Dũng', 'Chưa giao']); await expect(row.nth(0).locator('.sel-val')).toHaveText('Chưa giao'); expect((await stored(page)).enhanced.actions[0]).toMatchObject({ noOwner: true });
  await expect(row.nth(0).locator('.task-acts')).toHaveCSS('opacity', '0'); // chọn bằng chuột xong thì nhóm nút đóng, không che hạn của việc dưới
  await row.nth(0).hover(); await row.nth(0).locator('.task-more').click(); await row.nth(0).locator('.sel-box').click(); await page.locator('.sel-opt', { hasText: 'Trần Quốc Dũng' }).click(); const a = (await stored(page)).enhanced.actions[0]; expect(a.owner).toBe('spk2'); expect(a.noOwner).toBeUndefined();
  await row.nth(3).locator('.task-due').click(); await page.keyboard.type('28/12'); await page.locator('h3').first().click({ force: true }); await row.nth(3).locator('.task-due').blur(); await expect(row.nth(3).locator('.task-due')).toHaveText('28/12'); expect((await stored(page)).enhanced.actions[3].due).toBe('2026-12-28');
  // Sửa chữ của việc giữ nguyên hạn
  await row.nth(3).locator('.check-text-main').click(); await caretEnd(page); await page.keyboard.type(' mới'); await row.nth(3).locator('.check-text-main').blur(); expect((await stored(page)).enhanced.actions[3]).toMatchObject({ due: '2026-12-28' }); await expect(row.nth(3).locator('.check-text-main')).toHaveText('Chọn người đầu mối phía VinaTech mới');
  await row.nth(3).locator('.task-due').click(); await page.keyboard.press('ControlOrMeta+a'); await page.keyboard.press('Backspace'); await row.nth(3).locator('.task-due').blur(); expect((await stored(page)).enhanced.actions[3].due).toBeUndefined();
});
test('360 px: ba tab trên một hàng; Lời thoại và Ghi chú của tôi mở được, ⌘J và ⌘F vẫn chạy', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 760 }); await openNote(page); const tab = (v: string) => page.locator(`.pane-switch [data-value="${v}"]`);
  await expect(page.locator('.pane-switch button')).toHaveText(['Biên bản', 'Lời thoại', 'Ghi chú của tôi']); const y = await page.locator('.pane-switch button').evaluateAll(a => new Set(a.map(x => Math.round(x.getBoundingClientRect().top))).size); expect(y).toBe(1);
  await tab('side').click(); await expect(page.locator('#transcript-list')).toBeVisible(); await expect(page.locator('.enhanced')).toBeHidden(); await expect(tab('enhanced')).toHaveAttribute('aria-pressed', 'false');
  await tab('mine').click(); await expect(page.locator('#notes-area')).toBeVisible(); await expect(tab('mine')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('ControlOrMeta+j'); await expect(page.locator('#transcript-list')).toBeVisible(); await expect(tab('side')).toHaveAttribute('aria-pressed', 'true');
  await tab('enhanced').click(); await page.keyboard.press('ControlOrMeta+f'); await expect(page.locator('#t-find input').first()).toBeFocused();
  await tab('enhanced').click(); await page.locator('[data-action="open-share"]').click(); await expect(page.locator('html')).toHaveAttribute('data-send', /summary/); expect(ID).toBeTruthy();
});

test('360 px, Gửi biên bản › Chọn phần: bật File ghi âm thì vẫn ở Biên bản, vì file ghi âm là dải trên đầu', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 760 }); await openNote(page); await soundReady(page);
  await page.locator('.toolbar [data-action="open-share"]').click(); await page.locator('.menu:not(.is-leaving) [data-action="share-parts"]').click();
  await page.locator('label.switch', { has: page.locator('[name="audio"]') }).click(); await expect(page.locator('html')).toHaveAttribute('data-send', /audio/);
  await expect(page.locator('.editor-grid')).toHaveAttribute('data-pane', 'notes'); await expect(page.locator('.enhanced')).toBeVisible();
});

test('đang ở Biên bản, ⋯ › Chèn ảnh: ảnh vào Ghi chú của tôi và tab đó mở ra để thấy', async ({ page }) => {
  await openNote(page); await more(page); const pick = page.waitForEvent('filechooser'); await item(page, '[data-action="media-insert"]').click();
  await (await pick).setFiles({ name: 'bang.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') });
  await expect(page.locator('#notes-area')).toHaveValue(/!\[bang\]\(media:/); await expect(page.locator('.media-preview img')).toBeVisible();
});
test('tốc độ phát: đổi trong menu, giữ khi mở lại ghi chú', async ({ page }) => {
  await openNote(page); await soundReady(page); const rate = () => page.evaluate(() => (document.querySelector('#note-audio') as HTMLAudioElement).playbackRate);
  await more(page); await page.getByRole('menuitem', { name: /Tốc độ phát/ }).click(); await page.getByRole('menuitemradio', { name: '1,5×' }).click(); expect(await rate()).toBe(1.5);
  await page.evaluate(() => { location.hash = '#/notes'; }); await expect(page.locator('#strip')).toHaveCount(0); await page.goBack(); await soundReady(page); expect(await rate()).toBe(1.5);
});
