import { expect, test, type Page } from '@playwright/test';

/* #72: kho nặng (1.000 ghi chú × 40 transcript segments + một cuộc họp 2 giờ 1.800 đoạn, 400 dòng ghi chú tay).
   Màn Ghi chú chỉ vẽ trang đầu, lời thoại chỉ render một cửa sổ dòng: các ca thường đếm số dòng và số node. Long task (PerformanceObserver, như issue)
   tuỳ tốc độ máy nên nằm ở các ca @perf cuối file, chạy lịch đêm và trước khi phát hành.
   Không bật reduced motion: cuộn mượt tới dòng ngoài cửa sổ là chỗ dễ hỏng nhất (cửa sổ dời giữa chừng). */
const STORE_KEY = 'tawny-v1';
const LONG = 'n-perf-long';
const BULK = 1000;

/** actions: số việc đang mở trong enhanced.actions của mỗi ghi chú hàng loạt (#138); 0 là ghi chú chưa tóm tắt như #72. */
async function openHeavy(page: Page, actions = 0) {
  await page.clock.setFixedTime(new Date('2026-10-02T13:45:00'));
  await page.addInitScript(() => {
    const w = window as any;
    for (const C of [w.SpeechRecognition, w.webkitSpeechRecognition]) if (C) Object.defineProperty(C, 'available', { value: undefined, configurable: true });
  });
  await page.goto('/#/home');
  await page.waitForFunction(k => !!localStorage.getItem(k), STORE_KEY);
  await page.evaluate(({ k, LONG, BULK, actions }) => {
    const s = JSON.parse(localStorage.getItem(k) as string);
    s.settings.onboarded = true;
    const who = ['me', 'minh', 'thu'];
    const say = (i: number) => `Đoạn ${i}: mình thống nhất phần việc tuần này và ghi lại các điểm cần theo dõi.`;
    const note = (id: string, title: string, date: string, lines: number, raw: string) => ({ id, title, date, start: '09:00', end: '10:00', calendar: false, attendees: ['me', 'minh', 'thu'], folder: '', tags: [], template: 'general', duration: Math.round(lines * 4 / 60), raw,
      transcript: Array.from({ length: lines }, (_, i) => [who[i % 3], say(i + 1), i * 4]), enhanced: null });
    const bulk = Array.from({ length: BULK }, (_, i) => { const d = new Date(Date.UTC(2026, 8, 30) - i * 86400000 / 3); const n: any = note('n-perf-' + i, 'Họp định kỳ số ' + i, d.toISOString().slice(0, 10), 40, 'Your notes');
      if (actions) n.enhanced = { summary: 'Tóm tắt ' + i, points: [], decisions: [], questions: [], actions: Array.from({ length: actions }, (_, j) => ({ text: `Việc ${j + 1} của họp ${i}`, owner: 'me', done: false })) };
      return n; });
    const long = note(LONG, 'Họp dài 2 giờ', '2026-10-02', 1800, Array.from({ length: 400 }, (_, i) => '- ý ' + (i + 1)).join('\n'));
    s.notes = [long, ...s.notes, ...bulk];
    localStorage.setItem(k, JSON.stringify(s));
  }, { k: STORE_KEY, LONG, BULK, actions });
  await page.reload();
  await page.locator('#view h1').first().waitFor();
}
/** Đổi màn qua hash rồi trả các long task (ms) trong lúc vẽ, chờ 2 khung hình sau khi màn hiện. */
async function longTasksDuring(page: Page, hash: string, ready: string) {
  await page.evaluate(() => {
    const w = window as any; w.__lt = [];
    w.__ltObs?.disconnect(); w.__ltObs = new PerformanceObserver(l => { for (const e of l.getEntries()) w.__lt.push(Math.round(e.duration)); });
    w.__ltObs.observe({ type: 'longtask' });
  });
  await page.evaluate(h => { location.hash = h; }, hash);
  await page.locator(ready).first().waitFor();
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 100)))));
  return page.evaluate(() => (window as any).__lt as number[]);
}
async function goTo(page: Page, hash: string, ready: string) { await page.evaluate(h => { location.hash = h; }, hash); await page.locator(ready).first().waitFor(); }
const activeIndex = (page: Page) => page.evaluate(() => { const a = document.activeElement as HTMLElement; return a && a.classList.contains('t-line') ? Number(a.dataset.i) : -1; });
/** Dòng i đang nằm trong vùng thấy được của khung lời thoại (khung có thể nằm dưới mép màn hình 720 px nên không dùng toBeInViewport). */
const inBody = (page: Page, i: number) => page.evaluate(i => {
  const b = document.getElementById('transcript-body')!.getBoundingClientRect(); const l = document.querySelector(`#transcript-list .t-line[data-i="${i}"]`);
  if (!l) return false; const r = l.getBoundingClientRect(); return r.bottom > b.top && r.top < b.bottom;
}, i);

