// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BASELINE, countWaits, e2eFiles, firstWindows, fixedWaits, lowerBaseline, moreWaits, msLimits, shortDeadlines } from '../../scripts/e2e-hygiene.mjs';

/* Ba lớp lỗi làm spec e2e đỏ dù sản phẩm đúng (#414, #415). Cách quét: scripts/e2e-hygiene.mjs. Quy tắc viết test: docs/phat-trien.md "Test e2e trên CI".
   Chỗ thừa trong LIMITS (test đã sửa, đã xoá) không làm test này đỏ: PR khác sửa spec thì không phải sửa file này. */

interface Allowed { spec: string; /** Đoạn đầu tên test; '' là mọi test của spec */ test: string; /** Số ngưỡng được giữ trong test đó */ max: number; reason: string }
/** Ngưỡng mili giây được giữ ngoài @perf: hạn rộng gấp nhiều lần thời gian thường, chỉ đỏ khi app đứng; hoặc con số không tăng theo tốc độ máy. */
const LIMITS: Allowed[] = [
  { spec: 'electron/cli-llm.spec.ts', test: 'Huỷ khi CLI đang chạy', max: 1, reason: 'hạn 5 giây là lời hứa của app: nhóm tiến trình không thoát thì bị SIGKILL; đỏ nghĩa là không có SIGKILL' },
  { spec: 'electron/lost-sound.spec.ts', test: 'mất 1,5 giây âm thanh', max: 2, reason: 'so vị trí của tiếng trong bản ghi với lúc phát; lỗi làm lệch 1,5 giây. Còn chập chờn: runner macOS từng lệch 0,67 giây, quá ngưỡng 0,5 giây (01/01/2027)' },
  { spec: 'electron/live-model.spec.ts', test: 'LIVE-03', max: 3, reason: 'test tính chỗ cắt đoạn từ lúc bấm ghi, rồi so vị trí của dòng trong bản ghi với chỗ cắt đó' },
  { spec: 'electron/meeting-detect.spec.ts', test: 'vào B bằng trình duyệt khi còn ở Zoom', max: 1, reason: 'hạn 10 giây của #398; 4 giây là test tự chờ, hẹn giờ của app lo phần còn lại, CI đo 6,3–6,4 giây' },
  { spec: 'electron/mic-silence.spec.ts', test: 'micro gửi im lặng khi đang ghi', max: 1, reason: 'hạn 3 giây; app báo sau 0,6 giây (ZERO_MS), đo bằng đồng hồ trong trang' },
  { spec: 'recording/mic-silence.spec.ts', test: '', max: 1, reason: 'hạn 3 giây; app báo sau 0,6 giây (ZERO_MS), đo bằng đồng hồ trong trang' },
  { spec: 'electron/quit-deadline.spec.ts', test: 'thoát bình thường', max: 1, reason: 'hạn là QUIT_LIMIT_MS (10 giây) của app: vượt nghĩa là app thoát theo đường quá hạn' },
  { spec: 'electron/quit-deadline.spec.ts', test: 'thoát khi đang ghi, chọn Ở lại', max: 1, reason: 'hạn là QUIT_LIMIT_MS (10 giây) của app: vượt nghĩa là app thoát theo đường quá hạn' },
  { spec: 'recording/live-screen.spec.ts', test: '', max: 2, reason: 'nhãn người nói: luật là 0,3 giây (unit test của voices.ts), 1,5 giây chỉ chặn trường hợp nhãn không đổi; sóng: số khung mỗi giây, máy chậm vẽ ít khung hơn' },
  { spec: 'strip/stop-motion.spec.ts', test: '', max: 1, reason: 'chuyển động dài 1,2 giây; 3 giây chỉ chặn trường hợp cờ is-landing không được gỡ' },
];
/** { timeout } ngắn hơn 5 giây (mặc định của expect) được giữ ngoài @perf. Ba spec trong audit/ do PR rút ngắn e2e đang sửa: bỏ hạn ngắn khi PR đó xong. */
const DEADLINES: Allowed[] = [
  { spec: 'audit/app-shell.spec.ts', test: '', max: 1, reason: 'focus vào ô ngay trong cú bấm; hạn 2 giây, PR khác đang sửa file này' },
  { spec: 'audit/recording.spec.ts', test: '', max: 1, reason: 'không có màn đếm ngược 3 giây: hạn 3 giây là điều test kiểm' },
  { spec: 'audit/summary-chat.spec.ts', test: '', max: 1, reason: 'toast hiện ngay trong cú bấm; hạn 2 giây, PR khác đang sửa file này' },
  { spec: 'electron/menubar-popup.spec.ts', test: '', max: 1, reason: 'không phải điều kiện đỏ: test thử xem cửa sổ có mất focus không, hết hạn thì bỏ qua' },
  { spec: 'electron/mic-silence.spec.ts', test: '', max: 2, reason: 'hạn của tính năng là 3 giây; app báo sau 0,6 giây (ZERO_MS)' },
  { spec: 'recording/mic-silence.spec.ts', test: '', max: 2, reason: 'hạn của tính năng là 3 giây; app báo sau 0,6 giây (ZERO_MS)' },
];

const files = e2eFiles();
/** Chỗ ngoài @perf mà danh sách không cho phép */
const extra = (found: any[], list: Allowed[]) => { const left = list.map(a => ({ ...a, left: a.max })); return found.filter(x => { if (x.perf) return false; const a = left.find(y => y.spec === x.file && x.test.startsWith(y.test) && y.left > 0); if (a) a.left--; return !a; }).map(x => `tests/e2e/${x.file}:${x.line} ${x.test}`); };
const limits = (code: string, more: Record<string, string> = {}) => msLimits({ 'a.spec.ts': code, ...more }).filter((x: any) => x.file === 'a.spec.ts').map((x: any) => x.line);

