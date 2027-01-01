import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { currentNoteId, noteOf } from './helpers';
import { loud, stay, still } from './live-helpers';
import { startTwo, talk } from './two-voices';

/* #329 mảnh 6: màu và tên của câu đang hiện, hàng chấm của lượt chưa có chữ. Phần không cần layout: tests/unit/live-stage.test.ts.
   SHOTS_DIR: lưu ảnh hai người nói, sáng và tối, hai ngôn ngữ, ba cỡ cửa sổ. */
const stage = (page: Page) => page.evaluate(() => {
  const q = (s: string) => document.querySelector<HTMLElement>(s)!; const ground = getComputedStyle(q('.rl-ground > i')).backgroundColor;
  const cx = document.createElement('canvas').getContext('2d')!; const css = (v: string) => { cx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue(v).trim(); return cx.fillStyle; };
  cx.fillStyle = ground; const hex = cx.fillStyle; return { colour: ['none', 'me', 'them'].find(v => css('--voice-' + v) === hex), name: q('.rl-who').textContent, text: q('.rl-say').textContent };
});
const rows = (page: Page) => page.locator('.rl-turn').evaluateAll(els => (els as HTMLElement[]).filter(e => e.offsetParent).map(e => [e.dataset.voice, e.querySelector('strong')!.textContent, /^\d\d:\d\d$/.test(e.querySelector('span')!.textContent!)]));
/** Chữ của các câu trước đang thấy, kèm tên */
const above = (page: Page) => page.locator('#transcript-list .t-line:not(.is-now)').evaluateAll(els => (els as HTMLElement[]).map(e => [e.querySelector<HTMLElement>('.t-spk')!.innerText, e.querySelector('.t-text')!.textContent]));

test('chữ tới muộn: vùng lớn giữ câu cuối với màu và tên của câu đó, không lúc nào trống màu; mỗi lượt một hàng chấm đúng tên, chữ tới thì hàng biến mất, câu theo giờ nói (check 2, 3)', async ({ page }) => {
  test.setTimeout(60_000); const v = await startTwo(page); v.them.push('The first one.', 'The second one.'); v.me.push('Câu của mình.');
  await talk(page, v, 'sys'); await expect.poll(() => stage(page)).toEqual({ colour: 'them', name: 'Others', text: 'The first one.' }); await expect(page.locator('.rl-turns')).toBeHidden();
  await page.evaluate(() => { const w = window as any; w.__bad = 0; const el = document.querySelector<HTMLElement>('.editor.rl')!; w.__t = setInterval(() => { if (!el.dataset.voice || !document.querySelector('.rl-say')!.textContent) w.__bad++; }, 30); });
  v.held = true; await loud(page, 'sys', true); await expect.poll(() => rows(page)).toEqual([['them', 'Others', true]]); await page.waitForTimeout(300); await loud(page, 'sys', false); await page.waitForTimeout(1000);
  await talk(page, v, 'mic'); await expect.poll(() => rows(page)).toEqual([['them', 'Others', true], ['me', 'You', true]]);
  expect(await stage(page)).toEqual({ colour: 'them', name: 'Others', text: 'The first one.' }); expect(await page.locator('#rl-label').textContent()).not.toContain('The');
  v.release(1); await expect.poll(() => rows(page)).toEqual([['me', 'You', true]]); await expect.poll(() => stage(page)).toEqual({ colour: 'them', name: 'Others', text: 'The second one.' });
  await stay(page); v.held = false; v.release(); await expect(page.locator('.rl-turns')).toBeHidden(); await expect.poll(() => stage(page)).toEqual({ colour: 'me', name: 'You', text: 'Câu của mình.' });
  expect(await above(page)).toEqual([['Others', 'The first one.'], ['Others', 'The second one.']]); expect(await page.evaluate(() => (window as any).__bad)).toBe(0);
  expect((await noteOf(page, await currentNoteId(page))).transcript.map((l: any) => l[1])).toEqual(['The first one.', 'The second one.', 'Câu của mình.']);
});

