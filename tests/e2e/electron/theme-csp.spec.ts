import { expect, test } from '@playwright/test';
import { launchApp, STORE_KEY, type Launched } from './launch';

/* #171: CSP của bản desktop (electron/csp.ts) chặn script inline. Đoạn đặt theme trước khi vẽ là file public/theme-init.js:
   mở app ở giao diện Tối không có lỗi CSP, và data-theme="dark" có ngay khi <head> còn đang đọc (body chưa có), trước module chính.
   Chạy trên bản build (dist/ qua app://tawny), không phải Vite dev. */

let run: Launched;
test.afterAll(async () => { await run?.close(); });

test('giao diện Tối: không lỗi CSP lúc mở; theme đặt trước khi có body; theme-init.js được phục vụ là JavaScript', async () => {
  test.setTimeout(120_000);
  run = await launchApp();
  const { app, page } = run;
  await page.evaluate(k => {
    const s = JSON.parse(localStorage.getItem(k) as string);
    s.settings.theme = 'dark'; s.settings.uiLang = 'vi';
    localStorage.setItem(k, JSON.stringify(s));
  }, STORE_KEY);
  // Ghi lại lần đầu data-theme được đặt: lúc đó body đã có chưa (theme-init.js chạy trong <head>, module chính chạy sau khi đọc xong)
  await app.context().addInitScript(() => {
    const w = window as any; w.__themeSet = null;
    new MutationObserver((_m, obs) => {
      if (document.documentElement.dataset.theme && !w.__themeSet) { w.__themeSet = { theme: document.documentElement.dataset.theme, lang: document.documentElement.lang, body: !!document.body }; obs.disconnect(); }
      // Lúc init script chạy, <html> có thể chưa được tạo: theo dõi cả document
    }).observe(document, { subtree: true, attributes: true, attributeFilter: ['data-theme'] });
  });
  const logs: string[] = [];
  page.on('console', m => { if (m.type() === 'error' || /Content Security Policy/i.test(m.text())) logs.push(m.text()); });
  await page.reload();
  await expect(page.locator('#view h1').first()).toBeVisible();
  expect(await page.evaluate(() => (window as any).__themeSet)).toEqual({ theme: 'dark', lang: 'vi', body: false });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  expect(logs.filter(l => /Content Security Policy|inline script/i.test(l))).toEqual([]);
  // File có trong dist/ (không phải index.html trả thay khi thiếu file)
  const res = await page.evaluate(async () => { const r = await fetch('/theme-init.js'); return { ok: r.ok, type: r.headers.get('content-type'), body: await r.text() }; });
  expect(res.ok).toBe(true);
  expect(res.type).toMatch(/javascript/);
  expect(res.body).toContain('dataset.theme');
});
