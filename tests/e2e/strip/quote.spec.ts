import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';
import { BOOKED, booking, BOOKING, caretEnd, openNote, soundReady, stored } from './meeting';

/* #394: câu gốc của mỗi quyết định trên trang. Luật tìm câu: tests/unit/quotes.test.ts */
test.use({ viewport: { width: 1280, height: 820 } });
const au = (page: Page) => page.evaluate(() => { const a = document.querySelector('#note-audio') as HTMLAudioElement; return { at: a.currentTime, paused: a.paused }; });
const row = (page: Page, i: number) => page.locator('.decided > li').nth(i);
const enh = (o: object) => ({ ...booking().enhanced, ...o });

test('mỗi quyết định có câu gốc: tên, giờ, chữ, màu của người nói; lưu lại cho lần mở sau', async ({ page }) => {
  await openNote(page, booking()); await expect(page.locator('.decided .quote-said')).toHaveText([6, 12, 17].map(i => BOOKING[i]![1]));
  await expect(row(page, 1).locator('.quote-text')).toHaveText(`Bạn 02:54 ${BOOKING[12]![1]}`); await expect(row(page, 1).locator('.quote')).toHaveAttribute('data-v', 'me');
  expect((await stored(page)).enhanced.sources.map((s: any) => s.q.t)).toEqual([67.2, 174.7, 331]);
});

test('nút phát: từ đầu câu tới hết câu, trang đứng yên; cờ, số và nút cùng một câu dù AI ghi giờ lệch 20 giây', async ({ page }) => {
  await openNote(page, booking({ enhanced: enh({ times: { decisions: [87, 154, 331] } }) })); await soundReady(page);
  await expect(page.locator('.strip-flag').nth(1)).toHaveAttribute('data-t', '174.7'); await expect(page.locator('button.dec-num').nth(1)).toHaveAttribute('data-t', '174.7');
  const play = page.getByRole('button', { name: 'Nghe câu gốc của quyết định 2, Bạn, 02:54' }); const top = await page.locator('.main').evaluate(m => m.scrollTop); await play.click();
  await expect.poll(async () => (await au(page)).paused).toBe(false); expect((await au(page)).at).toBeGreaterThanOrEqual(174.7); expect((await au(page)).at).toBeLessThan(177); expect(await page.locator('.main').evaluate(m => m.scrollTop)).toBe(top);
  await page.evaluate(() => { (document.querySelector('#note-audio') as HTMLAudioElement).playbackRate = 4; }); await expect.poll(async () => (await au(page)).paused, { timeout: 8000 }).toBe(true);
  const { at } = await au(page); expect(at).toBeGreaterThan(181.8); expect(at).toBeLessThan(183.2);
});

test('đang nghe câu gốc mà bấm cờ khác hay bấm phát trên dải: không dừng ở điểm hết câu cũ', async ({ page }) => {
  await openNote(page, booking()); await soundReady(page); const play = row(page, 1).locator('.quote-play'); await play.click(); await expect(play).toHaveAttribute('aria-pressed', 'true');
  await page.locator('.strip-flag').nth(2).click(); await expect(play).toHaveAttribute('aria-pressed', 'false'); await expect.poll(async () => (await au(page)).at).toBeGreaterThan(331.6); expect((await au(page)).paused).toBe(false);
});

test('đang gõ một quyết định mà bấm nút phát của quyết định khác: con trỏ ở nguyên, gõ tiếp được', async ({ page }) => {
  await openNote(page, booking()); await soundReady(page); const text = row(page, 0).locator('.dec-text'); await text.click(); await caretEnd(page); await page.keyboard.type(' A'); await row(page, 1).locator('.quote-play').click();
  await expect.poll(async () => (await au(page)).paused).toBe(false); await expect(text).toBeFocused(); await page.keyboard.type('B'); await expect(text).toHaveText(/ AB$/);
});

test('bàn phím: từ quyết định Tab tới nút phát, rồi tới câu; Space phát và dừng; Enter ở câu mở lời thoại đúng dòng', async ({ page }) => {
  await openNote(page, booking()); await soundReady(page); await row(page, 2).locator('.dec-text').focus();
  await page.keyboard.press('Tab'); await expect(row(page, 2).locator('.quote-play')).toBeFocused(); await page.keyboard.press('Space'); await expect.poll(async () => (await au(page)).paused).toBe(false); await page.keyboard.press('Space'); await expect.poll(async () => (await au(page)).paused).toBe(true);
  await page.keyboard.press('Tab'); await expect(row(page, 2).locator('.quote-text')).toBeFocused(); await page.keyboard.press('Enter');
  const line = page.locator('#transcript-list .t-line.is-flash'); await expect(line).toBeInViewport(); await expect(line).toHaveAttribute('data-i', '17');
});

test('Thêm 1 câu, Thu gọn: câu khác của quyết định theo thứ tự thời gian, câu đáp không tính', async ({ page }) => {
  await openNote(page, booking()); const more = row(page, 2).getByRole('button', { name: /^Thêm \d câu$/ }); await expect(more).toHaveAttribute('aria-expanded', 'false'); await more.click();
  const said = await row(page, 2).locator('.quote-said').allTextContents(); expect(said.length).toBeGreaterThan(1); expect(said).toContain(BOOKING[17]![1]); expect(said).toContain(BOOKING[15]![1]); expect(said.join()).not.toContain('Vâng ạ.');
  const less = row(page, 2).getByRole('button', { name: 'Thu gọn' }); await expect(less).toBeFocused(); await less.click(); await expect(row(page, 2).locator('.quote-said')).toHaveCount(1);
});

