import { expect, test, type Page } from '@playwright/test';

/* #68: lỗi bố cục ở khổ mặc định của bản desktop (1280×820) và khổ rộng (1920×1080). */
const STORE_KEY = 'tawny-v1';

async function openApp(page: Page, hash: string, viewport = { width: 1280, height: 820 }) {
  await page.setViewportSize(viewport);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  // SpeechRecognition.available({ processLocally }) làm renderer Chromium headless crash (xem parity.spec.ts).
  await page.addInitScript(() => {
    const w = window as any;
    for (const C of [w.SpeechRecognition, w.webkitSpeechRecognition]) if (C) Object.defineProperty(C, 'available', { value: undefined, configurable: true });
  });
  await page.goto('/#/home');
  await page.waitForFunction(k => !!localStorage.getItem(k), STORE_KEY);
  await page.evaluate(k => { const s = JSON.parse(localStorage.getItem(k)!); s.settings.onboarded = true; s.settings.uiLang = 'vi'; localStorage.setItem(k, JSON.stringify(s)); }, STORE_KEY);
  await page.goto('/' + hash);
  await page.reload();
  await page.locator('#view .screen').first().waitFor();
}

test('avatar trong chồng không che chữ viết tắt của avatar trước', async ({ page }) => {
  await openApp(page, '#/note/n-interview-lananh'); // Chồng avatar còn ở ghi chú chưa họp; cuộc họp đã xong ghi số người bằng chữ (#351), Trang chủ ghi tên (#352)
  const clipped = await page.evaluate(() => {
    const out: string[] = [];
    document.querySelectorAll('.avatar-stack').forEach(stack => {
      const av = Array.from(stack.querySelectorAll<HTMLElement>('.avatar'));
      av.slice(0, -1).forEach((a, i) => {
        const range = document.createRange(); range.selectNodeContents(a);
        const text = range.getBoundingClientRect(); const next = av[i + 1].getBoundingClientRect();
        if (text.width && next.left < text.right) out.push(`${a.textContent} bị che ${(text.right - next.left).toFixed(1)}px`);
      });
    });
    return { count: document.querySelectorAll('.avatar-stack .avatar').length, out };
  });
  expect(clipped.count).toBeGreaterThan(2);
  expect(clipped.out).toEqual([]);
});

for (const width of [1024, 1280, 1920]) {
  test(`tab của ghi chú có biên bản một dòng, đủ cả ba ở ${width}px`, async ({ page }) => {
    await openApp(page, '#/note/n-standup-0210', { width, height: 820 });
    const m = await page.evaluate(() => {
      const bar = document.querySelector<HTMLElement>('.mt-tabs')!;
      return { heights: Array.from(bar.querySelectorAll<HTMLElement>('.tab')).map(t => Math.round(t.getBoundingClientRect().height)), overflow: bar.scrollWidth - bar.clientWidth };
    });
    expect(m.heights.length).toBe(3); // #351: Phân tích nằm trong ⋯; #394: Lời thoại là một tab
    for (const h of m.heights) expect(h).toBeLessThanOrEqual(48);
    expect(m.overflow).toBeLessThanOrEqual(0);
  });
}

test('đổi màn không vẽ vòng focus quanh #view; phím Tab vẫn hiện vòng focus trên control', async ({ page }) => {
  await openApp(page, '#/home');
  await page.locator('#sidebar a[href="#/notes"]').click();
  await expect(page.locator('#notes-title')).toBeVisible();
  // Lần thao tác cuối là bàn phím (focus-visible bật cho focus bằng code), rồi đổi màn khi không control nào giữ focus:
  // router (restoreFocus) đưa focus về #view
  await page.keyboard.press('Shift');
  await page.evaluate(() => { (document.activeElement as HTMLElement)?.blur(); location.hash = '#/tasks'; });
  await expect(page.locator('#tasks-title')).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.activeElement?.id)).toBe('view');
  expect(await page.evaluate(() => getComputedStyle(document.getElementById('view')!).outlineStyle)).toBe('none');
  await page.keyboard.press('Tab');
  const ring = await page.evaluate(() => { const el = document.activeElement as HTMLElement; return { tag: el.tagName, outline: getComputedStyle(el).outlineStyle }; });
  expect(ring.outline).not.toBe('none');
});

// #189: chân thanh bên chỉ còn dòng Cài đặt (đổi giao diện ở Cài đặt › Chung và menu Xem, phím tắt bằng ?)
test('1280×820: dòng Cài đặt ở chân thanh bên hiện mà không phải cuộn thanh bên', async ({ page }) => {
  await openApp(page, '#/notes');
  for (const sel of ['.side-foot .side-settings']) {
    const hit = await page.evaluate(s => {
      const el = document.querySelector<HTMLElement>(s)!; const r = el.getBoundingClientRect();
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return { inView: r.top >= 0 && r.bottom <= innerHeight, onTop: !!top && el.contains(top) };
    }, sel);
    expect(hit, sel).toEqual({ inView: true, onTop: true });
  }
  expect(await page.locator('#sidebar').evaluate(el => el.scrollTop)).toBe(0);
});

test('tiêu đề cửa sổ theo màn và theo tên ghi chú', async ({ page }) => {
  await openApp(page, '#/notes');
  await expect(page).toHaveTitle('Ghi chú · Tawny');
  await page.goto('/#/note/n-standup-0210');
  const title = await page.locator('#note-title-input').inputValue();
  await expect(page).toHaveTitle(`${title} · Tawny`);
  await page.goto('/#/settings');
  await expect(page).toHaveTitle('Cài đặt · Tawny');
});
