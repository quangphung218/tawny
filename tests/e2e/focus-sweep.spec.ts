import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { allowed, openScreen, SCREENS, SIZES, type Allow } from './sweep';

/* #243: đi Tab qua từng màn chính (hai theme, hai cỡ cửa sổ), tới 70 lần. Mỗi phần tử nhận focus phải:
   (1) có vòng focus nhìn thấy: outline, box-shadow, border-color hoặc background-color khác lúc không focus. Ô nhập ẩn
       (rộng ≤ 2 px hoặc opacity 0) thì so <label> bọc nó và mọi phần tử con của label;
   (2) không bị che: tâm phần tử (hoặc label) nằm trong khung nhìn, elementFromPoint ở tâm trả chính nó, phần tử cha hay con.
       Tâm theo chiều dọc kẹp vào khung nhìn: phần tử cao hơn cửa sổ được đo ở mép dưới.
   Lớp phủ (menu, hộp thoại) không nằm trong lượt đi: focus-ring.spec.ts giữ phần đó.
   Ngoại lệ: focus-sweep.allow.json, mỗi dòng một lý do. */
const ALLOW: Allow[] = JSON.parse(readFileSync(new URL('./focus-sweep.allow.json', import.meta.url), 'utf8'));

for (const size of SIZES) for (const theme of ['light', 'dark'] as const) for (const hash of SCREENS) {
  test(`#243 Tab focus is visible and not covered: ${hash} ${size.width}px ${theme}`, async ({ page }) => {
    await openScreen(page, hash, { size, theme });
    await page.mouse.move(0, 0);
    await page.evaluate(() => {
      const w = window as any;
      const one = (e: Element) => { const s = getComputedStyle(e); return [s.outlineStyle, s.outlineWidth, s.outlineColor, s.boxShadow, s.borderColor, s.backgroundColor].join('|'); };
      const box = (e: HTMLElement) => ((e.getBoundingClientRect().width <= 2 || getComputedStyle(e).opacity === '0') && e.closest('label')) as HTMLElement || e;
      // Transition (0.01ms khi giảm chuyển động) chỉ chạy tới đích ở khung hình sau: đọc ngay sau focus/blur vẫn thấy giá trị
      // cũ, nên vòng "không đổi". Kết thúc transition trước khi đọc để so đúng trạng thái cuối.
      const settle = (e: Element) => { for (const a of e.getAnimations({ subtree: true })) if (a instanceof CSSTransition) a.finish(); };
      w.__look = (e: HTMLElement) => { settle(e); settle(box(e)); return [one(e), ...[box(e), ...box(e).querySelectorAll('*')].map(one)].join('#'); };
      w.__box = box; w.__seen = [];
    });
    const bad: string[] = [];
    let stops = 0;
    for (let i = 0; i < 70; i++) {
      await page.keyboard.press('Tab');
      const f = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement;
        if (!el || el === document.body) return null;
        const w = window as any; const b = w.__box(el) as HTMLElement; const r = b.getBoundingClientRect();
        const x = r.left + r.width / 2, y = Math.min(r.top + r.height / 2, innerHeight - 1);
        const t = x >= 0 && y >= 0 && x <= innerWidth ? document.elementFromPoint(x, y) : null;
        const covered = !t || (t !== b && !b.contains(t) && !t.contains(b));
        const top = t && covered ? t.tagName.toLowerCase() + '.' + [...t.classList].join('.') : '';
        const id = el.id ? '#' + el.id : el.tagName.toLowerCase() + '.' + [...el.classList].join('.');
        w.__seen.push(el);
        return { id, label: (el.getAttribute('aria-label') || el.innerText || '').trim().slice(0, 30), on: w.__look(el), idx: w.__seen.length - 1, covered, top };
      });
      if (!f) continue;
      // Quay lại phần tử đầu tiên: đã đi hết một vòng
      if (f.idx > 0 && await page.evaluate(i => (window as any).__seen[0] === (window as any).__seen[i], f.idx)) break;
      stops++;
      const off = await page.evaluate(i => {
        const w = window as any; const e = w.__seen[i] as HTMLElement;
        e.blur(); const v = w.__look(e); e.focus({ focusVisible: true } as FocusOptions); return v;
      }, f.idx);
      if (allowed(ALLOW, f.id, hash, size.width)) continue;
      if (off === f.on) bad.push(`no ring: ${f.id} "${f.label}"`);
      if (f.covered) bad.push(`covered: ${f.id} "${f.label}" under ${f.top || 'outside the window'}`);
    }
    expect(stops, 'the Tab walk reached no control').toBeGreaterThan(0);
    expect(bad).toEqual([]);
  });
}

/* #252 review: Tab vào thanh mục Cài đặt (dính) không được cuộn .main. */
test('#243 Tab into the sticky Settings nav does not scroll the page', async ({ page }) => {
  await openScreen(page, '#/settings', { size: { width: 1280, height: 820 }, theme: 'light' });
  await page.mouse.move(0, 0);
  const main = page.locator('.main');
  await main.evaluate(m => { m.scrollTop = 1500; });
  const before = await main.evaluate(m => m.scrollTop);
  expect(before).toBeGreaterThan(600);
  for (const link of await page.locator('.settings-nav :is(a[href], button)').all()) {
    await link.focus();
    expect(await main.evaluate(m => m.scrollTop)).toBe(before);
  }
});
