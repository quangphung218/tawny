// Tách docs/spec/index.html (prototype một file) thành nguồn của app Vite, giữ nguyên văn:
//   index.html          markup <body> gốc, bỏ Google Fonts và khối <style>, nạp /src/main.ts
//   src/styles/*.css    khối <style> cắt theo đúng thứ tự gốc
//   src/legacy/app.js   khối <script> cuối <body> (IIFE)
// Chỉ dùng một lần ở giai đoạn 1. Không ghi đè file đã có, trừ khi chạy với --force.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const SPEC = 'docs/spec/index.html';
const force = process.argv.includes('--force');
const html = readFileSync(SPEC, 'utf8');

function fail(msg) { throw new Error(`${SPEC}: ${msg}`); }
function indexOnce(hay, needle, label) {
  const i = hay.indexOf(needle);
  if (i < 0) fail(`không tìm thấy ${label}`);
  if (hay.indexOf(needle, i + 1) >= 0) fail(`${label} xuất hiện nhiều lần`);
  return i;
}

/* ---------- head ---------- */
const headOpen = indexOnce(html, '<head>', '<head>') + '<head>'.length;
const headClose = indexOnce(html, '</head>', '</head>');
const head = html.slice(headOpen, headClose);
const styleOpen = indexOnce(head, '<style>\n', '<style>');
const styleClose = indexOnce(head, '</style>\n', '</style>');
const css = head.slice(styleOpen + '<style>\n'.length, styleClose);
const headOut = (head.slice(0, styleOpen) + head.slice(styleClose + '</style>\n'.length))
  .split('\n')
  .filter(line => !/fonts\.(googleapis|gstatic)\.com/.test(line))
  .join('\n');

/* ---------- body ---------- */
const bodyOpen = indexOnce(html, '<body>\n', '<body>') + '<body>\n'.length;
const scriptOpen = html.lastIndexOf('<script>\n');
const scriptClose = html.lastIndexOf('</script>');
if (scriptOpen < bodyOpen || scriptClose < scriptOpen) fail('không thấy khối <script> trong <body>');
const markup = html.slice(bodyOpen, scriptOpen);
const js = html.slice(scriptOpen + '<script>\n'.length, scriptClose);
const tail = html.slice(scriptClose + '</script>\n'.length);
if (tail.trim() !== '</body>\n</html>'.trim()) fail('sau khối <script> cuối còn nội dung khác ngoài </body></html>');

const indexHtml = `${html.slice(0, headOpen)}${headOut}</head>\n<body>\n${markup}<script type="module" src="/src/main.ts"></script>\n</body>\n</html>\n`;

/* ---------- css theo thứ tự gốc ---------- */
const LAYOUT_END = '/* /OD-LAYOUT-PRIMITIVES v1 */\n';
const MARKERS = [
  ['tokens', indexOnce(css, LAYOUT_END, 'cuối @layer od-layout') + LAYOUT_END.length],
  ['components', indexOnce(css, '/* ===================== BASE ===================== */', 'mục BASE')],
  ['screens', indexOnce(css, '/* ===================== HOME ===================== */', 'mục HOME')],
  ['overrides', indexOnce(css, '/* ===================== TRẠNG THÁI TƯƠNG TÁC', 'mục TRẠNG THÁI TƯƠNG TÁC')],
];
const cuts = [['layout', 0], ...MARKERS];
const parts = cuts.map(([name, start], i) => [name, css.slice(start, i + 1 < cuts.length ? cuts[i + 1][1] : css.length)]);
for (let i = 1; i < cuts.length; i++) if (cuts[i][1] <= cuts[i - 1][1]) fail(`thứ tự mục CSS không như dự kiến ở ${cuts[i][0]}`);
if (parts.map(p => p[1]).join('') !== css) fail('ghép lại các file CSS không khớp khối <style> gốc');

/* ---------- ghi file ---------- */
const out = [
  ['index.html', indexHtml],
  ...parts.map(([name, body]) => [`src/styles/${name}.css`, body]),
  ['src/legacy/app.js', js],
];
for (const [file] of out) if (existsSync(file) && !force) fail(`${file} đã có; chạy lại với --force nếu muốn ghi đè`);
for (const [file, body] of out) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, body);
  console.log(`wrote ${file} (${Buffer.byteLength(body)} bytes)`);
}
