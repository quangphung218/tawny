// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BASELINE, countWaits, e2eFiles, firstWindows, fixedWaits, lowerBaseline, moreWaits, msLimits } from '../../scripts/e2e-hygiene.mjs';

/* Ba lớp lỗi làm spec e2e đỏ dù sản phẩm đúng (#414, #415). Cách quét: scripts/e2e-hygiene.mjs. Quy tắc viết test: docs/phat-trien.md "Test e2e trên CI".
   Chỗ thừa trong LIMITS hay PENDING (test đã sửa, đã xoá) không làm test này đỏ: PR khác sửa spec thì không phải sửa file này. */

interface Allowed { spec: string; /** Đoạn đầu tên test; '' là mọi test của spec */ test: string; /** Số ngưỡng được giữ trong test đó */ max: number; reason: string }
/** Ngưỡng mili giây được giữ ngoài @perf: hạn rộng gấp nhiều lần thời gian thường, chỉ đỏ khi app đứng; hoặc con số không tăng theo tốc độ máy. */
const LIMITS: Allowed[] = [
  { spec: 'electron/cli-llm.spec.ts', test: 'Huỷ khi CLI đang chạy', max: 1, reason: 'hạn 5 giây là lời hứa của app: nhóm tiến trình không thoát thì bị SIGKILL; đỏ nghĩa là không có SIGKILL' },
  { spec: 'electron/lost-sound.spec.ts', test: 'mất 1,5 giây âm thanh', max: 2, reason: 'so vị trí của tiếng trong bản ghi với lúc phát, không phải thời gian chạy; lỗi làm lệch 1,5 giây, ngưỡng 0,5 giây' },
  { spec: 'electron/meeting-detect.spec.ts', test: 'vào B bằng trình duyệt khi còn ở Zoom', max: 1, reason: 'hạn 10 giây của #398; 4 giây là test tự chờ, hẹn giờ của app lo phần còn lại, CI đo 6,3–6,4 giây' },
  { spec: 'electron/mic-silence.spec.ts', test: 'micro gửi im lặng khi đang ghi', max: 1, reason: 'hạn 3 giây; app báo sau 0,6 giây (ZERO_MS), đo bằng đồng hồ trong trang' },
  { spec: 'recording/mic-silence.spec.ts', test: '', max: 1, reason: 'hạn 3 giây; app báo sau 0,6 giây (ZERO_MS), đo bằng đồng hồ trong trang' },
  { spec: 'electron/quit-deadline.spec.ts', test: 'thoát bình thường', max: 1, reason: 'hạn là QUIT_LIMIT_MS (10 giây) của app: vượt nghĩa là app thoát theo đường quá hạn' },
  { spec: 'electron/quit-deadline.spec.ts', test: 'thoát khi đang ghi, chọn Ở lại', max: 1, reason: 'hạn là QUIT_LIMIT_MS (10 giây) của app: vượt nghĩa là app thoát theo đường quá hạn' },
  { spec: 'recording/live-screen.spec.ts', test: '', max: 2, reason: 'nhãn người nói: luật là 0,3 giây (unit test của voices.ts), 1,5 giây chỉ chặn trường hợp nhãn không đổi; sóng: số khung mỗi giây, máy chậm vẽ ít khung hơn' },
  { spec: 'strip/stop-motion.spec.ts', test: '', max: 1, reason: 'chuyển động dài 1,2 giây; 3 giây chỉ chặn trường hợp cờ is-landing không được gỡ' },
];
/** Chỗ mà PR #415 đang sửa. Xoá mục này khi #415 đã merge. */
const PENDING: Allowed[] = [
  { spec: 'electron/search-perf.spec.ts', test: '⌘K với 1.010 ghi chú', max: 2, reason: '#415' },
  { spec: 'electron/search-perf.spec.ts', test: '⌘K với 300 ghi chú', max: 1, reason: '#415' },
  { spec: 'home.spec.ts', test: '500 ghi chú và một cuộc họp 2 giờ', max: 1, reason: '#415' },
  { spec: 'list-windowing.spec.ts', test: '', max: 4, reason: '#415' },
];
const PENDING_WINDOWS: Record<string, number> = { 'electron/quit-deadline.spec.ts': 1 };

const files = e2eFiles();
const limits = (code: string, more: Record<string, string> = {}) => msLimits({ 'a.spec.ts': code, ...more }).filter((x: any) => x.file === 'a.spec.ts').map((x: any) => x.line);

