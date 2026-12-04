// npm run icons:build: sinh icon app từ một file SVG 1024×1024 (docs/icon-preview.html so các mẫu).
// Vẽ bằng Chromium của Playwright để mỗi cỡ được vẽ lại từ vector (16px vẫn nét), đóng icns bằng iconutil của macOS.
// Đổi mẫu: sửa SOURCE, hoặc chạy `npm run icons:build -- assets/icon/tawny-a-face.svg`.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from '@playwright/test';

const SOURCE = process.argv[2] || 'assets/icon/tawny-d-wave-note.svg';
// Ở 16 và 32px sóng âm và dòng kẻ của mẫu D nhoè nên dùng bản giản lược; truyền mẫu khác qua argv thì dùng chung một file.
const SMALL_SOURCE = process.argv[2] ? SOURCE : 'assets/icon/tawny-d-wave-note-small.svg';
const SMALL_MAX = 32;
const SIZES = [16, 32, 64, 128, 256, 512, 1024];
// Favicon và apple-touch-icon cắt sát khung bo góc (bỏ lề và bóng của lưới macOS) để hình to nhất trong tab và trên iOS.
const WEB = [['favicon-16.png', 16], ['favicon-32.png', 32], ['apple-touch-icon.png', 180]];
const FRAME_VIEWBOX = '100 100 824 824';
// Icon menubar (electron/tray.ts): ảnh template đơn sắc 16px và bản @2x 32px. Tên kết thúc bằng Template để macOS tự đổi màu theo
// menubar sáng/tối; public/ được Vite chép vào dist/ nên có trong gói.
const TRAY = [['assets/icon/tray.svg', 'trayTemplate'], ['assets/icon/tray-rec.svg', 'trayRecTemplate']];

function load(file) {
  const svg = readFileSync(file, 'utf8');
  if (!/viewBox="0 0 1024 1024"/.test(svg)) throw new Error(`${file}: cần viewBox="0 0 1024 1024"`);
  return { svg, cropped: svg.replace('viewBox="0 0 1024 1024"', `viewBox="${FRAME_VIEWBOX}"`) };
}
const main = load(SOURCE);
const small = load(SMALL_SOURCE);
const pick = size => (size <= SMALL_MAX ? small : main);

let browser;
try {
  browser = await chromium.launch();
} catch (e) {
  // Máy chưa tải trình duyệt cho bản Playwright hiện tại: báo một dòng thay vì stack trace
  if (!/Executable doesn't exist/.test(e.message)) throw e;
  console.error('\n✗ Chưa sinh được icon: thiếu Chromium cho Playwright. Cách sửa: `npx playwright install chromium` rồi chạy lại.');
  process.exit(1);
}
const page = await browser.newPage({ deviceScaleFactor: 1 });
async function render(source, size) {
  const src = `data:image/svg+xml;base64,${Buffer.from(source).toString('base64')}`;
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>html,body{margin:0;background:transparent}img{display:block}</style><img width="${size}" height="${size}" src="${src}">`);
  await page.locator('img').evaluate(img => img.decode());
  return page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
}

try {
  mkdirSync('build/icons', { recursive: true });
  mkdirSync('public', { recursive: true });
  const png = {};
  for (const size of SIZES) {
    png[size] = await render(pick(size).svg, size);
    writeFileSync(`build/icons/${size}x${size}.png`, png[size]);
  }
  // Cửa sổ Electron và Dock khi chạy electron:dev
  copyFileSync('build/icons/1024x1024.png', 'build/icon.png');
  for (const [file, size] of WEB) writeFileSync(path.join('public', file), await render(pick(size).cropped, size));
  mkdirSync('public/tray', { recursive: true });
  for (const [file, name] of TRAY) {
    const svg = readFileSync(file, 'utf8');
    writeFileSync(`public/tray/${name}.png`, await render(svg, 16));
    writeFileSync(`public/tray/${name}@2x.png`, await render(svg, 32));
  }

  // Bộ iconset chuẩn của macOS: mỗi cỡ một bản @1x và @2x
  const dir = mkdtempSync(path.join(tmpdir(), 'tawny-icon-'));
  const iconset = path.join(dir, 'icon.iconset');
  mkdirSync(iconset);
  for (const size of [16, 32, 128, 256, 512]) {
    writeFileSync(path.join(iconset, `icon_${size}x${size}.png`), png[size]);
    writeFileSync(path.join(iconset, `icon_${size}x${size}@2x.png`), png[size * 2]);
  }
  execFileSync('iconutil', ['-c', 'icns', iconset, '-o', 'build/icon.icns']);
  rmSync(dir, { recursive: true, force: true });
  console.log(`Đã sinh icon từ ${SOURCE} (≤${SMALL_MAX}px: ${SMALL_SOURCE}):build/icon.icns, build/icon.png, build/icons/*.png, public/favicon-*.png, public/apple-touch-icon.png, public/tray/*.png`);
} finally {
  await browser.close();
}
