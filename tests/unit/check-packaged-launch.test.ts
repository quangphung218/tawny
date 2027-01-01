// @vitest-environment node
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { checkApp, checkLaunch, descendants, hasRenderer, LICENSE_FILES, licenseProblems, noticesProblems, parsePs, PS_WIN, psWinArgs, summarizeIps } from '../../scripts/check-packaged-launch.mjs';
import { renderNotices } from '../../scripts/third-party-notices.mjs';
import { APP_PATH } from '../../scripts/whisper-bundle.mjs';

/* npm run dist:mac: sau khi đóng gói, chạy thử .app; chết sớm hay không mở cửa sổ thì dừng (bản 09/10/2026 crash trace trap lúc khởi động). */
const ROOT = path.resolve(import.meta.dirname, '../..');
let tmp = '';
afterEach(() => { if (tmp) rmSync(tmp, { recursive: true, force: true }); tmp = ''; });

const PS = [
  '  100     1 /Applications/Tawny.app/Contents/MacOS/Tawny',
  '  101   100 /Applications/Tawny.app/Contents/Frameworks/Tawny Helper (GPU).app/Contents/MacOS/Tawny Helper (GPU) --type=gpu-process',
  '  102   100 /Applications/Tawny.app/Contents/Resources/whisper/bin/whisper-server -m x --host 127.0.0.1 --port 17821',
  '  103   101 /Applications/Tawny.app/Contents/Frameworks/Tawny Helper (Renderer).app/Contents/MacOS/Tawny Helper (Renderer) --type=renderer',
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
      usedImages: [{ name: 'Tawny' }, { name: 'Electron Framework' }],
      threads: [{ name: 'Other', frames: [] }, { triggered: true, name: 'CrBrowserMain', frames: [{ imageIndex: 1, symbol: 'ElectronMain' }, { imageIndex: 0, imageOffset: 42 }] }],
    };
    const s = summarizeIps(`{"app_name":"Tawny"}\n${JSON.stringify(body)}`);
    expect(s).toContain('EXC_BREAKPOINT (SIGTRAP) trên thread CrBrowserMain');
    expect(s).toContain('Electron Framework ElectronMain');
    expect(s).toContain('Tawny +42');
    expect(summarizeIps('hỏng')).toBe('');
  });

  it('tên gói Tawny không dấu (productName có dấu làm app chết lúc khởi động), trùng tên bản đóng gói mà script tìm', () => {
    const builder = readFileSync(path.join(ROOT, 'electron-builder.yml'), 'utf8');
    const productName = builder.match(/^productName: (.+)$/m)?.[1];
    expect(productName).toBe('Tawny');
    expect(productName).toMatch(/^[A-Za-z0-9 ._-]+$/);
    expect(builder).toMatch(/^ {2}extendInfo:\n {4}CFBundleDisplayName: Tawny\n/m);
    if (process.platform === 'darwin') expect(path.basename(APP_PATH)).toBe(`${productName}.app`);
  });

  it('dist:mac chạy thử app sau khi kiểm whisper, tawny-helper và tách người nói', () => {
    const dist = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')).scripts['dist:mac'];
    expect(dist.endsWith('node scripts/whisper-bundle.mjs --check-app && node scripts/build-native.mjs --check-app && node scripts/fetch-diarize.mjs --check-app && node scripts/check-packaged-launch.mjs')).toBe(true);
  });
});

/** .app giả: Info.plist trỏ tới một script shell làm file thực thi. */
function fakeApp(script: string) {
  tmp = mkdtempSync(path.join(tmpdir(), 'tawny-launch-test-'));
  const app = path.join(tmp, 'Tawny.app');
  mkdirSync(path.join(app, 'Contents', 'MacOS'), { recursive: true });
  writeFileSync(path.join(app, 'Contents', 'Info.plist'), '<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict><key>CFBundleExecutable</key><string>Tawny</string></dict></plist>\n');
  const exe = path.join(app, 'Contents', 'MacOS', 'Tawny');
  writeFileSync(exe, `#!/bin/sh\n${script}\n`); chmodSync(exe, 0o755);
  return app;
}

describe.runIf(process.platform === 'darwin')('check-packaged-launch: chạy thử .app', () => {
  it('không có app: báo lỗi', async () => {
    expect(await checkLaunch('/khong/co/Tawny.app', { log: () => {} })).toEqual(['không có /khong/co/Tawny.app']);
  });

  // Lần đầu chạy một file thực thi mới, macOS có thể quét nó vài giây: chờ dư, app chết thì checkLaunch dừng chờ ngay
  it('app chết ngay: báo thời điểm thoát, mã thoát và log', async () => {
    const p = await checkLaunch(fakeApp('echo "nạp main hỏng" >&2; exit 5'), { seconds: 10, log: () => {} });
    expect(p[0]).toMatch(/^app thoát sau [\d.]+ giây \(code 5, signal null\)$/);
    expect(p[1]).toContain('nạp main hỏng');
  }, 20000);

  it('app còn sống nhưng không có renderer: báo chưa mở cửa sổ, rồi tắt app', async () => {
    // Bản đóng gói bỏ qua TAWNY_USER_DATA (#78): thư mục tạm đi qua switch --user-data-dir của Chromium
    const p = await checkLaunch(fakeApp('echo "$1" > "$(dirname "$0")/userdata"; exec sleep 30'), { seconds: 5, log: () => {} });
    expect(p[0]).toContain('chưa có tiến trình renderer (--type=renderer');
    // Dữ liệu app ghi vào thư mục tạm, không phải userData thật
    expect(readFileSync(path.join(tmp, 'Tawny.app', 'Contents', 'MacOS', 'userdata'), 'utf8')).toMatch(/^--user-data-dir=.*tawny-launch-/);
  }, 20000);

  it.runIf(process.platform === 'darwin')('tiến trình chuyển âm thanh của máy không mở được thì báo lỗi, mở được thì không', async () => {
    const relay = async (line: string) => (await checkLaunch(fakeApp(`[ "$2" = --check-relay ] && echo "${line}"; exec sleep 30`), { seconds: 3, log: () => {} })).some(p => p.includes('chuyển âm thanh của máy'));
    expect(await relay('pcm-relay: failed')).toBe(true); rmSync(tmp, { recursive: true, force: true }); expect(await relay('pcm-relay: ok')).toBe(false);
  }, 30000);
});

