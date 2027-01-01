import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';
import { caretEnd, DECISIONS, HASH, ID, meeting, openNote, soundReady, sourcesAt, stored, tab, transcript } from './meeting';

/* #351, mảnh 2, 3, 4 và 6: dải cuộc họp trên ghi chú đã xong. Mỗi dòng của bảng "Cases" và mỗi mục "Acceptance checks",
   "Keyboard", "VoiceOver" có một test ở đây; bảng "What to remove" ở moved.spec.ts; đang gõ ở typing.spec.ts; tốc độ ở perf.spec.ts. */
test.use({ viewport: { width: 1280, height: 820 } });

const now = (page: Page) => page.evaluate(() => (document.querySelector('#note-audio') as HTMLAudioElement).currentTime);
const paused = (page: Page) => page.evaluate(() => (document.querySelector('#note-audio') as HTMLAudioElement).paused);
const flag = (page: Page, n: number) => page.locator('.strip-flag').nth(n - 1);
const slider = (page: Page) => page.locator('#strip-hit');
const enh = (o: object) => ({ ...meeting().enhanced, ...o });
/** Vùng màu: người và giờ bắt đầu, đọc từ dữ liệu của tên (nhãn đọc máy), không phụ thuộc chữ có đủ chỗ hay không */
const areas = (page: Page) => page.evaluate(() => [...document.querySelectorAll('#strip-box .strip-area')].map(a => a.getAttribute('data-v')));

test('bấm cờ 2: phát từ quyết định, câu đang nói thành thẻ, ba quyết định đứng yên', async ({ page }) => {
  await openNote(page); await soundReady(page);
  await expect(page.locator('.dec-text')).toHaveText(DECISIONS); await expect(page.locator('.strip-flag')).toHaveCount(3);
  const at = () => page.evaluate(() => [...document.querySelectorAll('.decided li')].map(l => l.getBoundingClientRect().top)); const was = await at();
  await flag(page, 2).click();
  await expect.poll(() => paused(page)).toBe(false); expect(await now(page)).toBeGreaterThanOrEqual(1450); expect(await now(page)).toBeLessThan(1457);
  const card = page.locator('#transcript-list .t-line.is-playing'); await expect(card).toContainText('Bản này cần PDF trước'); await expect(card).toHaveAttribute('data-v', 'them');
  expect(await at()).toEqual(was); await tab(page, 'side'); await expect(card).toBeInViewport();
  await expect(page.locator('.strip-needle > span')).toHaveText(/^24:1\d$/);
  await page.locator('#strip-box .strip-play').click(); await expect.poll(() => paused(page)).toBe(true);
});

