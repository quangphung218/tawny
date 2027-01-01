import { expect, test, type Page } from '@playwright/test';
import { BASE_SETTINGS, FAKE_MEDIA_ARGS, noteOf, openApp, passPrecheck, STORE_KEY, waitRecording } from './recording/helpers';

/* #352 Trang chủ: vùng màu với cuộc họp kế tiếp, đường chấm của ngày, Vừa họp xong, Việc còn mở; hỏi qua ⌘K (#188).
   openApp: giờ cố định 2026-10-02 13:45, dữ liệu mẫu, đã qua onboarding. Bảng trạng thái của vùng màu: tests/unit/home-today.test.ts;
   phép tính của đường chấm và cập nhật mỗi phút: tests/unit/home-day.test.ts. */
test.use({ permissions: ['microphone'], launchOptions: { args: FAKE_MEDIA_ARGS } });

const LONG = 'Rà soát kế hoạch phát hành quý một với nhóm khách hàng lớn An';
const note = (id: string, o: Record<string, any> = {}) => ({ id, title: 'Demo for An Phat', date: '2026-10-02', start: '09:00', end: '09:30', calendar: true, attendees: ['me', 'Tran Quoc Dung', 'Le Ha', 'Nguyen Khanh Linh'], folder: '', tags: [], template: 'general', duration: 0, raw: '', transcript: [], enhanced: null, ...o });
const sum = (decisions: string[], actions: any[] = []) => ({ summary: 'The team checked the plan. All good.', points: [], decisions, actions, questions: [] });
const act = (text: string, o: any = {}) => ({ text, owner: 'me', due: '', done: false, ...o });
const DAY = [
  note('d-early', { title: 'Standup', start: '08:45', end: '09:00', transcript: Array.from({ length: 60 }, (_, i) => [i % 3 ? 'me' : 'thu', 'we go with option two '.repeat(1 + i % 5), i * 15, i * 15 + 12]), enhanced: sum(['Release 2.4 next Tuesday']) }),
  note('d-next', { start: '13:53', end: '14:30' }), note('d-late', { title: 'Design review', start: '16:30', end: '17:00' }),
  note('d-prev', { date: '2026-09-25', start: '14:00', end: '14:30', enhanced: sum(['An Phat signs for one year, pays each quarter and renews on its own unless one side writes thirty days before the end of the term'.repeat(2)], [act('Send the price list'), act('Book the large room', { otherOwner: 'Van' }), act('Prepare the figures of last month')]) }),
];
/** Thay ghi chú bằng `notes`; js: sửa thêm trạng thái đã lưu */
async function seed(page: Page, notes: any[], calendars: any = { google: true }) {
  await page.evaluate(({ k, notes, calendars }) => { const s = JSON.parse(localStorage.getItem(k)!); s.notes = notes; s.settings.calendars = calendars; localStorage.setItem(k, JSON.stringify(s)); }, { k: STORE_KEY, notes, calendars });
  await page.reload(); await expect(page.locator('#home-title')).toBeVisible(); await page.evaluate(() => document.fonts.ready);
}
const hideDetect = (page: Page) => page.addStyleTag({ content: '#detect-root { display: none !important; }' });

for (const theme of ['light', 'dark'] as const) {
  test(`1280×820 (${theme}): cuộc họp kế tiếp, cả ngày và ít nhất 2 việc nằm trong màn đầu; đúng một nút chính`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await page.setViewportSize({ width: 1280, height: 820 });
    await openApp(page);
    for (const s of ['#home-title', '#view .home-hero .btn-primary', '#results-title', '#todo-title']) await expect(page.locator(s)).toBeInViewport({ ratio: 1 });
    const items = page.locator('#day-list a'); expect(await items.count()).toBeGreaterThan(0);
    for (const r of await items.all()) await expect(r).toBeInViewport({ ratio: 1 });
    for (const li of (await page.locator('.home-side .action-list li').all()).slice(0, 2)) await expect(li).toBeInViewport({ ratio: 1 });
    await expect(page.locator('#view .btn-primary')).toHaveCount(1);
    // Tìm một thư mục không cần bấm: thanh bên đủ chữ
    await expect(page.locator('#sidebar .folder-item').first()).toBeInViewport({ ratio: 1 });
  });
}