describe('check-packaged-launch: Linux, Windows', () => {
  it('Windows: lệnh PowerShell gửi bằng -EncodedCommand (UTF-16LE base64), không qua -Command có dấu ngoặc kép', () => {
    const a = psWinArgs();
    expect(a).not.toContain('-Command');
    expect(a[a.indexOf('-EncodedCommand') + 1]).toBe(Buffer.from(PS_WIN, 'utf16le').toString('base64'));
    expect(Buffer.from(a[a.length - 1], 'base64').toString('utf16le')).toBe(PS_WIN);
  });
  it('renderer nhận ra qua --type=renderer (Linux: tiến trình con của zygote; Windows: dòng lệnh từ Win32_Process)', () => {
    const lin = parsePs([
      '  10     1 /opt/Tawny/tawny',
      '  11    10 /opt/Tawny/tawny --type=zygote --no-zygote-sandbox',
      '  12    11 /opt/Tawny/tawny --type=renderer --enable-sandbox',
    ].join('\n'));
    expect(hasRenderer(lin, 10)).toBe(true);
    const win = parsePs(['4000 1 C:\\Tawny\\Tawny.exe', '4001 4000 "C:\\Tawny\\Tawny.exe" --type=gpu-process'].join('\n'));
    expect(hasRenderer(win, 4000)).toBe(false);
    // Dòng Windows kết thúc bằng \r\n; tiến trình hệ thống không có dòng lệnh
    const crlf = parsePs(['4 0 ', '4000 1 C:\\Tawny\\Tawny.exe', '4002 4000 "C:\\Tawny\\Tawny.exe" --type=renderer --lang=en-US', ''].join('\r\n'));
    expect(crlf.map(p => p.pid)).toEqual([4, 4000, 4002]);
    expect(crlf[2].command).not.toContain('\r');
    expect(hasRenderer(crlf, 4000)).toBe(true);
  });
});

describe('check-packaged-launch: LICENSE và THIRD_PARTY_NOTICES.md trong bản đóng gói (#94)', () => {
  const make = (platform: NodeJS.Platform, files: Record<string, string>) => {
    tmp = mkdtempSync(path.join(tmpdir(), 'tawny-license-'));
    const app = path.join(tmp, platform === 'darwin' ? 'Tawny.app' : 'unpacked');
    const res = platform === 'darwin' ? path.join(app, 'Contents', 'Resources') : path.join(app, 'resources');
    mkdirSync(res, { recursive: true });
    for (const [f, t] of Object.entries(files)) writeFileSync(path.join(res, f), t);
    return { app, res };
  };
  it('checkApp gộp lỗi giấy phép, app.asar (#141) với fuse và lần mở thử', async () => {
    const { app, res } = make(process.platform, {});
    const p = await checkApp(app, { launch: async () => [] });
    for (const f of LICENSE_FILES) expect(p).toContain(`thiếu ${path.join(res, f)} (extraResources trong electron-builder.yml)`);
    expect(p).toContain(`không có ${path.join(res, 'app.asar')}`);
  });
  it('checkApp báo THIRD_PARTY_NOTICES.md cũ phiên bản; đúng bản sinh mới thì đạt', async () => {
    const { app, res } = make(process.platform, { LICENSE: 'Apache', 'THIRD_PARTY_NOTICES.md': renderNotices() });
    const stale = expect.stringContaining('khác bản sinh từ package-lock.json');
    expect(await checkApp(app, { launch: async () => [] })).not.toContainEqual(stale);
    expect(noticesProblems(app)).toEqual([]);
    writeFileSync(path.join(res, 'THIRD_PARTY_NOTICES.md'), renderNotices().replace(/^- Version: \d+\.\d+\.\d+$/m, '- Version: 1.0.0'));
    expect(await checkApp(app, { launch: async () => [] })).toContainEqual(stale);
  });
  it.each(['darwin', 'linux', 'win32'] as const)('%s: đủ hai file thì đạt; thiếu hay rỗng thì báo đúng file', platform => {
    let { app, res } = make(platform, { LICENSE: 'Apache', 'THIRD_PARTY_NOTICES.md': 'x' });
    expect(licenseProblems(app, platform)).toEqual([]);
    rmSync(tmp, { recursive: true, force: true });
    ({ app, res } = make(platform, { LICENSE: '' }));
    expect(licenseProblems(app, platform)).toEqual(LICENSE_FILES.map(f => `thiếu ${path.join(res, f)} (extraResources trong electron-builder.yml)`));
  });
});
