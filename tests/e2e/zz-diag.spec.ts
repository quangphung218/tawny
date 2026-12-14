import { expect, test } from '@playwright/test';
import { openScreen } from './sweep';

/* TẠM, không merge: đo thẻ báo cuộc họp trên Linux CI cho #255. */
test('diag detect', async ({ page }) => {
  await openScreen(page, '#/settings', { size: { width: 1280, height: 820 }, theme: 'light' });
  await page.mouse.move(0, 0);
  const out = await page.evaluate(async () => {
    await document.fonts.ready;
    const r = (e: Element) => { const b = e.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.top), Math.round(b.width), Math.round(b.height)]; };
    const card = document.querySelector('.detect-card')!;
    const walk = [...card.querySelectorAll('*')].filter(e => (e as HTMLElement).innerText !== undefined && e.children.length === 0 || e.matches('.btn, .detect-actions, .detect-consent'))
      .map(e => { const cs = getComputedStyle(e); return { tag: e.tagName + '.' + [...e.classList].join('.'), txt: (e as HTMLElement).innerText?.slice(0, 40), rect: r(e), ff: cs.fontFamily.slice(0, 40), fs: cs.fontSize, lh: cs.lineHeight, fw: cs.fontWeight }; });
    const fonts = [...document.fonts].filter(f => f.status === 'loaded').map(f => f.family + ' ' + f.weight + ' ' + f.unicodeRange.slice(0, 12));
    return { detectH: getComputedStyle(document.documentElement).getPropertyValue('--detect-h'), card: r(card), walk, fonts };
  });
  console.log('DIAGDETECT ' + JSON.stringify(out));
  expect(JSON.stringify(out)).toBe('show');
});
