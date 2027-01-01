// @vitest-environment node
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { APP_WHISPER, appWhisperDir, checkLlamaDir, findLlama, LLAMA_CMD, parseLddMissing, checkMinos, checkWhisperDir, fetchCmd, findSources, modelsIn, parseOtoolL, parseRpaths, resolveDep } from '../../scripts/whisper-bundle.mjs';
import { MIN_MACOS } from '../../scripts/macho.mjs';
import { VAD_MODEL } from '../../scripts/whisper-dev-env.mjs';

/* npm run dist:mac: thiếu whisper-server hay model VAD thì dừng và in lệnh; đủ thì .app có whisper ở đường dẫn app đọc.
   Bản cài không có model whisper (#56): có ggml-*.bin trong whisper/models là lỗi. */
const ROOT = path.resolve(import.meta.dirname, '../..');
const read = (f: string) => readFileSync(path.join(ROOT, f), 'utf8');
const MODEL = 'ggml-small-q5_1.bin';
let tmp = '';
afterEach(() => { if (tmp) rmSync(tmp, { recursive: true, force: true }); tmp = ''; });
const mk = () => (tmp = mkdtempSync(path.join(tmpdir(), 'tawny-bundle-')));
function put(file: string, body = 'x', exec = false) { mkdirSync(path.dirname(file), { recursive: true }); writeFileSync(file, body); if (exec) chmodSync(file, 0o755); }
/** Thư mục whisper giống Contents/Resources/whisper: bin/whisper-server, vad/<model VAD> (và models/ nếu truyền vào). */
function whisperDir(models: string[] = [], libs: string[] = []) {
  const dir = path.join(mk(), 'whisper');
  put(path.join(dir, 'bin', 'whisper-server'), 'bin', true);
  libs.forEach(l => put(path.join(dir, 'bin', l)));
  models.forEach(m => put(path.join(dir, 'models', m)));
  put(path.join(dir, 'vad', VAD_MODEL));
  return dir;
}
const SYS = ['/System/Library/Frameworks/Metal.framework/Versions/A/Metal', '/usr/lib/libc++.1.dylib', '/usr/lib/libSystem.B.dylib'];