test('bấm dải, ngôi sao, ảnh chụp, số của quyết định đều phát từ giờ đó', async ({ page }) => {
  await openNote(page, meeting({ shots: [{ id: 's1', t: 300 }] })); await soundReady(page);
  const go = async (sel: string, from: number) => { await page.locator(sel).first().click(); await expect.poll(async () => Math.abs((await now(page)) - from) < 4, { message: sel }).toBe(true); expect(await paused(page)).toBe(false); };
  await go('.strip-star', 690); await go('.strip-slide', 300); await go('button.dec-num', 755); await go('button.dec-num >> nth=2', 2300);
  await expect(page.locator('.strip-slide img')).toHaveJSProperty('complete', true); expect(await page.locator('.strip-slide img').evaluate(i => (i as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  const b = (await slider(page).boundingBox())!; await page.mouse.click(b.x + b.width / 2, b.y + b.height - 70); await expect.poll(async () => Math.abs((await now(page)) - 1351) < 20).toBe(true);
});

test('bấm chữ của quyết định là sửa, không phát; số trên cờ và trên tờ là một', async ({ page }) => {
  await openNote(page, meeting({ enhanced: enh({ decisions: ['', ...DECISIONS], sources: sourcesAt([10, 755, 1450, 2300]) }) })); await soundReady(page);
  await expect(page.locator('.dec-num')).toHaveText(['1', '2', '3']); await expect(page.locator('.strip-flag')).toHaveText(['1', '2', '3']);
  await page.locator('.dec-text').nth(1).click(); expect(await paused(page)).toBe(true);
  await caretEnd(page); await page.keyboard.type(' nhé'); await page.locator('.dec-text').nth(1).blur();
  expect((await stored(page)).enhanced.decisions).toEqual(['', DECISIONS[0], DECISIONS[1] + ' nhé', DECISIONS[2]]);
  await expect(flag(page, 2)).toHaveAttribute('aria-label', `Quyết định 2, 24:10: ${DECISIONS[1]} nhé`);
  // Xoá hết chữ của quyết định 1: số dồn lại ở cả hai chỗ
  await page.locator('.dec-text').first().click(); await page.keyboard.press('ControlOrMeta+a'); await page.keyboard.press('Backspace'); await page.locator('.dec-text').first().blur();
  await expect(page.locator('.dec-num')).toHaveText(['1', '2']); await expect(page.locator('.strip-flag')).toHaveText(['1', '2']); await expect(flag(page, 1)).toHaveAttribute('data-t', '1450');
});

test('đổi 1280 → 900 → 360: chương cùng người, cùng giờ', async ({ page }) => {
  await openNote(page); const seen: unknown[] = [];
  for (const [w, h] of [[1280, 820], [900, 820], [360, 760]]) {
    await page.setViewportSize({ width: w!, height: h! }); await page.waitForTimeout(150);
    seen.push(await areas(page));
    // Giờ bắt đầu của mọi tên đang hiện phải có trong danh sách của khổ rộng nhất
    seen.push(await page.locator('button.strip-name').evaluateAll(a => a.map(x => `${(x as HTMLElement).dataset.value}@${(x as HTMLElement).dataset.from}`)));
    expect(await page.evaluate(() => { const m = document.querySelector('.main')!; return Math.max(m.scrollWidth - m.clientWidth, document.documentElement.scrollWidth - innerWidth); }), `${w} px tràn ngang`).toBeLessThanOrEqual(0);
  }
  expect(seen[2]).toEqual(seen[0]); expect(seen[4]).toEqual(seen[0]); expect((seen[0] as string[]).length).toBeGreaterThan(5);
  for (const i of [3, 5]) for (const x of seen[i] as string[]) expect(seen[1]).toContain(x);
  expect((seen[5] as string[]).length).toBeGreaterThan(0); await expect(page.locator('.strip-name').first()).toHaveText('Thu');
});

test('thanh mỏng khi cuộn: 64 px, vẫn phát và tua; cuộn lên thì mất, trang không giật', async ({ page }) => {
  await openNote(page); await soundReady(page); const bar = page.locator('#strip-bar'); await expect(bar).toBeHidden(); await expect(bar).toHaveAttribute('inert', '');
  await page.locator('.main').evaluate(m => { m.scrollTop = 400; }); await expect(bar).toBeVisible(); expect((await bar.boundingBox())!.height).toBe(64); await expect(bar).not.toHaveAttribute('inert', '');
  const hit = (await page.locator('.strip-bar-hit').boundingBox())!; await page.mouse.click(hit.x + hit.width / 4, hit.y + 50); await expect.poll(() => paused(page)).toBe(false); expect(Math.abs((await now(page)) - 675)).toBeLessThan(25);
  await expect(bar.locator('.strip-total')).toHaveText(/^1[01]:\d\d$/); await bar.locator('.strip-play').click(); expect(await paused(page)).toBe(true);
  await page.locator('.main').evaluate(m => { m.scrollTop = 0; }); await expect(bar).toBeHidden();
  await page.setViewportSize({ width: 360, height: 760 }); await page.evaluate(() => scrollTo(0, 500)); await expect(bar).toBeVisible(); expect((await bar.boundingBox())!.height).toBe(56);
});

test('ghi chú chỉ dài hơn cửa sổ một chút: thanh mỏng không bật tắt liên tục', async ({ page }) => {
  await openNote(page, meeting({ enhanced: enh({ points: [], questions: [], actions: [] }) }));
  await page.evaluate(() => { (window as any).__flips = 0; new MutationObserver(l => { (window as any).__flips += l.length; }).observe(document.querySelector('#strip-bar')!, { attributes: true, attributeFilter: ['class'] }); });
  for (const y of [100, 180, 200, 220, 240, 260, 400, 9999]) { await page.locator('.main').evaluate((m, y) => { m.scrollTop = y; }, y); await page.waitForTimeout(120); }
  await page.waitForTimeout(400); expect(await page.evaluate(() => (window as any).__flips)).toBeLessThanOrEqual(3);
});

test('giảm chuyển động: thanh mỏng hiện ngay tại chỗ; bình thường thì trượt 200 ms', async ({ page }) => {
  await openNote(page); const d = () => page.locator('#strip-bar').evaluate(e => getComputedStyle(e).transitionDuration.split(',').map(x => parseFloat(x)));
  await page.locator('.main').evaluate(m => { m.scrollTop = 400; }); await expect(page.locator('#strip-bar')).toBeVisible();
  expect(Math.max(...await d())).toBeLessThan(0.001); await page.emulateMedia({ reducedMotion: 'no-preference' }); expect(Math.max(...await d())).toBe(0.2);
});

test('trỏ vào dải: tên, giờ và câu; khoảng nghỉ dài thì ghi số phút', async ({ page }) => {
  await openNote(page); const tip = page.locator('.strip-tip'); const b = (await slider(page).boundingBox())!; const at = (s: number) => page.mouse.move(b.x + b.width * s / 2702, b.y + 80);
  await at(1000); await expect(tip).toBeVisible(); await expect(tip.locator('b')).toHaveText(/^Trần Quốc Dũng 16:\d\d$/); expect((await tip.locator('span').textContent())!.length).toBeGreaterThan(20);
  await at(1910); await expect(tip.locator('b')).toHaveText('Nghỉ 3 phút');
  await flag(page, 1).hover(); await expect(tip.locator('span')).toHaveText(DECISIONS[0]!); await page.mouse.move(5, 5); await expect(tip).toBeHidden();
});

test('bấm tên: chỉ còn cột của người đó; bấm lại thì đủ mọi người', async ({ page }) => {
  await openNote(page); const kinds = () => page.locator('#strip-box .strip-wave path').evaluateAll(a => a.map(x => x.getAttribute('data-v')).filter(v => v !== 'dot').sort());
  expect(await kinds()).toEqual(['2', '3', 'me', 'them']); const name = page.locator('button.strip-name[data-value="spk3"]').first();
  await name.click(); expect(await kinds()).toEqual(['2']); await expect(name).toHaveAttribute('aria-pressed', 'true'); await expect(name).toBeFocused();
  await name.click(); expect(await kinds()).toEqual(['2', '3', 'me', 'them']);
});

test('bàn phím: Tab tới nút phát, dải, từng cờ; ←/→ 5 giây; Shift + ←/→ tới cờ kề; Space phát và dừng', async ({ page }) => {
  await openNote(page); await soundReady(page); await page.locator('.strip-play').first().focus();
  await page.keyboard.press('Tab'); await expect(slider(page)).toBeFocused();
  const say = () => slider(page).getAttribute('aria-valuetext');
  await page.keyboard.press('ArrowRight'); await expect.poll(() => now(page)).toBe(5); await page.keyboard.press('ArrowRight'); await expect.poll(() => now(page)).toBe(10); await page.keyboard.press('ArrowLeft'); await expect.poll(() => now(page)).toBe(5);
  await page.keyboard.press('Shift+ArrowRight'); await expect.poll(() => now(page)).toBe(755); await page.keyboard.press('Shift+ArrowRight'); await expect.poll(() => now(page)).toBe(1450);
  expect(await say()).toBe('24:10, Trần Quốc Dũng'); expect(await paused(page)).toBe(true);
  await page.keyboard.press('Shift+ArrowLeft'); await expect.poll(() => now(page)).toBe(755);
  await page.keyboard.press('Space'); await expect.poll(() => paused(page)).toBe(false); await page.keyboard.press('Space'); await expect.poll(() => paused(page)).toBe(true);
  for (const k of [1, 2, 3]) { await page.keyboard.press('Tab'); await expect(flag(page, k)).toBeFocused(); }
  await page.keyboard.press('Enter'); await expect.poll(async () => (await now(page)) >= 2300).toBe(true);
});

test('VoiceOver: một thanh trượt, cờ là nút có chữ của quyết định, sóng ẩn khỏi trình đọc', async ({ page }) => {
  await openNote(page); await expect(page.getByRole('slider')).toHaveCount(1); await expect(slider(page)).toHaveAttribute('aria-label', 'Dải cuộc họp, 45:02');
  await expect(page.getByRole('button', { name: `Quyết định 2, 24:10: ${DECISIONS[1]}` })).toHaveCount(2); // cờ và số trên tờ
  expect(await page.locator('.strip-wave').evaluateAll(a => a.every(x => x.getAttribute('aria-hidden') === 'true'))).toBe(true);
  await page.setViewportSize({ width: 1280, height: 820 }); await openNote(page, meeting(), { lang: 'en' }); await expect(slider(page)).toHaveAttribute('aria-label', 'Meeting strip, 45:02');
});

test('không có quyết định: tóm tắt lên đầu, chữ to; không có cờ', async ({ page }) => {
  await openNote(page, meeting({ enhanced: enh({ decisions: [], times: null }) }));
  await expect(page.locator('.strip-flag')).toHaveCount(0); const first = page.locator('.enhanced > section').first(); await expect(first).toHaveClass(/enh-lead/);
  expect(await first.locator('p').evaluate(p => parseFloat(getComputedStyle(p).fontSize))).toBeGreaterThanOrEqual(22);
});

test('quyết định không có câu gốc: số có viền, không có cờ', async ({ page }) => {
  await openNote(page, meeting({ enhanced: enh({ sources: sourcesAt([755, null, 2300]) }) }));
  await expect(page.locator('.strip-flag')).toHaveText(['1', '3']); await expect(page.locator('.dec-num.is-open')).toHaveText(['2']); await expect(page.locator('.quote-time')).toHaveCount(2);
});

test('8 quyết định trong 2 giờ: chữ 19 px, cờ sát nhau thì gộp; 4 thì 23 px, 3 thì 30 px', async ({ page }) => {
  const list = Array.from({ length: 8 }, (_, i) => `Quyết định số ${i + 1}`); const size = () => page.locator('.dec-text').first().evaluate(e => getComputedStyle(e).fontSize);
  await openNote(page, meeting({ transcript: transcript(2.665), audio: { ...meeting().audio, duration: 7200 }, enhanced: enh({ decisions: list, sources: sourcesAt([600, 660, 1900, 3000, 4000, 5000, 5060, 6500], transcript(2.665)) }) }), { sound: false });
  await expect(page.locator('.strip-flag')).toHaveText(['1–2', '3', '4', '5', '6–7', '8']); expect(await size()).toBe('19px');
  await openNote(page, meeting({ enhanced: enh({ decisions: list.slice(0, 4), times: null }) }), { sound: false }); expect(await size()).toBe('23px');
  await openNote(page, meeting(), { sound: false }); expect(await size()).toBe('30px');
  // Bốn việc thấy được mà không cần cuộn ở cỡ cửa sổ mặc định
  await expect(page.locator('.action-row').last()).toBeInViewport({ ratio: 1 });
});

test('không có file ghi âm: dải còn, không có nút phát, bấm thì lời thoại cuộn tới câu', async ({ page }) => {
  const n = meeting(); delete n.audio; await openNote(page, n); await expect(page.locator('.strip-play')).toHaveCount(0); await expect(page.locator('#note-audio')).toHaveCount(0); await expect(page.locator('.meta-src')).toHaveText('Không có file ghi âm');
  await flag(page, 2).click(); const line = page.locator('#transcript-list .t-line', { hasText: 'Bản này cần PDF trước' }); await expect(line).toBeInViewport(); await expect(line).toHaveClass(/is-flash/); expect(await page.locator('.main').evaluate(m => m.scrollTop)).toBe(0);
  // Đang ở Biên bản: chuyển sang tab Lời thoại để thấy câu, ở mọi bề rộng
  await expect(page.locator('.mt-tabs [data-value="side"]')).toHaveAttribute('aria-selected', 'true'); await tab(page, 'enhanced');
  await page.setViewportSize({ width: 360, height: 760 }); await flag(page, 3).click(); await expect(page.locator('.pane-switch [data-value="side"]')).toHaveAttribute('aria-pressed', 'true'); await expect(page.locator('#transcript-list .t-line.is-flash').last()).toBeInViewport();
});

test('file ghi âm không còn trên máy: bỏ nút phát, nói rõ, vẫn xoá được', async ({ page }) => {
  await openNote(page, meeting(), { sound: false }); await expect(page.locator('.strip-play, .quote-play')).toHaveCount(0); await expect(page.locator('.meta-src')).toHaveText('Không có file ghi âm');
  await flag(page, 2).click(); await expect(page.locator('#transcript-list .t-line.is-flash')).toBeInViewport(); await expect(page.locator('.t-gone')).toContainText('Không tìm thấy file ghi âm');
  await page.locator('.t-gone [data-action="delete-audio"]').click(); await page.locator('#modal-root .btn-danger, #modal-root .btn-primary').last().click(); await expect(page.locator('.t-gone')).toHaveCount(0); expect((await stored(page)).audio).toBeUndefined();
});

test('file chữ không có giờ: chỉ có hàng chấm, không giờ nào hiện ra, bấm câu gốc vẫn mở đúng dòng', async ({ page }) => {
  const n = meeting({ tsource: 'file', transcriptFile: { name: 'hop.txt', at: 1 }, transcript: transcript().map(([w, x]) => [w, x]), marks: [], enhanced: enh({ times: { points: [48, null, null, null] } }) }); delete n.audio;
  await openNote(page, n); expect(await page.locator('#strip-box .strip-wave path').evaluateAll(a => a.map(x => x.getAttribute('data-v')))).toEqual(['dot']);
  await expect(page.locator('.strip-flag, .strip-hit, .strip-total')).toHaveCount(0); await expect(page.locator('#transcript-list .t-time, .quote-time')).toHaveCount(0); await expect(page.locator('.enhanced .t-seek')).toHaveText(['']); await expect(page.locator('.enhanced .t-seek')).toHaveAttribute('aria-label', 'Xem câu gốc trong lời thoại'); await expect(page.locator('button.dec-num, .quote-play')).toHaveCount(0);
  await page.locator('.quote-text').first().click(); await expect(page.locator('#transcript-list .t-line.is-flash')).toBeInViewport(); await expect(page.locator('#transcript-list .t-line.is-flash')).toContainText('Mình chốt phát hành bản 2.0'); await tab(page, 'enhanced');
  await expect(page.locator('.t-line.is-flash')).toHaveCount(0); await page.locator('.enhanced .t-seek').click(); await expect(page.locator('#transcript-list .t-line.is-flash')).toHaveAttribute('data-i', '1');
});

test('mọi người khác là một người nói: "Người bên kia", một màu', async ({ page }) => {
  await openNote(page, meeting({ attendees: ['me'], speakers: { spk2: 'Người bên kia' }, transcript: transcript().map(([w, x, a, b]) => [w === 'me' ? 'me' : 'spk2', x, a, b]) }));
  expect(await page.locator('#strip-box .strip-wave path').evaluateAll(a => a.map(x => x.getAttribute('data-v')).filter(v => v !== 'dot').sort())).toEqual(['me', 'them']); await expect(page.locator('.strip-name', { hasText: 'Người bên kia' }).first()).toBeVisible();
});

test('#349: việc giao cho người ngoài cuộc họp hiện đúng tên, không hiện "Bạn"', async ({ page }) => {
  await openNote(page, meeting({ enhanced: enh({ actions: [{ text: 'Gửi hợp đồng', owner: 'me', otherOwner: 'Carlos Vega', done: false }, { text: 'Đặt phòng', owner: 'me', noOwner: true, done: false }, { text: 'Gửi báo giá', owner: 'me', done: false }] }) }));
  await expect(page.locator('.task-name')).toHaveText(['Carlos Vega', 'Bạn', 'Chưa giao']);
});

test('nền tối: mọi tên trên vùng màu đọc được (tương phản từ 4,5), chữ lời thoại không có chấm giấy phía sau', async ({ page }) => {
  for (const theme of ['light', 'dark'] as const) {
    await openNote(page, meeting(), { theme });
    const low = await page.evaluate(() => {
      const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!; const rgb = (s: string) => { c.clearRect(0, 0, 1, 1); c.fillStyle = s; c.fillRect(0, 0, 1, 1); return [...c.getImageData(0, 0, 1, 1).data].slice(0, 3); };
      const lum = (s: string) => { const [r, g, b] = rgb(s).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!; };
      const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x! + 0.05) / (y! + 0.05); };
      const box = document.querySelector('.is-meet')!; const probe = document.createElement('i'); probe.style.transition = 'none'; box.append(probe); const cs = getComputedStyle(probe); const ink = getComputedStyle(document.querySelector('.strip-name')!).color; const paper = getComputedStyle(document.querySelector('#transcript-list .od-field')!).backgroundColor;
      const out: string[] = [];
      for (const v of ['none', 'me', 'them', '2', '3', '4', '5', '6']) { probe.dataset.v = v; probe.style.color = 'var(--v)'; const area = cs.color; if (ratio(ink, area) < 4.5) out.push(`chữ/${v} ${ratio(ink, area)}`);
        if (v !== 'none') { probe.style.color = 'var(--vl)'; const line = cs.color; if (ratio(line, area) < 3.4) out.push(`nét/vùng ${v} ${ratio(line, area)}`); if (ratio(line, paper) < 4.4) out.push(`nét/giấy ${v} ${ratio(line, paper)}`); } }
      if (paper === 'rgba(0, 0, 0, 0)') out.push('chữ lời thoại không có nền');
      for (const q of ['.is-meet > .editor-head', '.strip-in > .strip-total', '.is-meet .pane-side > .pane-head h2']) if (getComputedStyle(document.querySelector(q)!).backgroundColor === 'rgba(0, 0, 0, 0)') out.push(q + ' không có nền'); return out;
    });
    expect(low, theme).toEqual([]);
  }
});

test('dải biểu tượng: có trên ghi chú cuộc họp, không có ở màn khác và ghi chú gõ tay', async ({ page }) => {
  const typed = { ...meeting({ id: 'n-typed', title: 'Gõ tay', transcript: [], enhanced: null, marks: [] }) }; delete typed.audio;
  await openNote(page, meeting(), { notes: [meeting(), typed] }); await expect(page.locator('#sidebar .rail-btn').first()).toBeVisible(); expect((await page.locator('#sidebar').boundingBox())!.width).toBe(72);
  for (const h of ['#/notes', '#/note/n-typed']) { await page.goto('/' + h); await expect(page.locator('html')).not.toHaveClass(/is-note-rail/); await expect(page.locator('#sidebar .rail-btn')).toHaveCount(0); await expect(page.locator('#strip')).toHaveCount(0); }
  await page.goto('/' + HASH); await expect(page.locator('html')).toHaveClass(/is-note-rail/); expect(ID).toBeTruthy();
});

for (const theme of ['light', 'dark'] as const) for (const width of [1280, 360]) test(`axe trên ghi chú đủ cờ, ngôi sao, ảnh, thanh mỏng (${theme}, ${width})`, async ({ page }) => {
  await page.setViewportSize({ width, height: 820 }); await openNote(page, meeting({ shots: [{ id: 's1', t: 300 }] }), { theme }); await soundReady(page); await page.addScriptTag({ path: createRequire(import.meta.url).resolve('axe-core/axe.min.js') });
  const run = () => page.evaluate(async () => { const r = await (window as any).axe.run(document, { resultTypes: ['violations'] }); return r.violations.map((v: any) => `${v.impact} ${v.id}: ${v.nodes.map((n: any) => n.target.join(' ')).join(', ')}`); });
  await flag(page, 2).click(); await page.waitForTimeout(300); expect(await run()).toEqual([]);
  if (width > 767) await page.locator('.main').evaluate(m => { m.scrollTop = 400; }); else await page.evaluate(() => scrollTo(0, 500)); await expect(page.locator('#strip-bar')).toBeVisible(); expect(await run()).toEqual([]);
});

test('đi bằng phím tới cờ và nút phát: vòng focus nằm ngoài nền đặc của nút', async ({ page }) => {
  await openNote(page); await soundReady(page);
  for (const q of ['.strip-play', '.strip-flag']) { await page.locator(q).first().focus(); await page.keyboard.press('Shift+Tab'); await page.keyboard.press('Tab'); await expect(page.locator(q).first()).toBeFocused(); expect(await page.locator(q).first().evaluate(e => { const s = getComputedStyle(e); return [s.outlineStyle !== 'none', parseFloat(s.outlineOffset) >= 0]; }), q).toEqual([true, true]); }
});
