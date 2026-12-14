import { expect, test } from '@playwright/test';
import { openScreen } from './sweep';

/* TẠM, không merge: đo hình học trên Linux CI cho #255. */
test('diag nav', async ({ page }) => {
  await openScreen(page, '#/settings', { size: { width: 1280, height: 820 }, theme: 'light' });
  await page.mouse.move(0, 0);
  const out = await page.evaluate(async () => {
    const m = document.querySelector('.main') as HTMLElement;
    const r = (e: Element) => { const b = e.getBoundingClientRect(); return [Math.round(b.top), Math.round(b.bottom), Math.round(b.height)]; };
    const res: any = { ua: navigator.userAgent, inner: [innerWidth, innerHeight], vv: visualViewport && [visualViewport.width, visualViewport.height],
      main: r(m), mainClient: [m.clientHeight, m.scrollHeight], mainCs: { sp: getComputedStyle(m).scrollPaddingBottom, spt: getComputedStyle(m).scrollPaddingTop, ov: getComputedStyle(m).overflowY },
      nav: r(document.querySelector('.settings-nav')!), body: document.body.className, links: [] };
    const links = [...document.querySelectorAll('.settings-nav :is(a[href], button)')] as HTMLElement[];
    for (const l of links) {
      m.scrollTop = 1500; await new Promise(f => requestAnimationFrame(() => f(0)));
      const before = m.scrollTop; const rect = r(l); const cs = getComputedStyle(l);
      l.focus(); const afterFocus = m.scrollTop;
      m.scrollTop = 1500; l.blur(); await new Promise(f => requestAnimationFrame(() => f(0)));
      l.scrollIntoView({ block: 'nearest' }); const afterNearest = m.scrollTop;
      res.links.push({ t: l.textContent!.trim().slice(0, 14), rect, smt: cs.scrollMarginTop, smb: cs.scrollMarginBottom, before, afterFocus, afterNearest });
    }
    return res;
  });
  console.log('DIAGNAV ' + JSON.stringify(out));
  expect(JSON.stringify(out)).toBe('show');
});

test('diag ai', async ({ page }) => {
  await openScreen(page, '#/settings/ai', { size: { width: 1280, height: 520 }, theme: 'light' });
  const pick = '[data-action="ai-provider"][data-slot="llm"][data-value="oai-local"]';
  await page.locator(pick).scrollIntoViewIfNeeded();
  const out = await page.evaluate(async (s) => {
    const m = document.querySelector('.main') as HTMLElement;
    const r = (e: Element) => { const b = e.getBoundingClientRect(); return [Math.round(b.top), Math.round(b.bottom), Math.round(b.height)]; };
    const el = document.querySelector(s) as HTMLElement; const cs = getComputedStyle(el);
    const head = document.querySelector('.screen-head');
    const res: any = { inner: [innerWidth, innerHeight], main: r(m), mainClient: m.clientHeight, head: head && r(head), card: r(el), smt: cs.scrollMarginTop, smb: cs.scrollMarginBottom, tag: el.tagName, st0: m.scrollTop };
    el.focus(); res.stFocus = m.scrollTop; res.cardAfter = r(el);
    return res;
  }, pick);
  console.log('DIAGAI ' + JSON.stringify(out));
  expect(JSON.stringify(out)).toBe('show');
});