test('hai bên nói qua lại 0,5 giây một lần trong 10 giây: nhãn đổi nhiều nhất 1,2 giây một lần; màu và tên của vùng lớn chỉ đổi cùng chữ (check 4)', async ({ page }) => {
  test.setTimeout(90_000); const v = await startTwo(page); v.me.push(...Array.from({ length: 40 }, (_, i) => `Mình nói câu ${i}.`)); v.them.push('Mở đầu.', ...Array.from({ length: 40 }, (_, i) => `They say ${i}.`)); await talk(page, v, 'sys'); await expect.poll(async () => (await stage(page)).name).toBe('Others');
  await page.evaluate(() => {
    // Nhãn để trống sau 1,2 giây im; có tiếng lại thì tên cũ (Others) hiện lại trước, đó không phải một lần đổi tên
    const w = window as any; w.__who = [[-Infinity, 'them']]; w.__seen = []; const el = document.querySelector<HTMLElement>('.editor.rl')!; const label = document.querySelector<HTMLElement>('#rl-label')!;
    new MutationObserver(() => { const x = label.dataset.who; if (x && w.__who.at(-1)?.[1] !== x) w.__who.push([performance.now(), x]); }).observe(label, { attributes: true, attributeFilter: ['data-who'] });
    const note = () => { const s = [el.dataset.voice, document.querySelector('.rl-who')!.textContent, document.querySelector('.rl-say')!.textContent]; if (JSON.stringify(w.__seen.at(-1)?.[1]) !== JSON.stringify(s)) w.__seen.push([performance.now(), s]); };
    // Chữ lớn được ghi lại mà không đổi: người dùng không thấy, nhưng vùng đang chọn và nhóm hoàn tác mất
    w.__same = 0; const say = document.querySelector('.rl-say')!; let was = say.textContent; new MutationObserver(() => { if (say.textContent === was) w.__same++; was = say.textContent; }).observe(say, { subtree: true, childList: true, characterData: true });
    note(); new MutationObserver(note).observe(el, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['data-voice'] });
  });
  for (let i = 0; i < 20; i++) { await page.evaluate(k => { const w = window as any; w.__loud('mic', k % 2 === 0); w.__loud('sys', k % 2 === 1); }, i); await page.waitForTimeout(500); }
  await loud(page, 'mic', false); await loud(page, 'sys', false); await page.waitForTimeout(1500); await stay(page);
  const { who, seen } = await page.evaluate(() => ({ who: (window as any).__who as [number, string][], seen: (window as any).__seen as [number, [string, string, string]][] }));
  expect(who.length).toBeGreaterThan(4); expect(Math.min(...who.slice(1).map((x, i) => x[0] - who[i]![0]))).toBeGreaterThan(1100);
  expect(seen.length).toBeGreaterThan(3); for (const [, [voice, name, text]] of seen) expect([voice, name]).toEqual(text.startsWith('Mình') ? ['me', 'You'] : ['them', 'Others']);
  expect(await page.evaluate(() => (window as any).__same)).toBe(0);
  // Mỗi lần đổi là một câu mới, đứng ít nhất 1,5 giây
  expect(new Set(seen.map(x => x[1][2])).size).toBe(seen.length); expect(Math.min(...seen.slice(2).map((x, i) => x[0] - seen[i + 1]![0]))).toBeGreaterThan(1400);
});

