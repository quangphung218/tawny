import { readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { closeApp, launchApp, readStore, STORE_KEY, writeStore, removeTempDir, relaunchApp, TO_END } from './launch';

/* #160: kho 200 cuộc họp một giờ (900 dòng lời thoại mỗi cuộc, khoảng 18 triệu ký tự, gấp ba hạn mức localStorage) mở, sửa và
   mở lại được ở bản desktop: ghi chú nằm trong userData/notes/, mỗi lần lưu chỉ ghi ghi chú đổi.
   Tiêu chí của issue: phần đồng bộ khi gõ có median ≤ 2 ms; lần lưu gộp (chạy trên luồng chính) không quá 16 ms.
   Ca ở PR dùng kho nhỏ hơn và kiểm file nào được ghi; ca @perf đo mili giây. */
const MEETINGS = 200;
const LINES = 900;
const KEYS = 30;
const LINE = 'Phần này mình đã thống nhất với nhóm thiết kế rồi, tuần sau sẽ chạy thử với khách hàng và gửi báo cáo cho cả nhóm';

function dirSize(d: string): number { let n = 0; for (const f of readdirSync(d)) { const st = statSync(path.join(d, f)); n += st.isFile() ? st.size : 0; } return n; }
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

/** Kho chỉ gồm `count` cuộc họp một giờ, id n-big-<i>. Trả số ký tự */
async function seed(page: Page, count: number): Promise<number> {
  const s = await readStore(page); const base = s.notes[0];
  s.notes = Array.from({ length: count }, (_, i) => ({
    ...base, id: `n-big-${i}`, title: `Họp dài ${i + 1}`, calendar: false, duration: 60, raw: '', audio: undefined,
    transcript: Array.from({ length: LINES }, (_, j) => [['me', 'minh', 'thu', 'quan'][j % 4], `${LINE} (${i}-${j})`, j * 4, j * 4 + 3.5]),
  }));
  await writeStore(page, s); return JSON.stringify(s.notes).length;
}

test('20 cuộc họp một giờ: gõ ghi chú chỉ ghi lại file của ghi chú đó, không ghi lời thoại; đổi cài đặt không ghi ghi chú nào', async () => {
  test.setTimeout(120_000);
  const run = await launchApp(); const { userData } = run;
  try {
    expect(await seed(run.page, 20)).toBeGreaterThan(1_800_000); await closeApp(run.app, { userData });
    const a = await relaunchApp(userData); const { page } = a; const dir = path.join(userData, 'notes');
    // Mỗi lần ghi thay file bằng file mới (rename), nên số inode đổi
    const files = () => Object.fromEntries(readdirSync(dir).filter(f => /^n-big-\d+\.(t\.)?json$/.test(f)).map(f => [f, statSync(path.join(dir, f)).ino]));
    const changed = (was: Record<string, number>) => Object.entries(files()).filter(([f, ino]) => was[f] !== ino).map(([f]) => f);
    await page.evaluate(() => { location.hash = '#/note/n-big-0'; }); await page.locator('.mt-tabs [data-value="mine"]').click(); await expect(page.locator('#notes-area')).toBeVisible();
    const before = files(); expect(Object.keys(before)).toHaveLength(40);
    await page.locator('#notes-area').click(); await page.keyboard.press(TO_END); await page.keyboard.type(' gõ thử');
    await expect.poll(async () => (await readStore(page)).notes[0].raw).toContain('gõ thử'); expect(changed(before)).toEqual(['n-big-0.json']);
    await page.evaluate(() => { location.hash = '#/settings'; }); const toggle = page.locator('#s-templates input[type="checkbox"]').first(); await toggle.waitFor();
    const typed = files(); const slim = () => page.evaluate(k => localStorage.getItem(k) as string, STORE_KEY); const settings = await slim();
    await toggle.evaluate(el => (el as HTMLInputElement).click()); await expect.poll(slim).not.toBe(settings);
    await closeApp(a.app, { userData }); expect(changed(typed)).toEqual([]);
  } finally { removeTempDir(userData); }
});

test('200 cuộc họp một giờ (~18 triệu ký tự): mở, gõ ghi chú, đổi cài đặt, mở lại; lưu không chặn luồng chính', { tag: '@perf' }, async () => {
  test.setTimeout(300_000);
  const run = await launchApp();
  const { userData } = run;
  try {
    const chars = await seed(run.page, MEETINGS);
    expect(chars).toBeGreaterThan(18_000_000);
    await closeApp(run.app, { userData });
    test.info().annotations.push({ type: 'size', description: `ghi chú ${chars} ký tự; userData/notes ${(dirSize(path.join(userData, 'notes')) / 1e6).toFixed(1)} MB` });

    // Mở: đủ 200 ghi chú
    const t0 = Date.now();
    const a = await relaunchApp(userData);
    await a.page.evaluate(() => { location.hash = '#/note/n-big-0'; });
    await a.page.locator('.mt-tabs [data-value="mine"]').click(); // ghi chú có biên bản mở ở tab Biên bản (#351)
    const area = a.page.locator('#notes-area');
    await area.waitFor();
    const openMs = Date.now() - t0;
    expect((await readStore(a.page)).notes).toHaveLength(MEETINGS);

    // Gõ: đo phần đồng bộ của mỗi phím (như perf-typing.spec.ts) và mọi lần lưu gộp (flush từ hẹn giờ, chạy trên luồng chính)
    await a.page.evaluate(() => {
      const w = window as any; w.__perKey = []; w.__ipc = [];
      window.addEventListener('input', () => { w.__t0 = performance.now(); }, true);
      window.addEventListener('input', () => { w.__perKey.push(performance.now() - w.__t0); });
    });
    await area.click();
    await a.page.keyboard.press(TO_END);
    const text = ' gõ thử với kho 200 cuộc họp'.padEnd(KEYS, '.');
    await a.page.keyboard.type(text, { delay: 125 });
    const perKey: number[] = await a.page.evaluate(() => (window as any).__perKey.slice());
    // Lưu gộp chạy khi rời ô: đo lần flush đồng bộ (blur gọi flushSave ngay)
    const flushMs: number[] = await a.page.evaluate(async () => {
      const out: number[] = [];
      for (let i = 0; i < 5; i++) {
        const el = document.querySelector('#notes-area') as HTMLTextAreaElement;
        el.value += String(i); el.dispatchEvent(new Event('input', { bubbles: true }));
        const t = performance.now(); window.dispatchEvent(new Event('blur')); out.push(performance.now() - t);
        await new Promise(r => setTimeout(r, 50));
      }
      return out;
    });
    // Một lần lưu cả kho (đổi cài đặt: save() so mọi ghi chú)
    await a.page.evaluate(() => { location.hash = '#/settings'; });
    const toggle = a.page.locator('#s-templates input[type="checkbox"]').first();
    await toggle.waitFor();
    const fullMs: number = await a.page.evaluate(() => new Promise<number>(res => {
      const el = document.querySelector('#s-templates input[type="checkbox"]') as HTMLInputElement;
      let t = 0;
      window.addEventListener('change', () => { t = performance.now(); }, { capture: true, once: true });
      window.addEventListener('change', () => res(performance.now() - t), { once: true });
      el.click();
    }));
    const perf = `mở ${openMs} ms; mỗi phím median ${median(perKey).toFixed(2)} ms, max ${Math.max(...perKey).toFixed(2)} ms; lưu gộp (blur) ${flushMs.map(x => x.toFixed(2)).join(', ')} ms; lưu cả kho (đổi cài đặt) ${fullMs.toFixed(2)} ms`;
    test.info().annotations.push({ type: 'perf', description: perf }); console.log(perf);
    expect(perKey).toHaveLength(KEYS);
    expect(median(perKey), 'median phần đồng bộ của một phím').toBeLessThanOrEqual(2);
    expect(median(flushMs), 'median lần lưu gộp').toBeLessThanOrEqual(2);
    expect(Math.max(...flushMs), 'lần lưu gộp chậm nhất').toBeLessThanOrEqual(16);
    expect(fullMs, 'lưu cả kho khi đổi cài đặt').toBeLessThanOrEqual(50);
    await closeApp(a.app, { userData });

    // Mở lại: chữ vừa gõ còn, đủ 200 ghi chú, lời thoại đủ dòng
    const b = await relaunchApp(userData);
    const after = await readStore(b.page);
    expect(after.notes).toHaveLength(MEETINGS);
    expect(after.notes[0].raw).toContain(text.trim());
    expect(after.notes[MEETINGS - 1].transcript).toHaveLength(LINES);
    expect(await b.page.evaluate(k => (localStorage.getItem(k) as string).length, STORE_KEY)).toBeLessThan(200_000);
    await closeApp(b.app, { userData });
  } finally { removeTempDir(userData); }
});
