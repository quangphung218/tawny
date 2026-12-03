import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { checkLaunch, descendants, hasRenderer, parsePs, summarizeIps } from '../../scripts/check-packaged-launch.mjs';
import { APP_PATH } from '../../scripts/whisper-bundle.mjs';

/* npm run dist:mac: sau khi đóng gói, chạy thử .app; chết sớm hay không mở cửa sổ thì dừng (bản 09/10/2026 crash trace trap lúc khởi động). */
const ROOT = path.resolve(import.meta.dirname, '../..');
let tmp = '';
afterEach(() => { if (tmp) rmSync(tmp, { recursive: true, force: true }); tmp = ''; });

const PS = [
  '  100     1 /Applications/Cú Nốt.app/Contents/MacOS/Cú Nốt',
  '  101   100 /Applications/Cú Nốt.app/Contents/Frameworks/Cú Nốt Helper (GPU).app/Contents/MacOS/Cú Nốt Helper (GPU) --type=gpu-process',
  '  102   100 /Applications/Cú Nốt.app/Contents/Resources/whisper/bin/whisper-server -m x --host 127.0.0.1 --port 17821',
  '  103   101 /Applications/Cú Nốt.app/Contents/Frameworks/Cú Nốt Helper (Renderer).app/Contents/MacOS/Cú Nốt Helper (Renderer) --type=renderer',
  '  200     1 /bin/zsh',
].join('\n');

describe('check-packaged-launch: tiến trình của app', () => {
  it('đọc ps, lấy mọi tiến trình con cháu của app', () => {
    const procs = parsePs(PS);
    expect(procs).toHaveLength(5);
    expect(procs[1]).toEqual({ pid: 101, ppid: 100, command: expect.stringContaining('Helper (GPU)') });
    expect(descendants(procs, 100).map(p => p.pid)).toEqual([101, 102, 103]);
    expect(descendants(procs, 200)).toEqual([]);
  });

  it('có renderer (đã mở cửa sổ) chỉ khi renderer thuộc app', () => {
    const procs = parsePs(PS);
    expect(hasRenderer(procs, 100)).toBe(true);
    expect(hasRenderer(procs.filter(p => p.pid !== 103), 100)).toBe(false);
    expect(hasRenderer(procs, 200)).toBe(false);
  });

  it('tóm tắt crash report .ips: loại lỗi, thread, frame', () => {
    const body = {
      exception: { type: 'EXC_BREAKPOINT', signal: 'SIGTRAP' },
      usedImages: [{ name: 'Cú Nốt' }, { name: 'Electron Framework' }],
      threads: [{ name: 'Other', frames: [] }, { triggered: true, name: 'CrBrowserMain', frames: [{ imageIndex: 1, symbol: 'ElectronMain' }, { imageIndex: 0, imageOffset: 42 }] }],
    };
    const s = summarizeIps(`{"app_name":"Cú Nốt"}\n${JSON.stringify(body)}`);
    expect(s).toContain('EXC_BREAKPOINT (SIGTRAP) trên thread CrBrowserMain');
    expect(s).toContain('Electron Framework ElectronMain');
    expect(s).toContain('Cú Nốt +42');
    expect(summarizeIps('hỏng')).toBe('');
  });

  it('tên gói không dấu (productName có dấu làm app chết lúc khởi động), tên hiển thị vẫn là Cú Nốt', () => {
    const builder = readFileSync(path.join(ROOT, 'electron-builder.yml'), 'utf8');
    const productName = builder.match(/^productName: (.+)$/m)?.[1];
    expect(productName).toBe('CuNot');
    expect(productName).toMatch(/^[A-Za-z0-9 ._-]+$/);
    expect(builder).toMatch(/^ {2}extendInfo:\n {4}CFBundleDisplayName: Cú Nốt\n/m);
    expect(path.basename(APP_PATH)).toBe(`${productName}.app`);
  });

  it('dist:mac chạy thử app sau khi kiểm whisper, cunot-helper và tách người nói', () => {
    const dist = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')).scripts['dist:mac'];
    expect(dist.endsWith('node scripts/whisper-bundle.mjs --check-app && node scripts/build-native.mjs --check-app && node scripts/fetch-diarize.mjs --check-app && node scripts/check-packaged-launch.mjs')).toBe(true);
  });
});

/** .app giả: Info.plist trỏ tới một script shell làm file thực thi. */
function fakeApp(script: string) {
  tmp = mkdtempSync(path.join(tmpdir(), 'cu-not-launch-test-'));
  const app = path.join(tmp, 'Cú Nốt.app');
  mkdirSync(path.join(app, 'Contents', 'MacOS'), { recursive: true });
  writeFileSync(path.join(app, 'Contents', 'Info.plist'), '<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict><key>CFBundleExecutable</key><string>Cú Nốt</string></dict></plist>\n');
  const exe = path.join(app, 'Contents', 'MacOS', 'Cú Nốt');
  writeFileSync(exe, `#!/bin/sh\n${script}\n`); chmodSync(exe, 0o755);
  return app;
}

describe.runIf(process.platform === 'darwin')('check-packaged-launch: chạy thử .app', () => {
  it('không có app: báo lỗi', async () => {
    expect(await checkLaunch('/khong/co/Cú Nốt.app', { log: () => {} })).toEqual(['không có /khong/co/Cú Nốt.app']);
  });

  // Lần đầu chạy một file thực thi mới, macOS có thể quét nó vài giây: chờ dư, app chết thì checkLaunch dừng chờ ngay
  it('app chết ngay: báo thời điểm thoát, mã thoát và log', async () => {
    const p = await checkLaunch(fakeApp('echo "nạp main hỏng" >&2; exit 5'), { seconds: 10, log: () => {} });
    expect(p[0]).toMatch(/^app thoát sau [\d.]+ giây \(code 5, signal null\)$/);
    expect(p[1]).toContain('nạp main hỏng');
  }, 20000);

  it('app còn sống nhưng không có renderer: báo chưa mở cửa sổ, rồi tắt app', async () => {
    // Bản đóng gói bỏ qua CU_NOT_USER_DATA (#78): thư mục tạm đi qua switch --user-data-dir của Chromium
    const p = await checkLaunch(fakeApp('echo "$1" > "$(dirname "$0")/userdata"; exec sleep 30'), { seconds: 5, log: () => {} });
    expect(p[0]).toContain('chưa có tiến trình "Helper (Renderer)"');
    // Dữ liệu app ghi vào thư mục tạm, không phải userData thật
    expect(readFileSync(path.join(tmp, 'Cú Nốt.app', 'Contents', 'MacOS', 'userdata'), 'utf8')).toMatch(/^--user-data-dir=.*cu-not-launch-/);
  }, 20000);
});
