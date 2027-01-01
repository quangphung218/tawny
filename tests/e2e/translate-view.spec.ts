import { expect, test, type Page } from '@playwright/test';
import { openSide } from './side-tab';
import { reopen } from './strip/meeting';
import { countWork } from './work';

/* #287 mục 3: cách xem bản dịch với lời thoại dài hai giờ (1.800 dòng). Lời thoại chỉ vẽ một phần (transcript/window.ts), nên đổi cách xem làm mọi dòng
   đổi chiều cao: dòng đang đọc phải ở nguyên chỗ. Việc dịch thật: electron/translate.spec.ts */
const KEY = 'tawny-v1'; const NOTE = 'n-standup-0210'; const LINES = 1800;
async function open(page: Page, tr: boolean, width = 1280) {
  // SpeechRecognition.available({ processLocally }) làm renderer Chromium headless crash (xem parity.spec.ts).
  await page.addInitScript(() => { const w = window as any; for (const C of [w.SpeechRecognition, w.webkitSpeechRecognition]) if (C) Object.defineProperty(C, 'available', { value: undefined, configurable: true }); });
  await page.setViewportSize({ width, height: 800 }); await page.goto('/#/home'); await page.waitForFunction(k => !!localStorage.getItem(k), KEY);
  await page.evaluate(([k, id, count, on]) => {
    const s = JSON.parse(localStorage.getItem(k as string)!); s.settings.onboarded = true; const n = s.notes.find((x: any) => x.id === id);
    n.transcript = Array.from({ length: count as number }, (_, i) => { const text = `Line ${i}: we agreed on the plan and the team will send the report to the customer.${i % 3 ? '' : ' Then we talked about the budget for the next quarter and the open bugs.'}`;
      return ['spk2', text, i * 4, i * 4 + 3, null, ...(on ? [{ s: text, t: `Dòng ${i}: ta đã thống nhất kế hoạch, nhóm sẽ gửi báo cáo cho khách hàng.`, ...(i === 1 ? { c: 1 } : {}) }] : [])]; });
    if (on) n.tr = { on: true, done: true }; localStorage.setItem(k as string, JSON.stringify(s));
  }, [KEY, NOTE, LINES, tr] as const);
  await reopen(page, `#/note/${NOTE}`); await openSide(page);
  await expect(page.locator('#transcript-list .t-line').first()).toBeVisible();
}
const pick = (page: Page, v: string) => page.locator(`[data-action="t-tr-view"][data-value="${v}"]`);
/** Khung cuộn của lời thoại, và dòng đầu tiên đang thấy kèm khoảng cách tới mép khung */
const reading = (page: Page) => page.evaluate(() => {
  let box = document.querySelector('#transcript-list') as HTMLElement; while (box.parentElement && !(box.scrollHeight > box.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
  const top = Math.max(0, box.getBoundingClientRect().top); const l = [...document.querySelectorAll<HTMLElement>('#transcript-list .t-line')].find(x => x.getBoundingClientRect().bottom > top + 1)!; return { i: Number(l.dataset.i), top: l.getBoundingClientRect().top - top, nodes: document.querySelectorAll('#transcript-list .t-line').length };
});
const scrollTo = async (page: Page, share: number) => { await page.evaluate(x => { let b = document.querySelector('#transcript-list') as HTMLElement; while (b.parentElement && !(b.scrollHeight > b.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(b).overflowY))) b = b.parentElement; b.scrollTop = b.scrollHeight * x; }, share); await page.waitForTimeout(300); };

test('đổi cách xem giữa lời thoại 1.800 dòng: dòng đang đọc ở nguyên chỗ, DOM không vẽ cả bài', async ({ page }) => {
  await open(page, true); await scrollTo(page, 0.5); const at = await reading(page); expect(at.i).toBeGreaterThan(300);
  for (const v of ['both', 'tr', 'orig']) { await pick(page, v).click(); await expect(pick(page, v)).toHaveAttribute('aria-pressed', 'true'); await page.waitForTimeout(200); const now = await reading(page); expect(Math.abs(now.i - at.i), v).toBeLessThanOrEqual(1); expect(now.nodes).toBeLessThan(600); }
});
test('mở ghi chú 1.800 dòng: có bản dịch thì app làm việc chưa tới gấp rưỡi so với không có, và không vẽ cả bài', async ({ browser }) => {
  const calls: Record<string, number> = {};
  for (const tr of [false, true]) {
    const page = await browser.newPage(); await open(page, tr); if (tr) await pick(page, 'both').click(); await page.evaluate(() => { location.hash = '#/home'; }); await expect(page.locator('#home-title')).toBeVisible();
    const work = await countWork(page); await page.evaluate(id => { location.hash = '#/note/' + id; }, NOTE); await expect(page.locator('#transcript-list .t-line').first()).toBeVisible(); await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    calls[String(tr)] = await work.take(); expect((await reading(page)).nodes).toBeLessThan(600); await page.close();
  }
  console.log(`mở ghi chú 1.800 dòng: không dịch ${calls.false} lời gọi hàm, song song ${calls.true}`);
  // Đo được khoảng 233.000 và 243.000: chỉ các dòng đang thấy được vẽ
  expect(calls.false).toBeGreaterThan(5000); expect(calls.true).toBeLessThan(calls.false! * 1.5);
});
test('mở và cuộn: có bản dịch không chậm hơn đáng kể so với không có', { tag: '@perf' }, async ({ browser }) => {
  const ms: Record<string, number[]> = {};
  for (const tr of [false, true]) {
    const page = await browser.newPage(); await open(page, tr); if (tr) await pick(page, 'both').click();
    ms[String(tr)] = await page.evaluate(async id => { const out: number[] = []; for (let k = 0; k < 7; k++) { location.hash = '#/home'; await new Promise(r => setTimeout(r, 120)); const t = performance.now(); location.hash = '#/note/' + id; while (!document.querySelector('#transcript-list .t-line')) await new Promise(r => requestAnimationFrame(r)); out.push(performance.now() - t); } return out.sort((a, b) => a - b); }, NOTE); await page.close();
  }
  const mid = (x: number[]) => x[3]!; test.info().annotations.push({ type: 'perf', description: `mở ghi chú 1.800 dòng, trung vị: không dịch ${mid(ms.false!).toFixed(0)} ms, song song ${mid(ms.true!).toFixed(0)} ms` }); console.log(test.info().annotations.at(-1)!.description);
  expect(mid(ms.true!)).toBeLessThan(mid(ms.false!) * 2 + 60);
});
test('360 px, sáng và tối: song song xếp dọc, không tràn ngang; có dấu dòng khác phụ đề và số dòng', async ({ page }) => {
  await open(page, true, 360); await pick(page, 'both').click(); await expect(page.locator('.t-tr-count')).toHaveText('1 line differs from the captions'); await expect(page.locator('.t-tr-changed')).toHaveCount(1);
  const [a, b] = await page.locator('.t-line[data-i="1"] .t-text').evaluateAll(x => x.map(e => e.getBoundingClientRect().toJSON())); expect(b!.top).toBeGreaterThanOrEqual(a!.bottom - 1); expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await page.screenshot({ path: test.info().outputPath('light.png') }); await page.emulateMedia({ colorScheme: 'dark' }); await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; }); await page.screenshot({ path: test.info().outputPath('dark.png') });
});
test('Tìm khi xem Bản dịch, 1.800 dòng: thấy chữ của bản dịch và tô chỗ khớp; dòng khớp ở bản gốc hiện thêm bản gốc; mỗi phím đọc mỗi dòng một số lượt cố định', async ({ page }) => {
  await open(page, true); await pick(page, 'tr').click(); await page.keyboard.press('ControlOrMeta+f'); const q = page.locator('#t-find-q'); await expect(q).toBeFocused(); await q.fill('khach hang');
  await expect(page.locator('.t-find-count')).toHaveText('1/1800'); await expect(page.locator('.t-line[data-i="0"] mark')).toHaveText('khách hàng'); await expect(page.locator('.t-line[data-i="0"] .t-text')).toHaveCount(1); await page.screenshot({ path: test.info().outputPath('find-tr.png') });
  await q.fill('Line 3:'); await expect(page.locator('.t-find-count')).toHaveText('1/1'); await expect(page.locator('.t-line[data-i="3"] .t-text')).toHaveCount(2); await expect(page.locator('.t-line[data-i="4"] .t-text')).toHaveCount(1); await expect(pick(page, 'tr')).toHaveAttribute('aria-pressed', 'true'); await page.screenshot({ path: test.info().outputPath('find-orig.png') });
  const work = await countWork(page); const perKey = async () => { await q.fill(''); await work.take(); const out: number[] = []; for (const v of ['k', 'kh', 'kha', 'khac', 'khach']) { await q.fill(v); out.push(await work.take()); } return Math.max(...out); };
  const both = await perKey(); await page.locator('[data-action="t-find-close"]').click(); await pick(page, 'orig').click(); await page.keyboard.press('ControlOrMeta+f'); await expect(q).toBeFocused(); const one = await perKey(); console.log(`gõ một chữ ở ô Tìm, 1.800 dòng: bản gốc ${one} lời gọi hàm, bản dịch ${both}`);
  // Đo được khoảng 610 lời gọi hàm mỗi dòng ở bản gốc, 1.260 ở bản dịch (tìm trong cả hai bản)
  expect(one).toBeGreaterThan(LINES); expect(one).toBeLessThan(LINES * 1000); expect(both).toBeLessThan(LINES * 2000);
});
test('Tìm khi xem Bản dịch, 1.800 dòng: gõ không chậm', { tag: '@perf' }, async ({ page }) => {
  await open(page, true); await pick(page, 'tr').click(); await page.keyboard.press('ControlOrMeta+f'); await expect(page.locator('#t-find-q')).toBeFocused();
  const ms = async () => page.evaluate(() => { const i = document.querySelector<HTMLInputElement>('#t-find-q')!; const out: number[] = []; for (const v of ['k', 'kh', 'kha', 'khac', 'khach']) { i.value = v; const t = performance.now(); i.dispatchEvent(new Event('input', { bubbles: true })); out.push(performance.now() - t); } return out.sort((a, b) => a - b)[2]!; });
  const tr = await ms(); await page.locator('[data-action="t-find-close"]').click(); await pick(page, 'orig').click(); await page.keyboard.press('ControlOrMeta+f'); await expect(page.locator('#t-find-q')).toBeFocused(); const orig = await ms(); console.log(`gõ một chữ ở ô Tìm, 1.800 dòng, trung vị: bản gốc ${orig.toFixed(0)} ms, bản dịch ${tr.toFixed(0)} ms`);
  expect(tr).toBeLessThan(500);
});