// Kho nặng và các ca @perf: chạy lần lượt trong một worker để không tranh CPU với nhau
test.describe.configure({ mode: 'default' });

test('mở Ghi chú với 1.010 ghi chú: 100 dòng đầu, #view dưới 3.000 node; Xem thêm hiện thêm một trang', async ({ page }) => {
  await openHeavy(page);
  await goTo(page, '#/notes', '#view .note-row');
  const nodes = await page.locator('#view *').count();
  expect(nodes).toBeLessThan(3000);
  await expect(page.locator('#view .note-row')).toHaveCount(100);
  await expect(page.locator('#notes-shown')).toHaveText(/Showing 100 of 10\d\d notes/);
  await page.locator('[data-action="notes-more"]').click();
  await expect(page.locator('#view .note-row')).toHaveCount(200);
  await expect(page.locator('[data-action="notes-more"]')).toBeFocused();
});

/* Dòng ghi chú ngoài màn hình không được vẽ (content-visibility, states.css) và cao bằng chỗ giữ. Nhảy cuộn (kéo thanh cuộn, End)
   qua các dòng chưa vẽ rồi vào ghi chú và quay lại: router cuộn về đúng số px đã lưu, nên chỗ giữ khác dòng thật thì dòng lệch đi.
   q: đang tìm theo chữ trong lời thoại, mỗi dòng có thêm đoạn trích (.search-hit) nên cao hơn dòng thường. */
for (const [w, q] of [[1280, ''], [390, ''], [1280, 'thống nhất']] as const) test(`khổ ${w} px${q ? ', đang tìm' : ''}: quay lại Ghi chú sau khi nhảy cuộn tới trang 2, dòng đang đọc ở đúng chỗ cũ`, async ({ page }) => {
  await page.setViewportSize({ width: w, height: 720 });
  await openHeavy(page);
  await page.evaluate(() => { location.hash = '#/notes'; });
  await page.locator('#view .note-row').first().waitFor();
  if (q) { await page.locator('#notes-search').fill(q); await expect(page.locator('#view .note-row .search-hit').first()).toBeVisible(); }
  await page.locator('[data-action="notes-more"]').click();
  await expect(page.locator('#view .note-row')).toHaveCount(200);
  const rowTop = (href: string) => page.evaluate(h => Math.round(document.querySelector(`#view .note-row[href="${h}"]`)!.getBoundingClientRect().top), href);
  const href = await page.evaluate(() => { const r = document.querySelectorAll<HTMLElement>('#view .note-row')[150]; r.scrollIntoView({ block: 'center' }); return r.getAttribute('href')!; });
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
  const before = await rowTop(href);
  await page.locator(`#view .note-row[href="${href}"]`).click();
  await expect(page.locator('#notes-title')).toHaveCount(0);
  await page.goBack();
  await page.locator(`#view .note-row[href="${href}"]`).waitFor();
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
  expect(Math.abs(await rowTop(href) - before)).toBeLessThanOrEqual(2);
});

test('mở cuộc họp 2 giờ: số dòng lời thoại trong DOM không tăng theo số đoạn', async ({ page }) => {
  await openHeavy(page);
  await goTo(page, '#/note/' + LONG, '#transcript-list .t-line');
  const lines = await page.locator('#transcript-list .t-line').count();
  expect(lines).toBeLessThanOrEqual(200);
  // #351: ghi chú cuộc họp mở lời thoại ở đầu
  const first = page.locator('#transcript-list .t-line[data-i="0"]');
  expect(await inBody(page, 0)).toBe(true);
  await expect(first).toHaveAttribute('aria-setsize', '1800');
  await expect(first).toHaveAttribute('aria-posinset', '1');
});

