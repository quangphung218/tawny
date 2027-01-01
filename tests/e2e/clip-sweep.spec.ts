import { readFileSync } from 'node:fs';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { fakeModels, WAIT_NOTE, waitPrep } from './model-stub';
import { allowed, goScreen, openScreen, SCREENS, SIZES, type Allow } from './sweep';
import { openSide } from './side-tab';

/* #244: quét mọi phần tử có chữ trên từng màn chính (hai ngôn ngữ, hai cỡ cửa sổ). Báo phần tử:
   (1) self: tự cắt chữ, scrollWidth > clientWidth + 1 với overflow hidden|clip hoặc text-overflow ellipsis;
   (2) ancestor: hộp vượt ra ngoài phần tử cha gần nhất có overflow hidden|clip (ca "Analy" của #236);
   (3) outside: mép phải ra ngoài cửa sổ mà không phần tử cha nào cuộn ngang.
   (4) rail: nằm ngoài phần đang hiện của hàng cuộn ngang giấu thanh cuộn (scrollbar-width: none). Id là id của hàng.
   Bỏ qua phần tử ẩn (.sr-only, clip, rộng hoặc cao ≤ 2 px, chữ trong suốt, visibility hidden) và phần tử trong vùng
   cuộn ngang có thanh cuộn. Dấu "…" cố ý dùng class .od-truncate, spec bỏ qua class đó. Chữ có title đủ chữ vẫn bị báo.
   #301: trên cùng màn, mở từng menu sổ đang hiện nút ([aria-haspopup="menu"], src/overlays/menu.ts) và menu con của nó, quét chữ
   trong menu bằng cùng luật (khung menu là cha cắt). Id là "<data-action>: <phần tử>".
   Thêm ca #236: ghi chú có 2 bản tóm tắt và tên model dài, mở tab Tóm tắt (nút chọn phiên bản hiện cạnh tab).
   #317: Playwright chạy Chromium với --hide-scrollbars nên trang rộng hơn app 15 px. Lượt cuối chạy lại 360 px với thanh cuộn chiếm
   chỗ, như macOS đặt "Hiển thị thanh cuộn: Luôn luôn".
   Mỗi test quét mọi màn ở một cỡ cửa sổ và một ngôn ngữ, trong cùng một trang: màn nào sai thì báo tên màn đó rồi quét tiếp. Ca có dữ liệu riêng
   (prep, init) mở lại app.
   Ngoại lệ: clip-sweep.allow.json, mỗi dòng một lý do. */
const ALLOW: Allow[] = JSON.parse(readFileSync(new URL('./clip-sweep.allow.json', import.meta.url), 'utf8'));

const NOTE = 'n-standup-0210';
const VERSIONS = `const n = s.notes.find(x => x.id === '${NOTE}');
  const m = 'qwen2.5:14b-instruct-q4_K_M';
  n.versions = [{ id: 'v-old', at: 1765000000000, provider: 'ollama', model: 'llama3.1:8b', seconds: 4, edited: false, data: JSON.parse(JSON.stringify(n.enhanced)) },
    { id: 'v-new', at: 1765100000000, provider: 'ollama', model: m, seconds: 5, edited: false, data: null }];
  n.vActive = 'v-new'; n.enhanced.by = { provider: 'ollama', model: m, at: 1765100000000 };`;

const TRASH = `const src = s.notes.find(x => x.id === '${NOTE}');
  s.trash = [1, 2].map(i => ({ ...JSON.parse(JSON.stringify(src)), id: 'bin-' + i, deletedAt: Date.now() - i * 9 * 864e5 }));`;

