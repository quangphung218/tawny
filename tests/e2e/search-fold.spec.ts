import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

/* #74: tìm không dấu ở màn Ghi chú và ⌘K, đoạn trích chỗ khớp, mở kết quả thì đến dòng lời thoại khớp. Dữ liệu mẫu tiếng Việt. */
const STORE_KEY = 'tawny-v1';
test.use({ viewport: { width: 1280, height: 820 } });

async function openApp(page: Page, hash: string) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  // SpeechRecognition.available({ processLocally }) làm renderer Chromium headless crash (xem parity.spec.ts).
  await page.addInitScript(() => {
    const w = window as any;
    for (const C of [w.SpeechRecognition, w.webkitSpeechRecognition]) if (C) Object.defineProperty(C, 'available', { value: undefined, configurable: true });
  });
  // App cài mới dùng dữ liệu mẫu English. Bộ dữ liệu mẫu tiếng Việt: để prototype (cùng origin) ghi kho như người dùng cũ,
  // giao diện tiếng Việt, rồi app nạp và nâng cấp kho đó (như seedVietnamese của parity.spec.ts)
  // Phông Google của prototype: không tải (chạy được khi mất mạng)
  await page.route(/fonts\.(googleapis|gstatic)\.com/, r => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  await page.route('**/__spec__/index.html', r => r.fulfill({ contentType: 'text/html; charset=utf-8', body: readFileSync('docs/spec/index.html', 'utf8') }));
  await page.goto('/__spec__/index.html#/home');
  await page.waitForFunction(k => !!localStorage.getItem(k), STORE_KEY);
  await page.evaluate(k => { const s = JSON.parse(localStorage.getItem(k)!); s.settings.onboarded = true; s.settings.uiLang = 'vi'; localStorage.setItem(k, JSON.stringify(s)); }, STORE_KEY);
  await page.goto('/' + hash); await page.reload();
  await page.locator('#view .screen').first().waitFor();
}

test('Ghi chú: "phong van" tìm được "Phỏng vấn Frontend – Lan Anh", "phỏng vấn" vẫn khớp', async ({ page }) => {
  await openApp(page, '#/notes');
  const search = page.locator('#notes-search');
  for (const q of ['phong van', 'phỏng vấn']) {
    await search.fill(q);
    await expect(page.locator('#view .note-row')).toHaveCount(1);
    await expect(page.locator('#view .note-row strong')).toHaveText('Phỏng vấn Frontend – Lan Anh');
    await expect(page.locator('#view .note-row strong mark')).toHaveText('Phỏng vấn');
  }
});

test('⌘K: "phong van" ra ghi chú Phỏng vấn, không báo Không tìm thấy', async ({ page }) => {
  await openApp(page, '#/home');
  await page.keyboard.press('ControlOrMeta+k');
  await page.locator('#palette-input').fill('phong van');
  await expect(page.locator('.palette-empty')).toHaveCount(0);
  await expect(page.locator('.palette-item strong', { hasText: 'Phỏng vấn Frontend – Lan Anh' })).toBeVisible();
});

