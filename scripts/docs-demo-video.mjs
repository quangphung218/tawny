// Video demo MP4 (#59) ghép từ ảnh npm run docs:shots trong docs/media/: trang chủ → đang ghi → lời thoại → tóm tắt →
// việc cần làm → hỏi nhiều cuộc họp → ảnh và sơ đồ → Model AI. Mỗi ảnh 5 giây, chuyển cảnh mờ dần 0,5 giây, tổng 36,5 giây.
// MP4 không commit vào repo: mặc định ghi ra release/docs/Tawny-demo.mp4 (release/ đã nằm trong .gitignore);
// workflow release.yml chạy script này với --out dist/Tawny-demo.mp4 rồi đính vào bản phát hành trên GitHub.
// Cần ffmpeg có libx264 trong PATH; thiếu thì báo và bỏ qua (thoát 0), trừ khi có --require (dùng trong CI).
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, statSync } from 'node:fs';
import path from 'node:path';

const MEDIA = path.resolve('docs/media');
const DEMO_FRAMES = ['home', 'recording', 'transcript', 'summary', 'tasks', 'ask', 'media', 'ai-models'];
const SECONDS = 5;
const FADE = 0.5;

const args = process.argv.slice(2);
const opt = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const out = path.resolve(opt('--out') || 'release/docs/Tawny-demo.mp4');
const lang = opt('--lang') || 'en';
const strict = args.includes('--require');

if (spawnSync('ffmpeg', ['-version']).status !== 0) {
  const msg = 'ffmpeg không có trong PATH: bỏ qua video demo';
  if (strict) { console.error(msg); process.exit(1); }
  console.warn(msg); process.exit(0);
}
const frames = DEMO_FRAMES.map(n => path.join(MEDIA, `${lang}-${n}.png`));
const missing = frames.filter(f => !existsSync(f));
if (missing.length) { console.error('Thiếu ảnh, chạy npm run docs:shots trước:', missing.join(', ')); process.exit(1); }

// Mỗi ảnh là một luồng lặp SECONDS giây; xfade nối lần lượt, mỗi lần chồng FADE giây
const inputs = frames.flatMap(f => ['-loop', '1', '-t', String(SECONDS), '-framerate', '25', '-i', f]);
const norm = frames.map((_, i) => `[${i}:v]scale=1280:800:force_original_aspect_ratio=decrease,pad=1280:800:(ow-iw)/2:(oh-ih)/2:color=white,setsar=1,format=yuv420p[v${i}]`);
const chain = [];
let prev = 'v0';
for (let i = 1; i < frames.length; i++) {
  const label = i === frames.length - 1 ? 'out' : `x${i}`;
  chain.push(`[${prev}][v${i}]xfade=transition=fade:duration=${FADE}:offset=${(i * (SECONDS - FADE)).toFixed(2)}[${label}]`);
  prev = label;
}
mkdirSync(path.dirname(out), { recursive: true });
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...inputs, '-filter_complex', [...norm, ...chain].join(';'), '-map', '[out]',
  '-c:v', 'libx264', '-preset', 'slow', '-crf', '26', '-pix_fmt', 'yuv420p', '-r', '25', '-movflags', '+faststart',
  '-fflags', '+bitexact', '-flags:v', '+bitexact', out], { stdio: 'inherit' });
const dur = frames.length * SECONDS - (frames.length - 1) * FADE;
console.log(`✓ ${path.relative(process.cwd(), out)} ${(statSync(out).size / 1024).toFixed(0)} KB, ${dur} giây`);
