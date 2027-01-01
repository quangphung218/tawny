import { openSide } from './side-tab';
import { expect, test, type Page } from '@playwright/test';

/* #169 focus không bị thanh dính che, #170 khoảng dưới khung Hỏi, #172 bố cục và chữ còn sót sau #139, #175 nhãn ngôn ngữ lời thoại.
   Cửa sổ desktop trên macOS có thanh cuộn dọc cổ điển 15px: khổ 345px ở đây là phần còn lại của cửa sổ 360px. */
const STORE_KEY = 'tawny-v1';

async function openApp(page: Page, hash: string, viewport: { width: number; height: number }, lang = 'en', prep = '') {
  await page.setViewportSize(viewport);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  // SpeechRecognition.available({ processLocally }) làm renderer Chromium headless crash (xem parity.spec.ts).
  await page.addInitScript(() => {
    const w = window as any;
    for (const C of [w.SpeechRecognition, w.webkitSpeechRecognition]) if (C) Object.defineProperty(C, 'available', { value: undefined, configurable: true });
  });
  await page.goto('/#/home');
  await page.waitForFunction(k => !!localStorage.getItem(k), STORE_KEY);
  await page.evaluate(([k, l, p]) => {
    const s = JSON.parse(localStorage.getItem(k)!); s.settings.onboarded = true; s.settings.uiLang = l;
    if (p) new Function('s', p)(s);
    localStorage.setItem(k, JSON.stringify(s));
  }, [STORE_KEY, lang, prep]);
  await page.reload();
  await page.evaluate(h => { location.hash = h; }, hash);
  await page.locator('#view .screen').first().waitFor();
}
const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** Tab qua Trang chủ khổ hẹp từ đầu trang: mọi control được focus nằm giữa đáy thanh trên và cạnh dưới của khung.
    Cạnh dưới là đỉnh thanh điều hướng dưới. Nếu thẻ báo cuộc họp (#detect-root .detect-card) đang hiện và chồng theo
    chiều ngang với control, cạnh dưới là đỉnh thẻ khi đỉnh thẻ cao hơn. Control nằm trong chính thẻ thì bỏ qua. */
async function tabStaysInFrame(page: Page) {
  await page.evaluate(() => scrollTo(0, 0));
  await page.locator('.topbar a, .topbar button').first().focus();
  const hidden: string[] = []; let checked = 0;
  for (let i = 0; i < 30; i++) {
    await page.keyboard.press('Tab');
    const r = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement;
      if (!el || el === document.body || el.closest('.bottom-nav, .topbar, #detect-root') || !el.getClientRects().length) return null;
      const nav = document.querySelector('.bottom-nav')!.getBoundingClientRect(); const top = document.querySelector('.topbar')!.getBoundingClientRect(); const b = el.getBoundingClientRect();
      const card = document.querySelector('#detect-root .detect-card')?.getBoundingClientRect();
      const cardTop = card && card.height && b.left < card.right && card.left < b.right ? card.top : Infinity;
      return { label: el.getAttribute('aria-label') || el.textContent!.trim().slice(0, 30), top: b.top, bottom: b.bottom, frameBottom: Math.min(nav.top, cardTop), barBottom: top.bottom };
    });
    if (!r) continue;
    checked++;
    if (r.bottom > r.frameBottom + 0.5 || r.top < r.barBottom - 0.5) hidden.push(`${r.label}: ${r.top.toFixed(0)}–${r.bottom.toFixed(0)}, khung ${r.barBottom.toFixed(0)}–${r.frameBottom.toFixed(0)}`);
  }
  expect(checked).toBeGreaterThan(10);
  expect(hidden).toEqual([]);
}

