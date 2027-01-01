import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';
import { openApp, openNote, STORE_KEY } from '../ai/helpers';
import { openSide } from '../side-tab';
import { countWork } from '../work';

/* #350: Gửi biên bản. Phần sáng trong ghi chú đúng bằng phần trong file; số lần bấm; bàn phím; VoiceOver; giảm chuyển động; tốc độ mở menu.
   PDF thật của bản desktop: electron/share-pdf.spec.ts. */
const AXE = createRequire(import.meta.url).resolve('axe-core/axe.min.js');
const ID = 'n-send'; const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
/** Mỗi phần có chữ riêng, không trùng nhau, để biết nó có trong file hay không */
const NOTE = {
  id: ID, title: 'Họp ngân sách', date: '2026-10-02', start: '09:00', end: '', calendar: false, attendees: ['me', 'Nguyễn Lan'], folder: '', tags: ['nhãn-mật'], template: 'general', duration: 1,
  raw: 'Dòng riêng tư của tôi\n![ảnh bảng](media:m-1)', speakers: { spk2: 'Chị Hà' }, transcript: [['me', 'Lời thoại một', 2], ['spk2', 'Lời thoại hai', 9]], tsource: 'whisper-local', shots: [{ id: 'm-2', t: 12 }],
  enhanced: { summary: 'Chốt phương án hai.', points: ['Điểm thứ nhất'], decisions: ['Quyết định một'], actions: [{ text: 'Đặt phòng', owner: 'me', noOwner: true, done: false }, { text: 'Gửi báo giá', owner: 'Nguyễn Lan', done: false }], questions: [] },
};
async function seed(page: Page, over: Record<string, unknown> = {}, folder = true) {
  await openApp(page);
  await page.evaluate(async ({ note, key, folder, png }) => {
    const blob = new Blob([Uint8Array.from(atob(png), c => c.charCodeAt(0))], { type: 'image/png' });
    const s = JSON.parse(localStorage.getItem(key)!); if (folder) note.folder = s.folders[0].id;
    s.notes.unshift(note); localStorage.setItem(key, JSON.stringify(s));
    (window as any).__png = blob;
  }, { note: { ...NOTE, ...over } as any, key: STORE_KEY, folder, png: PNG });
  await page.reload();
  await openNote(page, ID);
}
const send = (page: Page) => page.locator('.toolbar [data-action="open-share"]');
const menu = (page: Page) => page.locator('.menu[data-level="0"]');
const panel = (page: Page) => page.locator('#send-panel');
const sw = (page: Page, name: string) => panel(page).locator(`[name="${name}"]`);
const flip = (page: Page, name: string) => panel(page).locator('label.switch', { has: page.locator(`[name="${name}"]`) }).click();
const openParts = async (page: Page) => { await send(page).click(); await page.getByRole('menuitem', { name: 'Choose the parts…' }).click(); await expect(panel(page)).toBeVisible(); };
/** Ghi chú có biên bản mở ở tab Biên bản (#351): sang tab Ghi chú của tôi */
const mine = async (page: Page) => { await page.locator('.mt-tabs [data-value="mine"]').click(); await expect(page.locator('#notes-area')).toBeVisible(); };
/** Chữ đang sáng và chữ đang mờ trong ghi chú: tính opacity thật của mọi lớp cha, không đọc data-send. Lời thoại và Biên bản là hai tab (#394): cho cả hai hiện ra trong lúc đo */
const seen = (page: Page) => page.evaluate(async () => {
  const both = document.createElement('style'); both.textContent = '.editor-grid > .pane { display: block !important; }'; document.head.append(both);
  await Promise.all(document.getAnimations().map(a => a.finished.catch(() => {})));
  const out = { lit: '', dim: '' }; const walk = document.createTreeWalker(document.querySelector('#view .editor')!, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const el = (n.nodeType === 3 ? n.parentElement : n) as HTMLElement; const s = n.nodeType === 3 ? n.nodeValue! : (el as HTMLInputElement).id === 'note-title-input' ? (el as HTMLInputElement).value : el.dataset.mediaId ? `[${el.dataset.mediaId}]` : '';
    if (!s.trim() || !el.getClientRects().length || el.closest('.toolbar, .sr-only')) continue;
    let o = 1; for (let e: HTMLElement | null = el; e; e = e.parentElement) o *= Number(getComputedStyle(e).opacity);
    if (o > .99) out.lit += s + '\n'; else out.dim += s + '\n';
  }
  both.remove(); return out;
});
const save = async (page: Page, click: () => Promise<void>) => { const [dl] = await Promise.all([page.waitForEvent('download'), click()]); return { name: dl.suggestedFilename(), html: readFileSync((await dl.path())!, 'utf8') }; };