describe('whisper-bundle: tìm nguồn trước khi đóng gói', () => {
  it('thiếu cả binary lẫn model VAD: báo từng thứ kèm lệnh để có (không đòi model whisper, #56)', () => {
    const r = findSources({ root: mk() });
    expect(r.bin).toBe(''); expect(r.vad).toBe('');
    expect(r.missing).toHaveLength(2);
    expect(r.missing[0].what).toContain('whisper-server');
    expect(r.missing[0].fix).toBe('WHISPER_MODEL=none bash scripts/fetch-whisper.sh');
    expect(r.missing[1].what).toContain(`model VAD ${VAD_MODEL}`);
    expect(r.missing[1].fix).toBe('WHISPER_MODEL=none bash scripts/fetch-whisper.sh');
  });

  it('chỉ có kết quả whisper:dev: lấy binary và model VAD ở resources/whisper-dev, bỏ qua model whisper ở đó', () => {
    const root = mk();
    put(path.join(root, 'resources/whisper-dev/bin/whisper-server'), 'b', true);
    put(path.join(root, 'resources/whisper-dev/models', MODEL));
    put(path.join(root, 'resources/whisper-dev/vad', VAD_MODEL));
    const r = findSources({ root });
    expect(r).toEqual({ bin: path.join(root, 'resources/whisper-dev/bin/whisper-server'), vad: path.join(root, 'resources/whisper-dev/vad', VAD_MODEL), missing: [] });
  });

  it('ưu tiên resources/whisper (fetch-whisper.sh); binary không có quyền chạy hay model VAD rỗng thì coi như thiếu', () => {
    const root = mk();
    put(path.join(root, 'resources/whisper/bin/whisper-server'), 'b', true);
    put(path.join(root, 'resources/whisper-dev/bin/whisper-server'), 'b', true);
    put(path.join(root, 'resources/whisper/vad', VAD_MODEL), '');
    expect(findSources({ root })).toMatchObject({ bin: path.join(root, 'resources/whisper/bin/whisper-server'), vad: '' });
    chmodSync(path.join(root, 'resources/whisper/bin/whisper-server'), 0o644);
    expect(findSources({ root }).bin).toBe(path.join(root, 'resources/whisper-dev/bin/whisper-server'));
  });

  it('lệnh sửa không tải model whisper; fetch-whisper.sh bỏ qua model khi WHISPER_MODEL=none', () => {
    expect(fetchCmd()).toBe('WHISPER_MODEL=none bash scripts/fetch-whisper.sh');
    expect(read('scripts/fetch-whisper.sh')).toMatch(/if \[ "\$WHISPER_MODEL" = none \]; then\n {2}echo/);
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
    expect(checkWhisperDir(dir, { platform: 'darwin', depsOf: () => SYS })).toEqual([]);
  });

  it('binary cần libomp của Homebrew: báo lỗi; libomp đã chép cạnh binary qua @executable_path: đạt', () => {
    expect(checkWhisperDir(whisperDir(), { platform: 'darwin', depsOf: () => [...SYS, '/opt/homebrew/opt/libomp/lib/libomp.dylib'] }))
      .toEqual([expect.stringContaining('whisper-server cần /opt/homebrew/opt/libomp/lib/libomp.dylib')]);
    rmSync(tmp, { recursive: true, force: true });
    const dir = whisperDir([], ['libomp.dylib']);
    const depsOf = (f: string) => f.endsWith('whisper-server') ? [...SYS, '@executable_path/libomp.dylib'] : ['/usr/lib/libSystem.B.dylib'];
    expect(checkWhisperDir(dir, { platform: 'darwin', depsOf })).toEqual([]);
  });

  it('thiếu binary: báo đúng đường dẫn; không có thư mục models là đúng (#56)', () => {
    const dir = whisperDir([]);
    rmSync(path.join(dir, 'bin', 'whisper-server'));
    const p = checkWhisperDir(dir, { platform: 'darwin', depsOf: () => SYS });
    expect(p).toEqual([expect.stringContaining(path.join(dir, 'bin', 'whisper-server'))]);
  });

  it('thiếu model VAD: báo đúng đường dẫn; model VAD không nằm trong models/ nên app không lấy nhầm làm model whisper', () => {
    const dir = whisperDir();
    rmSync(path.join(dir, 'vad', VAD_MODEL));
    expect(checkWhisperDir(dir, { platform: 'darwin', depsOf: () => SYS })).toEqual([`thiếu model VAD ${path.join(dir, 'vad', VAD_MODEL)}`]);
    expect(modelsIn(path.join(dir, 'models'))).toEqual([]);
  });

  it('bản cài có model whisper (ggml-*.bin trong models/): báo lỗi từng file, mọi OS (#56)', () => {
    const dir = whisperDir([MODEL, 'ggml-large-v3-turbo-q5_0.bin']);
    put(path.join(dir, 'models', 'ghi-chu.txt'));
    for (const platform of ['darwin', 'linux', 'win32'] as const) {
      if (platform === 'win32') put(path.join(dir, 'bin', 'whisper-server.exe'), 'exe', true);
      const p = checkWhisperDir(dir, { platform, depsOf: () => SYS, lddOf: () => [] });
      expect(p, platform).toEqual([
        expect.stringContaining(path.join(dir, 'models', 'ggml-large-v3-turbo-q5_0.bin')),
        expect.stringContaining(path.join(dir, 'models', MODEL)),
      ]);
    }
  });

  it('khớp cách app tìm whisper (electron/whisper.ts) và cấu hình đóng gói', () => {
    const main = read('electron/whisper.ts');
    expect(main).toContain("path.join(process.resourcesPath, 'whisper')");
    expect(main).toContain("path.join(root, 'bin', BIN_NAME)");
    expect(main).toContain(`export const VAD_MODEL = '${VAD_MODEL}';`);
    expect(main).toContain("path.join(root, 'vad', VAD_MODEL)");
    expect(read('scripts/fetch-whisper.sh')).toContain(`VAD_MODEL="${VAD_MODEL}"`);
    expect(APP_WHISPER).toBe(path.join('Contents', 'Resources', 'whisper'));
    const builder = read('electron-builder.yml');
    expect(builder).toMatch(/- from: resources\/whisper-bundle\n {4}to: whisper\n/);
    // filter chép đúng hai thư mục --check-app đòi (bin, vad), không chép models/ (#56)
    const filter = /- from: resources\/whisper-bundle\n {4}to: whisper\n {4}filter:\n((?: {6}- .*\n)+)/.exec(builder)?.[1] || '';
    for (const d of ['bin/', 'vad/']) expect(filter, d).toContain(`- ${d}`);
    expect(filter).not.toContain('models/');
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
    const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts/whisper-bundle.mjs')], { encoding: 'utf8', env: { ...process.env, WHISPER_BUNDLE_SRC: root } });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('✗ Chưa đóng gói được: thiếu whisper.cpp hay llama.cpp cho bản desktop.');
    expect(r.stderr).toContain(`- whisper-server (không có ở `);
    expect(r.stderr).not.toContain('- model ggml');
    expect(r.stderr).toContain('Cách sửa:\n    WHISPER_MODEL=none bash scripts/fetch-whisper.sh\n    bash scripts/fetch-llama.sh'); expect(r.stderr).toContain('- llama-server (không có ở ');
    expect(r.stdout).not.toContain('sẵn sàng');
  });

  it('--check-app với .app thiếu whisper: thoát mã 1, in thiếu gì và lệnh chạy lại', () => {
    const app = path.join(mk(), 'Tawny.app');
    mkdirSync(path.join(app, 'Contents', 'Resources'), { recursive: true });
    const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts/whisper-bundle.mjs'), '--check-app', app], { encoding: 'utf8' });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('thiếu whisper.cpp');
    expect(r.stderr).toContain(path.join(appWhisperDir(app), 'bin', process.platform === 'win32' ? 'whisper-server.exe' : 'whisper-server'));
    expect(r.stderr).toContain('npm run dist:mac');
  });
});