describe('spec e2e: cửa sổ tìm theo URL, không theo thứ tự', () => {
  it('không spec nào lấy cửa sổ đầu tiên của getAllWindows() hay app.windows()', () => {
    expect(Object.keys(files).length).toBeGreaterThan(100);
    const bad = Object.entries(files).flatMap(([f, code]) => { const at = firstWindows(code, f); return at.length > (PENDING_WINDOWS[f] || 0) ? at.map((l: number) => `tests/e2e/${f}:${l}`) : []; });
    expect(bad, 'Cửa sổ nổi có thể đứng trước cửa sổ chính. Dùng .find(w => w.webContents.getURL().includes(\'/index.html\'))').toEqual([]);
  });
  it('bắt mọi cách viết', () => {
    for (const b of [
      'BrowserWindow.getAllWindows()[0].show();',
      'const w = BrowserWindow\n  .getAllWindows()[0]!;',
      'BrowserWindow.getAllWindows().at(0)!.hide();',
      'BrowserWindow.getAllWindows().at(-1)!.hide();',
      'const [w] = BrowserWindow.getAllWindows();',
      'BrowserWindow.getAllWindows().shift();',
      'const all = BrowserWindow.getAllWindows(); all[0].close();',
      'const all = BrowserWindow.getAllWindows().filter(w => !w.isDestroyed()); const [w] = all;',
      'BrowserWindow.getAllWindows().filter(w => w.isVisible())[0].close();',
      'BrowserWindow.getAllWindows().find(w => w.isVisible())!.close();',
      '[...BrowserWindow.getAllWindows()].reverse()[0].close();',
      "BrowserWindow['getAllWindows']()[0].close();",
      'const p = run!.app.windows()[0];',
      'const ok = w => w.isVisible(); BrowserWindow.getAllWindows().find(ok)!.close();',
    ]) expect(firstWindows(b), b).toHaveLength(1);
  });
  it('bỏ qua cách tìm theo URL hay tiêu đề, và cách dùng cả danh sách', () => {
    for (const ok of [
      "BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/index.html'))!.show();",
      "const own = w => w.webContents.getURL().endsWith('popup.html'); BrowserWindow.getAllWindows().find(own)!.show();",
      "BrowserWindow.getAllWindows().filter(w => w.webContents.getURL().includes('/index.html'))[0].show();",
      "run.app.windows().find(p => p.url().endsWith('popup.html'));",
      'BrowserWindow.getAllWindows().map(w => w.id); const n = BrowserWindow.getAllWindows().length; const windows = () => []; windows()[0];',
    ]) expect(firstWindows(ok), ok).toEqual([]);
  });
});

