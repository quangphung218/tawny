// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import * as yaml from 'js-yaml';
import { describe, expect, it } from 'vitest';

/* Ảnh và video demo của README và hướng dẫn (#59). docs/media/ do npm run docs:shots sinh ra (tests/docs/*.spec.ts);
   video MP4 ghép từ cùng ảnh (scripts/docs-demo-video.mjs), không commit, workflow release đính vào bản phát hành. */

const ROOT = path.resolve(import.meta.dirname, '../..');
const read = (f: string) => readFileSync(path.join(ROOT, f), 'utf8');
const tracked = () => execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8' }).split('\0').filter(Boolean);
const media = () => tracked().filter(f => f.startsWith('docs/media/'));
const GUIDES: Record<'en' | 'vi', string> = { en: 'docs/user-guide.md', vi: 'docs/huong-dan-su-dung.md' };
/** Ảnh của tính năng ra sau bộ ảnh đầu (#119): Hỏi nhiều cuộc họp, ảnh và sơ đồ, cảnh báo micro, model whisper, agent, popup họp */
const NEW_SHOTS = ['ask', 'media', 'mic-warning', 'whisper-models', 'agents', 'meeting-popup'];
const shotsOf = (spec: string) => [...read(spec).matchAll(/`\$\{lang\}-([a-z-]+)`/g)].map(m => m[1]);

describe('docs/media', () => {
  it('mỗi ảnh PNG ≤ 300 KB, GIF demo ≤ 5 MB, không có video trong repo', () => {
    const files = media();
    expect(files.length).toBeGreaterThan(0);
    for (const f of files.filter(f => f.endsWith('.png'))) expect(statSync(path.join(ROOT, f)).size, f).toBeLessThanOrEqual(300 * 1024);
    expect(statSync(path.join(ROOT, 'docs/media/demo.gif')).size).toBeLessThanOrEqual(5 * 1024 * 1024);
    // Ngoại lệ: video vài KB làm fixture cho spec nhập video (#164) trong tests/e2e/**/fixtures/, mỗi file ≤ 64 KB
    const videos = tracked().filter(f => /\.(mp4|mov|webm)$/i.test(f));
    const fixture = (f: string) => /^tests\/e2e\/(.+\/)?fixtures\//.test(f) && statSync(path.join(ROOT, f)).size <= 64 * 1024;
    expect(videos.filter(f => !fixture(f))).toEqual([]);
  });

  it('kịch bản docs:shots chụp mọi ảnh có trong docs/media, đủ hai ngôn ngữ; không có ảnh thừa', () => {
    const names = [...shotsOf('tests/docs/shots.spec.ts'), ...shotsOf('tests/docs/desktop.spec.ts')];
    for (const n of NEW_SHOTS) expect(names, n).toContain(n);
    const want = names.flatMap(n => [`docs/media/en-${n}.png`, `docs/media/vi-${n}.png`]).sort();
    expect(media().filter(f => f.endsWith('.png')).sort()).toEqual(want);
  });

  it('mỗi ảnh được dùng: tiếng Anh trong README hoặc user-guide, tiếng Việt trong hướng dẫn tiếng Việt', () => {
    const readme = read('README.md');
    for (const f of media().filter(f => f.endsWith('.png'))) {
      const name = path.basename(f);
      const lang = name.slice(0, 2) as 'en' | 'vi';
      const used = read(GUIDES[lang]).includes(`media/${name}`) || readme.includes(`docs/media/${name}`);
      expect(used, name).toBe(true);
    }
    // Ảnh tính năng mới có trong cả hai hướng dẫn
    for (const n of NEW_SHOTS) {
      expect(read(GUIDES.en), n).toContain(`media/en-${n}.png`);
      expect(read(GUIDES.vi), n).toContain(`media/vi-${n}.png`);
    }
  });

  it('phần không chụp được (menu của menu bar, hộp xin quyền macOS) có mô tả bằng chữ trong hai hướng dẫn', () => {
    expect(read(GUIDES.en)).toContain('"Tawny" would like to access the microphone.');
    expect(read(GUIDES.vi)).toContain('"Tawny" would like to access the microphone.');
    expect(read(GUIDES.en)).toMatch(/Recording: .*\n\s+Pause\n\s+Mark this moment\n\s+Stop recording\n\s+Hide the transcript window\n\s+Open Tawny/);
    expect(read(GUIDES.vi)).toMatch(/Đang ghi: .*\n\s+Tạm dừng\n\s+Đánh dấu khoảnh khắc\n\s+Dừng ghi\n\s+Ẩn cửa sổ lời thoại\n\s+Mở Tawny/);
  });
});

describe('video demo MP4', () => {
  it('ghép từ ảnh có trong docs/media, ghi ra thư mục không commit', () => {
    const script = read('scripts/docs-demo-video.mjs');
    const frames = JSON.parse((/const DEMO_FRAMES = (\[[^\]]*\])/.exec(script)?.[1] || '[]').replace(/'/g, '"')) as string[];
    expect(frames.length).toBeGreaterThanOrEqual(6);
    for (const n of frames) expect(media(), n).toContain(`docs/media/en-${n}.png`);
    expect(script).toContain("'release/docs/Tawny-demo.mp4'");
    expect(execFileSync('git', ['check-ignore', 'release/docs/Tawny-demo.mp4'], { cwd: ROOT, encoding: 'utf8' }).trim()).toBe('release/docs/Tawny-demo.mp4');
    const pkg = JSON.parse(read('package.json'));
    expect(pkg.scripts['docs:shots']).toContain('node scripts/docs-demo-video.mjs');
  });

  it('release.yml: job publish (chỉ khi có tag) tạo Tawny-demo.mp4 trong dist/ trước SHA256SUMS và gh release create', () => {
    const release: any = yaml.load(read('.github/workflows/release.yml'));
    const steps: any[] = release.jobs.publish.steps;
    expect(release.jobs.publish.if).toBe("github.ref_type == 'tag'");
    const video = steps.findIndex(s => /docs-demo-video\.mjs/.test(s.run || ''));
    const sums = steps.findIndex(s => /SHA256SUMS/.test(s.run || ''));
    const create = steps.findIndex(s => /gh release create/.test(s.run || ''));
    expect(video).toBeGreaterThan(-1);
    expect(steps[video].run).toContain('--require --out dist/Tawny-demo.mp4');
    expect(video).toBeLessThan(sums);
    expect(sums).toBeLessThan(create);
    expect(steps[create].run).toContain('dist/*');
    // README trỏ đúng tên file đính vào bản phát hành
    expect(read('README.md')).toContain('releases/latest/download/Tawny-demo.mp4');
  });
});
