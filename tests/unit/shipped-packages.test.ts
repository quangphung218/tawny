// @vitest-environment node
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createPackage } from '@electron/asar';
import { afterEach, describe, expect, it } from 'vitest';
import { appAsarProblems } from '../../scripts/check-packaged-launch.mjs';
import {
  allowedAsarPackages, asarPackages, asarProblems, bareImports, lockTree, mainPackages, MAX_ASAR_BYTES, packageOf, rendererPackages,
} from '../../scripts/shipped-packages.mjs';

/* #141: electron-builder chép mọi gói `dependencies` vào app.asar. Gói renderer đã được Vite gộp vào dist/assets thì không được
   nằm ở đó (v0.2.0: mermaid, @fontsource, idiomorph làm app.asar nặng 131 MB). */
const ROOT = path.resolve(import.meta.dirname, '../..');
const pkg = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
let tmp = '';
afterEach(() => { if (tmp) rmSync(tmp, { recursive: true, force: true }); tmp = ''; });

describe('package.json khớp import trong mã (#141)', () => {
  it('dependencies đúng bằng các gói main process (electron/) nhập lúc chạy', () => {
    expect(Object.keys(pkg.dependencies).sort()).toEqual(mainPackages());
    expect(mainPackages()).toContain('electron-updater');
  });

  it('gói renderer (src/) nằm ở devDependencies: Vite gộp vào dist/assets, không chép lại vào app.asar', () => {
    const renderer = rendererPackages();
    expect(renderer).toEqual(expect.arrayContaining(['mermaid', 'idiomorph', '@fontsource/baloo-2', '@fontsource/quicksand']));
    for (const name of renderer) {
      expect(pkg.dependencies[name], `${name} ở dependencies: chuyển sang devDependencies`).toBeUndefined();
      expect(pkg.devDependencies[name], `${name} chưa khai trong devDependencies`).toBeTruthy();
    }
  });

  it('gói được phép trong app.asar là cây electron-updater, không có gói renderer', () => {
    const allowed = allowedAsarPackages();
    expect(allowed.has('electron-updater')).toBe(true);
    expect(allowed.has('builder-util-runtime')).toBe(true);
    for (const name of ['mermaid', '@mermaid-js/parser', 'cytoscape', 'katex', 'idiomorph', '@fontsource/baloo-2', 'electron']) expect(allowed.has(name), name).toBe(false);
  });
});

describe('bareImports', () => {
  it('đọc mọi cách nhập gói trong TS, JS, CSS', () => {
    const src = [
      "import { Idiomorph } from 'idiomorph';",
      "import type { X } from \"@scope/types\";",
      "import '@fontsource/baloo-2/500.css';",
      "const m = await import(\n  'mermaid'\n);",
      "export { y } from 'reexported/sub/path.js';",
      "const r = require('required');",
      "@import '@fontsource/quicksand/500.css';",
      "@import url('css-url-pkg/x.css');",
    ].join('\n');
    expect([...bareImports(src)].sort()).toEqual(['@fontsource/baloo-2', '@fontsource/quicksand', '@scope/types', 'css-url-pkg', 'idiomorph', 'mermaid', 'reexported', 'required']);
  });

  it('bỏ qua đường dẫn tương đối, node:, module có sẵn của Node và chuỗi không phải tên gói', () => {
    const src = [
      "import { a } from './a.js';", "import b from '../b';", "import fs from 'node:fs';", "import path from 'path';",
      "import x from '/abs/x';", 'const s = `${a} from ${b}`;', "const t = ' from ' + y;", "const u = x ? ' | ' : '';",
    ].join('\n');
    expect([...bareImports(src)]).toEqual([]);
  });

  it('packageOf lấy tên gói, kể cả gói có scope', () => {
    expect(packageOf('@fontsource/baloo-2/500.css')).toBe('@fontsource/baloo-2');
    expect(packageOf('mermaid/dist/x.js')).toBe('mermaid');
    expect(packageOf('mermaid')).toBe('mermaid');
  });
});

describe('lockTree', () => {
  const lock = {
    packages: {
      '': { dependencies: { a: '1' } },
      'node_modules/a': { version: '1', dependencies: { b: '1', c: '1' }, optionalDependencies: { o: '1' } },
      'node_modules/b': { version: '1', dependencies: { '@s/d': '1' } },
      'node_modules/a/node_modules/c': { version: '2', dependencies: { b: '1' } },
      'node_modules/c': { version: '1', dev: true },
      'node_modules/@s/d': { version: '1' },
      'node_modules/o': { version: '1' },
      'node_modules/unrelated': { version: '1' },
    },
  };
  it('theo luật tìm node_modules của Node: bản lồng trước, rồi lên dần; gồm optionalDependencies', () => {
    expect(lockTree(lock, ['a'])).toEqual(['node_modules/@s/d', 'node_modules/a', 'node_modules/a/node_modules/c', 'node_modules/b', 'node_modules/o']);
  });
  it('gốc không có trong lockfile thì bỏ qua', () => {
    expect(lockTree(lock, ['missing'])).toEqual([]);
  });
});