test('trang web sau hai lần bấm; phần sáng trong ghi chú là phần trong file, phần mờ thì không', async ({ page }) => {
  await seed(page); await mine(page); // đang ở Ghi chú của tôi
  await send(page).click();
  const s = await seen(page);
  const { name, html } = await save(page, () => page.getByRole('menuitem', { name: 'Web page', exact: true }).click());
  expect(name).toBe('hop-ngan-sach.html');
  for (const x of ['Họp ngân sách', 'Chốt phương án hai.', 'Điểm thứ nhất', 'Quyết định một', 'Đặt phòng', 'Gửi báo giá']) { expect(s.lit, x).toContain(x); expect(html, x).toContain(x); }
  for (const x of ['nhãn-mật', 'Lời thoại một']) { expect(s.dim, x).toContain(x); expect(s.lit, x).not.toContain(x); expect(html, x).not.toContain(x); }
  expect(html).not.toContain('Dòng riêng tư của tôi');
  // Hai việc ở hai nhóm: người dự, rồi Chưa giao (trang theo ngôn ngữ biên bản)
  const groups = await page.evaluate(h => [...new DOMParser().parseFromString(h, 'text/html').querySelectorAll('.group')].map(g => [g.querySelector('h3')!.textContent, g.querySelector('li')!.firstElementChild!.textContent]), html);
  expect(groups).toEqual([['Nguyễn Lan', 'Gửi báo giá'], ['Chưa giao', 'Đặt phòng']]);
  await expect(page.locator('#modal-root')).toBeEmpty(); await expect(menu(page)).toHaveCount(0);
});

test('bảng Chọn phần đưa vào: bật tắt từng phần thì vùng sáng đổi ngay và khớp với file', async ({ page }) => {
  await seed(page);
  const MARKS: Record<string, string> = { summary: 'Chốt phương án hai.', transcript: 'Lời thoại một', notes: 'Dòng riêng tư của tôi', filed: 'nhãn-mật' };
  for (const on of [['summary', 'notes'], ['transcript', 'filed'], [], ['summary', 'transcript', 'notes', 'filed']]) {
    await openParts(page);
    for (const k of Object.keys(MARKS)) if ((await sw(page, k).isChecked()) !== on.includes(k)) await flip(page, k);
    const s = await seen(page);
    const { html } = await save(page, () => panel(page).locator('[data-save="html"]').click());
    for (const [k, mark] of Object.entries(MARKS)) { expect(s.lit.includes(mark), `${k} sáng, bật: ${on}`).toBe(on.includes(k)); expect(html.includes(mark), `${k} trong file, bật: ${on}`).toBe(on.includes(k)); }
    await expect(panel(page)).toHaveCount(0); await expect(page.locator('html')).not.toHaveAttribute('data-send');
  }
});

test('VoiceOver: tên menu kê đúng các mục có nội dung; menu và bảng không có lỗi axe', async ({ page }) => {
  await seed(page);
  await send(page).click();
  await expect(page.getByRole('menu', { name: 'Send minutes, with: decided, who does what, summary, details', exact: true })).toBeVisible();
  await page.addScriptTag({ path: AXE });
  const axe = (sel: string) => page.evaluate(async sel => { await Promise.all(document.getAnimations().map(a => a.finished.catch(() => {}))); return (await (window as any).axe.run(sel, { resultTypes: ['violations'] })).violations.map((v: any) => v.id + ' ' + v.nodes[0].html); }, sel);
  expect(await axe('.menu')).toEqual([]);
  await page.getByRole('menuitem', { name: 'Choose the parts…' }).click();
  await expect(page.getByRole('dialog', { name: 'Choose the parts' })).toBeVisible();
  expect(await axe('#send-panel')).toEqual([]);
});