test('còn 8 phút: một lần bấm Ghi âm là ghi vào đúng cuộc họp đó; Trang chủ chuyển xanh và nút đưa về cuộc họp', async ({ page }) => {
  await openApp(page, { clock: 'flow', settings: BASE_SETTINGS }); await seed(page, DAY);
  await expect(page.locator('.home-hero')).toHaveClass(/is-sun/); await expect(page.locator('#home-when')).toHaveText(/^In [78] min$/);
  await page.locator('.home-hero .btn-primary').click(); await expect(page).toHaveURL(/#\/note\/d-next/);
  await passPrecheck(page); await waitRecording(page);
  await page.evaluate(() => { location.hash = '#/home'; });
  await expect(page.locator('.home-hero')).toHaveClass(/is-blue/); await expect(page.locator('#home-when')).toHaveText(/^Recording 00:\d\d$/);
  await expect(page.locator('#home-when [data-rec-timer]')).not.toHaveText('00:00');
  await page.getByRole('link', { name: 'Back to the meeting' }).click(); await expect(page).toHaveURL(/#\/note\/d-next$/);
  await page.locator('[data-action="rec-stop"]').first().click(); await expect.poll(async () => !!(await noteOf(page, 'd-next')).audio).toBe(true);
});

test('Ghi cuộc họp khác: tạo ghi chú mới, không ghi vào cuộc họp trong lịch', async ({ page }) => {
  await openApp(page, { clock: 'flow', settings: BASE_SETTINGS }); await seed(page, DAY);
  await page.getByRole('button', { name: 'Record another meeting' }).click(); await expect(page).toHaveURL(/#\/note\/n-/);
});

test('bàn phím: Ghi âm, Ghi cuộc họp khác, người dự, thẻ, ngày, kết quả, việc; mỗi chỗ có vòng focus', async ({ page }) => {
  await openApp(page); await seed(page, DAY); await hideDetect(page);
  await page.evaluate(() => document.getElementById('view')!.focus());
  const seen: string[] = [];
  for (let i = 0; i < 30; i++) {
    await page.keyboard.press('Tab');
    const at = await page.evaluate(() => { const a = document.activeElement as HTMLElement; if (!a.closest('#view')) return null; const box = a.matches('input') ? a.nextElementSibling! : a; const zone = ([['.hero-acts', 'acts'], ['.hero-meta', 'people'], ['.last-open', 'card'], ['#day-list', 'day'], ['.home-results', 'results'], ['.home-side', 'tasks']] as const).find(([s]) => a.closest(s))?.[1] || a.outerHTML.slice(0, 80); return { zone, ring: getComputedStyle(box).outlineStyle !== 'none' }; });
    if (!at) break; expect(at.ring, at.zone).toBe(true); if (seen.at(-1) !== at.zone) seen.push(at.zone);
  }
  expect(seen).toEqual(['acts', 'people', 'card', 'day', 'results', 'tasks']);
  await expect(page.locator('#day-list a').first()).toHaveAccessibleName('08:45, Standup, finished'); await expect(page.locator('#day-list svg').first()).toHaveAttribute('aria-hidden', 'true');
});

/** Các cặp chữ, nút, cú đè lên nhau trong vùng màu và đường chấm; và chữ ra ngoài cửa sổ */
const collisions = (page: Page) => page.evaluate(() => {
  const all = [...document.querySelectorAll<HTMLElement>('#home-hello, #home-when, #home-title, .hero-meta, .hero-acts > *, .last-open, #day-list a, .day-time, #day-owl, .home-h, .result, .home-side li')].filter(e => e.getClientRects().length);
  const box = (e: HTMLElement) => { const r = (e.id === 'day-owl' ? e.querySelector('.m-body') || e : e).getBoundingClientRect(); return { l: r.left + 1, r: r.right - 1, t: r.top + 1, b: r.bottom - 1 }; };
  const out: string[] = []; const name = (e: HTMLElement) => e.id || e.className || e.tagName;
  all.forEach((a, i) => { const x = box(a); if (x.l < -1 || x.r > document.documentElement.clientWidth + 1) out.push('outside ' + name(a)); for (const b of all.slice(i + 1)) { const y = box(b); if (!a.contains(b) && !b.contains(a) && x.l < y.r && y.l < x.r && x.t < y.b && y.t < x.b) out.push(`${name(a)} × ${name(b)}`); } });
  const main = document.querySelector('.main')!; if (main.scrollWidth > main.clientWidth || document.documentElement.scrollWidth > document.documentElement.clientWidth) out.push('scrolls sideways'); return out;
});
for (const width of [1280, 900, 360]) for (const at of ['08:35', '13:45', '17:50']) {
  test(`${width}px lúc ${at}, tên 60 ký tự: không chữ nào đè chữ nào, cú không che nút, không cuộn ngang`, async ({ page }) => {
    await page.setViewportSize({ width, height: 820 }); await openApp(page);
    await page.context().clock.setFixedTime(new Date(`2026-10-02T${at}:00`));
    const long = DAY.map(n => (/next|prev|early/.test(n.id) ? { ...n, title: LONG } : n));
    await seed(page, long); await hideDetect(page); expect(await collisions(page)).toEqual([]);
    // Ngày rất đông: 14 cuộc họp ngắn nữa
    await seed(page, [...long, ...Array.from({ length: 14 }, (_, i) => note('x' + i, { title: 'M' + i, start: `${9 + Math.floor(i / 2)}`.padStart(2, '0') + (i % 2 ? ':30' : ':05'), end: `${9 + Math.floor(i / 2)}`.padStart(2, '0') + (i % 2 ? ':45' : ':20') }))]);
    await hideDetect(page); expect(await collisions(page)).toEqual([]);
  });
}

test('quyết định dài: hai dòng, dừng ở cuối từ, không có dấu ba chấm, đủ chữ trong tooltip', async ({ page }) => {
  await openApp(page); await seed(page, DAY);
  const r = await page.locator('.result[href="#/note/d-prev"] .result-text').evaluate((el: HTMLElement) => ({ lines: el.clientHeight / parseFloat(getComputedStyle(el).lineHeight), cut: el.scrollHeight > el.clientHeight, dots: getComputedStyle(el).textOverflow, title: el.title === el.textContent }));
  expect(r.lines).toBeCloseTo(2, 1); expect(r).toMatchObject({ cut: true, dots: 'clip', title: true });
});

test('ghi chú chỉ có tóm tắt nhanh: câu có thể là quyết định không thành kết quả của cuộc họp (#412)', async ({ page }) => {
  const maybe = 'We agree to go with option two.'; const quick = { ...sum([maybe]), summary: `${maybe} The team looked at the booking screen.`, by: { provider: 'local', model: '', at: 1 } };
  await openApp(page); await seed(page, [note('q', { enhanced: quick }), note('q2', { start: '08:00', end: '08:30', enhanced: { ...quick, summary: maybe } }), note('ai', { start: '07:00', end: '07:30', enhanced: { ...quick, by: { provider: 'ollama', model: 'm', at: 1 } } })]);
  await expect(page.locator('.result-text')).toHaveText(['The team looked at the booking screen.', 'No minutes yet', maybe]);
});

for (const theme of ['light', 'dark'] as const) {
  test(`tương phản (${theme}): chữ trên mỗi màu nền từ 4.5, sóng và đường chấm từ 3 trên cả vùng màu và nền giấy`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' }); await openApp(page); await seed(page, DAY); await expect(page.locator('#day-list path').first()).toBeAttached();
    await page.addStyleTag({ content: '*, *::before { transition: none !important; }' }); // đang chuyển màu thì getComputedStyle trả màu cũ
    const r = await page.evaluate(() => {
      const g = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
      const lum = (c: string) => { g.clearRect(0, 0, 1, 1); g.fillStyle = c; g.fillRect(0, 0, 1, 1); const [R, G, B] = [...g.getImageData(0, 0, 1, 1).data].map(v => { const x = v / 255; return x <= .03928 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4; }); return .2126 * R! + .7152 * G! + .0722 * B!; };
      const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return Math.round((x! + .05) / (y! + .05) * 10) / 10; };
      const css = (q: string) => getComputedStyle(document.querySelector(q)!); const hero = document.querySelector('.home-hero')!; const paper = css('.home-paper').backgroundColor; const out: Record<string, number> = {};
      for (const k of ['sun', 'blue', 'calm']) {
        hero.className = `home-hero is-${k}`; const bg = css('.home-hero').backgroundColor;
        out[`${k} title`] = ratio(css('#home-title a').color, bg); out[`${k} text`] = ratio(css('#home-hello').color, bg); out[`${k} link`] = ratio(css('.hero-acts .hero-link').color, bg);
        out[`${k} wave`] = ratio(css('#day-list path').stroke, bg); out[`${k} line`] = ratio(css('#day-list .is-open') && getComputedStyle(document.querySelector('#day-list .is-open')!, '::before').borderTopColor, bg);
      }
      out['paper wave'] = ratio(css('#day-list path').stroke, paper); out['paper line'] = ratio(getComputedStyle(document.querySelector('#day-list .is-open')!, '::before').borderTopColor, paper); out['paper time'] = ratio(css('.day-time').color, paper);
      return out;
    });
    console.log(`contrast ${theme}:`, JSON.stringify(r));
    expect(r['sun title']).not.toBe(r['calm title']);
    for (const [k, v] of Object.entries(r)) expect(v, k).toBeGreaterThanOrEqual(/wave|line/.test(k) ? 3 : 4.5);
  });
}

test('Giảm chuyển động: sang phút mới cú ở ngay chỗ mới; bình thường thì đi tới', async ({ page }) => {
  await openApp(page); await seed(page, DAY.filter(n => n.id !== 'd-next'));
  const shift = async (motion: 'reduce' | 'no-preference') => {
    await page.emulateMedia({ reducedMotion: motion });
    return page.evaluate(async () => { const owl = document.getElementById('day-owl')!; owl.classList.add('is-walking'); const s = getComputedStyle(owl); return s.transitionProperty.includes('left') && parseFloat(s.transitionDuration) > 0; });
  };
  expect(await shift('reduce')).toBe(false); expect(await shift('no-preference')).toBe(true);
});

test('đổi bề rộng cửa sổ: đường chấm vẽ lại đúng bề rộng', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 820 }); await openApp(page); await seed(page, DAY);
  // Đo trong một lần: đường chấm thay cả danh sách khi vẽ lại, nên tìm node rồi mới đo thì node đã bị gỡ
  const last = () => page.evaluate(() => { const a = document.querySelector('#day-list li:last-child')!.getBoundingClientRect(); return { width: a.width, over: a.right - document.getElementById('day-box')!.getBoundingClientRect().right }; });
  const first = await last(); expect(first.over).toBeLessThanOrEqual(0);
  await page.setViewportSize({ width: 900, height: 820 });
  await expect.poll(async () => { const x = await last(); return x.width < first.width && x.over <= 0; }).toBe(true);
});