test('đang gõ ghi chú, đang chọn chữ khi đọc lại: màu, tên và hàng chấm đổi mà con trỏ, chữ và vùng chọn còn nguyên, ⌘Z hoàn tác cả lượt gõ', async ({ page }) => {
  test.setTimeout(90_000); const v = await startTwo(page); v.them.push('Một hai ba.', 'Bốn năm.', 'Sáu bảy.'); v.me.push('Mình nói đây.', 'Tám chín.'); const area = page.locator('#notes-area');
  await talk(page, v, 'sys'); await expect.poll(async () => (await stage(page)).name).toBe('Others'); v.held = true; await area.click(); const place = await area.boundingBox();
  await page.keyboard.type('abc '); await loud(page, 'mic', true); await page.keyboard.type('def ', { delay: 150 }); await loud(page, 'mic', false); await expect.poll(async () => (await rows(page)).length).toBe(1);
  v.held = false; v.release(); await page.keyboard.type('ghi', { delay: 100 }); await expect.poll(async () => (await stage(page)).name).toBe('You');
  await expect(area).toBeFocused(); await expect(area).toHaveValue('abc def ghi'); expect(await area.boundingBox()).toEqual(place); await page.keyboard.press('ControlOrMeta+z'); await expect(area).toHaveValue('');
  // Đọc lại: chọn chữ qua hai câu
  await page.locator('.rl-now').focus(); await page.keyboard.press('ArrowUp'); await expect(page.locator('.editor.rl.is-reading')).toBeVisible();
  const pick = () => page.evaluate(() => getSelection()!.toString()); await page.evaluate(() => { const t = document.querySelectorAll('#transcript-list .t-text'); getSelection()!.setBaseAndExtent(t[0]!.firstChild!, 0, t[1]!.firstChild!, 4); }); const was = await pick(); expect(was).toContain('Một hai ba.');
  await talk(page, v, 'sys'); await expect(page.locator('.rl-strip')).toContainText('Others: Bốn năm.'); expect(await pick()).toBe(was); await expect(page.locator('.editor.rl.is-reading')).toBeVisible();
  expect(await page.locator('.rl-strip').evaluate(e => getComputedStyle(e).backgroundColor)).toBe(await page.locator('.rl-ground > i').evaluate(e => getComputedStyle(e).backgroundColor));
});

test('Giảm chuyển động: màu, tên và hàng chấm vẫn đổi, không có gì chuyển động, hàng chấm không dài ra', async ({ page }) => {
  test.setTimeout(60_000); await page.emulateMedia({ reducedMotion: 'reduce' }); const v = await startTwo(page); v.them.push('Một.'); v.me.push('Hai.');
  await page.evaluate(() => { const w = window as any; w.__anim = 0; const a = Element.prototype.animate; Element.prototype.animate = function (...x: any) { w.__anim++; return a.apply(this, x); }; });
  await talk(page, v, 'sys'); await expect.poll(async () => (await stage(page)).colour).toBe('them'); v.held = true; await loud(page, 'mic', true); await expect.poll(async () => (await rows(page)).length).toBe(1);
  const width = () => page.locator('.rl-dots').first().evaluate(e => e.getBoundingClientRect().width); const w = await width(); await page.waitForTimeout(600); expect(await width()).toBe(w); await loud(page, 'mic', false);
  v.held = false; v.release(); await expect.poll(async () => (await stage(page)).colour).toBe('me'); expect(await page.evaluate(() => (window as any).__anim)).toBe(0);
});

