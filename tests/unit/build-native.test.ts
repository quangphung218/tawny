// @vitest-environment node
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { APP_HELPER, CLT_FIX, MIN_MACOS, OUT_BIN, SRC_DIR, TARGET, checkHelper, codesignArgs, compareVersions, findToolchain, parseMinos, parseProbe, probePasses, swiftSources, swiftcArgs } from '../../scripts/build-native.mjs';

/* npm run dist:mac: build tawny-helper (Swift) trước electron-builder, kiểm helper trong .app sau đó. Không build thật. */
const ROOT = path.resolve(import.meta.dirname, '../..');
const read = (f: string) => readFileSync(path.join(ROOT, f), 'utf8');
let tmp = '';
afterEach(() => { if (tmp) rmSync(tmp, { recursive: true, force: true }); tmp = ''; });
const mk = () => (tmp = mkdtempSync(path.join(tmpdir(), 'tawny-native-')));
type Res = { status: number | null; stdout?: string; stderr?: string; error?: Error };
/** spawnSync giả: trả theo tên lệnh, ghi lại các lần gọi. */
function fakeRun(table: Record<string, Res>) {
  const calls: string[] = [];
  const run = (cmd: string, args: string[]) => { calls.push([cmd, ...args].join(' ')); return table[[cmd, ...args].join(' ')] ?? table[cmd] ?? { status: 1, stderr: 'không có' }; };
  return { run, calls };
}

describe('build-native: đường dẫn và lệnh build', () => {
  it('nguồn ở native/tawny-helper, ra resources/native/tawny-helper, trong .app ở Contents/Resources/native', () => {
    expect(SRC_DIR).toBe(path.join(ROOT, 'native', 'tawny-helper'));
    expect(OUT_BIN).toBe(path.join(ROOT, 'resources', 'native', 'tawny-helper'));
    expect(APP_HELPER).toBe(path.join('Contents', 'Resources', 'native', 'tawny-helper'));
  });

  it('lấy mọi file .swift của helper, có main.swift làm điểm vào', () => {
    const files = swiftSources().map((f: string) => path.basename(f));
    expect(files).toContain('main.swift');
    expect(files).toContain('AudioTap.swift');
    expect(swiftSources(path.join(mk(), 'không-có'))).toEqual([]);
  });

  it('swiftc build arm64 cho macOS 13.0 (đích thấp nhất của Electron 45), ký ad-hoc với hardened runtime và entitlements của app', () => {
    expect(MIN_MACOS).toBe('13.0');
    expect(TARGET).toBe('arm64-apple-macos13.0');
    expect(swiftcArgs(['/a/main.swift'], '/o/tawny-helper')).toEqual(['swiftc', '-O', '-target', 'arm64-apple-macos13.0', '-o', '/o/tawny-helper', '/a/main.swift']);
    expect(codesignArgs('/o/tawny-helper', '/e.plist')).toEqual(['--force', '--sign', '-', '--options', 'runtime', '--entitlements', '/e.plist', '/o/tawny-helper']);
  });
});

describe('build-native: tìm swiftc', () => {
  it('chưa có Xcode Command Line Tools: báo thiếu và lệnh xcode-select --install', () => {
    const { run } = fakeRun({ 'xcode-select': { status: 2, stderr: 'unable to get active developer directory' } });
    const r = findToolchain({ run, platform: 'darwin' });
    expect(r.swiftc).toBe('');
    expect(r.missing).toEqual([{ what: 'chưa cài Xcode Command Line Tools', fix: CLT_FIX }]);
    expect(CLT_FIX).toBe('xcode-select --install');
  });

  it('có Command Line Tools mà xcrun không thấy swiftc: báo thiếu swiftc kèm thư mục đang chọn', () => {
    const { run } = fakeRun({ 'xcode-select': { status: 0, stdout: '/Library/Developer/CommandLineTools\n' }, xcrun: { status: 72, stderr: 'unable to find utility "swiftc"' } });
    const r = findToolchain({ run, platform: 'darwin' });
    expect(r.swiftc).toBe('');
    expect(r.missing).toHaveLength(1);
    expect(r.missing[0].what).toBe('không tìm thấy swiftc trong /Library/Developer/CommandLineTools');
    expect(r.missing[0].fix).toContain('xcode-select --install');
  });

  it('đủ công cụ: trả đường dẫn swiftc từ xcrun --find', () => {
    const { run, calls } = fakeRun({ 'xcode-select': { status: 0, stdout: '/Library/Developer/CommandLineTools\n' }, xcrun: { status: 0, stdout: '/Library/Developer/CommandLineTools/usr/bin/swiftc\n' } });
    expect(findToolchain({ run, platform: 'darwin' })).toEqual({ swiftc: '/Library/Developer/CommandLineTools/usr/bin/swiftc', missing: [] });
    expect(calls).toEqual(['xcode-select -p', 'xcrun --find swiftc']);
  });

  it('không phải macOS: báo cần chạy trên Mac, không gọi lệnh nào', () => {
    const { run, calls } = fakeRun({});
    const r = findToolchain({ run, platform: 'linux' });
    expect(r.missing[0].fix).toBe('chạy npm run dist:mac trên máy Mac');
    expect(calls).toEqual([]);
  });
});

