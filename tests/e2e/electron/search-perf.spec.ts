import { expect, test } from '@playwright/test';
import { launchApp, readStore, writeStore, type Launched } from './launch';

/* #152: gõ ô tìm của ⌘K với kho 1.010 ghi chú (979 ghi chú ngắn nhân từ dữ liệu mẫu, 30 cuộc họp 1 giờ × 900 dòng, một cuộc họp
   2 giờ × 1.800 dòng, khoảng 5 M ký tự). ⌘K tính lại danh sách đồng bộ ở mỗi sự kiện input (events/forms.ts).
   Tiêu chí của issue, bản Electron: mỗi phím median ≤ 5 ms, p90 ≤ 16 ms (cache đã ấm). Kết quả vẫn đúng sau khi sửa ghi chú.
   Runner macOS của CI chậm hơn máy dev khoảng 1,7 lần (median 5,4–6,1 ms ở các lần đỏ, 2,8–3,6 ms ở máy dev), nên ngưỡng không
   tính bằng ms tuyệt đối mà so với tải tham chiếu REF_SCAN đo trong cùng renderer, xen giữa các câu gõ. Tỉ lệ tham chiếu / median: máy dev 13–17;
   runner chậm 5,7–7,3 (#339, #341, code không đổi); bỏ cache tìm thì 0,5. Ngưỡng 3 và 1,5 nằm giữa hai mức đó. Máy chậm bao nhiêu,
   ngưỡng nới theo bấy nhiêu; app chậm đi (mất cache tìm) thì đỏ ở mọi máy. */

const QUERIES = ['dong bo lich', 'phỏng vấn', 'hop dong', 'zzqx'];
/** median mỗi phím ≤ median tham chiếu / 3; p90 mỗi phím ≤ median tham chiếu / 1,5 */
const REF_MEDIAN_RATIO = 3;
const REF_P90_RATIO = 1.5;

/** Tải tham chiếu, chạy trong renderer: gấp (bỏ dấu, chữ thường) rồi quét hết mọi dòng của mọi ghi chú
    cho câu q, không dừng ở chỗ khớp đầu tiên, 3 lần. Không dùng code của app nên không đổi theo app; chỉ đổi theo tốc độ máy lúc đo. Chữ lấy từ window.__refTexts. Trả số ms của từng lần. */
const REF_SCAN = (q: string): number[] => {
  const fold = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').toLowerCase();
  const texts: string[][] = (window as any).__refTexts;
  const p = fold(q); const ms: number[] = []; let hits = 0;
  for (let r = 0; r < 3; r++) {
    const t0 = performance.now();
    for (const t of texts) for (const x of t) if (fold(x).includes(p)) hits++;
    ms.push(performance.now() - t0);
  }
  (window as any).__refHits = hits;
  return ms;
};

let run: Launched;
test.afterEach(async () => { await run?.close().catch(() => {}); });

test('⌘K với 1.010 ghi chú: mỗi phím median ≤ 1/3, p90 ≤ 1/1,5 tải tham chiếu; sửa tiêu đề thì lần tìm sau thấy ngay', async () => {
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
  // Chữ của kho cho tải tham chiếu (REF_SCAN): tiêu đề và lời thoại của từng ghi chú
  await page.evaluate(t => { (window as any).__refTexts = t; }, s.notes.map((n: any) => [n.title, ...(n.transcript || []).map((l: any[]) => String(l[1]))]));

  await page.evaluate(() => {
    const w = window as any; w.__perKey = []; w.__on = false;
    // Bắt đầu ở pha capture của window (trước listener input của app ở document), kết thúc ở pha bubble của window (sau nó)
    window.addEventListener('input', () => { w.__t0 = performance.now(); }, true);
    window.addEventListener('input', () => { if (w.__on) w.__perKey.push(performance.now() - w.__t0); });
  });
  await page.keyboard.press('ControlOrMeta+KeyK');
  const input = page.locator('#palette-input');
  await expect(input).toBeFocused();
  const ref: number[] = [];
  const typeAll = async (record: boolean) => {
    for (const q of QUERIES) {
      await page.evaluate(on => { (window as any).__on = on; }, record);
      await page.keyboard.type(q);
      await page.evaluate(() => { (window as any).__on = false; });
      await input.fill('');
      // Đo tải tham chiếu ngay sau từng câu: máy chậm hay bận lúc nào thì cả hai số cùng chậm theo
      if (record) ref.push(...await page.evaluate(REF_SCAN, q));
    }
  };
  // Vòng đầu làm ấm cache (lần tìm đầu sau khi mở app dựng chuỗi tìm của mọi ghi chú), hai vòng sau mới đo, như issue
  await typeAll(false);
  await typeAll(true); await typeAll(true);
  const perKey: number[] = await page.evaluate(() => (window as any).__perKey);
  const sorted = [...perKey].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)]; const p90 = sorted[Math.floor(sorted.length * 0.9)];
  const refMedian = [...ref].sort((a, b) => a - b)[Math.floor(ref.length / 2)];
  const perf = `kho ${chars} ký tự; ⌘K 1.010 ghi chú: median ${median.toFixed(2)} ms, p90 ${p90.toFixed(2)} ms, max ${sorted.at(-1)!.toFixed(2)} ms (${perKey.length} phím); tham chiếu median ${refMedian.toFixed(2)} ms; tham chiếu / median ${(refMedian / median).toFixed(1)}, tham chiếu / p90 ${(refMedian / p90).toFixed(1)}`;
  test.info().annotations.push({ type: 'perf', description: perf });
  console.log(perf);
  expect(perKey.length).toBe(2 * QUERIES.join('').length);
  // Tham chiếu đã quét hết kho: 4 câu × 3 lần × 2 vòng, mỗi lần đọc mọi dòng
  expect(ref.length).toBe(2 * 3 * QUERIES.length);
  expect(await page.evaluate(() => (window as any).__refTexts.flat().length)).toBeGreaterThan(28_000);
  expect(median, `median mỗi phím (tham chiếu ${refMedian.toFixed(2)} ms)`).toBeLessThanOrEqual(refMedian / REF_MEDIAN_RATIO);
  expect(p90, `p90 mỗi phím (tham chiếu ${refMedian.toFixed(2)} ms)`).toBeLessThanOrEqual(refMedian / REF_P90_RATIO);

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

