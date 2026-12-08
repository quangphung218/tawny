import { readdirSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { acceptDialogs, assertTempUserData, closeApp, launchApp, readStore, ROOT, STORE_KEY, writeStore } from './launch';

/* #160: kho 200 cuộc họp một giờ (900 dòng lời thoại mỗi cuộc, khoảng 18 triệu ký tự, gấp ba hạn mức localStorage) mở, sửa và
   mở lại được ở bản desktop: ghi chú nằm trong userData/notes/, mỗi lần lưu chỉ ghi ghi chú đổi.
   Tiêu chí của issue: phần đồng bộ khi gõ có median ≤ 2 ms; lần lưu gộp (chạy trên luồng chính) không quá 16 ms. */
const MEETINGS = 200;
const LINES = 900;
const KEYS = 30;
const LINE = 'Phần này mình đã thống nhất với nhóm thiết kế rồi, tuần sau sẽ chạy thử với khách hàng và gửi báo cáo cho cả nhóm';

async function relaunch(userData: string): Promise<{ app: ElectronApplication; page: Page }> {
  const app = await electron.launch({ args: ['--use-mock-keychain', ROOT], cwd: ROOT, env: { ...process.env, TAWNY_USER_DATA: userData, VITE_DEV_SERVER_URL: '', TAWNY_WHISPER_BIN: 'off', TAWNY_AGENT_PATH: '' } as Record<string, string> });
  await assertTempUserData(app);
  const page = await app.firstWindow();
  acceptDialogs(page);
  await page.waitForFunction(k => !!localStorage.getItem(k), STORE_KEY);
  return { app, page };
}
function dirSize(d: string): number { let n = 0; for (const f of readdirSync(d)) { const st = statSync(path.join(d, f)); n += st.isFile() ? st.size : 0; } return n; }
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

test('200 cuộc họp một giờ (~18 triệu ký tự): mở, gõ ghi chú, đổi cài đặt, mở lại; lưu không chặn luồng chính', async () => {
  test.setTimeout(300_000);
  const run = await launchApp();
  const { userData } = run;
  try {
    const s = await readStore(run.page);
    const base = s.notes[0];
    s.notes = Array.from({ length: MEETINGS }, (_, i) => ({
      ...base, id: `n-big-${i}`, title: `Họp dài ${i + 1}`, calendar: false, duration: 60, raw: '', audio: undefined,
      transcript: Array.from({ length: LINES }, (_, j) => [['me', 'minh', 'thu', 'quan'][j % 4], `${LINE} (${i}-${j})`, j * 4, j * 4 + 3.5]),
    }));
    const chars = JSON.stringify(s.notes).length;
    expect(chars).toBeGreaterThan(18_000_000);
    await writeStore(run.page, s);
    await closeApp(run.app, { userData });
    test.info().annotations.push({ type: 'size', description: `ghi chú ${chars} ký tự; userData/notes ${(dirSize(path.join(userData, 'notes')) / 1e6).toFixed(1)} MB` });

    // Mở: đủ 200 ghi chú
    const t0 = Date.now();
    const a = await relaunch(userData);
    await a.page.evaluate(() => { location.hash = '#/note/n-big-0'; });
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
    await a.page.keyboard.press('Meta+End');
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
    const toggle = a.page.locator('#s-notes input[type="checkbox"]').first();
    await toggle.waitFor();
    const fullMs: number = await a.page.evaluate(() => new Promise<number>(res => {
      const el = document.querySelector('#s-notes input[type="checkbox"]') as HTMLInputElement;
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
    const b = await relaunch(userData);
    const after = await readStore(b.page);
    expect(after.notes).toHaveLength(MEETINGS);
    expect(after.notes[0].raw).toContain(text.trim());
    expect(after.notes[MEETINGS - 1].transcript).toHaveLength(LINES);
    expect(await b.page.evaluate(k => (localStorage.getItem(k) as string).length, STORE_KEY)).toBeLessThan(200_000);
    await closeApp(b.app, { userData });
  } finally { rmSync(userData, { recursive: true, force: true }); }
});