test('phím trong lời thoại dài: Ctrl+J vào đoạn 1, ↓ qua mép cửa sổ, End, Home; focus không rơi khỏi dòng', async ({ page }) => {
  await openHeavy(page);
  await page.evaluate(h => { location.hash = h; }, '#/note/' + LONG);
  await page.locator('#transcript-list .t-line').first().waitFor();
  await page.locator('#view').focus();
  await page.keyboard.press('ControlOrMeta+KeyJ');
  await expect.poll(() => activeIndex(page)).toBe(0);
  expect(await inBody(page, 0)).toBe(true);
  for (let i = 0; i < 230; i++) await page.keyboard.press('ArrowDown');
  await expect.poll(() => activeIndex(page)).toBe(230);
  expect(await inBody(page, 230)).toBe(true);
  await page.keyboard.press('End');
  await expect.poll(() => activeIndex(page)).toBe(1799);
  await page.waitForTimeout(300); // để cuộn và cửa sổ dời xong: focus vẫn ở dòng cuối
  expect(await activeIndex(page)).toBe(1799);
  expect(await inBody(page, 1799)).toBe(true);
  await page.keyboard.press('Home');
  await expect.poll(() => activeIndex(page)).toBe(0);
  await page.waitForTimeout(300);
  expect(await activeIndex(page)).toBe(0);
  expect(await inBody(page, 0)).toBe(true);
  expect(await page.locator('#transcript-list .t-line').count()).toBeLessThanOrEqual(400);
});

test('bấm mốc thời gian tới dòng đầu khi đang ở cuối: dòng đó được render, nhận focus, sáng lên', async ({ page }) => {
  await openHeavy(page);
  await page.evaluate(h => { location.hash = h; }, '#/note/' + LONG);
  await page.locator('#transcript-list .t-line').first().waitFor();
  await page.locator('#transcript-body').evaluate(b => { b.scrollTop = b.scrollHeight; }); await expect.poll(() => inBody(page, 1799)).toBe(true);
  await page.evaluate(id => { const b = document.createElement('button'); b.id = 'probe-seek'; b.dataset.action = 'seek-line'; b.dataset.note = id; b.dataset.t = '0'; b.textContent = '00:00'; document.querySelector('.pane-notes')!.prepend(b); }, LONG);
  await page.locator('#probe-seek').click();
  await expect.poll(() => activeIndex(page)).toBe(0);
  await page.waitForTimeout(300);
  expect(await activeIndex(page)).toBe(0);
  const first = page.locator('#transcript-list .t-line[data-i="0"]');
  expect(await inBody(page, 0)).toBe(true);
  await expect(first).toHaveClass(/is-flash/);
});

test('cuộn giữa lời thoại: dòng ở giữa được render đúng chỗ, vẽ lại màn giữ nguyên chỗ đang đọc', async ({ page }) => {
  await openHeavy(page);
  await page.evaluate(h => { location.hash = h; }, '#/note/' + LONG);
  await page.locator('#transcript-list .t-line').first().waitFor();
  const body = page.locator('#transcript-body');
  await body.evaluate(b => { b.scrollTop = b.scrollHeight / 2; });
  // Vùng đang thấy phải có dòng thật (không phải khoảng trống thay phần chưa render)
  const visible = () => body.evaluate(b => { const r = b.getBoundingClientRect(); const y = r.top + r.height / 2;
    const l = Array.from(b.querySelectorAll<HTMLElement>('.t-line[data-i]')).find(x => { const q = x.getBoundingClientRect(); return q.top <= y + 12 && q.bottom >= y - 12; }); return l ? Number(l.dataset.i) : -1; });
  await expect.poll(visible).toBeGreaterThan(600);
  const mid = await visible();
  expect(mid).toBeLessThan(1200);
  const top = await body.evaluate(b => b.scrollTop);
  // Vẽ lại cả màn (đổi tab ghi chú): cửa sổ và vị trí cuộn giữ nguyên
  await page.locator('[data-action="note-tab"][data-value="mine"]').click();
  await expect(page.locator('#notes-area')).toBeVisible();
  expect(Math.abs((await body.evaluate(b => b.scrollTop)) - top)).toBeLessThanOrEqual(2);
  expect(await visible()).toBe(mid);
});

/* Vòng sửa 1 (#102): dưới 1180 px khung lời thoại cao theo nội dung, cái cuộn là .main hoặc cả trang chứ không phải
   #transcript-body. Mở ra phải thấy đoạn 1 như main; cuộn vùng cuộn thật tới 25%, 50%, 90% danh sách thì giữa màn hình là dòng thật. */
