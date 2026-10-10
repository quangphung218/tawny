// Đo bộ nhớ renderer của CuNot.app trong buổi thử họp dài (docs/thu-nghiem/hop-60-phut.md).
//   node scripts/mem-sample.mjs [--every 60] [--out mem.csv]
// Cứ N giây chạy `ps -axo pid=,rss=,comm=`, lấy tiến trình 'CuNot Helper (Renderer)', in ra và ghi CSV
// `phut,pid,rss_mb`. Ctrl+C để dừng.
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const DEFAULT_EVERY = 60;
// productName: CuNot (electron-builder.yml) → helper của cửa sổ là 'CuNot Helper (Renderer)'
export const RENDERER = 'CuNot Helper (Renderer)';
export const CSV_HEADER = 'phut,pid,rss_mb';

const HELP = `Đo RSS của tiến trình '${RENDERER}' (bản đóng gói CuNot.app).

  node scripts/mem-sample.mjs [--every <giây>] [--out <file.csv>]

  --every <giây>   khoảng giữa hai lần đo, mặc định ${DEFAULT_EVERY}
  --out <file>     ghi thêm CSV (${CSV_HEADER}); file chưa có thì tạo kèm dòng tiêu đề
  --help           in hướng dẫn này

Đo ngay khi chạy (phút 0), rồi cứ mỗi khoảng một lần. Ctrl+C để dừng.`;

/** Đọc `ps -axo pid=,rss=,comm=` (RSS tính bằng KB; comm trên macOS là đường dẫn đầy đủ, có dấu cách). */
export function parsePsRss(out) {
  return out.split('\n').map(l => l.match(/^\s*(\d+)\s+(\d+)\s+(.+?)\s*$/)).filter(Boolean)
    .map(m => ({ pid: Number(m[1]), rssKb: Number(m[2]), comm: m[3] }));
}
/** Các renderer của CuNot.app, RSS đổi sang MB. */
export function rendererSamples(out) {
  return parsePsRss(out).filter(p => p.comm.includes(RENDERER))
    .map(p => ({ pid: p.pid, rssMb: Math.round(p.rssKb / 1024 * 10) / 10 }));
}
export function csvRows(minute, samples) {
  return samples.map(s => `${minute},${s.pid},${s.rssMb}`);
}
export function parseArgs(argv) {
  const opts = { every: DEFAULT_EVERY, out: '', help: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--help' || argv[i] === '-h') opts.help = true;
    else if (argv[i] === '--every') opts.every = Number(argv[++i]);
    else if (argv[i] === '--out') opts.out = argv[++i] || '';
    else throw new Error(`Tham số không hiểu: ${argv[i]}`);
  }
  if (!(opts.every > 0)) throw new Error('--every phải là số giây > 0');
  return opts;
}

function sample(start, out) {
  const minute = Math.round((Date.now() - start) / 60000 * 10) / 10;
  const ps = spawnSync('ps', ['-axo', 'pid=,rss=,comm='], { encoding: 'utf8' });
  const samples = rendererSamples(ps.stdout || '');
  const time = new Date().toLocaleTimeString('vi-VN');
  if (!samples.length) console.log(`${time}  phút ${minute}: không thấy '${RENDERER}' (CuNot.app chưa mở?)`);
  for (const s of samples) console.log(`${time}  phút ${minute}  pid ${s.pid}  ${s.rssMb} MB`);
  if (out && samples.length) appendFileSync(out, csvRows(minute, samples).join('\n') + '\n');
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  let opts;
  try { opts = parseArgs(process.argv.slice(2)); } catch (e) {
    console.error(`${e.message}\n\n${HELP}`);
    process.exit(1);
  }
  if (opts.help) { console.log(HELP); process.exit(0); }
  if (opts.out && !existsSync(opts.out)) writeFileSync(opts.out, CSV_HEADER + '\n');
  const start = Date.now();
  sample(start, opts.out);
  setInterval(() => sample(start, opts.out), opts.every * 1000);
}