test.describe('#169 focus không nằm dưới thanh dính', () => {
  test('1280×820: Tab qua danh sách thư mục, control được focus luôn nằm trên phần dưới thanh bên', async ({ page }) => {
    await openApp(page, '#/home', { width: 1280, height: 820 });
    await page.locator('#sidebar a, #sidebar button').first().focus();
    const hidden: string[] = []; let sawNewFolder = false;
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press('Tab');
      const r = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement; const side = el?.closest('.sidebar');
        if (!side || el.closest('.side-foot')) return null;
        const foot = document.querySelector('.side-foot')!.getBoundingClientRect(); const b = el.getBoundingClientRect();
        return { label: el.getAttribute('aria-label') || el.textContent!.trim().slice(0, 30), bottom: b.bottom, footTop: foot.top };
      });
      if (!r) { if (i > 5) break; continue; }
      if (/New folder/.test(r.label)) sawNewFolder = true;
      if (r.bottom > r.footTop + 0.5) hidden.push(`${r.label}: đáy ${r.bottom.toFixed(0)} > ${r.footTop.toFixed(0)}`);
    }
    expect(sawNewFolder).toBe(true);
    expect(hidden).toEqual([]);
  });

  test('360×560: Tab trên Trang chủ, control được focus không nằm dưới thanh điều hướng dưới hay thanh trên', async ({ page }) => {
    await openApp(page, '#/home', { width: 360, height: 560 });
    await tabStaysInFrame(page);
  });

  /* 13:48: cuộc họp mẫu 14:00 ở trạng thái soon, thẻ báo cuộc họp (body.has-detect, cao khoảng 286px) chiếm đáy màn và :root có
     scroll-padding-bottom bằng phần thẻ chiếm. Trước khi sửa, scroll-margin-bottom của control cộng thêm thanh dưới lần nữa:
     thẻ "open action items" không vừa phần còn lại và bị đẩy lên dưới thanh trên (CI run 48246601751).
     Khung dưới tính cả đỉnh thẻ: cách sửa đẩy control xuống dưới thẻ cũng phải đỏ. */
  test('360×560 lúc 13:48 (thẻ báo cuộc họp đang hiện): Tab trên Trang chủ, control được focus không nằm dưới thanh trên hay dưới thẻ', async ({ page }) => {
    const at = new Date(); at.setHours(13, 48, 0, 0);
    await page.clock.setFixedTime(at);
    await openApp(page, '#/home', { width: 360, height: 560 });
    await expect(page.locator('body')).toHaveClass(/\bhas-detect\b/);
    await expect(page.locator('#detect-root .detect-card')).toBeVisible();
    await tabStaysInFrame(page);
  });
});

/* #170 kiểm khoảng cách khung Hỏi ở Trang chủ. #188 bỏ khung này khỏi Trang chủ (hỏi qua ⌘K, màn #/ask):
   giờ kiểm màn Hỏi Tawny có khung hỏi ở đầu màn, không cuộn ngang ở 360 và 1280. */
test('#188 màn Hỏi Tawny: khung hỏi ở đầu màn, không cuộn ngang', async ({ page }) => {
  for (const width of [360, 1280]) {
    await openApp(page, '#/ask', { width, height: 820 });
    const g = await page.evaluate(() => {
      const box = document.querySelector('#ask-box')!.getBoundingClientRect();
      return { top: box.top, sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth };
    });
    expect(g.top, `khổ ${width}`).toBeLessThan(200);
    expect(g.sw, `khổ ${width}`).toBeLessThanOrEqual(g.cw);
  }
});