/* #401: ⌘K xếp mọi ghi chú khớp theo mục rồi mới cắt. 300 ghi chú × 200 dòng lời thoại, gõ 300 ms sau khi mở: mỗi phím dưới 100 ms,
   ghi chú khớp ở tiêu đề đứng đầu dù có hàng trăm ghi chú mới hơn khớp trong lời thoại; hàng cuối mở màn Ghi chú với đủ kết quả. */
test('⌘K với 300 ghi chú: mỗi phím dưới 100 ms, tiêu đề đứng đầu, "Tất cả N kết quả" mở màn Ghi chú', async () => {
  test.setTimeout(120_000);
  run = await launchApp(); const { page } = run; const s = await readStore(page);
  s.notes = Array.from({ length: 300 }, (_, k) => ({ ...JSON.parse(JSON.stringify(s.notes[0])), id: `n-${k}`, title: k === 299 ? '1:1 với Hương' : `Họp nhóm ${k}`, date: new Date(Date.UTC(2026, 9, 1) - k * 86_400_000).toISOString().slice(0, 10), start: '09:00', attendees: ['me'], tags: [], calendar: false, enhanced: null, raw: '', shots: [],
    transcript: Array.from({ length: 200 }, (_, j) => ['me', `Tài liệu hướng dẫn phải viết lại trước khi gửi cho khách hàng (${k}-${j})`, j * 4]) }));
  await writeStore(page, s); await page.reload(); await page.locator('#view h1').first().waitFor();
  await page.evaluate(() => {
    const w = window as any; w.__perKey = [];
    window.addEventListener('input', () => { w.__t0 = performance.now(); }, true); window.addEventListener('input', () => { w.__perKey.push(performance.now() - w.__t0); });
  });
  await page.keyboard.press('ControlOrMeta+KeyK'); await expect(page.locator('#palette-input')).toBeFocused();
  await page.waitForTimeout(300); // người dùng cần chừng này để chuyển tay sang chữ đầu; app gấp sẵn chữ của kho trong lúc đó (warmSearch)
  await page.keyboard.type('huong', { delay: 80 });
  const ms: number[] = await page.evaluate(() => (window as any).__perKey); const perf = `⌘K 300 ghi chú × 200 dòng, gõ "huong" 300 ms sau khi mở: ${ms.map(x => x.toFixed(1)).join(', ')} ms`;
  test.info().annotations.push({ type: 'perf', description: perf }); console.log(perf);
  expect(ms).toHaveLength(5); expect(Math.max(...ms)).toBeLessThan(100);
  await expect(page.locator('#palette-list .palette-item').first()).toContainText('1:1 với Hương');
  await page.locator('#palette-list .palette-item', { hasText: /(?:All 300 results|Tất cả 300 kết quả)/ }).click();
  await expect(page).toHaveURL(/#\/notes$/); await expect(page.locator('#notes-search')).toHaveValue('huong'); await expect(page.locator('#notes-shown')).toContainText('300');
});