/** 500 ghi chú cũ và một cuộc họp 2 giờ hôm nay */
async function seedBusy(page: Page) {
  const talk = Array.from({ length: 1800 }, (_, i) => [i % 3 ? 'me' : 'thu', 'we talk about the plan for the release '.repeat(1 + i % 3), i * 4, i * 4 + 3]);
  await seed(page, [note('big', { start: '09:00', end: '11:00', transcript: talk, enhanced: sum(['Go']) }), ...DAY, ...Array.from({ length: 500 }, (_, i) => note('o' + i, { title: 'Meeting ' + i, date: `2026-0${1 + i % 9}-${String(1 + i % 28).padStart(2, '0')}`, attendees: ['me', 'P' + i % 40, 'Q' + i % 25], enhanced: sum(['Decision ' + i], [act('Task ' + i)]) }))]);
}

test('500 ghi chú và một cuộc họp 2 giờ hôm nay: Trang chủ chỉ vẽ 5 kết quả và 5 việc, dưới 400 node', async ({ page }) => {
  await openApp(page); await seedBusy(page);
  await expect(page.locator('#day-list a[href="#/note/big"] path')).toBeAttached();
  await expect(page.locator('.home-results .result')).toHaveCount(5); await expect(page.locator('.home-side .action-list li')).toHaveCount(5);
  const nodes = await page.locator('#view *').count(); console.log('home nodes:', nodes); expect(nodes).toBeLessThan(400);
});