/** menus: data-action của các nút menu ca này phải mở được, để lượt quét menu không pass vì không mở menu nào (#301) */
type Case = { name: string; hash: string; menus?: string[]; prep?: string; after?: (page: Page) => Promise<void>; init?: (page: Page) => Promise<void>; /** chỉ quét màn: menu của ghi chú đã quét ở ca #/note */ screenOnly?: boolean };
const CASES: Case[] = [
  ...SCREENS.map(hash => ({ name: hash, hash, ...(hash === '#/note/' + NOTE ? { menus: ['open-share', 'open-note-menu'] } : {}) })),
  {
    // Lời thoại là một tab (#394): chuyển sang tab đó để quét menu người nói (#300)
    name: '#/note transcript pane', hash: '#/note/' + NOTE, menus: ['t-speaker'],
    after: async page => {
      await openSide(page);
      await expect(page.locator('#transcript-list [data-action="t-speaker"]').first()).toBeVisible();
    },
  },
  {
    name: '#/note summary with versions (#236, #351)', hash: '#/note/' + NOTE, menus: ['open-note-menu'], prep: VERSIONS,
    after: async page => {
      await expect(page.locator('.is-meet .enhanced')).toBeVisible();
    },
  },
  {
    // #350: bảng Chọn phần đưa vào, mở từ menu Gửi biên bản, một phần đang tắt
    name: '#/note choose the parts to send (#350)', hash: '#/note/' + NOTE, screenOnly: true,
    after: async page => {
      await page.locator('.toolbar [data-action="open-share"]').click(); await page.locator('[data-action="share-parts"]').click();
      const panel = page.locator('#send-panel'); await expect(panel).toBeVisible();
      for (const k of ['summary', 'redact']) await panel.locator('label.switch', { has: page.locator(`[name="${k}"]`) }).click();
      const b = (await panel.boundingBox())!; const v = page.viewportSize()!;
      expect(b.x >= 0 && b.y >= 0 && b.x + b.width <= v.width && b.y + b.height <= v.height, JSON.stringify(b)).toBe(true);
      await expect(panel.locator('[data-save="html"]')).toBeInViewport({ ratio: 1 });
    },
  },
  // #316: danh sách thùng rác và trang đọc của ghi chú trong thùng rác
  { name: '#/notes with the Trash filter (#316)', hash: '#/notes', prep: TRASH, screenOnly: true, after: async page => { await page.locator('[data-action="notes-filter"][data-value="trash"]').click(); await expect(page.locator('.trash-row')).toHaveCount(2); } },
  { name: '#/trash note (#316)', hash: '#/trash/bin-1', prep: TRASH, screenOnly: true, after: async page => { await expect(page.locator('.trash-bar')).toBeVisible(); } },
  // #321: ghi chú chờ lời thoại và màn chào, theo từng trạng thái của lượt tải model chép lời (bridge giả của bản desktop)
  ...([['downloading', {}], ['stalled', { state: 'partial', error: 'stalled' }], ['disk full', { state: 'partial', error: 'disk' }], ['not downloaded', { state: 'none', have: 0 }]] as const).flatMap(([what, row]): Case[] => [
    {
      name: `note waiting for its transcript, model ${what} (#321)`, hash: '#/note/' + WAIT_NOTE, prep: waitPrep(), screenOnly: true, init: p => fakeModels(p, row),
      after: async page => {
        const pane = page.locator('[data-action="editor-pane"][data-value="side"]');
        if (await pane.isVisible()) await pane.click();
        await expect(page.locator('[data-wait] [data-w="title"]')).toBeVisible();
      },
    },
    { name: `welcome screen, model ${what} (#321)`, hash: '#/home', prep: 's.settings.onboarded = false;', screenOnly: true, init: p => fakeModels(p, row) },
  ]),
];

