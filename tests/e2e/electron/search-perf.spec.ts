import { expect, test } from '@playwright/test';
import { launchApp, readStore, writeStore, type Launched } from './launch';

/* #152: gõ ô tìm của ⌘K với kho 1.010 ghi chú (979 ghi chú ngắn nhân từ dữ liệu mẫu, 30 cuộc họp 1 giờ × 900 dòng, một cuộc họp
   2 giờ × 1.800 dòng, khoảng 5 M ký tự). ⌘K tính lại danh sách đồng bộ ở mỗi sự kiện input (events/forms.ts).
   Tiêu chí của issue, bản Electron: mỗi phím median ≤ 5 ms, p90 ≤ 16 ms (cache đã ấm). Kết quả vẫn đúng sau khi sửa ghi chú. */

const QUERIES = ['dong bo lich', 'phỏng vấn', 'hop dong', 'zzqx'];

let run: Launched;
test.afterEach(async () => { await run?.close().catch(() => {}); });

test('⌘K với 1.010 ghi chú: mỗi phím median ≤ 5 ms, p90 ≤ 16 ms; sửa tiêu đề thì lần tìm sau thấy ngay', async () => {
  test.setTimeout(120_000);
  run = await launchApp();
  const { page } = run;
  const s = await readStore(page);
  {
    const base = s.notes; const out: any[] = [];
    for (let i = 0; out.length < 979; i++) { const b = base[i % base.length]; out.push({ ...JSON.parse(JSON.stringify(b)), id: `${b.id}-c${i}`, title: `${b.title} ${i}` }); }
    const say = ['Mình thống nhất phần việc tuần này và ghi lại các điểm cần theo dõi, tuần sau sẽ chạy thử với khách hàng',
      'Bên khách hàng muốn đồng bộ lịch họp với nhóm thiết kế trước khi chốt phạm vi của bản phát hành tháng sau',
      'Phần hợp đồng thì chờ pháp chế duyệt, tuần sau gửi lại cho bên đối tác kèm phụ lục và bảng giá đã cập nhật',
      'Ừ, được rồi, để mình hỏi lại anh Minh về ngân sách quý tới rồi báo lại cả nhóm trong buổi họp sáng thứ hai',
      'Phỏng vấn ứng viên frontend xong thì tổng hợp nhận xét gửi chị Thu, nhớ ghi rõ điểm mạnh và điểm cần hỏi thêm',
      'Đoạn này cần sửa lại cho khớp với bản tóm tắt hôm trước, phần số liệu doanh thu vẫn đang lệch khoảng ba phần trăm'];
    const meeting = (id: string, lines: number, k: number) => ({ ...out[0], id, title: `Họp dài ${k}`, enhanced: null, raw: '', calendar: false,
      transcript: Array.from({ length: lines }, (_, j) => [['me', 'minh', 'thu'][j % 3], `${say[(j + k) % say.length]} (${k}-${j})`, j * 4]) });
    for (let k = 0; k < 30; k++) out.push(meeting(`n-hour-${k}`, 900, k));
    out.push(meeting('n-two-hours', 1800, 99));
    s.notes = out;
  }
  // #160: ghi chú nằm trong userData/notes/ ở bản desktop, ghi qua writeStore chứ không qua localStorage
  await writeStore(page, s);
  const chars = JSON.stringify(s).length;
  expect(chars).toBeGreaterThan(4_500_000);
  await page.reload();
  await page.locator('#view h1').first().waitFor();

  await page.evaluate(() => {
    const w = window as any; w.__perKey = []; w.__on = false;
    // Bắt đầu ở pha capture của window (trước listener input của app ở document), kết thúc ở pha bubble của window (sau nó)
    window.addEventListener('input', () => { w.__t0 = performance.now(); }, true);
    window.addEventListener('input', () => { if (w.__on) w.__perKey.push(performance.now() - w.__t0); });
  });
  await page.keyboard.press('ControlOrMeta+KeyK');
  const input = page.locator('#palette-input');
  await expect(input).toBeFocused();
  const typeAll = async (record: boolean) => {
    for (const q of QUERIES) {
      await page.evaluate(on => { (window as any).__on = on; }, record);
      await page.keyboard.type(q);
      await page.evaluate(() => { (window as any).__on = false; });
      await input.fill('');
    }
  };
  // Vòng đầu làm ấm cache (lần tìm đầu sau khi mở app dựng chuỗi tìm của mọi ghi chú), hai vòng sau mới đo, như issue
  await typeAll(false);
  await typeAll(true); await typeAll(true);
  const perKey: number[] = await page.evaluate(() => (window as any).__perKey);
  const sorted = [...perKey].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)]; const p90 = sorted[Math.floor(sorted.length * 0.9)];
  test.info().annotations.push({ type: 'perf', description: `kho ${chars} ký tự; ⌘K mỗi phím median ${median.toFixed(2)} ms, p90 ${p90.toFixed(2)} ms, max ${sorted.at(-1)!.toFixed(2)} ms` });
  console.log(`⌘K 1.010 ghi chú: median ${median.toFixed(2)} ms, p90 ${p90.toFixed(2)} ms, max ${sorted.at(-1)!.toFixed(2)} ms (${perKey.length} phím)`);
  expect(perKey.length).toBe(2 * QUERIES.join('').length);
  expect(median, 'median mỗi phím').toBeLessThanOrEqual(5);
  expect(p90, 'p90 mỗi phím').toBeLessThanOrEqual(16);

  // Kết quả đúng: "phỏng vấn" ra ghi chú khớp; sửa tiêu đề một ghi chú (đường ô tiêu đề) thì lần tìm kế tiếp thấy ngay
  await input.fill('phỏng vấn');
  await expect(page.locator('#palette-list .palette-item').first()).toBeVisible();
  await input.fill('qua dua hau tim');
  await expect(page.locator('#palette-list')).not.toContainText('Quả dưa hấu tím');
  await page.keyboard.press('Escape');
  await page.evaluate(() => { location.hash = '#/note/n-two-hours'; });
  const title = page.locator('#note-title-input');
  await title.fill('Quả dưa hấu tím');
  await page.keyboard.press('ControlOrMeta+KeyK');
  await input.fill('qua dua hau tim');
  await expect(page.locator('#palette-list')).toContainText('Quả dưa hấu tím');
});
