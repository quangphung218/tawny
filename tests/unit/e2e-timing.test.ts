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
  { spec: 'electron/busy-sound.spec.ts', test: 'dừng ghi lúc tiếng đang trễ', max: 1, reason: 'so độ dài tiếng trong file với lúc bấm dừng; lỗi làm thiếu 2,7 giây, ngưỡng 0,5 giây' },
  { spec: 'electron/lost-sound.spec.ts', test: 'mất 3 giây âm thanh', max: 2, reason: 'so vị trí của tiếng trong bản ghi với lúc phát; lỗi làm lệch 3 giây, runner macOS chậm nhất từng lệch 0,67 giây, ngưỡng 1 giây' },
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
  { spec: 'audit/recording.spec.ts', test: '', max: 2, reason: 'không có màn đếm ngược 3 giây: hạn 3 giây là điều test kiểm; PR khác thêm một chỗ nữa' },
  { spec: 'strip/stop-motion.spec.ts', test: '', max: 1, reason: 'PR khác thêm timeout: 50 cho một lần thử trong toPass; hạn thật là 20 giây của toPass' },
  { spec: 'audit/summary-chat.spec.ts', test: '', max: 1, reason: 'toast hiện ngay trong cú bấm; hạn 2 giây, PR khác đang sửa file này' },
  { spec: 'electron/menubar-popup.spec.ts', test: '', max: 1, reason: 'không phải điều kiện đỏ: test thử xem cửa sổ có mất focus không, hết hạn thì bỏ qua' },
  { spec: 'electron/mic-silence.spec.ts', test: '', max: 2, reason: 'hạn của tính năng là 3 giây; app báo sau 0,6 giây (ZERO_MS)' },
  { spec: 'recording/mic-silence.spec.ts', test: '', max: 2, reason: 'hạn của tính năng là 3 giây; app báo sau 0,6 giây (ZERO_MS)' },
];

const files = e2eFiles();
/** Chỗ ngoài @perf mà danh sách không cho phép */
const extra = (found: any[], list: Allowed[]) => { const left = list.map(a => ({ ...a, left: a.max })); return found.filter(x => { if (x.perf) return false; const a = left.find(y => y.spec === x.file && x.test.startsWith(y.test) && y.left > 0); if (a) a.left--; return !a; }).map(x => `tests/e2e/${x.file}:${x.line} ${x.test}`); };
const baseline: Record<string, number> = JSON.parse(readFileSync(BASELINE, 'utf8'));

describe('spec e2e', () => {
  it('tìm cửa sổ theo URL, không theo thứ tự', () => {
    expect(Object.keys(files).length).toBeGreaterThan(100);
    const bad = Object.entries(files).flatMap(([f, code]) => firstWindows(code, f).map((l: number) => `tests/e2e/${f}:${l}`));
    expect(bad, 'Cửa sổ nổi có thể đứng trước cửa sổ chính. Dùng .find(w => w.webContents.getURL().includes(\'/index.html\'))').toEqual([]);
  });
  it('ngưỡng mili giây ngoài @perf đều có trong LIMITS kèm lý do', () => {
    expect(extra(msLimits(files), LIMITS), 'Máy chậm thì đỏ. Gắn { tag: \'@perf\' } và thêm một test đếm việc (tests/e2e/work.ts), hoặc thêm vào LIMITS kèm lý do').toEqual([]);
  });
  it('{ timeout } ngắn hơn 5 giây ngoài @perf đều có trong DEADLINES kèm lý do', () => {
    expect(extra(shortDeadlines(files), DEADLINES), 'Ngắn hơn hạn mặc định của expect, máy chậm thì đỏ. Bỏ timeout, hoặc thêm vào DEADLINES kèm lý do').toEqual([]);
  });
  it('không file nào có nhiều lần chờ cố định hơn mốc; ít hơn thì vẫn xanh', () => {
    expect(moreWaits(baseline, countWaits(files)), 'Chờ theo trạng thái (expect.poll, toBeVisible), không chờ một số mili giây cố định').toEqual([]);
    expect(moreWaits({ a: 2, b: 2, gone: 4 }, { a: 3, b: 1, c: 1 })).toEqual(['a: 2 → 3', 'c: 0 → 1']);
    expect(lowerBaseline({ a: 2, b: 1, gone: 4 }, { a: 1, b: 5, c: 7 })).toEqual({ a: 1, b: 1 });
  });
});