describe('app.asar của bản đóng gói (#141)', () => {
  const makeAsar = async (modules: string[], extra: Record<string, string> = {}) => {
    tmp = mkdtempSync(path.join(tmpdir(), 'tawny-asar-'));
    const src = path.join(tmp, 'src');
    const write = (rel: string, text: string) => { mkdirSync(path.dirname(path.join(src, rel)), { recursive: true }); writeFileSync(path.join(src, rel), text); };
    write('package.json', '{}');
    write('dist/index.html', '<!doctype html>');
    for (const m of modules) write(`node_modules/${m}/package.json`, '{}');
    for (const [rel, text] of Object.entries(extra)) write(rel, text);
    const app = path.join(tmp, 'Tawny.app');
    const res = path.join(app, 'Contents', 'Resources');
    mkdirSync(res, { recursive: true });
    await createPackage(src, path.join(res, 'app.asar'));
    return { app, asar: path.join(res, 'app.asar') };
  };

  it('asarPackages đọc header: gói thường, gói có scope, node_modules lồng; bỏ qua thư mục không phải node_modules', async () => {
    const { asar } = await makeAsar(['electron-updater', 'builder-util-runtime', '@scope/pkg', 'js-yaml/node_modules/argparse'], { 'dist/assets/mermaid/x.js': '' });
    expect(asarPackages(asar)).toEqual(['@scope/pkg', 'argparse', 'builder-util-runtime', 'electron-updater', 'js-yaml']);
  });

  it('chỉ có cây dependencies thì đạt; có gói renderer thì báo tên gói', async () => {
    const allowed = new Set(['electron-updater', 'builder-util-runtime']);
    let { asar } = await makeAsar(['electron-updater', 'builder-util-runtime']);
    expect(asarProblems(asar, { allowed })).toEqual([]);
    rmSync(tmp, { recursive: true, force: true });
    ({ asar } = await makeAsar(['electron-updater', 'mermaid', '@fontsource/baloo-2']));
    const p = asarProblems(asar, { allowed });
    expect(p).toHaveLength(1);
    expect(p[0]).toContain('có 2 gói ngoài cây dependencies');
    expect(p[0]).toContain('@fontsource/baloo-2, mermaid');
  });

  it(`quá ${MAX_ASAR_BYTES / 1024 / 1024} MB thì báo, kể cả khi gói đúng`, async () => {
    const { asar } = await makeAsar(['electron-updater'], { 'dist/big.bin': 'x'.repeat(4096) });
    expect(asarProblems(asar, { allowed: new Set(['electron-updater']), maxBytes: 1024 })[0]).toMatch(/nặng .* MB, quá .* MB/);
    expect(MAX_ASAR_BYTES).toBe(20 * 1024 * 1024);
  });

  it('thiếu app.asar hay header hỏng thì là lỗi, không phải đạt', async () => {
    tmp = mkdtempSync(path.join(tmpdir(), 'tawny-asar-'));
    expect(asarProblems(path.join(tmp, 'app.asar'), { allowed: new Set() })).toEqual([`không có ${path.join(tmp, 'app.asar')}`]);
    writeFileSync(path.join(tmp, 'bad.asar'), Buffer.alloc(64));
    expect(asarProblems(path.join(tmp, 'bad.asar'), { allowed: new Set() })[0]).toMatch(/không đọc được header/);
  });

  it.each(['darwin', 'linux', 'win32'] as const)('%s: appAsarProblems đọc app.asar trong thư mục tài nguyên', async platform => {
    const { app } = await makeAsar(['mermaid']);
    const dir = platform === 'darwin' ? app : path.join(tmp, 'unpacked');
    if (platform !== 'darwin') {
      mkdirSync(path.join(dir, 'resources'), { recursive: true });
      writeFileSync(path.join(dir, 'resources', 'app.asar'), readFileSync(path.join(app, 'Contents', 'Resources', 'app.asar')));
    }
    expect(appAsarProblems(dir, platform, { allowed: new Set() })[0]).toContain('mermaid');
  });
});