describe('spec e2e: cửa sổ tìm theo URL, không theo thứ tự', () => {
  it('không spec nào lấy cửa sổ đầu tiên của getAllWindows() hay app.windows()', () => {
    expect(Object.keys(files).length).toBeGreaterThan(100);
    const bad = Object.entries(files).flatMap(([f, code]) => firstWindows(code, f).map((l: number) => `tests/e2e/${f}:${l}`));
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
      'let all; all = BrowserWindow.getAllWindows(); all[0].close();',
      'const all = () => BrowserWindow.getAllWindows(); all()[0].close();',
      'function all() { return BrowserWindow.getAllWindows(); } all()[0].close();',
      'BrowserWindow.getAllWindows().map(w => w.webContents)[0].reload();',
      'for (const w of BrowserWindow.getAllWindows()) { w.close(); break; }',
      'const ok = w => w.isVisible(); BrowserWindow.getAllWindows().find(ok)!.close();',
    ]) expect(firstWindows(b), b).toHaveLength(1);
  });
  it('bỏ qua cách tìm theo URL hay tiêu đề, và cách dùng cả danh sách', () => {
    for (const ok of [
      "BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/index.html'))!.show();",
      "const own = w => w.webContents.getURL().endsWith('popup.html'); BrowserWindow.getAllWindows().find(own)!.show();",
      "BrowserWindow.getAllWindows().filter(w => w.webContents.getURL().includes('/index.html'))[0].show();",
      "BrowserWindow.getAllWindows().map(w => w.webContents.getURL())[0];",
      "for (const w of BrowserWindow.getAllWindows()) { if (w.webContents.getURL().includes('/index.html')) { w.show(); break; } }",
      "for (const w of BrowserWindow.getAllWindows()) w.close();",
      "run.app.windows().find(p => p.url().endsWith('popup.html'));",
      'BrowserWindow.getAllWindows().map(w => w.id); const n = BrowserWindow.getAllWindows().length; const windows = () => []; windows()[0];',
    ]) expect(firstWindows(ok), ok).toEqual([]);
  });
});

describe('spec e2e: ngưỡng mili giây chỉ nằm trong test @perf', () => {
  it('mọi ngưỡng ngoài @perf đều có trong LIMITS kèm lý do', () => {
    expect(extra(msLimits(files), LIMITS), 'Máy chậm thì đỏ. Gắn { tag: \'@perf\' } và thêm một test đếm việc (tests/e2e/work.ts), hoặc thêm vào LIMITS kèm lý do').toEqual([]);
    for (const a of [...LIMITS, ...DEADLINES]) expect(a.reason.length, a.spec).toBeGreaterThan(40);
  });
  it('mọi { timeout } ngắn hơn 5 giây ngoài @perf đều có trong DEADLINES kèm lý do', () => {
    expect(extra(shortDeadlines(files), DEADLINES), 'Ngắn hơn hạn mặc định của expect, máy chậm thì đỏ. Bỏ timeout, hoặc thêm vào DEADLINES kèm lý do').toEqual([]);
    const at = (body: string, tag = '') => shortDeadlines({ 'a.spec.ts': `test('x', ${tag}async () => { ${body} });` }).filter((x: any) => !x.perf).length;
    for (const b of ['await expect(x).toBeVisible({ timeout: 300 });', 'await expect(async () => {}).toPass({ timeout: 2_00 });', 'await expect.poll(f, { timeout: 4_999 }).toBe(1);', 'await b.click({ timeout: 2e3 });', 'const SOON = 300; await expect(x).toBeVisible({ timeout: SOON });', 'const timeout = 300; await expect(x).toBeVisible({ timeout });']) expect(at(b), b).toBe(1);
    for (const ok of ['await expect(x).toBeVisible({ timeout: 5_000 });', 'await expect(x).toBeVisible();', 'await expect.poll(f, { timeout: WAIT }).toBe(1);']) expect(at(ok), ok).toBe(0);
    expect(at('await expect(x).toBeVisible({ timeout: 300 });', "{ tag: '@perf' }, ")).toBe(0);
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
      'const now = () => performance.now(); const t = now(); await go(); expect(now() - t).toBeLessThan(9);',
      'const t = Date.now(); await go(); const fast = Date.now() - t < 100; expect(fast).toBe(true);',
      'const t = Date.now(); await go(); const ms = Date.now() - t; assert(ms < 100);',
      'const m = await page.evaluate(() => performance.measure("x", "a", "b").duration); expect(m).toBeLessThan(9);',
      'const m = performance.measure("x", "a"); expect(m.duration).toBeLessThan(9);',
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

describe('spec e2e: chờ cố định chỉ được giảm', () => {
  const baseline: Record<string, number> = JSON.parse(readFileSync(BASELINE, 'utf8'));
  it('không file nào có nhiều lần chờ cố định hơn mốc; ít hơn thì vẫn xanh', () => {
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
    expect(fixedWaits("await new Promise(r => setTimeout(r, 500));\nawait new Promise<void>(done => { setTimeout(() => done(), 500); });\nconst pause = (ms) => new Promise(r => setTimeout(r, ms));\nawait pause(5);")).toEqual([1, 2, 3, 4]);
    expect(fixedWaits("import { setTimeout as sleep } from 'node:timers/promises';\nawait sleep(500);")).toEqual([2]);
    expect(fixedWaits("setTimeout(tick, 5);\nawait new Promise(r => socket.once('close', r));\nawait new Promise(r => requestAnimationFrame(r));")).toEqual([]);
    expect(fixedWaits("// page.waitForTimeout(5)\nawait expect(x).toBeVisible();")).toEqual([]);
  });
});