/* Mỗi luật của bộ quét một mẫu, lấy từ chỗ thật đã có trong tests/e2e */
describe('scripts/e2e-hygiene.mjs', () => {
  const T0 = 'const t0 = Date.now();'; const LESS = 'expect(ms).toBeLessThan(9);';
  const found = (body: string, more: Record<string, string> = {}) => msLimits({ 'a.spec.ts': `test('x', async () => { ${body} });`, ...more }).length;
  it.each([
    ['BrowserWindow.getAllWindows()[0].show();', 1],
    ['BrowserWindow.getAllWindows().find(w => w.isVisible())!.show();', 1],
    ["BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/index.html'))!.show();", 0],
  ])('cửa sổ: %s', (code, n) => { expect(firstWindows(code)).toHaveLength(n); });
  it.each([
    ['hiệu hai mốc giờ', `${T0} expect(Date.now() - t0).toBeLessThan(9);`, 1],
    ['mốc ở thuộc tính, gán bằng ??=', `w.__t0 ??= performance.now(); const ms = performance.now() - w.__t0; ${LESS}`, 1],
    ['mốc trong object', `const r = { at: Date.now() }; const ms = Date.now() - r.at; ${LESS}`, 1],
    ['mảng các lần đo', `const all = []; ${T0} all.push(Date.now() - t0); expect(all[2]).toBeLessThan(9);`, 1],
    ['long task', 'new PerformanceObserver(l => { for (const e of l.getEntries()) w.__lt.push(e.duration); }); expect(Math.max(...w.__lt)).toBeLessThan(9);', 1],
    ['hàm trả object', `async function save() { ${T0} return { n: 2, ms: Date.now() - t0 }; } const { n, ms } = await save(); expect(n).toBeLessThan(3); ${LESS}`, 1],
    ['trả object bằng tên biến', `async function save() { ${T0} const ms = Date.now() - t0; return { ms }; } const { ms: took } = await save(); expect(took).toBeLessThan(9);`, 1],
    ['ngưỡng dưới', `${T0} expect(Date.now() - t0).toBeGreaterThan(9);`, 0],
  ])('mili giây: %s', (_name, body, n) => { expect(found(body)).toBe(n); });
  it('mili giây: biến trang do file dùng chung ghi, hàm của file, và biến cùng tên ở test khác', () => {
    expect(found('expect(w.__ms).toBeLessThan(9);', { 'h.ts': 'export const watch = () => { const t = performance.now(); w.__ms = performance.now() - t; };' })).toBe(1);
    expect(msLimits({ 'a.spec.ts': `async function took() { ${T0} return Date.now() - t0; }\ntest('a', async () => { expect(await took()).toBeLessThan(9); });\ntest('b', async () => { ${T0} const ms = Date.now() - t0; });\ntest('c', async () => { const ms = 1; ${LESS} });` }).map((x: any) => x.test)).toEqual(['a']);
  });
  it('hạn ngắn, và @perf ở tag hay ở tên test', () => {
    const at = (args: string) => shortDeadlines({ 'a.spec.ts': `test(${args}, async () => { await expect(x).toBeVisible({ timeout: 4_999 }); await expect(x).toBeVisible({ timeout: 5_000 }); });` }).map((x: any) => x.perf);
    expect([at("'x'"), at("'x', { tag: '@perf' }"), at("'@perf x'")]).toEqual([[false], [true], [true]]);
  });
  it('chờ cố định', () => {
    expect(fixedWaits("await page.waitForTimeout(5);\nawait new Promise(r => setTimeout(r, 5));\nawait new Promise<void>(r => { setTimeout(() => r(), 5); });\nconst pause = (ms: number) => new Promise(r => setTimeout(r, ms));\nawait pause(5);\nsetTimeout(tick, 5); // waitForTimeout")).toEqual([1, 2, 3, 4, 5]);
  });
});
