// @vitest-environment node
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { APP_DIARIZE, BINARY, MODELS, SHERPA, appDiarizeDir, binaryName, checkBinary, checkEmbedder, checkModels, embedBinaryName, embedCompile, fetchModel, sherpaFor, silentWav } from '../../scripts/fetch-diarize.mjs';
import { embedBinaryName as appEmbedName } from '../../electron/voice-embed';
import { BINARY as APP_BINARY, binaryName as appBinaryName, EMBEDDING_FILE, SEGMENTATION_FILE } from '../../electron/diarize-worker';

/* npm run dist:mac: fetch-diarize --check-app kiểm model và binary sherpa-onnx trong Tawny.app. Thư mục giả, không chạy otool hay binary thật. */
const ROOT = path.resolve(import.meta.dirname, '../..');
const SCRIPT = path.join(ROOT, 'scripts', 'fetch-diarize.mjs');
let tmp = '';
afterEach(() => { if (tmp) rmSync(tmp, { recursive: true, force: true }); tmp = ''; });
const mk = () => (tmp = mkdtempSync(path.join(tmpdir(), 'tawny-diarize-')));
const put = (file: string, data: string | Buffer = 'x', mode = 0o644) => { mkdirSync(path.dirname(file), { recursive: true }); writeFileSync(file, data, { mode }); return file; };
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const fakeModels = [{ file: 'seg.onnx', url: '', sha256: sha('seg') }, { file: 'emb.onnx', url: '', sha256: sha('emb') }];