test('chỉ dùng bàn phím: mở, chọn phần, Tab đi vòng trong bảng, Esc đóng, về tab cũ, focus về nút', async ({ page }) => {
  await seed(page); await mine(page);
  await send(page).focus(); await page.keyboard.press('Enter');
  await expect(page.getByRole('menuitem', { name: 'Web page', exact: true })).toBeFocused();
  await expect(page.locator('.enhanced')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(send(page)).toBeFocused(); await expect(page.locator('#notes-area')).toBeVisible(); await expect(page.locator('html')).not.toHaveAttribute('data-send');

  await page.keyboard.press('Enter'); await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter');
  await expect(sw(page, 'summary')).toBeFocused();
  await expect(send(page)).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Space'); await expect(sw(page, 'summary')).not.toBeChecked(); expect((await seen(page)).lit).not.toContain('Chốt phương án hai.');
  await page.keyboard.press('Shift+Tab'); await expect(panel(page).locator('[data-save="html"]')).toBeFocused();
  await page.keyboard.press('Tab'); await expect(sw(page, 'summary')).toBeFocused();
  // Phím một chữ là phím tắt của app (R ghi âm, N ghi chú mới): trong bảng không chạy
  for (const k of ['r', 'n', 'c']) await page.keyboard.press(k);
  await expect(panel(page)).toBeVisible(); await expect(page.locator('#modal-root')).toBeEmpty(); expect(page.url()).toContain(ID);
  await page.keyboard.press('Escape');
  await expect(panel(page)).toHaveCount(0); await expect(send(page)).toBeFocused(); await expect(page.locator('#notes-area')).toBeVisible();
});

test('mở menu rồi Esc: ⌘Z vẫn bỏ chữ vừa gõ, con trỏ và chỗ cuộn của ô ghi chú không đổi', async ({ page }) => {
  await seed(page, { raw: Array.from({ length: 120 }, (_, i) => `Dòng ${i}`).join('\n'), shots: [] });
  await mine(page); const area = page.locator('#notes-area'); await area.click(); await area.evaluate((el: HTMLTextAreaElement) => { el.setSelectionRange(el.value.length, el.value.length); });
  const before = await area.inputValue(); await page.keyboard.type(' them');
  await page.evaluate(() => { document.querySelector('.main')!.scrollTop = 12; }); // #351: cả trang cuộn; muốn bấm Gửi biên bản thì đầu trang phải đang thấy
  const at = () => area.evaluate((el: HTMLTextAreaElement) => [el.scrollTop + document.querySelector('.main')!.scrollTop, el.selectionStart, scrollY]); const was = await at(); expect(was[0] + was[2]).toBeGreaterThan(0);
  const open = () => send(page).evaluate((b: HTMLElement) => { b.focus({ preventScroll: true }); b.click(); }); // không dùng chuột của Playwright: nó tự cuộn trang trước khi bấm
  for (const how of ['menu', 'panel']) {
    await expect(menu(page)).toHaveCount(0); await open(); await expect(menu(page)).toBeVisible(); if (how === 'panel') { await page.getByRole('menuitem', { name: 'Choose the parts…' }).click(); await expect(panel(page)).toBeVisible(); }
    await expect(area).toBeHidden(); await page.keyboard.press('Escape'); await expect(area).toBeVisible(); expect(await at(), how).toEqual(was);
  }
  await area.focus(); await page.keyboard.press('ControlOrMeta+z'); expect(await area.inputValue()).toBe(before);
});

test('bấm ra ngoài: đóng, hết mờ, không mở lại; bấm lại nút: đóng', async ({ page }) => {
  await seed(page);
  for (const open of [async () => { await send(page).click(); await expect(menu(page)).toBeVisible(); }, () => openParts(page)]) {
    await open(); await send(page).click(); await expect(menu(page)).toHaveCount(0); await expect(panel(page)).toHaveCount(0); await expect(page.locator('html')).not.toHaveAttribute('data-send');
    await page.waitForTimeout(450); // hạn chặn cú bấm lại của overlays/menu.ts
    await open(); await page.mouse.click(700, 700); await expect(menu(page)).toHaveCount(0); await expect(panel(page)).toHaveCount(0); await expect(page.locator('html')).not.toHaveAttribute('data-send');
  }
});

test('đổi màn khi bảng đang mở: bảng đóng, màn mới không mờ', async ({ page }) => {
  await seed(page); await openParts(page);
  await page.evaluate(() => { location.hash = '#/tasks'; });
  await expect(page.locator('#view h1')).toBeVisible(); await expect(panel(page)).toHaveCount(0); await expect(page.locator('html')).not.toHaveAttribute('data-send');
  expect(await page.locator('#sidebar').evaluate(el => getComputedStyle(el).opacity)).toBe('1');
});

test('bật Lời thoại khi Hỏi đáp đang mở, và ở cửa sổ 360 px: lời thoại hiện ra và sáng; đóng thì trở lại như cũ', async ({ page }) => {
  await seed(page); await openSide(page);
  await page.locator('[data-action="toggle-chat"]:visible').first().click(); await expect(page.locator('.chat-panel')).toBeVisible();
  await openParts(page); await flip(page, 'transcript');
  await expect(page.locator('#transcript-list')).toBeVisible(); expect((await seen(page)).lit).toContain('Lời thoại một');
  await page.keyboard.press('Escape'); await expect(page.locator('.chat-panel')).toBeVisible();
  await page.locator('[data-action="toggle-chat"]:visible').first().click();

  await page.setViewportSize({ width: 360, height: 740 }); await page.locator('[data-action="mt-tab"][data-value="mine"]').click();
  await openParts(page); await expect(page.locator('.enhanced')).toBeVisible(); await flip(page, 'transcript');
  await expect(page.locator('#transcript-list')).toBeVisible(); expect((await seen(page)).lit).toContain('Lời thoại một');
  const top = await page.locator('#transcript-body').evaluate(el => el.getBoundingClientRect().top); expect(top).toBeLessThan((await panel(page).boundingBox())!.y);
  await page.keyboard.press('Escape'); await expect(page.locator('#notes-area')).toBeVisible();
});

test('giảm chuyển động: không có hiệu ứng khi mờ đi', async ({ page }) => {
  await seed(page); const running = () => page.evaluate(() => document.getAnimations().filter(a => (a as CSSAnimation).animationName === 'send-dim').length);
  await send(page).click(); expect(await running()).toBeGreaterThan(0); await page.keyboard.press('Escape'); await expect(menu(page)).toHaveCount(0);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  // Menu ở đúng chỗ ngay khung hình đầu
  const [x, left] = await page.evaluate(() => { document.querySelector<HTMLElement>('.toolbar [data-action="open-share"]')!.click(); const m = document.querySelector<HTMLElement>('.menu')!; return [getComputedStyle(m).left, m.style.left]; });
  expect(x).toBe(left); expect(await running()).toBe(0); expect((await seen(page)).dim).toContain('Lời thoại một');
});

/** Lời thoại của cuộc họp hai giờ */
const TALK = Array.from({ length: 2400 }, (_, i) => [i % 2 ? 'spk2' : 'me', `Câu ${i}: phần này bàn về kế hoạch phát hành và việc của từng người trong tuần tới.`, i * 3]);
test('cuộc họp hai giờ: mở menu không dựng trang chia sẻ từ 2.400 dòng lời thoại', async ({ page }) => {
  await seed(page, { transcript: TALK }); await mine(page); const work = await countWork(page);
  await send(page).click(); await expect(menu(page)).toBeVisible(); expect(await page.evaluate(() => document.documentElement.dataset.send)).toBeTruthy();
  const n = await work.take(); console.log(`send menu 2h: ${n} calls`); // Đo được khoảng 353.000 (240 dòng: 153.000)
  expect(n).toBeGreaterThan(1000); expect(n).toBeLessThan(450_000);
});
test('cuộc họp hai giờ: menu mở dưới 100 ms, kể từ tab Ghi chú của tôi', { tag: '@perf' }, async ({ page }) => {
  await seed(page, { transcript: TALK });
  await mine(page); const times: number[] = [];
  for (let i = 0; i < 9; i++) {
    await expect(page.locator('#notes-area')).toBeVisible();
    // Từ lúc bấm tới khung hình đầu có menu và vùng sáng
    times.push(await page.evaluate(() => new Promise<number>(res => { const b = document.querySelector<HTMLElement>('.toolbar [data-action="open-share"]')!; const t0 = performance.now(); b.click(); requestAnimationFrame(() => { const c = new MessageChannel(); c.port1.onmessage = () => { res(document.querySelector('.menu') && document.documentElement.dataset.send ? performance.now() - t0 : NaN); }; c.port2.postMessage(0); }); })));
    await page.keyboard.press('Escape'); await expect(menu(page)).toHaveCount(0);
  }
  times.sort((a, b) => a - b); console.log(`send menu 2h: median ${times[4].toFixed(0)} ms, max ${times[8].toFixed(0)} ms`);
  expect(times[4]).toBeLessThan(100);
});

test('cửa sổ 360 px: menu con File khác không đè lên mục mở nó, bấm chuột mở đúng', async ({ page }) => {
  await seed(page); await page.setViewportSize({ width: 360, height: 740 });
  await send(page).click(); const it = page.getByRole('menuitem', { name: 'Other files' }); await it.click();
  const sub = page.locator('.menu[data-level="1"]'); await expect(sub).toBeVisible(); const a = (await it.boundingBox())!; const b = (await sub.boundingBox())!;
  expect(b.y >= a.y + a.height || b.y + b.height <= a.y, JSON.stringify([a, b])).toBe(true); expect(b.x).toBeGreaterThanOrEqual(0); expect(b.x + b.width).toBeLessThanOrEqual(360); expect(b.y + b.height).toBeLessThanOrEqual(740);
});

for (const width of [1280, 900]) test(`${width} px: bảng không che dòng ngày giờ và nhãn; trang cuộn tới Ghi chú của tôi thì bảng vẫn trong cửa sổ`, async ({ page }) => {
  await seed(page, { enhanced: { ...NOTE.enhanced, points: Array.from({ length: 60 }, (_, i) => `Điểm ${i}`) } }); await page.setViewportSize({ width, height: 800 });
  await openParts(page); const p = (await panel(page).boundingBox())!;
  for (const part of ['people', 'tags']) { const b = (await page.locator(`.meta-row [data-part="${part}"]`).first().boundingBox())!; expect(b.y + b.height, part).toBeLessThanOrEqual(p.y); }
  await flip(page, 'notes'); await expect(page.locator('.send-extra [data-part="notes"]')).toBeInViewport();
  await expect(panel(page)).toBeInViewport({ ratio: 1 }); await flip(page, 'summary');
});

/** PDF giả của bản desktop, xong khi gọi __pdfDone() */
const slowPdf = (page: Page) => page.evaluate(() => { (window as any).tawny = { sharePdf: () => new Promise(r => { (window as any).__pdfDone = () => r(new Uint8Array([37, 80, 68, 70])); }) }; });
test('bấm ra ngoài khi đang tạo PDF: bảng đóng, file vẫn được lưu; Esc thì huỷ', async ({ page }) => {
  await seed(page); await slowPdf(page); let files = 0; page.on('download', () => { files++; }); const start = async () => { await openParts(page); await panel(page).locator('[data-save="pdf"]').click(); await page.waitForFunction(() => !!(window as any).__pdfDone); };
  const done = () => page.evaluate(() => { (window as any).__pdfDone(); delete (window as any).__pdfDone; });
  await start(); await page.mouse.click(5, 5); await expect(panel(page)).toHaveCount(0); expect(files).toBe(0);
  const dl = page.waitForEvent('download'); await done(); expect((await dl).suggestedFilename()).toMatch(/\.pdf$/); expect(files).toBe(1);
  await start(); await page.keyboard.press('Escape'); await expect(panel(page)).toHaveCount(0); await done(); await page.waitForTimeout(300); expect(files).toBe(1);
});
for (const height of [740, 560]) test(`360×${height}: bật Ghi chú của tôi thì phần đó hiện ở trên bảng; đóng bảng thì hết khoảng trống`, async ({ page }) => {
  await seed(page); await page.setViewportSize({ width: 360, height }); await openParts(page); await flip(page, 'notes');
  const notes = (await page.locator('#view [data-part="notes"]').boundingBox())!; const top = (await panel(page).boundingBox())!.y; expect(notes.y).toBeGreaterThanOrEqual(0); expect(Math.min(notes.y + notes.height, notes.y + 60)).toBeLessThanOrEqual(top);
  await page.keyboard.press('Escape'); await expect(panel(page)).toHaveCount(0); expect(await page.evaluate(() => document.documentElement.style.getPropertyValue('--send-pad'))).toBe('');
});
test('phím N khi con trỏ ở nút Lưu trong bảng không tạo ghi chú mới', async ({ page }) => {
  await seed(page); await openParts(page); await panel(page).locator('[data-save="html"]').focus(); const at = page.url(); await page.keyboard.press('n'); await page.waitForTimeout(150); expect(page.url()).toBe(at); await expect(panel(page)).toBeVisible();
});