test('khớp chỉ trong lời thoại: đoạn trích có mốc giờ và chữ tô đậm; mở thì focus dòng lời thoại khớp', async ({ page }) => {
  await openApp(page, '#/notes');
  await page.locator('#notes-search').fill('chay thu tren may');
  const row = page.locator('#view .note-row');
  await expect(row).toHaveCount(1);
  await expect(row.locator('strong').first()).toHaveText('Standup nhóm sản phẩm');
  await expect(row.locator('.search-field')).toHaveText('Lời thoại');
  await expect(row.locator('.search-time')).toHaveText(/^\d{2}:\d{2}$/);
  await expect(row.locator('.search-snippet mark')).toHaveText('chạy thử trên máy');
  await row.click();
  await expect(page.locator('#note-title-input')).toHaveValue('Standup nhóm sản phẩm');
  // Địa chỉ bỏ ?q, dòng khớp có focus, nằm trong khung nhìn và tô đậm chữ khớp
  await expect(page).toHaveURL(/#\/note\/n-standup-0210$/);
  const line = page.locator('#transcript-list .t-line:focus');
  await expect(line).toHaveCount(1);
  await expect(line.locator('mark')).toHaveText('chạy thử trên máy');
  await expect(line).toBeInViewport();
  // Rời ghi chú rồi mở lại không qua tìm: không còn tô đậm
  await page.goto('/#/notes');
  await page.goto('/#/note/n-standup-0210');
  await expect(page.locator('#transcript-list mark')).toHaveCount(0);
});

test('⌘K: mở ghi chú khớp trong lời thoại thì focus dòng khớp', async ({ page }) => {
  await openApp(page, '#/home');
  await page.keyboard.press('ControlOrMeta+k');
  await page.locator('#palette-input').fill('chay thu tren may');
  const item = page.locator('.palette-item', { hasText: 'Standup nhóm sản phẩm' });
  await expect(item).toContainText('Lời thoại');
  await item.click();
  await expect(page.locator('#transcript-list .t-line:focus mark')).toHaveText('chạy thử trên máy');
});

/* #395: kết quả nằm ở phần nào thì mở đúng tab đó, chữ khớp trong tầm nhìn. Ghi chú dài để chữ khớp nằm ngoài màn hình đầu tiên. */
const LONG = (word: string) => Array.from({ length: 120 }, (_, i) => (i === 95 ? `Ứng viên nói: ${word}` : `Dòng ghi chú thứ ${i}, câu hỏi về kinh nghiệm`)).join('\n');
async function openLong(page: Page, hash: string) {
  await openApp(page, '#/home');
  await page.evaluate(([k, raw]) => {
    const s = JSON.parse(localStorage.getItem(k)!); const lines = (w: string) => Array.from({ length: 60 }, (_, i) => (i === 50 ? `Đã nhắc tới ${w}` : `Ý chi tiết thứ ${i} của buổi phỏng vấn, ghi lại để đọc sau`));
    s.notes.unshift({ ...s.notes[0], id: 'n-long', title: 'Phỏng vấn dài', raw, tags: [], attendees: ['me'], transcript: [['me', 'Chào bạn, khoảng 28 triệu nhé', 0]], enhanced: { summary: 'Ứng viên phù hợp', points: lines('trợ cấp ăn trưa'), decisions: [], questions: [], actions: [] } });
    localStorage.setItem(k, JSON.stringify(s));
  }, [STORE_KEY, LONG('mức lương 28 triệu')] as const);
  await page.goto('/' + hash); await page.reload(); await page.locator('#view .screen').first().waitFor();
}
/** Vị trí trên màn hình của 8 chữ trước con trỏ trong ô ghi chú ("28 triệu"): đo bằng một khối có cùng chữ và kiểu chữ */
const selectionBox = (page: Page) => page.locator('#notes-area').evaluate((el: HTMLTextAreaElement) => {
  const cs = getComputedStyle(el); const box = document.createElement('div'); const r = el.getBoundingClientRect();
  for (const p of ['font', 'letterSpacing', 'lineHeight', 'padding', 'border', 'boxSizing'] as const) box.style[p] = cs[p];
  Object.assign(box.style, { position: 'fixed', left: '0', top: '0', width: `${el.offsetWidth}px`, whiteSpace: 'pre-wrap', overflowWrap: 'break-word', visibility: 'hidden' });
  const mark = document.createElement('span'); mark.textContent = el.value.slice(el.selectionEnd - 8, el.selectionEnd); box.append(el.value.slice(0, el.selectionEnd - 8), mark); document.body.append(box);
  const y = mark.getBoundingClientRect().top - box.getBoundingClientRect().top; box.remove();
  const top = r.top - el.scrollTop + y; const x = r.left + 40; const hit = document.elementFromPoint(x, top + 8);
  return { text: mark.textContent, top, seen: hit === el, height: innerHeight };
});
const viaPalette = async (page: Page, q: string) => { await page.keyboard.press('ControlOrMeta+k'); await page.locator('#palette-input').fill(q); await page.locator('.palette-item', { hasText: 'Phỏng vấn dài' }).first().click(); };
const viaNotes = async (page: Page, q: string) => { await page.goto('/#/notes'); await page.locator('#notes-search').fill(q); const row = page.locator('#view .note-row.has-hit', { hasText: 'Phỏng vấn dài' }); await row.click(); };

for (const [size, width] of [['rộng', 1280], ['hẹp', 420]] as const) for (const [from, open] of [['⌘K', viaPalette], ['màn Ghi chú', viaNotes]] as const) {
  test(`${from}, cửa sổ ${size}: khớp ở Ghi chú của tôi mở tab đó, chữ khớp trong tầm nhìn; gõ tiếp không mất chữ`, async ({ page }) => {
    await page.setViewportSize({ width, height: 820 }); await openLong(page, '#/home'); await open(page, '28 triệu');
    const area = page.locator('#notes-area'); await expect(area).toBeVisible(); await expect(area).toBeFocused();
    const at = await selectionBox(page); expect(at.text).toBe('28 triệu'); expect(at.seen, JSON.stringify(at)).toBe(true);
    await page.screenshot({ path: test.info().outputPath('mine.png') });
    await page.keyboard.type('!'); expect(await area.inputValue()).toContain('Ứng viên nói: mức lương 28 triệu!');
  });
  test(`${from}, cửa sổ ${size}: khớp ở biên bản mở tab đó, mục khớp trong tầm nhìn và được tô`, async ({ page }) => {
    await page.setViewportSize({ width, height: 820 }); await openLong(page, '#/home'); await open(page, 'tro cap an trua');
    const item = page.locator('.enhanced [data-enh="points"]', { hasText: 'trợ cấp ăn trưa' }); await expect(item).toBeInViewport();
    expect(await page.evaluate(() => [...(CSS.highlights.get('found') || [])].map(r => String(r)))).toContain('trợ cấp ăn trưa');
    await page.screenshot({ path: test.info().outputPath('minutes.png') });
    await page.goto('/#/home'); await expect.poll(() => page.evaluate(() => CSS.highlights.has('found'))).toBe(false);
  });
}

/* #401: bấm hàng cuối khi đang đứng ở ô tìm của màn Ghi chú, có lọc nhãn */
test('⌘K: "Tất cả N kết quả" mở màn Ghi chú với cùng từ khoá và đủ số kết quả', async ({ page }) => {
  await openApp(page, '#/notes'); await page.locator('#notes-search').fill('xyz'); await expect(page.locator('#view .note-row')).toHaveCount(0);
  await page.keyboard.press('ControlOrMeta+k'); await page.locator('#palette-input').fill('nh');
  const all = page.locator('.palette-item', { hasText: /Tất cả \d+ kết quả/ }); await expect(all).toBeVisible(); const n = Number(/\d+/.exec((await all.textContent())!)![0]); expect(n).toBeGreaterThan(6);
  await page.screenshot({ path: test.info().outputPath('palette.png') });
  await all.click(); await expect(page.locator('#notes-search')).toHaveValue('nh'); await expect(page.locator('#view .note-row')).toHaveCount(n);
});