describe('build-native: đọc kết quả audio-tap --probe', () => {
  it('nhận đúng 1 dòng JSON ok hoặc ok:false có kind hợp lệ', () => {
    expect(parseProbe('{"ok":true}\n')).toEqual({ result: { ok: true }, problem: '' });
    const r = parseProbe('{"ok":false,"kind":"permission","detail":"chưa cho phép"}\n');
    expect(r.problem).toBe('');
    expect(r.result.kind).toBe('permission');
  });

  it('từ chối nhiều dòng, không phải JSON, thiếu ok hay kind lạ', () => {
    expect(parseProbe('').problem).toContain('đã in 0 dòng');
    expect(parseProbe('{"ok":true}\n{"ok":true}\n').problem).toContain('đã in 2 dòng');
    expect(parseProbe('xin chào\n').problem).toContain('không phải JSON');
    expect(parseProbe('{"kind":"error"}').problem).toContain('thiếu trường ok');
    expect(parseProbe('{"ok":false,"kind":"lạ"}').problem).toContain('kind lạ');
  });

  it('đạt khi ok hoặc chỉ thiếu quyền; unsupported và error thì không', () => {
    expect(probePasses({ ok: true })).toBe(true);
    expect(probePasses({ ok: false, kind: 'permission' })).toBe(true);
    expect(probePasses({ ok: false, kind: 'unsupported' })).toBe(false);
    expect(probePasses({ ok: false, kind: 'error' })).toBe(false);
    expect(probePasses(null)).toBe(false);
  });

  it('checkHelper: thiếu binary thì báo đường dẫn, không chạy lệnh nào', () => {
    const { run, calls } = fakeRun({});
    const bin = path.join(mk(), APP_HELPER);
    expect(checkHelper(bin, { run }).problems).toEqual([`thiếu ${bin} (hoặc không có quyền chạy)`]);
    expect(calls).toEqual([]);
  });

  it('checkHelper: helper arm64, đã ký, probe báo permission thì đạt; probe báo error thì không', () => {
    const bin = path.join(mk(), 'tawny-helper');
    mkdirSync(path.dirname(bin), { recursive: true }); writeFileSync(bin, 'x'); chmodSync(bin, 0o755);
    const base = { lipo: { status: 0, stdout: 'arm64\n' }, otool: { status: 0, stdout: otoolOut('13.0') }, codesign: { status: 0 }, [`${bin} decode --probe`]: { status: 0, stdout: '{"ok":true}\n' }, [`${bin} ocr --probe`]: { status: 0, stdout: '{"ok":true,"languages":"vi-VT,en-US"}\n' }, [`${bin} ocr --serve`]: { status: 0, stdout: '{"ok":true,"serve":true}\n' }, [`${bin} reminders --probe`]: { status: 0, stdout: '{"ok":true}\n' } };
    const ok = checkHelper(bin, { run: fakeRun({ ...base, [bin]: { status: 0, stdout: '{"ok":false,"kind":"permission","detail":"x"}\n' } }).run });
    expect(ok.problems).toEqual([]);
    expect(ok.minos).toBe('13.0');
    const bad = checkHelper(bin, { run: fakeRun({ ...base, [bin]: { status: 0, stdout: '{"ok":false,"kind":"error","detail":"AudioHardwareCreateProcessTap lỗi"}\n' } }).run });
    expect(bad.problems).toEqual(['audio-tap --probe báo error: AudioHardwareCreateProcessTap lỗi']);
    const x86 = checkHelper(bin, { run: fakeRun({ ...base, lipo: { status: 0, stdout: 'x86_64\n' }, [bin]: { status: 0, stdout: '{"ok":true}\n' } }).run });
    expect(x86.problems[0]).toContain('không có kiến trúc arm64');
    // Helper cũ không có lệnh decode (#224): thoát 64, in cách dùng
    const old = checkHelper(bin, { run: fakeRun({ ...base, [`${bin} decode --probe`]: { status: 64, stderr: 'Cách dùng: …' }, [bin]: { status: 0, stdout: '{"ok":true}\n' } }).run });
    expect(old.problems).toHaveLength(1);
    expect(old.problems[0]).toContain('decode --probe');
    // Helper không có lệnh ocr (#265): bản đóng gói không đạt
    const noOcr = checkHelper(bin, { run: fakeRun({ ...base, [`${bin} ocr --probe`]: { status: 64, stderr: 'Cách dùng: …' }, [bin]: { status: 0, stdout: '{"ok":true}\n' } }).run });
    expect(noOcr.problems).toHaveLength(1);
    expect(noOcr.problems[0]).toContain('ocr --probe');
    // Helper trước #292: `ocr --serve` với stdin rỗng báo thiếu ảnh
    const noServe = checkHelper(bin, { run: fakeRun({ ...base, [`${bin} ocr --serve`]: { status: 1, stdout: '{"ok":false,"kind":"error","detail":"stdin không có ảnh"}\n' }, [bin]: { status: 0, stdout: '{"ok":true}\n' } }).run });
    expect(noServe.problems).toHaveLength(1);
    expect(noServe.problems[0]).toContain('ocr --serve');
    // Helper không có lệnh reminders (#156)
    const noRem = checkHelper(bin, { run: fakeRun({ ...base, [`${bin} reminders --probe`]: { status: 64, stderr: 'Cách dùng: …' }, [bin]: { status: 0, stdout: '{"ok":true}\n' } }).run });
    expect(noRem.problems).toHaveLength(1);
    expect(noRem.problems[0]).toContain('reminders --probe');
  });
});

