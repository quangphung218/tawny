import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { APP_DIARIZE, BINARY, MODELS, SHERPA, checkBinary, checkModels, silentWav } from '../../scripts/fetch-diarize.mjs';
import { BINARY as APP_BINARY, EMBEDDING_FILE, SEGMENTATION_FILE } from '../../electron/diarize-worker';

/* npm run dist:mac: fetch-diarize --check-app kiểm model và binary sherpa-onnx trong CuNot.app. Thư mục giả, không chạy otool hay binary thật. */
const ROOT = path.resolve(import.meta.dirname, '../..');
const SCRIPT = path.join(ROOT, 'scripts', 'fetch-diarize.mjs');
let tmp = '';
afterEach(() => { if (tmp) rmSync(tmp, { recursive: true, force: true }); tmp = ''; });
const mk = () => (tmp = mkdtempSync(path.join(tmpdir(), 'cu-not-diarize-')));
const put = (file: string, data: string | Buffer = 'x', mode = 0o644) => { mkdirSync(path.dirname(file), { recursive: true }); writeFileSync(file, data, { mode }); return file; };
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const fakeModels = [{ file: 'seg.onnx', url: '', sha256: sha('seg') }, { file: 'emb.onnx', url: '', sha256: sha('emb') }];

describe('fetch-diarize: đường dẫn và cấu hình', () => {
  it('binary và model ở Contents/Resources/diarize, cùng tên với file app chạy', () => {
    expect(APP_DIARIZE).toBe(path.join('Contents', 'Resources', 'diarize'));
    expect(BINARY).toBe(APP_BINARY);
    expect(BINARY).toBe(path.join('bin', 'sherpa-onnx-offline-speaker-diarization'));
    expect(MODELS.map(m => m.file)).toEqual([SEGMENTATION_FILE, EMBEDDING_FILE]);
  });

  it('gói sherpa-onnx là bản macOS arm64 chính thức của k2-fsa, có SHA-256', () => {
    expect(SHERPA.url).toBe(`https://github.com/k2-fsa/sherpa-onnx/releases/download/v${SHERPA.version}/${SHERPA.file}`);
    expect(SHERPA.file).toMatch(/osx-arm64-shared/);
    expect(SHERPA.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('electron-builder.yml chép model và bin/ vào diarize, không còn addon; dist:mac kiểm sau build-native --check-app', () => {
    const yml = readFileSync(path.join(ROOT, 'electron-builder.yml'), 'utf8');
    expect(yml).toMatch(/from: resources\/diarize\s*\n\s*to: diarize\s*\n\s*filter:\s*\n\s*- '\*\.onnx'\s*\n\s*- bin\/\*\*\/\*/);
    expect(yml).not.toContain('sherpa-onnx-*');
    const pkg = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    expect(pkg.dependencies['sherpa-onnx-node']).toBeUndefined();
    expect(pkg.scripts['dist:mac']).toContain('node scripts/build-native.mjs --check-app && node scripts/fetch-diarize.mjs --check-app');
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
    expect(checkBinary(dir, { depsOf, archs: arm, signed: () => '' })).toEqual([]);
  });

  it('báo thư viện không nằm cạnh binary, sai kiến trúc, chưa ký', () => {
    const dir = setup();
    const depsOf = (f: string) => f.endsWith(BINARY) ? ['@rpath/libsherpa-onnx-c-api.dylib', '@executable_path/libthieu.dylib'] : [];
    const signed = (f: string) => f.endsWith('.dylib') ? 'code object is not signed at all' : '';
    expect(checkBinary(dir, { depsOf, archs: () => ['x86_64'], signed })).toEqual([
      `${BINARY} không có kiến trúc arm64 (lipo: x86_64)`,
      `sherpa-onnx-offline-speaker-diarization cần @rpath/libsherpa-onnx-c-api.dylib, không nằm trong ${path.join(dir, 'bin')}`,
      `sherpa-onnx-offline-speaker-diarization cần @executable_path/libthieu.dylib, không nằm trong ${path.join(dir, 'bin')}`,
      'libonnxruntime.1.23.2.dylib chưa ký hoặc chữ ký hỏng: code object is not signed at all',
    ]);
  });

  it('không có binary thì báo thiếu, không gọi otool', () => {
    const dir = mk();
    const problems = checkBinary(dir, { depsOf: () => { throw new Error('không được gọi'); }, archs: arm });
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

describe('node scripts/fetch-diarize.mjs --check-app trên .app thiếu', () => {
  it('thiếu model và binary: thoát mã 1, in thiếu gì và lệnh để có', () => {
    const app = path.join(mk(), 'CuNot.app');
    put(path.join(app, APP_DIARIZE, MODELS[0].file), 'không phải model');
    const r = spawnSync(process.execPath, [SCRIPT, '--check-app', app], { encoding: 'utf8' });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain(`${MODELS[0].file} sai SHA-256`);
    expect(r.stderr).toContain(`thiếu model ${MODELS[1].file}`);
    expect(r.stderr).toContain(`thiếu ${path.join(app, APP_DIARIZE, BINARY)}`);
    expect(r.stderr).toContain('node scripts/fetch-diarize.mjs');
  });

  it('không có .app: thoát mã 1', () => {
    const r = spawnSync(process.execPath, [SCRIPT, '--check-app', path.join(mk(), 'CuNot.app')], { encoding: 'utf8' });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('chạy npm run dist:mac');
  });
});
