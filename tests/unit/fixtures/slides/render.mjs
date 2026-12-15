// Vẽ slide bằng Chromium thật ở 1920×1080, thu về 320×180 xám như src/media/auto-shot.ts, ghi vào frames.bin.gz và names.json cạnh file này.
// Ảnh được commit vì phông chữ mỗi máy một khác. Chạy lại khi thêm slide: node tests/unit/fixtures/slides/render.mjs
// full: slide phủ cả cửa sổ. meet: slide trong cửa sổ họp, chừa bên phải cho dải khung mặt người (test tự vẽ vì nó động).
import { writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { chromium } from '@playwright/test';

const css = `*{box-sizing:border-box;margin:0}body{font-family:Helvetica,Arial;background:#202124}.s{position:absolute;background:#fff;color:#222;overflow:hidden}.full .s{left:0;top:0;width:1920px;height:1080px}.meet .s{left:20px;top:70px;width:1560px;height:878px}h1{font-size:60px;padding:60px 90px 30px}li{font-size:36px;margin:22px 0 0 130px}.c{display:flex;flex-direction:column;align-items:center;justify-content:center;height:100%;text-align:center}table{margin:20px 90px;border-collapse:collapse;font-size:28px}td{border:1px solid #bbb;padding:12px 34px}.bars{display:flex;gap:50px;align-items:flex-end;height:560px;margin:20px 120px}.bars i{display:block;width:110px;background:#4285f4}.code{background:#1e1e1e;color:#d4d4d4;height:100%;font:26px/1.5 Menlo;padding:50px;white-space:pre}.pale{color:#999;font-size:24px;padding:90px;line-height:1.7}.grad{height:100%;color:#fff}`;
const ul = a => '<ul>' + a.map(x => `<li>${x}</li>`).join('') + '</ul>';
const table = s => '<table>' + Array.from({ length: 7 }, (_, r) => `<tr><td>Khu vực ${r + 1}</td>` + Array.from({ length: 5 }, (_, c) => `<td>${(s * 7919 + r * 331 + c * 97) % 900 + 100}</td>`).join('') + '</tr>').join('') + '</table>';
const ppt = (title, a) => `<h1 style="font-size:88px">${title}</h1><ul>${a.map(x => `<li style="font-size:56px">${x}</li>`).join('')}</ul>`;
const mid = html => `<div class=c>${html}</div>`;
const bars = a => '<div class=bars>' + a.map(h => `<i style="height:${h}px"></i>`).join('') + '</div>';
const pairs = {
  'PPT, cùng tiêu đề, 3 dòng khác': [ppt('Kế hoạch quý 4', ['Tuyển 3 kỹ sư', 'Mở văn phòng', 'Ra bản 2.0']), ppt('Kế hoạch quý 4', ['Giảm chi phí', 'Đổi nhà cung cấp', 'Dừng gói cũ'])],
  'PPT, trang tiêu đề phần 96 px': [mid('<h1 style="font-size:96px">Thị trường</h1>'), mid('<h1 style="font-size:96px">Sản phẩm</h1>')],
  'PPT, khác tiêu đề, 2 dòng': [ppt('Doanh thu', ['Tăng 12%', 'Khách mới']), ppt('Rủi ro', ['Trễ hạn', 'Thiếu người'])],
  'hỏi đáp, cùng tiêu đề, 1 dòng khác': [ppt('Câu hỏi', ['Khi nào ra mắt?']), ppt('Câu hỏi', ['Giá bao nhiêu?'])],
  'tiêu đề phần 60 px': [mid('<h1>Phần 1: Thị trường</h1>'), mid('<h1>Phần 2: Sản phẩm</h1>')],
  'một con số lớn': [mid('<div style="font-size:200px;font-weight:700">42%</div><p style="font-size:36px">khách hàng quay lại</p>'), mid('<div style="font-size:200px;font-weight:700">57%</div><p style="font-size:36px">doanh thu từ gói năm</p>')],
  'cùng tiêu đề, 3 dòng ngắn khác': ['<h1>Kế hoạch quý 4</h1>' + ul(['Tuyển 3 kỹ sư', 'Mở văn phòng', 'Ra bản 2.0']), '<h1>Kế hoạch quý 4</h1>' + ul(['Giảm chi phí', 'Đổi nhà cung cấp', 'Dừng gói cũ'])],
  'khác tiêu đề và 4 dòng': ['<h1>Doanh thu</h1>' + ul(['Tăng 12 phần trăm so với quý trước', 'Khách mới đến từ kênh giới thiệu', 'Gói năm chiếm hơn một nửa', 'Tỉ lệ rời đi giảm']), '<h1>Rủi ro</h1>' + ul(['Hạn chót giữa tháng mười hai', 'Thiếu người kiểm thử', 'Nhà cung cấp tăng giá', 'Chưa có phương án dự phòng'])],
  'bảng số, đổi số liệu': ['<h1>Kết quả 2025</h1>' + table(1), '<h1>Kết quả 2026</h1>' + table(2)],
  'biểu đồ cột': ['<h1>Người dùng</h1>' + bars([200, 300, 260, 400, 480]), '<h1>Đơn hàng</h1>' + bars([420, 180, 350, 240, 300])],
  'chữ xám nhạt, cỡ 24': ['<div class=pale>' + 'Khách hàng doanh nghiệp cần báo cáo hằng tuần và quyền truy cập theo nhóm. '.repeat(8) + '</div>', '<div class=pale>' + 'Đội vận hành đề nghị chuyển lịch bảo trì sang tối chủ nhật để tránh giờ cao điểm. '.repeat(8) + '</div>'],
  'code nền tối': ['<div class=code>function total(items) {\n  let sum = 0;\n  for (const i of items) sum += i.price;\n  return sum;\n}</div>', '<div class=code>async function load(id) {\n  const r = await fetch("/api/" + id);\n  if (!r.ok) throw new Error(r.status);\n  return r.json();\n}</div>'],
  'chỉ tiêu đề, rồi trang khác có nội dung': ['<h1>Tổng kết</h1>', '<h1>Bước tiếp</h1>' + ul(['Gửi báo giá cho khách trước thứ sáu', 'Chốt danh sách tính năng với đội sản phẩm', 'Đặt lịch họp với nhà cung cấp', 'Viết tài liệu bàn giao'])],
};
const TITLES = ['Mục tiêu', 'Lịch phát hành', 'Khách hàng', 'Ngân sách', 'Nhân sự', 'Rủi ro', 'Thị trường', 'Đối thủ', 'Sản phẩm', 'Vận hành', 'Hỗ trợ', 'Kết luận', 'Phụ lục', 'Câu hỏi', 'Bài học'];
const WORDS = 'tăng giảm khách hàng báo cáo quý tháng đội nhóm kiểm thử phát hành giá gói năm hỗ trợ lỗi máy chủ dữ liệu kế hoạch tuyển dụng'.split(' ');
const line = (id, i) => Array.from({ length: 4 + (id * 5 + i * 3) % 6 }, (_, k) => WORDS[(id * 31 + i * 17 + k * (7 + id % 5)) % WORDS.length]).join(' ');
const plain = (id, lines) => `<h1>${TITLES[id]}</h1>` + ul(Array.from({ length: lines }, (_, i) => line(id, i)));

const jobs = [];
for (const mode of ['full', 'meet']) for (const [name, two] of Object.entries(pairs)) two.forEach((html, i) => jobs.push([`${mode}/${name}/${'AB'[i]}`, mode, html]));
for (const id of [0, 1]) for (let n = 1; n <= 6; n++) jobs.push([`deck/${id}/${n}`, 'meet', plain(id, n)]);
for (let id = 2; id < 15; id++) jobs.push([`deck/${id}`, 'meet', plain(id, 2 + (id * 3) % 4)]);
for (let id = 0; id < 12; id++) jobs.push([`grad/${id}`, 'meet', `<div class=grad style="background:linear-gradient(${30 + id * 25}deg,hsl(${id * 47} 55% 22%),hsl(${id * 47 + 60} 65% 62%))">${plain(id, 4)}</div>`]);

const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1920, height: 1080 } }); const q = await b.newPage();
const out = [];
for (const [, mode, html] of jobs) {
  await p.setContent(`<meta charset=utf-8><style>${css}</style><body class=${mode}><div class=s>${html}</div>${mode === 'meet' ? '<div style="position:absolute;left:700px;top:985px;width:500px;height:64px;border-radius:32px;background:#3c4043"></div>' : ''}</body>`);
  const png = (await p.screenshot()).toString('base64');
  out.push(Buffer.from(await q.evaluate(async s => {
    const i = new Image(); i.src = 'data:image/png;base64,' + s; await i.decode();
    const c = document.createElement('canvas'); c.width = 320; c.height = 180; const g = c.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingQuality = 'medium'; g.drawImage(i, 0, 0, 320, 180); const d = g.getImageData(0, 0, 320, 180).data;
    return Array.from({ length: 320 * 180 }, (_, k) => (d[k * 4] * 77 + d[k * 4 + 1] * 150 + d[k * 4 + 2] * 29) >> 8);
  }, png)));
}
await b.close();
writeFileSync(new URL('names.json', import.meta.url), JSON.stringify(jobs.map(j => j[0]), null, 1) + '\n');
writeFileSync(new URL('frames.bin.gz', import.meta.url), gzipSync(Buffer.concat(out), { level: 9 }));
console.log(out.length, 'khung');