/** Một đoạn `otool -l` thật của binary arm64 (LC_BUILD_VERSION) */
const otoolOut = (minos: string) => `tawny-helper:\nLoad command 9\n      cmd LC_BUILD_VERSION\n  cmdsize 32\n platform 1\n    minos ${minos}\n      sdk 26.0\n   ntools 1\n     tool 3\n  version 1230.3\nLoad command 10\n      cmd LC_SOURCE_VERSION\n  cmdsize 16\n  version 0.0\n`;

describe('build-native: minos của helper', () => {
  it('đọc minos từ LC_BUILD_VERSION, hoặc version từ LC_VERSION_MIN_MACOSX; không có thì rỗng', () => {
    expect(parseMinos(otoolOut('13.0'))).toBe('13.0');
    expect(parseMinos('Load command 8\n      cmd LC_VERSION_MIN_MACOSX\n  cmdsize 16\n  version 10.15\n      sdk 11.0\n')).toBe('10.15');
    expect(parseMinos('Load command 0\n      cmd LC_SEGMENT_64\n')).toBe('');
    expect(parseMinos(undefined)).toBe('');
  });

  it('so phiên bản theo số, không theo chữ', () => {
    expect(compareVersions('13.0', '13.0')).toBe(0);
    expect(compareVersions('13', '13.0')).toBe(0);
    expect(compareVersions('14.2', '13.0')).toBeGreaterThan(0);
    expect(compareVersions('13.10', '13.9')).toBeGreaterThan(0);
    expect(compareVersions('12.0', '13.0')).toBeLessThan(0);
  });

  it('checkHelper: minos lớn hơn đích hoặc không đọc được thì báo lỗi; nhỏ hơn hay bằng thì đạt', () => {
    const bin = path.join(mk(), 'tawny-helper');
    writeFileSync(bin, 'x'); chmodSync(bin, 0o755);
    const base = { lipo: { status: 0, stdout: 'arm64\n' }, codesign: { status: 0 }, [`${bin} ocr --serve`]: { status: 0, stdout: '{"ok":true,"serve":true}\n' }, [bin]: { status: 0, stdout: '{"ok":true}\n' } };
    const high = checkHelper(bin, { run: fakeRun({ ...base, otool: { status: 0, stdout: otoolOut('14.2') } }).run });
    expect(high.minos).toBe('14.2');
    expect(high.problems).toEqual([`tawny-helper có minos 14.2, lớn hơn đích ${MIN_MACOS} (${TARGET}): máy macOS ${MIN_MACOS} không chạy được`]);
    expect(checkHelper(bin, { run: fakeRun({ ...base, otool: { status: 0, stdout: otoolOut('12.0') } }).run }).problems).toEqual([]);
    const none = checkHelper(bin, { run: fakeRun({ ...base, otool: { status: 1, stderr: 'not an object file' } }).run });
    expect(none.problems).toEqual(['không đọc được minos của tawny-helper (otool -l: not an object file)']);
  });
});

