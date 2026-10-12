import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ADDON_PKG, APP_DIARIZE, APP_UNPACKED, APP_WORKER, MODELS, addonFiles, checkAddon, checkModels, parseWorkerProbe, silentWav } from '../../scripts/fetch-diarize.mjs';

/* npm run dist:mac: fetch-diarize --check-app kiểm model, addon sherpa-onnx và worker trong CuNot.app. Thư mục giả, không chạy otool hay Electron. */
const ROOT = path.resolve(import.meta.dirname, '../..');
const SCRIPT = path.join(ROOT, 'scripts', 'fetch-diarize.mjs');
let tmp = '';
afterEach(() => { if (tmp) rmSync(tmp, { recursive: true, force: true }); tmp = ''; });
const mk = () => (tmp = mkdtempSync(path.join(tmpdir(), 'cu-not-diarize-')));
const put = (file: string, data: string | Buffer = 'x') => { mkdirSync(path.dirname(file), { recursive: true }); writeFileSync(file, data); return file; };
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const fakeModels = [{ file: 'seg.onnx', url: '', sha256: sha('seg') }, { file: 'emb.onnx', url: '', sha256: sha('emb') }];

describe('fetch-diarize --check-app: đường dẫn trong .app', () => {
  it('model ở Contents/Resources/diarize, addon trong app.asar.unpacked, worker trong app.asar/dist-electron', () => {
    expect(APP_DIARIZE).toBe(path.join('Contents', 'Resources', 'diarize'));
    expect(APP_UNPACKED).toBe(path.join('Contents', 'Resources', 'app.asar.unpacked'));
    expect(APP_WORKER).toBe(path.join('Contents', 'Resources', 'app.asar', 'dist-electron', 'diarize-worker.js'));
    expect(ADDON_PKG).toBe('sherpa-onnx-darwin-arm64');
  });

  it('tên model khớp file mà worker nạp', () => {
    const worker = readFileSync(path.join(ROOT, 'electron', 'diarize-worker.ts'), 'utf8');
    for (const m of MODELS) expect(worker).toContain(`'${m.file}'`);
  });

  it('electron-builder.yml bung sherpa-onnx khỏi asar và chép model vào diarize; dist:mac kiểm sau build-native --check-app', () => {
    const yml = readFileSync(path.join(ROOT, 'electron-builder.yml'), 'utf8');
    expect(yml).toMatch(/asarUnpack:\s*\n\s*- node_modules\/sherpa-onnx-\*\/\*\*/);
    expect(yml).toMatch(/from: resources\/diarize\s*\n\s*to: diarize/);
    const dist = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')).scripts['dist:mac'];
    expect(dist).toContain('node scripts/build-native.mjs --check-app && node scripts/fetch-diarize.mjs --check-app');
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

describe('checkAddon: addon arm64 và thư viện nó cần', () => {
  const pkgDir = (u: string) => path.join(u, 'node_modules', ADDON_PKG);
  const setup = () => {
    const u = mk();
    put(path.join(pkgDir(u), 'sherpa-onnx.node')); put(path.join(pkgDir(u), 'libonnxruntime.1.17.1.dylib')); put(path.join(pkgDir(u), 'libsherpa-onnx-c-api.dylib'));
    put(path.join(pkgDir(u), 'README.md'));
    return u;
  };
  const arm = () => ['arm64'];

  it('tìm addon .node và các .dylib trong gói', () => {
    const u = setup();
    const { addons, dylibs } = addonFiles(u);
    expect(addons.map(f => path.basename(f))).toEqual(['sherpa-onnx.node']);
    expect(dylibs.map(f => path.basename(f))).toEqual(['libonnxruntime.1.17.1.dylib', 'libsherpa-onnx-c-api.dylib']);
  });

  it('mọi @rpath, @loader_path có file thật và bỏ qua thư viện hệ thống thì đạt', () => {
    const u = setup();
    const infoOf = (f: string) => f.endsWith('.node')
      ? { deps: ['@rpath/libsherpa-onnx-c-api.dylib', '@loader_path/libonnxruntime.1.17.1.dylib', '/usr/lib/libc++.1.dylib', '/System/Library/Frameworks/Foundation.framework/Versions/C/Foundation'], rpaths: ['@loader_path'] }
      : { deps: ['/usr/lib/libSystem.B.dylib'], rpaths: [] };
    expect(checkAddon(u, { infoOf, archs: arm })).toEqual([]);
  });

  it('báo thư viện không có file thật, kèm rpath đã thử', () => {
    const u = setup();
    const infoOf = (f: string) => f.endsWith('.node') ? { deps: ['@rpath/libthieu.dylib', '@loader_path/../khong-co.dylib'], rpaths: ['@loader_path'] } : { deps: [], rpaths: [] };
    expect(checkAddon(u, { infoOf, archs: arm })).toEqual([
      'sherpa-onnx.node cần @rpath/libthieu.dylib, không có file thật (rpath: @loader_path)',
      'sherpa-onnx.node cần @loader_path/../khong-co.dylib, không có file thật (rpath: @loader_path)',
    ]);
  });

  it('addon không có arm64 hay otool lỗi thì báo', () => {
    const u = setup();
    const infoOf = (f: string) => { if (f.endsWith('c-api.dylib')) throw new Error('not an object file'); return { deps: [], rpaths: [] }; };
    expect(checkAddon(u, { infoOf, archs: () => ['x86_64'] })).toEqual([
      'sherpa-onnx.node không có kiến trúc arm64 (lipo: x86_64)',
      'không đọc được thư viện của libsherpa-onnx-c-api.dylib: not an object file',
    ]);
  });

  it('không có gói addon thì báo thiếu, không gọi otool', () => {
    const u = mk();
    const infoOf = () => { throw new Error('không được gọi'); };
    const problems = checkAddon(u, { infoOf, archs: arm });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain(`thiếu addon ${ADDON_PKG}/*.node`);
  });
});

describe('chạy thử worker', () => {
  it('silentWav: WAV 16 kHz mono 16 bit, 1 giây toàn số 0', () => {
    const b = silentWav(1);
    expect(b.length).toBe(44 + 32000);
    expect(b.toString('ascii', 0, 4)).toBe('RIFF');
    expect(b.readUInt16LE(22)).toBe(1);
    expect(b.readUInt32LE(24)).toBe(16000);
    expect(b.readUInt16LE(34)).toBe(16);
    expect(b.subarray(44).every(x => x === 0)).toBe(true);
  });

  it('parseWorkerProbe: đọc dòng kết quả, bỏ qua log khác', () => {
    const ok = parseWorkerProbe({ status: 0, stdout: 'log của sherpa\nCU_NOT_DIARIZE_RESULT {"ok":true,"segments":0,"maxRss":1}\n' });
    expect(ok).toEqual({ result: { ok: true, segments: 0, maxRss: 1 }, problem: '' });
  });

  it('parseWorkerProbe: báo không nạp được addon, worker, hay Electron chết không in gì', () => {
    expect(parseWorkerProbe({ status: 0, stdout: 'CU_NOT_DIARIZE_RESULT {"ok":false,"kind":"missing","message":"Cannot find module"}' }).problem).toBe('không nạp được addon sherpa-onnx-node: Cannot find module');
    expect(parseWorkerProbe({ status: 0, stdout: 'CU_NOT_DIARIZE_RESULT {"ok":false,"kind":"import","message":"ERR_MODULE_NOT_FOUND"}' }).problem).toBe('không nạp được worker: ERR_MODULE_NOT_FOUND');
    expect(parseWorkerProbe({ status: 0, stdout: 'CU_NOT_DIARIZE_RESULT {"ok":false,"kind":"error","message":"bad model"}' }).problem).toBe('tách người nói lỗi: bad model');
    expect(parseWorkerProbe({ status: null, stdout: '', stderr: 'dyld: Library not loaded' }).problem).toBe('worker không in kết quả (mã thoát không có): dyld: Library not loaded');
  });
});

describe('node scripts/fetch-diarize.mjs --check-app trên .app thiếu', () => {
  it('thiếu model và addon: thoát mã 1, in thiếu gì và lệnh để có', () => {
    const app = path.join(mk(), 'CuNot.app');
    put(path.join(app, APP_DIARIZE, MODELS[0].file), 'không phải model');
    const r = spawnSync(process.execPath, [SCRIPT, '--check-app', app], { encoding: 'utf8' });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain(`${MODELS[0].file} sai SHA-256`);
    expect(r.stderr).toContain(`thiếu model ${MODELS[1].file}`);
    expect(r.stderr).toContain(`thiếu addon ${ADDON_PKG}/*.node`);
    expect(r.stderr).toContain('node scripts/fetch-diarize.mjs');
    expect(r.stderr).toContain('npm install');
  });

  it('không có .app: thoát mã 1', () => {
    const r = spawnSync(process.execPath, [SCRIPT, '--check-app', path.join(mk(), 'CuNot.app')], { encoding: 'utf8' });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('chạy npm run dist:mac');
  });
});
