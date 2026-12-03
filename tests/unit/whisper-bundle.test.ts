import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { APP_PREFERRED_MODEL, APP_WHISPER, appModelPick, appWhisperDir, parseLddMissing, checkWhisperDir, fetchCmd, findSources, parseOtoolL, parseRpaths, resolveDep } from '../../scripts/whisper-bundle.mjs';
import { VAD_MODEL } from '../../scripts/whisper-dev-env.mjs';

/* npm run dist:mac: thiếu whisper-server hay model thì dừng và in lệnh; đủ thì .app có whisper ở đường dẫn app đọc. */
const ROOT = path.resolve(import.meta.dirname, '../..');
const read = (f: string) => readFileSync(path.join(ROOT, f), 'utf8');
const MODEL = 'ggml-small-q5_1.bin';
let tmp = '';
afterEach(() => { if (tmp) rmSync(tmp, { recursive: true, force: true }); tmp = ''; });
const mk = () => (tmp = mkdtempSync(path.join(tmpdir(), 'cu-not-bundle-')));
function put(file: string, body = 'x', exec = false) { mkdirSync(path.dirname(file), { recursive: true }); writeFileSync(file, body); if (exec) chmodSync(file, 0o755); }
/** Thư mục whisper giống Contents/Resources/whisper: bin/whisper-server, models/<model> và vad/<model VAD>. */
function whisperDir(models = [MODEL], libs: string[] = []) {
  const dir = path.join(mk(), 'whisper');
  put(path.join(dir, 'bin', 'whisper-server'), 'bin', true);
  libs.forEach(l => put(path.join(dir, 'bin', l)));
  models.forEach(m => put(path.join(dir, 'models', m)));
  put(path.join(dir, 'vad', VAD_MODEL));
  return dir;
}
const SYS = ['/System/Library/Frameworks/Metal.framework/Versions/A/Metal', '/usr/lib/libc++.1.dylib', '/usr/lib/libSystem.B.dylib'];

describe('whisper-bundle: tìm nguồn trước khi đóng gói', () => {
  it('thiếu cả binary, model lẫn model VAD: báo từng thứ kèm lệnh để có', () => {
    const r = findSources({ root: mk(), model: MODEL });
    expect(r.bin).toBe(''); expect(r.model).toBe(''); expect(r.vad).toBe('');
    expect(r.missing).toHaveLength(3);
    expect(r.missing[0].what).toContain('whisper-server');
    expect(r.missing[0].fix).toBe(`WHISPER_MODEL=${MODEL} bash scripts/fetch-whisper.sh`);
    expect(r.missing[1].what).toContain(`model ${MODEL}`);
    expect(r.missing[1].fix).toContain('npm run whisper:dev');
    expect(r.missing[2].what).toContain(`model VAD ${VAD_MODEL}`);
    expect(r.missing[2].fix).toBe(`WHISPER_MODEL=${MODEL} bash scripts/fetch-whisper.sh`);
  });

  it('chỉ có kết quả whisper:dev: lấy binary, model và model VAD ở resources/whisper-dev', () => {
    const root = mk();
    put(path.join(root, 'resources/whisper-dev/bin/whisper-server'), 'b', true);
    put(path.join(root, 'resources/whisper-dev/models', MODEL));
    put(path.join(root, 'resources/whisper-dev/vad', VAD_MODEL));
    const r = findSources({ root, model: MODEL });
    expect(r.missing).toEqual([]);
    expect(r.bin).toBe(path.join(root, 'resources/whisper-dev/bin/whisper-server'));
    expect(r.model).toBe(path.join(root, 'resources/whisper-dev/models', MODEL));
    expect(r.vad).toBe(path.join(root, 'resources/whisper-dev/vad', VAD_MODEL));
  });

  it('ưu tiên resources/whisper (fetch-whisper.sh); binary không có quyền chạy hay model rỗng thì coi như thiếu', () => {
    const root = mk();
    put(path.join(root, 'resources/whisper/bin/whisper-server'), 'b', true);
    put(path.join(root, 'resources/whisper-dev/bin/whisper-server'), 'b', true);
    put(path.join(root, 'resources/whisper/models', MODEL), '');
    expect(findSources({ root, model: MODEL })).toMatchObject({ bin: path.join(root, 'resources/whisper/bin/whisper-server'), model: '' });
    chmodSync(path.join(root, 'resources/whisper/bin/whisper-server'), 0o644);
    expect(findSources({ root, model: MODEL }).bin).toBe(path.join(root, 'resources/whisper-dev/bin/whisper-server'));
  });

  it('model khác qua WHISPER_MODEL: lệnh sửa giữ đúng tên model', () => {
    const r = findSources({ root: mk(), model: 'ggml-medium-q5_0.bin' });
    expect(r.missing[1].fix).toContain('WHISPER_MODEL=ggml-medium-q5_0.bin npm run whisper:dev');
    expect(fetchCmd('ggml-medium-q5_0.bin')).toBe('WHISPER_MODEL=ggml-medium-q5_0.bin bash scripts/fetch-whisper.sh');
  });
});

