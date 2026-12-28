import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';

/* #69: axe-core trên cả 10 màn (8 màn chính, làm quen, bảng lệnh ⌘K), sáng và tối, khổ mặc định của bản desktop 1280×820.
   Không cho phép vi phạm nào, kể cả mức minor: thêm vi phạm mới thì spec đỏ. */
const STORE_KEY = 'tawny-v1';
const AXE = createRequire(import.meta.url).resolve('axe-core/axe.min.js');

test.use({ viewport: { width: 1280, height: 820 } });

type Screen = { name: string; hash: string; onboarded: boolean; palette?: boolean; tab?: string; analysis?: boolean };
const SCREENS: Screen[] = [
  ...['#/home', '#/notes', '#/note/n-standup-0210', '#/tasks', '#/person/leo%20garcia', '#/recordings', '#/settings/ai', '#/settings']
    .map(hash => ({ name: hash.slice(2), hash, onboarded: true })),
  // Trình soạn: tab Biên bản là màn mặc định ở trên; thêm Ghi chú của tôi và hộp Phân tích mở từ ⋯ (#351)
  { name: 'note/mine', hash: '#/note/n-standup-0210', onboarded: true, tab: 'mine' },
  { name: 'note/analysis', hash: '#/note/n-standup-0210', onboarded: true, analysis: true },
  { name: 'onboarding', hash: '#/home', onboarded: false },
  { name: 'palette', hash: '#/home', onboarded: true, palette: true },
];

async function open(page: Page, s: Screen, theme: 'light' | 'dark') {
  await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
  // SpeechRecognition.available({ processLocally }) làm renderer Chromium headless crash (xem parity.spec.ts).
  await page.addInitScript(() => {
    const w = window as any;
    for (const C of [w.SpeechRecognition, w.webkitSpeechRecognition]) if (C) Object.defineProperty(C, 'available', { value: undefined, configurable: true });
  });
  await page.goto('/#/home');
  await page.waitForFunction(k => !!localStorage.getItem(k), STORE_KEY);
  await page.evaluate(([k, onboarded]) => {
    const st = JSON.parse(localStorage.getItem(k as string) as string);
    st.settings.onboarded = onboarded; localStorage.setItem(k as string, JSON.stringify(st));
  }, [STORE_KEY, s.onboarded] as const);
  await page.goto('/' + s.hash);
  await page.reload();
  await page.locator(s.onboarded ? '#view .screen' : '#onboard-root .onboard-card').first().waitFor();
  if (s.tab) await page.locator(`[data-action="note-tab"][data-value="${s.tab}"]`).click();
  if (s.analysis) { await page.locator('.toolbar [data-action="open-note-menu"]').click(); await page.locator('.menu [data-action="open-analysis"]').click(); await page.locator('#modal-root .analysis').waitFor(); }
  if (s.palette) { await page.keyboard.press('ControlOrMeta+k'); await page.locator('#palette-input').waitFor(); }
  // Hết chuyển động vào màn (stagger, mascot)
  await page.waitForTimeout(300);
}

for (const theme of ['light', 'dark'] as const) {
  for (const s of SCREENS) {
    test(`axe: ${s.name} (${theme})`, async ({ page }) => {
      await open(page, s, theme);
      await page.addScriptTag({ path: AXE });
      const found = await page.evaluate(async () => {
        const r = await (window as any).axe.run(document, { resultTypes: ['violations'] });
        return r.violations.map((v: any) => `${v.impact} ${v.id}: ${v.nodes.map((n: any) => n.target.join(' ')).join(', ')}`);
      });
      expect(found).toEqual([]);
    });
  }
}

/* #69: mỗi ô chọn tự vẽ ở Cài đặt có tên đúng bằng nhãn của select gốc, cả khi màn vẽ lại bằng morph (HTML mới dựng trong
   cây chưa gắn vào trang, sel.labels rỗng ở đó). Bản desktop vẽ lại Cài đặt ngay khi vào (quyền, theo dõi cuộc họp). */
test('Settings: every combobox is named after its label, before and after a re-render', async ({ page }) => {
  await open(page, { name: 'settings', hash: '#/settings', onboarded: true }, 'light');
  const names = () => page.evaluate(() => Array.from(document.querySelectorAll<HTMLElement>('#view .sel-box')).map(b => {
    const sel = b.previousElementSibling as HTMLSelectElement;
    return { id: b.id, name: b.getAttribute('aria-label'), label: (sel.labels[0]?.textContent || '').trim() };
  }));
  const check = async () => { const list = await names(); expect(list.length).toBeGreaterThan(5); for (const x of list) expect(x.name, x.id).toBe(x.label); };
  await check();
  // Đổi chất lượng ghi âm: render() so khác DOM (morph) cả màn
  await page.locator('#quality-select-cb').click();
  await page.locator('.sel-pop .sel-opt[aria-selected="false"]').first().click();
  await expect(page.locator('.sel-pop')).toHaveCount(0);
  await check();
});
