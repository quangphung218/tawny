// Ghép GIF demo cho README (#59) từ ảnh npm run docs:shots vừa chụp: trang chủ → đang ghi → lời thoại → tóm tắt → việc cần làm.
// Cần ffmpeg trong PATH; thiếu thì báo và bỏ qua (ảnh PNG vẫn dùng được). Đầu ra: docs/media/demo.gif, tối đa 5 MB.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, statSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const MEDIA = path.resolve('docs/media');
const FRAMES = ['home', 'recording', 'transcript', 'summary', 'tasks'].map(n => path.join(MEDIA, `en-${n}.png`));
const OUT = path.join(MEDIA, 'demo.gif');
const MAX = 5 * 1024 * 1024;

if (spawnSync('ffmpeg', ['-version']).status !== 0) { console.warn('ffmpeg không có trong PATH: bỏ qua demo.gif'); process.exit(0); }
const missing = FRAMES.filter(f => !existsSync(f));
if (missing.length) { console.error('Thiếu ảnh, chạy npm run docs:shots trước:', missing.join(', ')); process.exit(1); }

const dir = mkdtempSync(path.join(tmpdir(), 'tawny-gif-'));
try {
  FRAMES.forEach((f, i) => copyFileSync(f, path.join(dir, `f${i}.png`)));
  // Mỗi khung 2 giây, rộng 960 px, bảng màu tối ưu cho cả GIF; -bitexact để chạy lại ra cùng file
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '0.5', '-i', path.join(dir, 'f%d.png'),
    '-vf', 'scale=960:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128:stats_mode=full[p];[b][p]paletteuse=dither=bayer:bayer_scale=3',
    '-loop', '0', '-fflags', '+bitexact', '-flags:v', '+bitexact', OUT], { stdio: 'inherit' });
} finally { rmSync(dir, { recursive: true, force: true }); }
const size = statSync(OUT).size;
if (size > MAX) { console.error(`demo.gif ${(size / 1024 / 1024).toFixed(1)} MB > 5 MB`); process.exit(1); }
console.log(`✓ ${path.relative(process.cwd(), OUT)} ${(size / 1024).toFixed(0)} KB`);