describe('phiên bản macOS thấp nhất của whisper-server', () => {
  const mac = (v: string) => ({ platform: 'darwin' as const, minosOf: () => v });
  it('minos lớn hơn macOS mà app khai thì báo lỗi; bằng hay thấp hơn thì đạt', () => {
    const dir = whisperDir();
    expect(checkMinos(dir, mac('15.0'))).toEqual(['whisper-server có minos 15.0, macOS 13.0 không chạy được: build lại whisper-server']);
    expect(checkMinos(dir, mac('13.0'))).toEqual([]); expect(checkMinos(dir, mac('11.0'))).toEqual([]);
    expect(checkMinos(dir, mac(''))).toEqual(['không đọc được minos của whisper-server']);
    expect(checkMinos(dir, { ...mac('15.0'), platform: 'linux' as any })).toEqual([]);
  });
  it('kiểm cả thư viện đi kèm', () => {
    const dir = whisperDir(); writeFileSync(path.join(dir, 'bin', 'libomp.dylib'), 'x');
    expect(checkMinos(dir, { platform: 'darwin', minosOf: (f: string) => (f.endsWith('.dylib') ? '26.0' : '13.0') })).toHaveLength(1);
  });
  it('hai script build dùng cùng một phiên bản', () => {
    expect(read('scripts/fetch-whisper.sh')).toContain(`-DCMAKE_OSX_DEPLOYMENT_TARGET=${MIN_MACOS})`);
    expect(read('scripts/whisper-dev.mjs')).toContain('-DCMAKE_OSX_DEPLOYMENT_TARGET=${MIN_MACOS}');
  });
});