const LONG = 'Nếu chuyển sang thứ Ba thì phần nghiêng của thiết kế, bản dịch tiếng Anh và trang hướng dẫn đều kịp xong, còn quảng cáo thì phải báo lại cho đối tác.';
const MORE = { en: '+1 turn to write', vi: '+1 lượt đang chép' };
for (const uiLang of ['en', 'vi'] as const) test(`ba cỡ cửa sổ, sáng và tối, ${uiLang}: câu 150 chữ còn đủ khi có hàng chấm, hàng không đè câu, có "+N"; chữ đủ tương phản trên màu người nói`, async ({ page }) => {
  test.setTimeout(90_000); const v = await startTwo(page, { settings: { uiLang, theme: 'system' } }); const other = uiLang === 'vi' ? 'Người khác' : 'Others'; const dir = process.env.SHOTS_DIR;
  v.them.push('Tuần này mình chốt lịch nhé.', LONG); v.me.push('Vâng, để mình gửi cho cả nhóm.'); await talk(page, v, 'sys'); await talk(page, v, 'mic'); await talk(page, v, 'sys'); await expect(page.locator('.rl-say')).toHaveText(LONG, { timeout: 10_000 });
  v.held = true; await talk(page, v, 'mic'); await talk(page, v, 'sys'); await talk(page, v, 'mic');
  // Giao diện Tự động: app đổi theo máy trong lúc đang ghi, nên một bản ghi đo được cả hai
  for (const theme of ['light', 'dark'] as const) for (const [w, h] of [[1280, 820], [900, 700], [360, 560]] as const) {
    await page.emulateMedia({ colorScheme: theme }); await expect(page.locator('html')).toHaveAttribute('data-theme', theme); await page.setViewportSize({ width: w, height: h }); await page.clock.runFor(500); await still(page);
    const m = await page.evaluate(() => {
      const r = (s: string) => document.querySelector(s)!.getBoundingClientRect(); const say = document.querySelector('.rl-say')!; const box = r('.rl-turns'); const shown = [...document.querySelectorAll<HTMLElement>('.rl-turn, .rl-more')].filter(e => e.offsetParent);
      return { over: say.firstElementChild!.getBoundingClientRect().bottom > box.top + 1, long: say.classList.contains('is-long'), out: shown.filter(e => { const b = e.getBoundingClientRect(); return b.right > r('.rl-now').right + .5 || b.bottom > r('.rl-now').bottom + .5 || e.scrollWidth > e.clientWidth + 1; }).length, rows: shown.length - 1, more: document.querySelector('.rl-more')!.textContent, high: document.querySelector<HTMLElement>('.rl-turn')!.offsetHeight, want: innerWidth < 768 ? 18 : 22 };
    });
    expect(m).toMatchObject({ over: false, long: false, out: 0 }); expect(m.high).toBe(m.want); if (w > 360) expect([m.rows, m.more]).toEqual([2, MORE[uiLang]]); else expect(m.rows).toBeGreaterThanOrEqual(1);
    expect(await stage(page)).toMatchObject({ colour: 'them', name: other }); if (dir) await page.screenshot({ path: path.join(dir, `rec-${w}-${theme}-${uiLang}.png`) });
    if (dir) { await page.locator('.rl-now').focus(); await page.keyboard.press('ArrowUp'); await page.waitForTimeout(500); await page.screenshot({ path: path.join(dir, `rec-read-${w}-${theme}-${uiLang}.png`) }); await page.keyboard.press('Escape'); await page.waitForTimeout(400); }
    // Độ tương phản của mọi chữ trên màu người nói, đo từ màu thật trên trang
    const ratios = await page.evaluate(() => {
      const cx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!; const lum = (c: string) => { cx.clearRect(0, 0, 1, 1); cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); const [r, g, b] = [...cx.getImageData(0, 0, 1, 1).data].map(x => { const v = x / 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * r! + .7152 * g! + .0722 * b!; };
      const cr = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x! + .05) / (y! + .05); }; const css = (s: string, p: string) => getComputedStyle(document.querySelector(s)!).getPropertyValue(p); const paper = css('.editor.rl', 'background-color');
      const root = getComputedStyle(document.documentElement); return [...['.rl-who', '.rl-time', '.rl-say', '.rl-turn strong', '.rl-turn span', '.rl-more'].flatMap(s => ['--voice-me', '--voice-them'].map(v => cr(css(s, 'color'), root.getPropertyValue(v).trim()))), cr(css('.t-line .t-spk', 'color'), paper)];
    });
    expect(Math.min(...ratios), `${theme}, ${w} px`).toBeGreaterThanOrEqual(4.5);
    if (dir) { await page.locator('.rl-now').focus(); await page.keyboard.press('ArrowUp'); await page.waitForTimeout(500); await page.screenshot({ path: path.join(dir, `rec-read-${w}-${theme}-${uiLang}.png`) }); await page.keyboard.press('Escape'); await page.waitForTimeout(400); }
  }
});

test('người khác nói lần đầu lúc câu rất dài đang hiện: câu được đo lại, hàng chấm không đè lên chữ', async ({ page }) => {
  test.setTimeout(60_000); await page.setViewportSize({ width: 1280, height: 820 }); const v = await startTwo(page); await page.evaluate(() => { (window as any).__loud('sys', false); });
  v.me.push('Một câu rất dài để lấp đầy vùng chữ lớn của màn đang ghi. '.repeat(13).trim()); await talk(page, v, 'mic'); await expect.poll(async () => (await stage(page)).text!.length).toBeGreaterThan(600);
  v.held = true; await loud(page, 'sys', true); await expect.poll(async () => (await rows(page)).length).toBe(1);
  expect(await page.evaluate(() => document.querySelector('.rl-turns')!.getBoundingClientRect().top - document.querySelector('.rl-say')!.getBoundingClientRect().bottom)).toBeGreaterThanOrEqual(0); await loud(page, 'sys', false); v.held = false; v.release();
});