test.describe('#172', () => {
  for (const lang of ['en', 'vi']) {
    test(`Việc cần làm và Cài đặt ở 345px (${lang}): không cuộn ngang, nút đầu màn nằm trong khung`, async ({ page }) => {
      await openApp(page, '#/tasks', { width: 345, height: 560 }, lang);
      const btn = page.locator('.screen-head .btn').first();
      await expect(btn).toBeVisible();
      expect((await btn.boundingBox())!.x + (await btn.boundingBox())!.width).toBeLessThanOrEqual(345 - 16 + 0.5);
      expect(await noSideScroll(page)).toBe(0);
      await page.evaluate(() => { location.hash = '#/settings'; });
      await page.locator('.settings-nav').waitFor();
      expect(await noSideScroll(page)).toBe(0);
    });
  }

  test('Cài đặt 1280: thanh mục đánh dấu mục đang xem, theo link vừa bấm và theo vị trí cuộn', async ({ page }) => {
    await openApp(page, '#/settings', { width: 1280, height: 820 });
    const current = () => page.locator('.settings-nav [aria-current="location"]');
    await expect(current()).toHaveCount(1);
    await expect(current()).toHaveAttribute('data-target', 'general'); // #189: Tài khoản và Giao diện gộp vào Chung
    await page.locator('.settings-nav a[data-target="data"]').click();
    await expect(current()).toHaveAttribute('data-target', 'data');
    await page.locator('.settings-nav a[data-target="mic"]').click();
    await expect(current()).toHaveAttribute('data-target', 'mic');
    // Cuộn tay tới mục Tự phát hiện: mục đang xem đổi theo
    await page.evaluate(() => { const m = document.querySelector('.main')!; const s = document.getElementById('s-detect')!; m.scrollTop += s.getBoundingClientRect().top - 140; });
    await expect(current()).toHaveAttribute('data-target', 'detect');
    await expect(current()).toHaveCount(1);
  });

  test('Cài đặt 360: link mục đang xem nằm trong khung thanh mục cuộn ngang', async ({ page }) => {
    await openApp(page, '#/settings', { width: 360, height: 560 });
    await page.evaluate(() => { const s = document.getElementById('s-data')!; scrollTo(0, scrollY + s.getBoundingClientRect().top - 100); });
    const cur = page.locator('.settings-nav [aria-current="location"]');
    await expect(cur).toHaveAttribute('data-target', 'data');
    const inView = await page.evaluate(() => { const n = document.querySelector('.settings-nav')!.getBoundingClientRect(); const a = document.querySelector('.settings-nav [aria-current]')!.getBoundingClientRect(); return a.left >= n.left - 0.5 && a.right <= n.right + 0.5; });
    expect(inView).toBe(true);
  });

  test('Model AI: nhãn "In use" cạnh tên nhà cung cấp là một khối, không mở dòng bằng "·"', async ({ page }) => {
    await openApp(page, '#/settings/ai', { width: 1280, height: 820 });
    const tags = page.locator('.provider-grid .in-use-tag');
    expect(await tags.count()).toBeGreaterThan(0);
    for (const tag of await tags.all()) {
      expect(await tag.textContent()).toBe('In use');
      expect(await tag.evaluate(el => el.getClientRects().length)).toBe(1);
    }
    await expect(page.locator('.ai-slot-head').first()).not.toContainText('In use');
  });
});

test('#175 nhãn ngôn ngữ của lời thoại whisper không bị cắt ở 1280×820', async ({ page }) => {
  const prep = 'const n=s.notes[0]; n.tsource="whisper-local"; n.whisper={at:1,model:"base",seconds:3,lang:"en",auto:true}; n.audio={id:"a-x",mime:"audio/wav",size:1000,duration:30,createdAt:1};';
  for (const lang of ['en', 'vi']) {
    await openApp(page, '#/home', { width: 1280, height: 820 }, lang, prep);
    const id = await page.evaluate(k => JSON.parse(localStorage.getItem(k)!).notes[0].id, STORE_KEY);
    await page.evaluate(i => { location.hash = '#/note/' + i; }, id); await openSide(page);
    const label = page.locator('.t-lang .od-truncate');
    await expect(label).toBeVisible();
    await expect(page.locator('.t-lang .btn')).toHaveCount(0); // #351: chép lại bằng ngôn ngữ khác nằm trong ⋯
    for (const sel of ['.t-lang .od-truncate', '.t-source .od-truncate']) {
      const w = await page.locator(sel).evaluate(el => [el.scrollWidth, el.clientWidth]);
      expect(w[0], `${lang} ${sel}`).toBeLessThanOrEqual(w[1]);
    }
  }
});