describe('build-native: cấu hình đóng gói', () => {
  it('electron-builder chép resources/native vào native, không commit bản build, dist:mac build trước và kiểm sau', () => {
    // Chỉ bản macOS có helper: extraResources native nằm trong mac:, không ở cấp trên cùng
    const builder = read('electron-builder.yml');
    expect(builder).toMatch(/^mac:\n(?: {2}#.*\n)* {2}extraResources:\n {4}- from: resources\/native\n {6}to: native\n/m);
    expect(builder).not.toMatch(/^ {2}- from: resources\/native$/m);
    expect(read('.gitignore').split('\n')).toContain('resources/native');
    const pkg = JSON.parse(read('package.json'));
    const dist: string = pkg.scripts['dist:mac'];
    expect(dist.indexOf('node scripts/build-native.mjs && ')).toBeLessThan(dist.indexOf('electron-builder --mac'));
    expect(dist).toContain('node scripts/whisper-bundle.mjs --check-app && node scripts/build-native.mjs --check-app && ');
  });

  it.runIf(process.platform === 'darwin')('--check-app với .app thiếu helper: thoát mã 1, in đường dẫn thiếu và lệnh chạy lại', () => {
    const app = path.join(mk(), 'Tawny.app');
    mkdirSync(path.join(app, 'Contents', 'Resources'), { recursive: true });
    const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts/build-native.mjs'), '--check-app', app], { encoding: 'utf8' });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('thiếu tawny-helper');
    expect(r.stderr).toContain(path.join(app, APP_HELPER));
    expect(r.stderr).toContain('npm run dist:mac');
  });
});

describe('build-native trên Linux, Windows', () => {
  it('bỏ qua helper (chỉ có trên macOS), không lỗi', async () => {
    const { skipOnOtherOs } = await import('../../scripts/build-native.mjs');
    const lines: string[] = [];
    expect(skipOnOtherOs('linux', (l: string) => lines.push(l))).toBe(true);
    expect(skipOnOtherOs('win32', (l: string) => lines.push(l))).toBe(true);
    expect(skipOnOtherOs('darwin', (l: string) => lines.push(l))).toBe(false);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain('chỉ có trên macOS');
  });
  it.runIf(process.platform !== 'darwin')('--check-app: bản đóng gói không có helper thì đạt, có helper macOS thì báo', () => {
    const app = path.join(mk(), 'unpacked');
    mkdirSync(path.join(app, 'resources'), { recursive: true });
    let r = spawnSync(process.execPath, [path.join(ROOT, 'scripts/build-native.mjs'), '--check-app', app], { encoding: 'utf8' });
    expect(r.status).toBe(0);
    mkdirSync(path.join(app, 'resources', 'native'), { recursive: true });
    writeFileSync(path.join(app, 'resources', 'native', 'tawny-helper'), 'x');
    r = spawnSync(process.execPath, [path.join(ROOT, 'scripts/build-native.mjs'), '--check-app', app], { encoding: 'utf8' });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('không dùng helper của macOS');
  });
});

describe('build-native: thư mục native của app chỉ có helper hiện tại', () => {
  it('strayNative: macOS chỉ nhận tawny-helper; Linux, Windows không nhận file nào; thiếu thư mục thì rỗng', async () => {
    const { strayNative } = await import('../../scripts/build-native.mjs');
    const dir = path.join(mk(), 'native');
    expect(strayNative(dir, 'darwin')).toEqual([]);
    mkdirSync(dir);
    writeFileSync(path.join(dir, 'tawny-helper'), 'x');
    expect(strayNative(dir, 'darwin')).toEqual([]);
    expect(strayNative(dir, 'linux')).toEqual(['tawny-helper']);
    writeFileSync(path.join(dir, 'old-helper'), 'x');
    expect(strayNative(dir, 'darwin')).toEqual(['old-helper']);
    expect(strayNative(dir, 'win32')).toEqual(['old-helper', 'tawny-helper']);
  });
  it.runIf(process.platform === 'darwin')('--check-app trên macOS: helper tên cũ còn trong app thì báo, chưa chạy helper', () => {
    const app = path.join(mk(), 'Tawny.app');
    const native = path.join(app, 'Contents', 'Resources', 'native');
    mkdirSync(native, { recursive: true });
    writeFileSync(path.join(native, 'tawny-helper'), 'x');
    writeFileSync(path.join(native, 'old-helper'), 'x');
    const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts/build-native.mjs'), '--check-app', app], { encoding: 'utf8' });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('old-helper: không phải tawny-helper');
  });
});