for (const [w, h] of [[390, 844], [1024, 768], [1180, 800]] as const) {
  test(`khổ ${w} px: lời thoại dài mở ở đoạn 1, cuộn trang tới đâu cũng thấy dòng thật`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await openHeavy(page);
    await page.evaluate(hash => { location.hash = hash; }, '#/note/' + LONG);
    await page.locator('#transcript-list').waitFor({ state: 'attached' });
    const sideTab = page.locator('[data-action="editor-pane"][data-value="side"]');
    if (await sideTab.isVisible()) await sideTab.click();
    await expect(page.locator('#transcript-list .t-line[data-i="0"]')).toHaveCount(1);
    for (const frac of [0.25, 0.5, 0.9]) {
      // Cuộn vùng cuộn thật (tổ tiên gần nhất đang cuộn được, không có thì cả trang) để điểm frac của danh sách nằm giữa màn hình
      await page.evaluate(frac => {
        const list = document.getElementById('transcript-list')!;
        let sc: Element | null = null;
        for (let p = list.parentElement; p && p !== document.body; p = p.parentElement) { const oy = getComputedStyle(p).overflowY; if ((oy === 'auto' || oy === 'scroll') && p.scrollHeight > p.clientHeight + 1) { sc = p; break; } }
        const el = sc || document.scrollingElement!; const vTop = sc ? sc.getBoundingClientRect().top : 0; const vH = sc ? sc.clientHeight : innerHeight;
        const lr = list.getBoundingClientRect();
        el.scrollTop += lr.top + lr.height * frac - (vTop + vH / 2);
      }, frac);
      const center = () => page.evaluate(() => {
        const list = document.getElementById('transcript-list')!;
        let sc: Element | null = null;
        for (let p = list.parentElement; p && p !== document.body; p = p.parentElement) { const oy = getComputedStyle(p).overflowY; if ((oy === 'auto' || oy === 'scroll') && p.scrollHeight > p.clientHeight + 1) { sc = p; break; } }
        const y = sc ? sc.getBoundingClientRect().top + sc.clientHeight / 2 : innerHeight / 2;
        const l = Array.from(list.querySelectorAll<HTMLElement>('.t-line[data-i]')).find(x => { const q = x.getBoundingClientRect(); return q.top <= y + 12 && q.bottom >= y - 12; });
        return l ? Number(l.dataset.i) : -1;
      });
      await expect.poll(center, { message: `giữa màn hình ở ${frac * 100}% danh sách` }).toBeGreaterThan(1800 * frac - 450);
      expect(await center()).toBeLessThan(1800 * frac + 450);
    }
    expect(await page.locator('#transcript-list .t-line').count()).toBeLessThanOrEqual(400);
  });
}

/* #138: 1.000 ghi chú đã tóm tắt × 3 việc đang mở (cộng việc của dữ liệu mẫu). Trang chủ chỉ hiện vài việc đầu và link sang
   Việc cần làm; màn Việc cần làm vẽ từng trang 100 việc. Số đếm (thẻ thống kê, chip, eyebrow, thanh bên) vẫn là tổng. */
const openTotal = (page: Page) => page.evaluate(k => (JSON.parse(localStorage.getItem(k) as string).notes as any[])
  .reduce((c, n) => c + (n.enhanced ? n.enhanced.actions.filter((a: any) => !a.done).length : 0), 0), STORE_KEY);

test('Trang chủ với 3.000+ việc đang mở: 5 việc đầu, link "+ N việc nữa", #view dưới 3.000 node', async ({ page }) => {
  await openHeavy(page, 3);
  const total = await openTotal(page);
  expect(total).toBeGreaterThanOrEqual(3000);
  await goTo(page, '#/notes', '#view .note-row');
  await goTo(page, '#/home', '#view .action-list li');
  const nodes = await page.locator('#view *').count();
  expect(nodes).toBeLessThan(3000);
  await expect(page.locator('#view .action-list li')).toHaveCount(5);
  // Việc của cuộc họp mới nhất lên đầu (cùng thứ tự với màn Việc cần làm)
  const firstSix = await page.evaluate(k => (JSON.parse(localStorage.getItem(k) as string).notes as any[])
    .sort((a, b) => (b.date + (b.start || '00:00')).localeCompare(a.date + (a.start || '00:00')))
    .flatMap(n => n.enhanced ? n.enhanced.actions.filter((a: any) => !a.done).map((a: any) => a.text as string) : []).slice(0, 6), STORE_KEY);
  await expect(page.locator('#view .action-list .check-text-main')).toHaveText(firstSix.slice(0, 5));
  // #188: Trang chủ không còn thẻ số liệu; tổng số việc mở đọc từ dòng "+ N việc nữa"
  const more = page.locator('#view a.action-more');
  await expect(more).toHaveText(/^\+ [\d,.]+ more tasks$/);
  expect(Number((await more.textContent())!.replace(/\D/g, ''))).toBe(total - 5);
  await expect(more).toHaveAttribute('href', '#/tasks');
  // Tick một việc: việc đó mờ đi, lần vẽ sau có việc khác vào chỗ, vẫn chỉ 5 dòng
  await page.locator('#view .action-list li').first().locator('label.check').click();
  await expect(page.locator('#view .action-list li').first().locator('label')).toHaveClass(/is-done/);
  await page.evaluate(() => { location.hash = '#/notes'; });
  await page.locator('#view .note-row').first().waitFor();
  await page.evaluate(() => { location.hash = '#/home'; });
  await expect(page.locator('#view .action-list li')).toHaveCount(5);
  await expect(page.locator('#view .action-list .check-text-main')).toHaveText(firstSix.slice(1, 6));
  expect(Number((await more.textContent())!.replace(/\D/g, ''))).toBe(total - 6);
  await more.click();
  await expect(page.locator('#tasks-title')).toBeVisible();
});