test('không có câu gốc: nói rõ, số có viền, không cờ, không nút phát; Tìm trong lời thoại mở ô tìm', async ({ page }) => {
  await openNote(page, booking({ enhanced: enh({ decisions: [BOOKED[0], 'Thuê thêm hai lập trình viên iOS', BOOKED[2]], times: { decisions: [67, 129, 331] } }) }));
  const r = row(page, 1); await expect(r.locator('.quote.is-none')).toContainText('Chưa tìm thấy câu gốc'); await expect(r.locator('.dec-num.is-open')).toHaveText('2'); await expect(r.locator('.quote-play')).toHaveCount(0); await expect(page.locator('.strip-flag')).toHaveText(['1', '3']);
  await r.getByRole('button', { name: 'Tìm trong lời thoại' }).click(); await expect(page.locator('#t-find-q')).toBeFocused();
});

test('không có file ghi âm: có câu, không có nút phát; file chữ không có giờ: có câu, không giờ, không nút', async ({ page }) => {
  const n = booking(); delete n.audio; await openNote(page, n); await expect(page.locator('.quote-said')).toHaveCount(3); await expect(page.locator('.quote-play')).toHaveCount(0); await expect(page.locator('.quote-time').first()).toHaveText('01:07');
  await openNote(page, { ...n, tsource: 'file', transcript: BOOKING.map(([w, x]) => [w, x]), enhanced: enh({ times: null }) }); await expect(page.locator('.quote-said')).toHaveText([6, 17].map(i => BOOKING[i]![1])); await expect(page.locator('.quote-play, .quote-time, .strip-flag')).toHaveCount(0);
  // Quyết định 2 dùng chữ khác lời thoại, và không có giờ để biết chỗ: không đoán
  await expect(row(page, 1).locator('.quote.is-none')).toBeVisible();
});

test('sửa lời thoại: câu hiện chữ mới của dòng; chưa tách người nói: "Người bên kia", hai màu', async ({ page }) => {
  await openNote(page, booking({ attendees: ['me'], speakers: { spk2: 'Người bên kia' }, transcript: BOOKING.map(([w, x, a, b], i) => [i === 12 || w !== 'me' ? 'spk2' : 'me', x, a, b]) }));
  await expect(row(page, 1).locator('.quote strong')).toHaveText('Người bên kia'); await expect(row(page, 1).locator('.quote')).toHaveAttribute('data-v', 'them'); await expect(row(page, 0).locator('.quote')).toHaveAttribute('data-v', 'me');
  await row(page, 1).locator('.quote-text').click(); const line = page.locator('#transcript-list .t-line[data-i="12"]'); await line.locator('.t-text').dblclick(); await page.keyboard.press('ControlOrMeta+a'); await page.keyboard.type('Vậy mình chốt ra mắt ngày 24 tháng 2.'); await page.keyboard.press('Enter');
  await page.locator('[data-value="enhanced"]:visible').first().click(); await expect(row(page, 1).locator('.quote-said')).toHaveText('Vậy mình chốt ra mắt ngày 24 tháng 2.');
});

test('câu dài: nhiều nhất 160 ký tự quanh phần khớp', async ({ page }) => {
  const long = `Trước hết ${'mình nhắc lại chuyện cũ một chút '.repeat(6)}rồi ra mắt ngày 24 tháng 2 sau Tết một tuần ${'và còn vài chuyện nhỏ khác nữa '.repeat(6)}thôi.`;
  await openNote(page, booking({ transcript: BOOKING.map((l, i) => (i === 12 ? ['me', long, 174.7, 200] : [...l])) })); const said = (await row(page, 1).locator('.quote-said').textContent())!; expect(said.length).toBeLessThanOrEqual(160); expect(said).toMatch(/^….*24 tháng 2.*…$/);
});

test('không màn nào nói con số đúng: không dấu tích, không phần trăm trong phần quyết định', async ({ page }) => {
  await openNote(page, booking()); const box = page.locator('.enh-decided'); expect(await box.locator('use[href="#i-check"], .icon-check').count()).toBe(0); expect(await box.innerText()).not.toMatch(/%|chắc chắn|chính xác|✓|✔/i);
});

for (const theme of ['light', 'dark'] as const) for (const width of [1280, 360]) test(`axe và nút 44 px (${theme}, ${width})`, async ({ page }) => {
  await page.setViewportSize({ width, height: 820 }); await openNote(page, booking({ enhanced: enh({ decisions: [...BOOKED, 'Thuê thêm hai lập trình viên iOS'], times: { decisions: [67, 174, 331, null] } }) }), { theme }); await page.addScriptTag({ path: createRequire(import.meta.url).resolve('axe-core/axe.min.js') }); await page.waitForTimeout(300);
  expect(await page.evaluate(async () => { const r = await (window as any).axe.run(document, { resultTypes: ['violations'] }); return r.violations.map((v: any) => `${v.impact} ${v.id}: ${v.nodes.map((n: any) => n.target.join(' ')).join(', ')}`); })).toEqual([]);
  const b = (await page.locator('.quote-play').first().boundingBox())!; expect([b.width, b.height]).toEqual([44, 44]);
});
