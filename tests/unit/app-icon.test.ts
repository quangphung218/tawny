import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// Icon app: nguồn SVG trong assets/icon, npm run icons:build sinh build/icon.icns, build/icon.png và favicon trong public/.
const read = (file: string) => readFileSync(file, 'utf8');
const DESIGNS = [
  'assets/icon/cunot-a-face.svg',
  'assets/icon/cunot-b-wave.svg',
  'assets/icon/cunot-c-note.svg',
  'assets/icon/cunot-d-wave-note.svg',
];
const SMALL = ['assets/icon/cunot-b-wave-small.svg', 'assets/icon/cunot-d-wave-note-small.svg'];
const FRAME = 'M382 100H642C874 100 924 150 924 382V642C924 874 874 924 642 924H382C150 924 100 874 100 642V382C100 150 150 100 382 100Z';
const script = read('scripts/build-icons.mjs');

describe('icon app', () => {
  it.each([...DESIGNS, ...SMALL])('%s là SVG 1024×1024 hợp lệ, có khung bo góc 824px', file => {
    const doc = new DOMParser().parseFromString(read(file), 'image/svg+xml');
    expect(doc.querySelector('parsererror')).toBeNull();
    const svg = doc.documentElement;
    expect(svg.getAttribute('viewBox')).toBe('0 0 1024 1024');
    expect(svg.getAttribute('width')).toBe('1024');
    expect(doc.getElementById('frame')?.getAttribute('d')).toBe(FRAME);
  });

  it('script sinh icon dùng mẫu có thật và có trong trang so mẫu', () => {
    const source = script.match(/process\.argv\[2\] \|\| '([^']+)'/)?.[1];
    expect(source).toBe('assets/icon/cunot-d-wave-note.svg');
    expect(source && existsSync(source)).toBe(true);
    const small = script.match(/process\.argv\[2\] \? SOURCE : '([^']+)'/)?.[1];
    expect(small).toBe('assets/icon/cunot-d-wave-note-small.svg');
    expect(small && existsSync(small)).toBe(true);
    const preview = read('docs/icon-preview.html');
    for (const file of [...DESIGNS, ...SMALL]) expect(preview).toContain(`../${file}`);
    expect(preview).toMatch(/file: '\.\.\/assets\/icon\/cunot-d-wave-note\.svg'[^}]*note: 'đã chọn'/);
    expect(JSON.parse(read('package.json')).scripts['icons:build']).toBe('node scripts/build-icons.mjs');
  });

  it('electron-builder, cửa sổ Electron và Dock khi dev dùng icon sinh ra', () => {
    expect(read('electron-builder.yml')).toMatch(/^mac:[\s\S]*?\n {2}icon: build\/icon\.icns$/m);
    expect(script).toContain("'build/icon.icns'");
    expect(script).toContain("'build/icon.png'");
    const main = read('electron/main.ts');
    expect(main).toContain("path.join(app.getAppPath(), 'build', 'icon.png')");
    expect(main).toMatch(/icon: existsSync\(ICON\) \? ICON : undefined/);
    expect(main).toMatch(/app\.dock\?\.setIcon\(ICON\)/);
  });

  it('index.html khai favicon và apple-touch-icon đúng tên file script sinh ra', () => {
    const head = read('index.html').split('</head>')[0];
    for (const file of ['favicon-16.png', 'favicon-32.png', 'apple-touch-icon.png']) {
      expect(head).toContain(`href="/${file}"`);
      expect(script).toContain(`'${file}'`);
    }
  });

  it('máy chưa tải Chromium cho Playwright: in một dòng tiếng Việt kèm lệnh cài, thoát mã khác 0, không stack trace', () => {
    const empty = mkdtempSync(path.join(tmpdir(), 'cu-not-pw-'));
    try {
      const r = spawnSync(process.execPath, ['scripts/build-icons.mjs'], { encoding: 'utf8', env: { ...process.env, PLAYWRIGHT_BROWSERS_PATH: empty } });
      expect(r.status).not.toBe(0);
      expect(r.stderr.trim()).toBe('✗ Chưa sinh được icon: thiếu Chromium cho Playwright. Cách sửa: `npx playwright install chromium` rồi chạy lại.');
    } finally { rmSync(empty, { recursive: true, force: true }); }
  }, 30_000);
});
