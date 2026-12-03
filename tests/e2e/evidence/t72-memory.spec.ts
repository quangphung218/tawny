import { expect, test } from '@playwright/test';
import { launchApp, STORE_KEY } from '../electron/launch';

/* #72: bộ nhớ renderer trên vỏ Electron với kho nặng như issue (dữ liệu mẫu + 1.000 ghi chú × 40 đoạn + một cuộc họp 2 giờ
   1.800 đoạn, 400 dòng ghi chú tay). Mở Ghi chú rồi mở cuộc họp dài, đọc app.getAppMetrics() và in số đo.
   Số đo tuỳ máy và tải máy nên chỉ chạy khi đặt T72_MEM (hoặc --t72_mem); không đặt thì skip cả file.
   Chạy: npm run test:e2e --t72_mem=1 -- tests/e2e/evidence/t72-memory.spec.ts */
const ON = process.env.T72_MEM || process.env.npm_config_t72_mem;
test.skip(!ON, 'chỉ chạy khi đặt T72_MEM=1');

const LONG = 'n-perf-long';

test('renderer dưới 300 MB sau khi mở Ghi chú và cuộc họp 2 giờ', async () => {
  test.setTimeout(120_000);
  const { app, page, close } = await launchApp();
  try {
    await page.evaluate(({ k, LONG }) => {
      const s = JSON.parse(localStorage.getItem(k) as string);
      const who = ['me', 'minh', 'thu'];
      const say = (i: number) => `Đoạn ${i}: mình thống nhất phần việc tuần này và ghi lại các điểm cần theo dõi.`;
      const note = (id: string, title: string, date: string, lines: number, raw: string) => ({ id, title, date, start: '09:00', end: '10:00', calendar: false, attendees: ['me', 'minh', 'thu'], folder: '', tags: [], template: 'general', duration: Math.round(lines * 4 / 60), raw,
        transcript: Array.from({ length: lines }, (_, i) => [who[i % 3], say(i + 1), i * 4]), enhanced: null });
      const bulk = Array.from({ length: 1000 }, (_, i) => note('n-perf-' + i, 'Họp định kỳ số ' + i, new Date(Date.UTC(2026, 8, 30) - i * 86400000 / 3).toISOString().slice(0, 10), 40, 'Ghi chú tay'));
      s.notes = [note(LONG, 'Họp dài 2 giờ', '2026-10-02', 1800, Array.from({ length: 400 }, (_, i) => '- ý ' + (i + 1)).join('\n')), ...s.notes, ...bulk];
      localStorage.setItem(k, JSON.stringify(s));
    }, { k: STORE_KEY, LONG });
    await page.reload();
    await page.locator('#view h1').first().waitFor();
    await page.evaluate(() => { location.hash = '#/notes'; });
    await page.locator('#view .note-row').first().waitFor();
    const notesNodes = await page.locator('#view *').count();
    await page.evaluate(h => { location.hash = h; }, '#/note/' + LONG);
    await page.locator('#transcript-list .t-line').first().waitFor();
    await page.waitForTimeout(3000);
    const procs = await app.evaluate(({ app }) => app.getAppMetrics().map(m => ({ type: m.type, ws: Math.round(m.memory.workingSetSize / 1024) })));
    const renderer = Math.max(...procs.filter(p => p.type === 'Tab').map(p => p.ws));
    const store = await page.evaluate(k => (localStorage.getItem(k) || '').length, STORE_KEY);
    console.log(`t72: store=${store} chars, #view nodes on Notes=${notesNodes}, t-line=${await page.locator('#transcript-list .t-line').count()}, renderer=${renderer} MB, procs=${JSON.stringify(procs)}`);
    expect(renderer).toBeLessThan(300);
  } finally { await close(); }
});