test('Việc cần làm với 3.000+ việc: 100 dòng đầu, dưới 5.000 node; Xem thêm tới hết; tick và xoá có Hoàn tác', async ({ page }) => {
  await openHeavy(page, 3);
  const total = await openTotal(page);
  await goTo(page, '#/tasks', '#view .task-row');
  const nodes = await page.locator('#view *').count();
  expect(nodes).toBeLessThan(5000);
  const rows = page.locator('#view .task-row');
  await expect(rows).toHaveCount(100);
  await expect(page.locator('#view [data-action="tasks-status"][data-value="open"] .chip-count')).toHaveText(String(total));
  await expect(page.locator('#view .eyebrow')).toHaveText(`${total} open`);
  await expect(page.locator('#tasks-shown')).toHaveText(`Showing 100 of ${total} tasks`);

  // Tick việc đầu: dòng rời bộ lọc "Đang mở", đếm giảm 1, số dòng đang hiện giữ 100
  const firstText = await rows.first().locator('.check-text-main').textContent();
  await rows.first().locator('label.check').click();
  await expect(rows.first().locator('.check-text-main')).not.toHaveText(firstText!);
  await expect(page.locator('#view .eyebrow')).toHaveText(`${total - 1} open`);
  await expect(rows).toHaveCount(100);

  // Xoá một việc: thông báo có Hoàn tác, bấm thì việc trở lại
  const second = await rows.first().locator('.check-text-main').textContent();
  await rows.first().locator('[data-action="remove-action"]').click();
  await expect(rows.first().locator('.check-text-main')).not.toHaveText(second!);
  await page.locator('[data-toast-undo]').first().click();
  await expect(rows.first().locator('.check-text-main')).toHaveText(second!);

  // Xem thêm tới khi hết nút: đủ mọi việc đang mở, focus ở nút (còn trang) như màn Ghi chú
  const more = page.locator('[data-action="tasks-more"]');
  await more.click();
  await expect(rows).toHaveCount(200);
  await expect(more).toBeFocused();
  while (await more.count()) await more.click();
  await expect(rows).toHaveCount(total - 1);
  await expect(page.locator('#tasks-shown')).toHaveCount(0);

  // Đổi bộ lọc rồi quay lại: về trang đầu
  await page.locator('[data-action="tasks-status"][data-value="all"]').click();
  await expect(rows).toHaveCount(100);
  const all = await page.locator('#view [data-action="tasks-status"][data-value="all"] .chip-count').textContent();
  await expect(page.locator('#tasks-shown')).toHaveText(`Showing 100 of ${all} tasks`);
});

/* Long task khi mở từng màn, theo ngưỡng của issue. actions: xem openHeavy; from: màn đứng trước khi đo. */
for (const { name, actions, from, hash, ready, max } of [
  { name: 'Ghi chú với 1.010 ghi chú', actions: 0, from: '', hash: '#/notes', ready: '#view .note-row', max: 50 },
  { name: 'cuộc họp 2 giờ', actions: 0, from: '', hash: '#/note/' + LONG, ready: '#transcript-list .t-line', max: 100 },
  { name: 'Trang chủ với 3.000+ việc đang mở', actions: 3, from: '#/notes', hash: '#/home', ready: '#view .action-list li', max: 50 },
  { name: 'Việc cần làm với 3.000+ việc', actions: 3, from: '', hash: '#/tasks', ready: '#view .task-row', max: 100 },
]) test(`@perf mở ${name}: không long task > ${max} ms`, async ({ page }) => {
  await openHeavy(page, actions);
  if (from) await goTo(page, from, '#view .note-row');
  const lt = await longTasksDuring(page, hash, ready);
  console.log(`${hash}: longtasks=${JSON.stringify(lt)}`);
  expect(Math.max(0, ...lt)).toBeLessThanOrEqual(max);
});