describe('spec e2e: ngưỡng mili giây chỉ nằm trong test @perf', () => {
  it('mọi ngưỡng ngoài @perf đều có trong LIMITS kèm lý do', () => {
    const allowed = [...LIMITS, ...PENDING].map(a => ({ ...a, left: a.max }));
    const bad = msLimits(files).filter((x: any) => { if (x.perf) return false; const a = allowed.find(y => y.spec === x.file && x.test.startsWith(y.test) && y.left > 0); if (a) a.left--; return !a; });
    expect(bad.map((x: any) => `tests/e2e/${x.file}:${x.line} ${x.test}`), 'Máy chậm thì đỏ. Gắn { tag: \'@perf\' } và thêm một test đếm việc (tests/e2e/work.ts), hoặc thêm vào LIMITS kèm lý do').toEqual([]);
    for (const a of LIMITS) expect(a.reason.length, a.test).toBeGreaterThan(40);
  });
  it('bộ quét thấy các test @perf đang có: cách viết của repo không lọt qua nó', () => {
    const perf = new Set(msLimits(files).filter((x: any) => x.perf).map((x: any) => x.file));
    for (const f of ['perf-typing.spec.ts', 'speaker-names.spec.ts', 'person.spec.ts', 'translate-view.spec.ts', 'export/send-minutes.spec.ts', 'export/share-page.spec.ts', 'electron/share-pdf.spec.ts', 'electron/meeting-detect.spec.ts', 'electron/companion.spec.ts', 'electron/large-store.spec.ts']) expect(perf, f).toContain(f);
  });
  it('bắt mọi cách đo và so', () => {
    const t = (body: string) => `test('x', async ({ page }) => { ${body} });`;
    for (const b of [
      'const t0 = Date.now(); await go(); expect(Date.now() - t0).toBeLessThan(1000);',
      'const t0 = performance.now(); await go(); const ms = performance.now() - t0; expect(ms).toBeLessThanOrEqual(5);',
      'const t0 = +new Date(); await go(); const ms = new Date().getTime() - t0; expect(ms).toBeLessThan(5);',
      'const t0 = Date.now(); await go(); const took = Math.round((Date.now() - t0) / 1000); expect.soft(took, "nhanh").toBeLessThan(5);',
      'const t0 = Date.now(); await go(); const ms = Date.now() - t0; expect(ms < 300).toBe(true);',
      'const t0 = Date.now(); await go(); const ms = Date.now() - t0; expect(ms).not.toBeGreaterThan(300);',
      'const t0 = Date.now(); await go(); const ms = Date.now() - t0; expect(300).toBeGreaterThan(ms);',
      'const t0 = Date.now(); await go(); if (Date.now() - t0 > 300) throw new Error("chậm");',
      'const ms: number[] = []; for (const k of keys) { const t = performance.now(); await go(k); ms.push(performance.now() - t); } ms.sort(); expect(ms[2]).toBeLessThan(9);',
      'const ms = await page.evaluate(() => { const t = performance.now(); f(); return performance.now() - t; }); expect(ms).toBeLessThan(9);',
      'await page.evaluate(() => { const w = window as any; w.__t0 = performance.now(); f(); w.__t1 = performance.now(); }); const ms = await page.evaluate(() => (window as any).__t1 - (window as any).__t0); expect(ms).toBeLessThan(9);',
      'await page.evaluate(() => { window.__lt = []; new PerformanceObserver(l => { for (const e of l.getEntries()) window.__lt.push(e.duration); }).observe({ type: "longtask" }); }); const lt = await page.evaluate(() => window.__lt); expect(lt.filter(x => x > 50)).toEqual([]);',
      'await page.evaluate(() => { window.__lt = []; new PerformanceObserver(l => { for (const e of l.getEntries()) window.__lt.push(e.duration); }).observe({ type: "longtask" }); }); const lt = await page.evaluate(() => window.__lt); expect(lt).toHaveLength(0);',
    ]) expect(limits(t(b)), b).toHaveLength(1);
    // Hàm trong file, và hàm của file dùng chung, trả khoảng thời gian
    expect(limits(`async function save() { const from = Date.now(); await go(); return { pages: 2, ms: Date.now() - from }; }\n${t('const { pages, ms } = await save(); expect(pages).toBeLessThan(3);\nexpect(ms).toBeLessThan(3000);')}`)).toEqual([3]);
    expect(limits(`import { took } from './h';\n${t('const ms = await took(page); expect(ms).toBeLessThan(9);')}`, { 'h.ts': 'export const took = async page => { const t0 = Date.now(); await page.go(); return Date.now() - t0; };' })).toEqual([2]);
  });
  it('bỏ qua ngưỡng dưới, số đo không phải thời gian, và biến cùng tên ở test khác', () => {
    for (const ok of [
      "test('x', async () => { const t0 = Date.now(); await go(); expect(Date.now() - t0).toBeGreaterThanOrEqual(3000); });",
      "test('x', async () => { const n = { at: Date.now() - 600_000 }; expect(n.at).toBeLessThan(5); expect(box.x).toBeLessThan(360); });",
      "test('a', async () => { const t0 = Date.now(); const ms = Date.now() - t0; console.log(ms); });\ntest('b', async () => { const ms = await nodes(); expect(ms).toBeLessThan(9); });",
      "test('x', async () => { const ms = []; const t = Date.now(); ms.push(Date.now() - t); expect(ms).toHaveLength(1); });",
    ]) expect(limits(ok), ok).toEqual([]);
  });
  it('@perf ở tag, ở mảng tag, ở tên test hay ở describe đều được nhận; @perf trong thân test thì không', () => {
    const body = 'const t0 = Date.now(); await go(); expect(Date.now() - t0).toBeLessThan(9);'; const perf = (code: string) => msLimits({ 'a.spec.ts': code }).map((x: any) => x.perf);
    expect(perf(`test('x', { tag: '@perf' }, async () => { ${body} });`)).toEqual([true]);
    expect(perf(`test('x', { tag: ['@slow', '@perf'] }, async () => { ${body} });`)).toEqual([true]);
    expect(perf(`test('@perf x', async () => { ${body} });`)).toEqual([true]);
    expect(perf(`test.describe('nhóm', { tag: '@perf' }, () => { test('x', async () => { ${body} }); });`)).toEqual([true]);
    expect(perf(`test('x', async () => { /* @perf */ ${body} });`)).toEqual([false]);
  });
});

describe('spec e2e: waitForTimeout chỉ được giảm', () => {
  const baseline: Record<string, number> = JSON.parse(readFileSync(BASELINE, 'utf8'));
  it('không file nào có nhiều waitForTimeout hơn mốc; ít hơn thì vẫn xanh', () => {
    expect(Object.keys(baseline).length).toBeGreaterThan(0);
    expect(moreWaits(baseline, countWaits(files)), 'Chờ theo trạng thái (expect.poll, toBeVisible), không chờ một số mili giây cố định').toEqual([]);
  });
  it('so mốc: tăng và file mới thì báo; giảm và file đã xoá thì không; --update chỉ hạ mốc', () => {
    expect(moreWaits({ a: 2, b: 1, gone: 4 }, { a: 3, b: 1, c: 1 })).toEqual(['a: 2 → 3', 'c: 0 → 1']);
    expect(moreWaits({ a: 2, b: 1 }, { a: 1 })).toEqual([]);
    expect(lowerBaseline({ a: 2, b: 1, gone: 4 }, { a: 1, b: 5, c: 7 })).toEqual({ a: 1, b: 1 });
  });
  it('đếm mọi cách gọi, không đếm chữ trong comment', () => {
    expect(fixedWaits("await page.waitForTimeout(5);\nawait p['waitForTimeout'](5);\nconst { waitForTimeout } = page;\nawait page\n  .waitForTimeout(1); // waitForTimeout")).toEqual([1, 2, 3, 5]);
    expect(fixedWaits("// page.waitForTimeout(5)\nawait expect(x).toBeVisible();")).toEqual([]);
  });
});