describe('whisper-bundle: thư viện đi kèm', () => {
  it('đọc otool -L, bỏ id của chính thư viện', () => {
    const out = '/x/libomp.dylib:\n\t/opt/homebrew/opt/libomp/lib/libomp.dylib (compatibility version 5.0.0, current version 5.0.0)\n\t/usr/lib/libSystem.B.dylib (compatibility version 1.0.0, current version 1351.0.0)\n';
    expect(parseOtoolL(out)).toEqual(['/opt/homebrew/opt/libomp/lib/libomp.dylib', '/usr/lib/libSystem.B.dylib']);
    expect(parseOtoolL(out, '/opt/homebrew/opt/libomp/lib/libomp.dylib')).toEqual(['/usr/lib/libSystem.B.dylib']);
  });

  it('đọc LC_RPATH và tìm @rpath, @loader_path', () => {
    const l = 'Load command 20\n          cmd LC_RPATH\n      cmdsize 48\n         path @loader_path/../lib (offset 12)\nLoad command 21\n          cmd LC_RPATH\n      cmdsize 48\n         path /opt/homebrew/lib (offset 12)\n';
    expect(parseRpaths(l)).toEqual(['@loader_path/../lib', '/opt/homebrew/lib']);
    const have = new Set(['/w/lib/libwhisper.1.dylib', '/w/bin/libggml.dylib']);
    const exists = (p: string) => have.has(p);
    expect(resolveDep('@rpath/libwhisper.1.dylib', { fileDir: '/w/bin', exeDir: '/w/bin', rpaths: parseRpaths(l), exists })).toBe('/w/lib/libwhisper.1.dylib');
    expect(resolveDep('@loader_path/libggml.dylib', { fileDir: '/w/bin', exeDir: '/w/bin', exists })).toBe('/w/bin/libggml.dylib');
    expect(resolveDep('@rpath/libkhongco.dylib', { fileDir: '/w/bin', exeDir: '/w/bin', rpaths: ['/w/lib'], exists })).toBe('');
  });
});