describe('fetch-diarize: đường dẫn và cấu hình', () => {
  it('binary và model ở Contents/Resources/diarize, cùng tên với file app chạy', () => {
    expect(APP_DIARIZE).toBe(path.join('Contents', 'Resources', 'diarize'));
    expect(BINARY).toBe(APP_BINARY);
    for (const os of ['darwin', 'linux', 'win32'] as const) expect(binaryName(os), os).toBe(appBinaryName(os));
    expect(binaryName('darwin')).toBe(path.join('bin', 'sherpa-onnx-offline-speaker-diarization'));
    expect(binaryName('linux')).toBe(path.join('bin', 'sherpa-onnx-offline-speaker-diarization'));
    expect(binaryName('win32')).toBe(path.join('bin', 'sherpa-onnx-offline-speaker-diarization.exe'));
    expect(MODELS.map(m => m.file)).toEqual([SEGMENTATION_FILE, EMBEDDING_FILE]);
  });

  it('gói sherpa-onnx là bản macOS arm64 chính thức của k2-fsa, có SHA-256', () => {
    expect(SHERPA.url).toBe(`https://github.com/k2-fsa/sherpa-onnx/releases/download/v${SHERPA.version}/${SHERPA.file}`);
    expect(SHERPA.file).toMatch(/osx-arm64-shared/);
    expect(SHERPA.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('Linux x64 và Windows x64 (CRT tĩnh MT) cùng phiên bản sherpa-onnx, có SHA-256; OS khác không có bản dựng sẵn', () => {
    const lin = sherpaFor('linux')!, win = sherpaFor('win32')!;
    expect(lin.file).toBe(`sherpa-onnx-v${SHERPA.version}-linux-x64-shared-no-tts.tar.bz2`);
    expect(win.file).toBe(`sherpa-onnx-v${SHERPA.version}-win-x64-shared-MT-Release-no-tts.tar.bz2`);
    for (const g of [lin, win]) {
      expect(g.url).toBe(`https://github.com/k2-fsa/sherpa-onnx/releases/download/v${SHERPA.version}/${g.file}`);
      expect(g.sha256).toMatch(/^[0-9a-f]{64}$/);
    }
    expect(new Set([SHERPA.sha256, lin.sha256, win.sha256]).size).toBe(3);
    expect(sherpaFor('freebsd')).toBeNull();
  });

  it('electron-builder.yml chỉ chép bin/ vào diarize (#56: model tải trong app), không còn addon; dist:mac kiểm sau build-native --check-app', () => {
    const yml = readFileSync(path.join(ROOT, 'electron-builder.yml'), 'utf8');
    expect(yml).toMatch(/from: resources\/diarize\s*\n\s*to: diarize\s*\n\s*filter:\s*\n\s*- bin\/\*\*\/\*\n/);
    expect(yml).not.toContain("'*.onnx'");
    expect(yml).not.toContain('sherpa-onnx-*');
    const pkg = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    expect(pkg.dependencies['sherpa-onnx-node']).toBeUndefined();
    expect(pkg.scripts['dist:mac']).toContain('node scripts/build-native.mjs --check-app && node scripts/fetch-diarize.mjs --check-app');
  });
});

/* #89: asset release của GitHub tải lên lại được với cùng tên (3D-Speaker đổi ngày 2026-11-19), dist:mac hỏng vì sai SHA-256 */
describe('model tải từ chỗ không đổi được', () => {
  it('mọi URL model ghim theo commit của repo Hugging Face (resolve/<sha 40 ký tự>/), không theo main hay release', () => {
    for (const m of MODELS) {
      expect(m.url, m.file).toMatch(/^https:\/\/huggingface\.co\/[\w.-]+\/[\w.-]+\/resolve\/[0-9a-f]{40}\/[\w.-]+$/);
      expect(m.url).not.toContain('/releases/');
      expect(m.sha256).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it('3D-Speaker là bản k2-fsa công bố lại ngày 2026-11-19 (digest của asset và checksum.txt của release)', () => {
    const emb = MODELS.find(m => m.file === EMBEDDING_FILE)!;
    expect(emb.sha256).toBe('98daf9bcf1c8abf3db374fec4c27a5eda7c58705bb3f180d057b085a72a88bb5');
    expect(emb.url).toContain('/csukuangfj/speaker-embedding-models/resolve/a8055d6daef723a6a4ecf4de233708575bf4994f/');
  });
});

describe('fetchModel: báo đúng lỗi', () => {
  const model = { file: 'emb.onnx', url: 'https://huggingface.co/x/y/resolve/' + 'a'.repeat(40) + '/emb.onnx', sha256: sha('emb') };

  it('tải đủ mà khác hash: nêu cả hai hash, nói file công bố đã đổi, không bảo kiểm tra mạng; không để lại file', async () => {
    const dir = mk();
    const err = await fetchModel(model, { dir, download: (_url: string, out: string) => { writeFileSync(out, 'bản mới'); return true; } }).catch((e: any) => e);
    expect(err).toBeInstanceOf(Error);
    expect(err.message).toContain(sha('emb'));
    expect(err.message).toContain(sha('bản mới'));
    expect(err.message).toContain('File công bố ở nguồn đã đổi');
    expect(`${err.message} ${err.fix}`).not.toMatch(/mạng/);
    expect(err.fix).toContain('scripts/fetch-diarize.mjs');
    expect(readdirSync(dir)).toEqual([]);
  });

  it('không tải được: lỗi mạng, bảo kiểm tra mạng', async () => {
    const dir = mk();
    const err = await fetchModel(model, { dir, download: () => false }).catch((e: any) => e);
    expect(err.message).toContain('Không tải được emb.onnx');
    expect(err.fix).toContain('kiểm tra mạng');
  });

  it('tải đúng hash thì giữ file', async () => {
    const dir = mk();
    const file = await fetchModel(model, { dir, download: (_url: string, out: string) => { writeFileSync(out, 'emb'); return true; } });
    expect(readFileSync(file, 'utf8')).toBe('emb');
  });
});

describe('checkModels: đủ file và đúng SHA-256', () => {
  it('đủ và khớp thì không có lỗi', async () => {
    const dir = mk(); put(path.join(dir, 'seg.onnx'), 'seg'); put(path.join(dir, 'emb.onnx'), 'emb');
    expect(await checkModels(dir, { models: fakeModels })).toEqual([]);
  });

  it('báo từng file thiếu và file sai SHA-256', async () => {
    const dir = mk(); put(path.join(dir, 'seg.onnx'), 'hỏng');
    const problems = await checkModels(dir, { models: fakeModels });
    expect(problems).toHaveLength(2);
    expect(problems[0]).toContain('seg.onnx sai SHA-256');
    expect(problems[0]).toContain(sha('seg'));
    expect(problems[1]).toBe(`thiếu model emb.onnx trong ${dir}`);
  });
});

describe('checkBinary: binary arm64, thư viện nằm cạnh, đã ký', () => {
  const setup = () => {
    const dir = mk();
    put(path.join(dir, BINARY), 'bin', 0o755); put(path.join(dir, 'bin', 'libonnxruntime.1.23.2.dylib'));
    return dir;
  };
  const arm = () => ['arm64'];

  it('thư viện @executable_path có file trong bin/ và bỏ qua thư viện hệ thống thì đạt', () => {
    const dir = setup();
    const depsOf = (f: string) => f.endsWith(BINARY) ? ['@executable_path/libonnxruntime.1.23.2.dylib', '/usr/lib/libc++.1.dylib', '/System/Library/Frameworks/Foundation.framework/Versions/C/Foundation'] : ['/usr/lib/libSystem.B.dylib'];
    expect(checkBinary(dir, { platform: 'darwin', depsOf, archs: arm, signed: () => '' })).toEqual([]);
  });

  it('báo thư viện không nằm cạnh binary, sai kiến trúc, chưa ký', () => {
    const dir = setup();
    const depsOf = (f: string) => f.endsWith(BINARY) ? ['@rpath/libsherpa-onnx-c-api.dylib', '@executable_path/libthieu.dylib'] : [];
    const signed = (f: string) => f.endsWith('.dylib') ? 'code object is not signed at all' : '';
    expect(checkBinary(dir, { platform: 'darwin', depsOf, archs: () => ['x86_64'], signed })).toEqual([
      `${BINARY} không có kiến trúc arm64 (lipo: x86_64)`,
      `sherpa-onnx-offline-speaker-diarization cần @rpath/libsherpa-onnx-c-api.dylib, không nằm trong ${path.join(dir, 'bin')}`,
      `sherpa-onnx-offline-speaker-diarization cần @executable_path/libthieu.dylib, không nằm trong ${path.join(dir, 'bin')}`,
      'libonnxruntime.1.23.2.dylib chưa ký hoặc chữ ký hỏng: code object is not signed at all',
    ]);
  });

  it('không có binary thì báo thiếu, không gọi otool', () => {
    const dir = mk();
    const problems = checkBinary(dir, { platform: 'darwin', depsOf: () => { throw new Error('không được gọi'); }, archs: arm });
    expect(problems).toEqual([`thiếu ${path.join(dir, BINARY)} (hoặc không có quyền chạy)`]);
  });
});

describe('chạy thử binary', () => {
  it('silentWav: WAV 16 kHz mono 16 bit, 1 giây toàn số 0', () => {
    const b = silentWav(1);
    expect(b.length).toBe(44 + 32000);
    expect(b.toString('ascii', 0, 4)).toBe('RIFF');
    expect(b.readUInt16LE(22)).toBe(1);
    expect(b.readUInt32LE(24)).toBe(16000);
    expect(b.readUInt16LE(34)).toBe(16);
    expect(b.subarray(44).every(x => x === 0)).toBe(true);
  });
});

describe('checkBinary: Linux, Windows', () => {
  it('Linux: binary và libonnxruntime.so cạnh nó (RUNPATH $ORIGIN) thì đạt, thiếu thư viện thì báo', () => {
    const dir = mk();
    put(path.join(dir, binaryName('linux')), 'bin', 0o755);
    expect(checkBinary(dir, { platform: 'linux' })).toEqual([`thiếu ${path.join(dir, 'bin', 'libonnxruntime.so')} (thư viện binary tách người nói cần)`]);
    put(path.join(dir, 'bin', 'libonnxruntime.so'));
    expect(checkBinary(dir, { platform: 'linux', depsOf: () => { throw new Error('không gọi otool'); } })).toEqual([]);
  });
  it('Windows: .exe và onnxruntime.dll cạnh nó thì đạt; thiếu .exe thì báo đúng tên', () => {
    const dir = mk();
    expect(checkBinary(dir, { platform: 'win32' })).toEqual([`thiếu ${path.join(dir, binaryName('win32'))} (hoặc không có quyền chạy)`]);
    put(path.join(dir, binaryName('win32')), 'exe', 0o755); put(path.join(dir, 'bin', 'onnxruntime.dll'));
    expect(checkBinary(dir, { platform: 'win32' })).toEqual([]);
  });
});

describe('voice-embed (#154): biên dịch với C API trong gói sherpa-onnx, kiểm như binary tách người nói', () => {
  it('cùng tên với file app chạy; lệnh biên dịch từng OS không trỏ thư viện ra ngoài gói', () => {
    for (const os of ['darwin', 'linux', 'win32'] as const) expect(embedBinaryName(os), os).toBe(appEmbedName(os));
    const mac = embedCompile('/pkg', '/out', 'darwin'); expect(mac).toContain('-mmacosx-version-min=13.0'); expect(mac).toContain(path.join('/pkg', 'lib', 'libsherpa-onnx-c-api.dylib'));
    expect(embedCompile('/pkg', '/out', 'linux', '')).toEqual(expect.arrayContaining(['gcc', '-Wl,-rpath,$ORIGIN'])); expect(embedCompile('/pkg', '/out', 'win32', '')).toEqual(expect.arrayContaining(['gcc', '-static']));
  });
  it('macOS: minos lớn hơn 13.0 hay thiếu thư viện C API thì báo; đủ thì đạt', () => {
    const dir = mk(); put(path.join(dir, embedBinaryName('darwin')), 'x', 0o755); const opt = { platform: 'darwin' as const, archs: () => ['arm64'], depsOf: (f: string) => (f.endsWith('voice-embed') ? ['@executable_path/libsherpa-onnx-c-api.dylib'] : []) };
    expect(checkEmbedder(dir, { ...opt, minosOf: () => '26.0' }).join('\n')).toMatch(/libsherpa-onnx-c-api\.dylib[\s\S]*|minos 26\.0/); expect(checkEmbedder(dir, { ...opt, minosOf: () => '26.0' }).some(x => x.includes('minos 26.0'))).toBe(true);
    put(path.join(dir, 'bin', 'libsherpa-onnx-c-api.dylib')); expect(checkEmbedder(dir, { ...opt, minosOf: () => '13.0' })).toEqual([]); expect(checkEmbedder(dir, { ...opt, minosOf: () => '' })).toHaveLength(1);
  });
  it('Linux, Windows: thiếu thư viện C API thì báo', () => {
    for (const [os, ort, api] of [['linux', 'libonnxruntime.so', 'libsherpa-onnx-c-api.so'], ['win32', 'onnxruntime.dll', 'sherpa-onnx-c-api.dll']] as const) {
      const dir = mk(); put(path.join(dir, embedBinaryName(os)), 'x', 0o755); put(path.join(dir, 'bin', ort)); expect(checkEmbedder(dir, { platform: os }).join()).toContain(api); put(path.join(dir, 'bin', api)); expect(checkEmbedder(dir, { platform: os })).toEqual([]); rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('node scripts/fetch-diarize.mjs --check-app trên .app thiếu', () => {
  it('bản cài có model onnx và thiếu binary: thoát mã 1, in từng lỗi và lệnh để có (#56)', () => {
    const app = path.join(mk(), 'Tawny.app');
    put(path.join(appDiarizeDir(app), MODELS[0].file), 'không phải model');
    const r = spawnSync(process.execPath, [SCRIPT, '--check-app', app], { encoding: 'utf8' });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain(`bản cài không được có model tách người nói (#56, người dùng tải trong app): ${path.join(appDiarizeDir(app), MODELS[0].file)}`);
    expect(r.stderr).not.toContain(path.join(appDiarizeDir(app), MODELS[1].file));
    expect(r.stderr).toContain(`thiếu ${path.join(appDiarizeDir(app), BINARY)}`);
    expect(r.stderr).toContain('node scripts/fetch-diarize.mjs');
  });

  it('không có .app: thoát mã 1', () => {
    const r = spawnSync(process.execPath, [SCRIPT, '--check-app', path.join(mk(), 'Tawny.app')], { encoding: 'utf8' });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('chạy npm run dist:mac');
  });
});
