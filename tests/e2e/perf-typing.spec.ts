import { expect, test, type Page } from '@playwright/test';

/* #71: gõ ô ghi chú tay khi kho đã có 30 cuộc họp một giờ (khoảng 3,2 M ký tự).
   Trước đây mỗi phím gọi save() đồng bộ: JSON.stringify cả kho rồi localStorage.setItem, 19,6 ms/phím ở bản Electron.
   Tiêu chí của issue: phần đồng bộ của mỗi phím có median ≤ 2 ms, không phím nào quá 8 ms; lần lưu gộp chạy ngoài handler input.
   Ca ở PR đếm số ký tự được ghi trong handler input; ca @perf đo mili giây. */
const STORE_KEY = 'tawny-v1';
const NOTE = 'n-standup-0210';
const KEYS = 30;

/** Mở ghi chú NOTE trong kho 30 cuộc họp một giờ, ô ghi chú tay đang hiện */
async function openBig(page: Page) {
  // SpeechRecognition.available({ processLocally }) làm renderer Chromium headless crash (xem parity.spec.ts).
  await page.addInitScript(() => {
    const w = window as any;
    for (const C of [w.SpeechRecognition, w.webkitSpeechRecognition]) {
      if (C) Object.defineProperty(C, 'available', { value: undefined, configurable: true });
    }
  });
  await page.goto('/#/home');
  await page.waitForFunction(k => !!localStorage.getItem(k), STORE_KEY);
  // 30 cuộc họp × 900 dòng lời thoại, mỗi dòng khoảng 110 ký tự: như số đo trong issue
  const chars = await page.evaluate(k => {
    const s = JSON.parse(localStorage.getItem(k) as string);
    s.settings.onboarded = true;
    const base = s.notes[0];
    const line = 'Phần này mình đã thống nhất với nhóm thiết kế rồi, tuần sau sẽ chạy thử với khách hàng và gửi báo cáo';
    for (let i = 0; i < 30; i++) {
      const transcript = Array.from({ length: 900 }, (_, j) => [['me', 'minh', 'thu', 'quan'][j % 4], `${line} (${i}-${j})`]);
      s.notes.push({ ...base, id: `n-perf-${i}`, title: `Họp dài ${i + 1}`, calendar: false, duration: 60, transcript });
    }
    const raw = JSON.stringify(s); localStorage.setItem(k, raw); return raw.length;
  }, STORE_KEY);
  expect(chars).toBeGreaterThan(3_200_000);
  await page.goto(`/#/note/${NOTE}`);
  await page.reload();
  await page.locator('.mt-tabs [data-value="mine"]').click();
  const area = page.locator('#notes-area');
  await area.waitFor();
  return { area, chars };
}

const saved = (page: Page) => page.evaluate(({ k, id }) => JSON.parse(localStorage.getItem(k) as string).notes.find((n: any) => n.id === id).raw as string, { k: STORE_KEY, id: NOTE });

test('gõ vào #notes-area với kho 3,2 M ký tự: phần đồng bộ của mỗi phím không chuyển kho thành JSON, không ghi kho; chữ vẫn được lưu', async ({ page }) => {
  test.setTimeout(60_000);
  const { area, chars } = await openBig(page);
  // Số ký tự mỗi phím đưa qua JSON.stringify và localStorage.setItem trong lúc handler input chạy; __total: cả lần lưu gộp chạy sau đó
  await page.evaluate(() => {
    const w = window as any; w.__total = 0; w.__byKey = []; let at = 0;
    const json = JSON.stringify; JSON.stringify = function (this: unknown, ...a: any[]) { const r = (json as any).apply(this, a); w.__total += r?.length || 0; return r; } as typeof json;
    const set = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { w.__total += String(v).length; set.call(this, k, v); };
    window.addEventListener('input', () => { at = w.__total; }, true); window.addEventListener('input', () => { w.__byKey.push(w.__total - at); });
  });
  await area.click();
  await page.keyboard.press('Meta+End');
  await page.keyboard.press('Control+End');
  const text = ' gõ thử kho lớn'; await page.keyboard.type(text);
  await expect.poll(() => saved(page)).toContain(text);
  const { byKey, total } = await page.evaluate(() => ({ byKey: (window as any).__byKey as number[], total: (window as any).__total as number })); console.log(`kho ${chars} ký tự; nhiều nhất ${Math.max(...byKey)} ký tự mỗi phím, cả lần lưu gộp ${total}`);
  expect(byKey).toHaveLength(text.length); expect(total, 'bộ đếm thấy lần lưu gộp').toBeGreaterThan(chars);
  // Mỗi phím chỉ ghi nháp của ô đang gõ
  expect(Math.max(...byKey)).toBeLessThan(chars / 100);
});

test('gõ 30 phím vào #notes-area với kho 3,2 M ký tự: median ≤ 2 ms, không phím nào quá 8 ms, chữ vẫn được lưu', { tag: '@perf' }, async ({ page }) => {
  test.setTimeout(60_000);
  const { area, chars } = await openBig(page);

  await page.evaluate(() => {
    const w = window as any; w.__perKey = []; w.__long = [];
    // Bắt đầu ở pha capture của window (trước listener input của app ở document), kết thúc ở pha bubble của window (sau nó)
    window.addEventListener('input', () => { w.__t0 = performance.now(); }, true);
    window.addEventListener('input', () => { w.__perKey.push(performance.now() - w.__t0); });
    new PerformanceObserver(l => { for (const e of l.getEntries()) w.__long.push(Math.round(e.duration)); }).observe({ type: 'longtask', buffered: false });
  });
  await area.click();
  await page.keyboard.press('Meta+End');
  await page.keyboard.press('Control+End');
  const text = ' gõ thử 8 phím mỗi giây xem'.padEnd(KEYS, '.');
  // 8 phím/giây như issue: 30 phím mất khoảng 3,75 s, đủ để lần lưu gộp (muộn nhất 2 s) chạy trong lúc gõ
  await page.keyboard.type(text, { delay: 125 });
  const perKey: number[] = await page.evaluate(() => (window as any).__perKey);
  const long: number[] = await page.evaluate(() => (window as any).__long);
  const sorted = [...perKey].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  test.info().annotations.push({ type: 'perf', description: `kho ${chars} ký tự; mỗi phím median ${median.toFixed(2)} ms, max ${sorted.at(-1)!.toFixed(2)} ms; longtask ${JSON.stringify(long)}` });
  expect(perKey).toHaveLength(KEYS);
  expect(median, 'median phần đồng bộ của một phím').toBeLessThanOrEqual(2);
  expect(sorted.at(-1)!, 'phím chậm nhất').toBeLessThanOrEqual(8);
  // Ngừng gõ khoảng 400 ms thì chữ vừa gõ đã vào localStorage
  await expect.poll(() => saved(page), { timeout: 3000 }).toContain(text);
});