describe('whisper-bundle: kiểm thư mục whisper như app đọc', () => {
  it('đủ binary, model và chỉ thư viện hệ thống: không lỗi', () => {
    const dir = whisperDir();
    expect(checkWhisperDir(dir, { platform: 'darwin', model: MODEL, depsOf: () => SYS })).toEqual([]);
  });

  it('binary cần libomp của Homebrew: báo lỗi; libomp đã chép cạnh binary qua @executable_path: đạt', () => {
    expect(checkWhisperDir(whisperDir(), { platform: 'darwin', model: MODEL, depsOf: () => [...SYS, '/opt/homebrew/opt/libomp/lib/libomp.dylib'] }))
      .toEqual([expect.stringContaining('whisper-server cần /opt/homebrew/opt/libomp/lib/libomp.dylib')]);
    rmSync(tmp, { recursive: true, force: true });
    const dir = whisperDir([MODEL], ['libomp.dylib']);
    const depsOf = (f: string) => f.endsWith('whisper-server') ? [...SYS, '@executable_path/libomp.dylib'] : ['/usr/lib/libSystem.B.dylib'];
    expect(checkWhisperDir(dir, { platform: 'darwin', model: MODEL, depsOf })).toEqual([]);
  });

  it('thiếu binary hoặc model: báo đúng đường dẫn', () => {
    const dir = whisperDir([]);
    rmSync(path.join(dir, 'bin', 'whisper-server'));
    const p = checkWhisperDir(dir, { platform: 'darwin', model: MODEL, depsOf: () => SYS });
    expect(p).toEqual([expect.stringContaining(path.join(dir, 'bin', 'whisper-server')), expect.stringContaining(`thiếu model ggml-*.bin trong ${path.join(dir, 'models')}`)]);
  });

  it('thiếu model VAD: báo đúng đường dẫn; model VAD không nằm trong models/ nên app không lấy nhầm làm model whisper', () => {
    const dir = whisperDir();
    rmSync(path.join(dir, 'vad', VAD_MODEL));
    expect(checkWhisperDir(dir, { platform: 'darwin', model: MODEL, depsOf: () => SYS })).toEqual([`thiếu model VAD ${path.join(dir, 'vad', VAD_MODEL)}`]);
    expect(appModelPick(path.join(dir, 'models'))).toBe(MODEL);
  });

  it('có thêm model app ưu tiên (large-v3-turbo): báo app sẽ không dùng model đã chọn', () => {
    const dir = whisperDir([MODEL, APP_PREFERRED_MODEL]);
    expect(appModelPick(path.join(dir, 'models'))).toBe(APP_PREFERRED_MODEL);
    expect(checkWhisperDir(dir, { platform: 'darwin', model: MODEL, depsOf: () => SYS })).toEqual([`app sẽ chọn model ${APP_PREFERRED_MODEL}, không phải ${MODEL}`]);
  });

  it('khớp cách app tìm whisper (electron/whisper.ts) và cấu hình đóng gói', () => {
    const main = read('electron/whisper.ts');
    expect(main).toContain(`export const DEFAULT_MODEL = '${APP_PREFERRED_MODEL}';`);
    expect(main).toContain("path.join(process.resourcesPath, 'whisper')");
    expect(main).toContain("path.join(root, 'bin', BIN_NAME)");
    expect(main).toContain(`export const VAD_MODEL = '${VAD_MODEL}';`);
    expect(main).toContain("path.join(root, 'vad', VAD_MODEL)");
    expect(read('scripts/fetch-whisper.sh')).toContain(`VAD_MODEL="${VAD_MODEL}"`);
    expect(APP_WHISPER).toBe(path.join('Contents', 'Resources', 'whisper'));
    const builder = read('electron-builder.yml');
    expect(builder).toMatch(/- from: resources\/whisper-bundle\n {4}to: whisper\n/);
    // filter phải chép đủ ba thư mục whisperDir() mà --check-app đòi (bin, models, vad), không thì .app thiếu model VAD
    const filter = /- from: resources\/whisper-bundle\n {4}to: whisper\n {4}filter:\n((?: {6}- .*\n)+)/.exec(builder)?.[1] || '';
    for (const d of ['bin/', 'models/', 'vad/']) expect(filter, d).toContain(`- ${d}`);
    expect(read('.gitignore').split('\n')).toContain('resources/whisper-bundle');
    // Kiểm trước khi build (dừng sớm), kiểm lại .app sau electron-builder
    const dist = JSON.parse(read('package.json')).scripts['dist:mac'];
    expect(dist.startsWith('node scripts/whisper-bundle.mjs && ')).toBe(true);
    expect(dist).toContain('electron-builder --mac --arm64 --publish never && node scripts/whisper-bundle.mjs --check-app && ');
    // Linux, Windows: cùng thứ tự (kiểm trước, kiểm lại bản đóng gói sau)
    for (const os of ['linux', 'win']) {
      const d = JSON.parse(read('package.json')).scripts[`dist:${os}`];
      expect(d.startsWith('node scripts/whisper-bundle.mjs && '), os).toBe(true);
      expect(d, os).toMatch(/electron-builder --(linux|win) --x64 --publish never && node scripts\/whisper-bundle\.mjs --check-app && /);
    }
  });

  it.runIf(process.platform === 'darwin')('chạy trước khi đóng gói mà thiếu whisper: thoát mã 1, in thiếu gì và lệnh để có, không tạo whisper-bundle', () => {
    const root = mk();
    const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts/whisper-bundle.mjs')], { encoding: 'utf8', env: { ...process.env, WHISPER_MODEL: MODEL, WHISPER_BUNDLE_SRC: root } });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('✗ Chưa đóng gói được: thiếu whisper.cpp cho bản desktop.');
    expect(r.stderr).toContain(`- whisper-server (không có ở `);
    expect(r.stderr).toContain(`- model ${MODEL} (không có ở `);
    expect(r.stderr).toContain(`Cách sửa:\n    WHISPER_MODEL=${MODEL} bash scripts/fetch-whisper.sh\n    npm run whisper:dev`);
    expect(r.stdout).not.toContain('sẵn sàng');
  });

  it('--check-app với .app thiếu whisper: thoát mã 1, in thiếu gì và lệnh chạy lại', () => {
    const app = path.join(mk(), 'Cú Nốt.app');
    mkdirSync(path.join(app, 'Contents', 'Resources'), { recursive: true });
    const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts/whisper-bundle.mjs'), '--check-app', app], { encoding: 'utf8', env: { ...process.env, WHISPER_MODEL: MODEL } });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('thiếu whisper.cpp');
    expect(r.stderr).toContain(path.join(appWhisperDir(app), 'bin', process.platform === 'win32' ? 'whisper-server.exe' : 'whisper-server'));
    expect(r.stderr).toContain('npm run dist:mac');
  });
});