type Hit = { id: string; text: string; kind: string };
/** Chữ bị cắt trong `root`: 'body' là cả màn; '.menu…' là một menu đang mở, khi đó khung menu là mép cắt (menu chỉ cuộn dọc). */
const clipped = (page: Page, root: string) => page.evaluate(sel => {
  const vw = document.documentElement.clientWidth; const out: Hit[] = [];
  const box = document.querySelector<HTMLElement>(sel)!; const inMenu = box !== document.body;
  const scrolls = (s: CSSStyleDeclaration) => /(auto|scroll)/.test(s.overflowX);
  for (const el of box.querySelectorAll<HTMLElement>('*')) {
    const s = getComputedStyle(el); const r = el.getBoundingClientRect();
    if (r.width <= 2 || r.height <= 2 || s.clip !== 'auto' || s.color === 'rgba(0, 0, 0, 0)' || s.visibility === 'hidden') continue;
    if (el.classList.contains('od-truncate') || scrolls(s)) continue;
    const text = (el.innerText || '').trim();
    if (!text || el.children.length > 3) continue;
    let inScroller = false, byAncestor = false, hiddenRail: HTMLElement | null = null;
    for (let e = el.parentElement; e && e !== document.body; e = e.parentElement) {
      if (inMenu && e === box) { const p = e.getBoundingClientRect(); byAncestor = r.right > p.right + 1 || r.left < p.left - 1; break; }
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
}, root);

/** Mở từng menu đang có nút hiện trên màn, trả data-action các nút đã mở và chữ bị cắt trong menu (kể cả menu con). */
async function sweepMenus(page: Page) {
  const opened: string[] = []; const hits: Hit[] = [];
  const triggers = page.locator('[aria-haspopup="menu"]:visible:enabled:not([aria-disabled="true"])');
  // Nút người nói có ở mọi dòng lời thoại và mở cùng một menu: mỗi người nói mở ở dòng đầu và dòng cuối
  const keys = await triggers.evaluateAll(els => els.map(e => { const a = (e as HTMLElement).dataset.action || '?'; return a === 't-speaker' ? `${a} ${(e as HTMLElement).innerText.trim()}` : ''; }));
  for (let i = 0; i < keys.length; i++) {
    if (keys[i] && keys.indexOf(keys[i]!) < i && keys.lastIndexOf(keys[i]!) > i) continue;
    const action = (await triggers.nth(i).getAttribute('data-action')) || '?';
    const scan = async (level: 0 | 1) => {
      const sel = `.menu[role="menu"][data-level="${level}"]`;
      await expect(page.locator(sel), `${action}: menu level ${level}`).toBeVisible();
      hits.push(...(await clipped(page, sel)).map(h => ({ ...h, id: `${action}: ${h.id}` })));
    };
    await triggers.nth(i).click(); await scan(0); opened.push(action);
    const subs = page.locator('.menu[data-level="0"] > [aria-haspopup="menu"]:not([aria-disabled="true"])');
    for (let k = 0, n = await subs.count(); k < n; k++) {
      await subs.nth(k).click(); await scan(1);
      // Ở 360 px menu con che mục cha: con trỏ đứng yên thì mục cha hiện lại dưới con trỏ sau Esc và mở lại menu con.
      await page.mouse.move(0, 0);
      await page.keyboard.press('Escape'); await expect(page.locator('.menu[data-level="1"]')).toHaveCount(0);
    }
    await page.keyboard.press('Escape'); await expect(page.locator('.menu')).toHaveCount(0);
  }
  return { opened, hits };
}

type Size = (typeof SIZES)[number];
/** Quét mọi ca trong `page`. each: kiểm thêm trên từng màn */
async function sweep(page: Page, size: Size, lang: 'en' | 'vi', each?: (c: Case) => Promise<void>) {
  const left = (list: Hit[], c: Case) => list.filter(h => !allowed(ALLOW, h.id, c.hash, size.width)).map(h => `${h.id} "${h.text}" ${h.kind}`);
  test.setTimeout(90_000); // 21 màn kèm menu: 7–10 giây trên máy dev
  let plain = false; // trang đang mở có dữ liệu mẫu, không có gì riêng của ca trước
  for (const c of CASES) await test.step(c.name, async () => {
    if (plain && !c.prep && !c.init) await goScreen(page, c.hash);
    else { if (c.init) await c.init(page); await openScreen(page, c.hash, { size, lang, prep: c.prep, fresh: true }); }
    plain = !c.prep && !c.init;
    if (c.after) await c.after(page);
    expect.soft(left(await clipped(page, 'body'), c), c.name).toEqual([]);
    expect.soft(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${c.name}: page scrolls sideways`).toBeLessThanOrEqual(0);
    if (each) await each(c);
    if (c.screenOnly) return;
    // #301: chữ trong menu
    const menus = await sweepMenus(page);
    expect.soft(menus.opened, c.name).toEqual(expect.arrayContaining(c.menus || []));
    expect.soft(left(menus.hits, c), `${c.name}: clipped text in a menu`).toEqual([]);
  });
}

for (const size of SIZES) for (const lang of ['en', 'vi'] as const) test(`#244 no clipped text: every screen, ${size.width}px ${lang}`, ({ page }) => sweep(page, size, lang));

test.describe('#317 visible page scrollbar', () => {
  // launchOptions không đặt được trong describe (cần worker mới): tự mở một Chromium không có --hide-scrollbars
  let browser: Browser;
  test.beforeAll(async ({ playwright }) => { browser = await playwright.chromium.launch({ ignoreDefaultArgs: ['--hide-scrollbars'] }); });
  test.afterAll(() => browser?.close());

  for (const lang of ['en', 'vi'] as const) test(`#244 no clipped text: every screen, 360px ${lang}, scrollbar takes space`, async ({ baseURL }) => {
    const page = await browser.newPage({ baseURL, locale: 'en-US' });
    // macOS chọn thanh cuộn nổi hay chiếm chỗ theo cài đặt của máy: ép thanh cuộn 15 px của trang để máy nào cũng đo như nhau
    await page.addInitScript(() => {
      const sheet = new CSSStyleSheet(); sheet.replaceSync('html::-webkit-scrollbar { width: 15px; }');
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    });
    // Màn dài hơn cửa sổ: thanh cuộn phải thật sự chiếm chỗ, không thì lượt này giống lượt trên
    try { await sweep(page, SIZES[1], lang, async c => { if (c.hash.startsWith('#/note/')) expect.soft(await page.evaluate(() => window.innerWidth - document.documentElement.clientWidth), c.name).toBe(15); }); }
    finally { await page.close(); }
  });
});