test('@perf 500 ghi chú và một cuộc họp 2 giờ hôm nay: Trang chủ mở dưới 100 ms', async ({ page }) => {
  await openApp(page); await seedBusy(page);
  const ms = await page.evaluate(async () => {
    const out: number[] = [];
    for (let i = 0; i < 5; i++) {
      location.hash = '#/settings'; await new Promise(r => setTimeout(r, 250)); const t = performance.now(); history.replaceState(null, '', '#/home'); window.dispatchEvent(new Event('hashchange'));
      document.getElementById('home-title')!.getBoundingClientRect(); out.push(performance.now() - t); await new Promise(r => setTimeout(r, 100));
    }
    return out;
  });
  console.log('home opens (ms):', ms.map(x => x.toFixed(1)).join(', ')); expect([...ms].sort((a, b) => a - b)[2]!).toBeLessThan(100);
});

test('⌘K: gõ "Tuần này đã chốt gì?" thì hàng đầu là Hỏi Tawny; Esc đóng và trả focus về chỗ cũ', async ({ page }) => {
  await openApp(page);
  const rec = page.locator('.home-hero [data-action="new-rec"]');
  await rec.focus();
  await page.keyboard.press('ControlOrMeta+KeyK');
  await expect(page.locator('#palette-input')).toBeFocused();
  await expect(page.locator('#palette-input')).toHaveAttribute('placeholder', 'Search or ask about your meetings…');
  await page.locator('#palette-input').fill('Tuần này đã chốt gì?');
  const first = page.locator('#palette-list [role="option"]').first();
  await expect(first).toContainText('Ask Tawny: Tuần này đã chốt gì?');
  await expect(first).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Escape');
  await expect(page.locator('#palette-root')).toBeEmpty();
  await expect(rec).toBeFocused();
  // Gõ tên ghi chú: ghi chú khớp lên đầu, Hỏi Tawny xuống cuối
  await page.keyboard.press('ControlOrMeta+KeyK');
  await page.locator('#palette-input').fill('standup');
  await expect(page.locator('#palette-list [role="option"]').first()).not.toContainText('Ask Tawny');
  await expect(page.locator('#palette-list [role="option"]').last()).toContainText('Ask Tawny: standup');
});