describe('whisper-bundle trên Linux, Windows', () => {
  it('Linux: binary tĩnh chỉ cần thư viện hệ thống thì đạt; ldd báo "not found" thì báo lỗi; không gọi otool', () => {
    const dir = whisperDir();
    const noOtool = () => { throw new Error('không gọi otool'); };
    expect(checkWhisperDir(dir, { platform: 'linux', model: MODEL, depsOf: noOtool, lddOf: () => [] })).toEqual([]);
    expect(checkWhisperDir(dir, { platform: 'linux', model: MODEL, depsOf: noOtool, lddOf: () => ['libgomp.so.1'] })).toEqual(['whisper-server cần libgomp.so.1, máy này không có']);
  });
  it('Windows: tìm whisper-server.exe', () => {
    const dir = whisperDir();
    expect(checkWhisperDir(dir, { platform: 'win32', model: MODEL })).toEqual([expect.stringContaining(path.join(dir, 'bin', 'whisper-server.exe'))]);
    put(path.join(dir, 'bin', 'whisper-server.exe'), 'exe', true);
    expect(checkWhisperDir(dir, { platform: 'win32', model: MODEL })).toEqual([]);
  });
  it('đọc dòng "not found" của ldd', () => {
    const out = '\tlinux-vdso.so.1 (0x00007ffd)\n\tlibgomp.so.1 => not found\n\tlibstdc++.so.6 => /lib/x86_64-linux-gnu/libstdc++.so.6 (0x0000)\n';
    expect(parseLddMissing(out)).toEqual(['libgomp.so.1']);
    expect(parseLddMissing('')).toEqual([]);
  });
  it('fetch-whisper.sh: Linux, Windows build không -march=native, không OpenMP; Windows CRT tĩnh và lấy .exe ở build/bin/Release', () => {
    const sh = read('scripts/fetch-whisper.sh');
    expect(sh).toContain('-DGGML_NATIVE=OFF -DGGML_OPENMP=OFF');
    expect(sh).toContain('-DCMAKE_MSVC_RUNTIME_LIBRARY=MultiThreaded');
    expect(sh).toContain('build/bin/Release/whisper-server.exe');
  });
});