describe('llama-server của phần dịch trực tiếp (#287)', () => {
  const llamaDir = (name = 'llama-server') => { const dir = path.join(mk(), 'llama'); put(path.join(dir, 'bin', name), 'bin', true); return dir; };
  it('đủ: đạt; thiếu file, thiếu thư viện, minos cao hay có model .gguf: báo lỗi', () => {
    expect(checkLlamaDir(llamaDir(), { platform: 'darwin', depsOf: () => SYS })).toEqual([]);
    expect(checkLlamaDir(tmp, { platform: 'darwin' })).toEqual([expect.stringContaining('thiếu ')]);
    expect(checkLlamaDir(llamaDir(), { platform: 'darwin', depsOf: () => ['/opt/homebrew/lib/libssl.3.dylib'] })).toEqual([expect.stringContaining('llama-server cần /opt/homebrew')]);
    expect(checkLlamaDir(llamaDir(), { platform: 'linux', lddOf: () => ['libgomp.so.1'] })).toEqual(['llama-server cần libgomp.so.1, máy này không có']);
    expect(checkLlamaDir(llamaDir('llama-server.exe'), { platform: 'win32' })).toEqual([]);
    const dir = llamaDir(); expect(checkMinos(dir, { platform: 'darwin', minosOf: () => '15.0' })).toEqual(['llama-server có minos 15.0, macOS 13.0 không chạy được: build lại llama-server']);
    put(path.join(dir, 'models', 'x.gguf')); expect(checkLlamaDir(dir, { platform: 'darwin', depsOf: () => SYS })).toEqual([expect.stringContaining('x.gguf')]);
  });
  it('tìm ở resources/llama; app, electron-builder, .gitignore và release.yml dùng cùng đường dẫn', () => {
    const root = mk(); expect(findLlama({ root, platform: 'darwin' })).toBe(''); put(path.join(root, 'resources/llama/bin/llama-server'), 'x', true); expect(findLlama({ root, platform: 'darwin' })).toBe(path.join(root, 'resources/llama/bin/llama-server'));
    expect(read('electron/translate.ts')).toContain("path.join(process.resourcesPath, 'llama')");
    expect(read('electron-builder.yml')).toMatch(/- from: resources\/llama-bundle\n {4}to: llama\n {4}filter:\n {6}- bin\/\*\*\/\*\n/);
    for (const d of ['resources/llama', 'resources/llama-bundle']) expect(read('.gitignore').split('\n')).toContain(d);
    const yml = read('.github/workflows/release.yml'); expect(yml.indexOf(LLAMA_CMD)).toBeGreaterThan(0); expect(yml.indexOf(LLAMA_CMD)).toBeLessThan(yml.indexOf('node scripts/whisper-bundle.mjs'));
  });
  it('fetch-llama.sh: tag và commit cố định, link tĩnh, không theo CPU máy build, macOS 13', () => {
    const sh = read('scripts/fetch-llama.sh'); expect(sh).toContain('LLAMA_TAG="${LLAMA_TAG:-v1.2.0}"'); expect(sh).toMatch(/LLAMA_COMMIT="\$\{LLAMA_COMMIT-[0-9a-f]{40}\}"/);
    for (const f of ['-DBUILD_SHARED_LIBS=OFF', '-DLLAMA_OPENSSL=OFF', '-DGGML_CPU_ARM_ARCH=armv8.2-a+dotprod', '-DGGML_NATIVE=OFF -DGGML_OPENMP=OFF', '-DCMAKE_MSVC_RUNTIME_LIBRARY=MultiThreaded', `-DCMAKE_OSX_DEPLOYMENT_TARGET=${MIN_MACOS}`]) expect(sh, f).toContain(f);
    expect(sh).not.toMatch(/GGML_NATIVE=ON|-march=native"/);
  });
});

describe('whisper-bundle trên Linux, Windows', () => {
  it('Linux: binary tĩnh chỉ cần thư viện hệ thống thì đạt; ldd báo "not found" thì báo lỗi; không gọi otool', () => {
    const dir = whisperDir();
    const noOtool = () => { throw new Error('không gọi otool'); };
    expect(checkWhisperDir(dir, { platform: 'linux', depsOf: noOtool, lddOf: () => [] })).toEqual([]);
    expect(checkWhisperDir(dir, { platform: 'linux', depsOf: noOtool, lddOf: () => ['libgomp.so.1'] })).toEqual(['whisper-server cần libgomp.so.1, máy này không có']);
  });
  it('Windows: tìm whisper-server.exe', () => {
    const dir = whisperDir();
    expect(checkWhisperDir(dir, { platform: 'win32' })).toEqual([expect.stringContaining(path.join(dir, 'bin', 'whisper-server.exe'))]);
    put(path.join(dir, 'bin', 'whisper-server.exe'), 'exe', true);
    expect(checkWhisperDir(dir, { platform: 'win32' })).toEqual([]);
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
