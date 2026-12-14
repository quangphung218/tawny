import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { allowed, openScreen, SCREENS, SIZES, type Allow } from './sweep';

/* #244: quét mọi phần tử có chữ trên từng màn chính (hai ngôn ngữ, hai cỡ cửa sổ). Báo phần tử:
   (1) self: tự cắt chữ, scrollWidth > clientWidth + 1 với overflow hidden|clip hoặc text-overflow ellipsis;
   (2) ancestor: hộp vượt ra ngoài phần tử cha gần nhất có overflow hidden|clip (ca "Analy" của #236);
   (3) outside: mép phải ra ngoài cửa sổ mà không phần tử cha nào cuộn ngang.
   (4) rail: nằm ngoài phần đang hiện của hàng cuộn ngang giấu thanh cuộn (scrollbar-width: none). Id là id của hàng.
   Bỏ qua phần tử ẩn (.sr-only, clip, rộng hoặc cao ≤ 2 px, chữ trong suốt, visibility hidden) và phần tử trong vùng
   cuộn ngang có thanh cuộn. Dấu "…" cố ý dùng class .od-truncate, spec bỏ qua class đó. Chữ có title đủ chữ vẫn bị báo.
   Thêm ca #236: ghi chú có 2 bản tóm tắt và tên model dài, mở tab Tóm tắt (nút chọn phiên bản hiện cạnh tab).
   Ngoại lệ: clip-sweep.allow.json, mỗi dòng một lý do. */
const ALLOW: Allow[] = JSON.parse(readFileSync(new URL('./clip-sweep.allow.json', import.meta.url), 'utf8'));

const NOTE = 'n-standup-0210';
const VERSIONS = `const n = s.notes.find(x => x.id === '${NOTE}');
  const m = 'qwen2.5:14b-instruct-q4_K_M';
  n.versions = [{ id: 'v-old', at: 1765000000000, provider: 'ollama', model: 'llama3.1:8b', seconds: 4, edited: false, data: JSON.parse(JSON.stringify(n.enhanced)) },
    { id: 'v-new', at: 1765100000000, provider: 'ollama', model: m, seconds: 5, edited: false, data: null }];
  n.vActive = 'v-new'; n.enhanced.by = { provider: 'ollama', model: m, at: 1765100000000 };`;

type Case = { name: string; hash: string; prep?: string; after?: (page: Page) => Promise<void> };
const CASES: Case[] = [
  ...SCREENS.map(hash => ({ name: hash, hash })),
  {
    name: '#/note summary with version picker (#236)', hash: '#/note/' + NOTE, prep: VERSIONS,
    after: async page => {
      await page.locator('[data-action="note-tab"][data-value="enhanced"]').click();
      await expect(page.locator('.pane-head-tabs [data-action="ver-menu"]')).toBeVisible();
    },
  },
];

for (const size of SIZES) for (const lang of ['en', 'vi'] as const) for (const c of CASES) {
  test(`#244 no clipped text: ${c.name} ${size.width}px ${lang}`, async ({ page }) => {
    await openScreen(page, c.hash, { size, lang, prep: c.prep });
    if (c.after) await c.after(page);
    const hits = await page.evaluate(() => {
      const vw = document.documentElement.clientWidth; const out: { id: string; text: string; kind: string }[] = [];
      const scrolls = (s: CSSStyleDeclaration) => /(auto|scroll)/.test(s.overflowX);
      for (const el of document.querySelectorAll<HTMLElement>('body *')) {
        const s = getComputedStyle(el); const r = el.getBoundingClientRect();
        if (r.width <= 2 || r.height <= 2 || s.clip !== 'auto' || s.color === 'rgba(0, 0, 0, 0)' || s.visibility === 'hidden') continue;
        if (el.classList.contains('od-truncate') || scrolls(s)) continue;
        const text = (el.innerText || '').trim();
        if (!text || el.children.length > 3) continue;
        let inScroller = false, byAncestor = false, hiddenRail: HTMLElement | null = null;
        for (let e = el.parentElement; e && e !== document.body; e = e.parentElement) {
          const cs = getComputedStyle(e);
          if (scrolls(cs)) {
            inScroller = true;
            // Hàng cuộn ngang giấu thanh cuộn (scrollbar-width: none): người dùng không thấy còn mục khuất. Mục nằm ngoài phần
            // đang hiện của hàng thì báo "rail", kể cả khi cuộn được (ca "Analy" của #236). Hàng cuộn cố ý: ngoại lệ theo id hàng.
            if (cs.scrollbarWidth === 'none' && e.scrollWidth > e.clientWidth + 1) {
              const p = e.getBoundingClientRect();
              if (r.right > p.right + 1 || r.left < p.left - 1) hiddenRail = e;
            }
            break;
          }
          if (/(hidden|clip)/.test(cs.overflowX) && cs.clip === 'auto' && e.getBoundingClientRect().width > 2) {
            const p = e.getBoundingClientRect(); byAncestor = r.right > p.right + 1 || r.left < p.left - 1; break;
          }
        }
        const name = (e: HTMLElement) => e.id ? '#' + e.id : `${e.tagName.toLowerCase()}.${[...e.classList].join('.')}`;
        if (hiddenRail) { out.push({ id: name(hiddenRail), text: text.slice(0, 30), kind: 'rail' }); continue; }
        if (inScroller) continue;
        const self = el.scrollWidth > el.clientWidth + 1 && (/(hidden|clip)/.test(s.overflowX) || s.textOverflow === 'ellipsis');
        const outside = r.right > vw + 1;
        if (self || byAncestor || outside) out.push({ id: name(el), text: text.slice(0, 30), kind: self ? 'self' : byAncestor ? 'ancestor' : 'outside' });
      }
      return out;
    });
    expect(hits.filter(h => !allowed(ALLOW, h.id, c.hash, size.width)).map(h => `${h.id} "${h.text}" ${h.kind}`)).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'page scrolls sideways').toBeLessThanOrEqual(0);
  });
}
