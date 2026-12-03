// @vitest-environment node
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { FuseV1Options } from '@electron/fuses';
import { describe, expect, it } from 'vitest';
import { checkApp, checkFuses, FUSE_OFF, FUSE_ON, fuseProblems, REQUIRED_FUSES } from '../../scripts/check-packaged-launch.mjs';

/* Bản đóng gói: fuse của Electron (#78) và phiên bản Electron đi kèm app (#79). */
const ROOT = path.resolve(import.meta.dirname, '../..');

/** Khối electronFuses trong electron-builder.yml: { runAsNode: false, … } */
function builderFuses(): Record<string, boolean> {
  const yml = readFileSync(path.join(ROOT, 'electron-builder.yml'), 'utf8');
  const block = /^electronFuses:\n((?: {2}\S.*\n)+)/m.exec(yml)?.[1] || '';
  return Object.fromEntries([...block.matchAll(/^ {2}(\w+): (true|false)\s*$/gm)].map(m => [m[1], m[2] === 'true']));
}
const camel = (s: string) => s[0].toLowerCase() + s.slice(1);

describe('#78: Electron fuses', () => {
  it('electron-builder.yml tắt RunAsNode, NODE_OPTIONS, --inspect; chỉ nạp app.asar có kiểm hash', () => {
    expect(builderFuses()).toEqual({
      runAsNode: false,
      enableNodeOptionsEnvironmentVariable: false,
      enableNodeCliInspectArguments: false,
      onlyLoadAppFromAsar: true,
      enableEmbeddedAsarIntegrityValidation: true,
    });
  });

  it('check-packaged-launch kiểm đúng các fuse trong electron-builder.yml', () => {
    expect(Object.fromEntries(Object.entries(REQUIRED_FUSES).map(([k, v]) => [camel(k), v]))).toEqual(builderFuses());
  });

  it('FUSE_ON/FUSE_OFF khớp FuseState của @electron/fuses', async () => {
    const { FuseState } = await import('@electron/fuses/dist/constants.js' as string);
    expect([FUSE_ON, FUSE_OFF]).toEqual([FuseState.ENABLE, FuseState.DISABLE]);
  });

  it('fuseProblems: wire đúng thì không lỗi, lệch từng fuse thì báo đúng fuse đó', () => {
    const good: Record<number, number> = {};
    for (const [k, v] of Object.entries(REQUIRED_FUSES)) good[FuseV1Options[k as keyof typeof FuseV1Options]] = v ? FUSE_ON : FUSE_OFF;
    expect(fuseProblems(good)).toEqual([]);
    for (const k of Object.keys(REQUIRED_FUSES)) {
      const i = FuseV1Options[k as keyof typeof FuseV1Options];
      expect(fuseProblems({ ...good, [i]: good[i] === FUSE_ON ? FUSE_OFF : FUSE_ON })).toEqual([expect.stringContaining(`fuse ${k} `)]);
      expect(fuseProblems({ ...good, [i]: 0x72 })).toEqual([expect.stringContaining('không đọc được')]);
    }
  });

  const ELECTRON_APP = path.join(ROOT, 'node_modules/electron/dist/Electron.app');
  it.runIf(process.platform === 'darwin' && existsSync(ELECTRON_APP))('Electron gốc (chưa lật fuse) bị báo: RunAsNode, NODE_OPTIONS, --inspect đang bật', async () => {
    const p = await checkFuses(ELECTRON_APP);
    expect(p).toContain('fuse RunAsNode đang bật, cần tắt');
    expect(p).toContain('fuse EnableNodeOptionsEnvironmentVariable đang bật, cần tắt');
    expect(p).toContain('fuse EnableNodeCliInspectArguments đang bật, cần tắt');
  });

  it.runIf(process.platform === 'darwin' && existsSync(ELECTRON_APP))('checkApp (lệnh CLI dùng) báo fuse trước khi mở thử', async () => {
    const p = await checkApp(ELECTRON_APP, { launch: async () => [] });
    expect(p).toContain('fuse RunAsNode đang bật, cần tắt');
  });

  it('lệnh CLI check-packaged-launch gọi checkApp (có kiểm fuse), không gọi thẳng checkLaunch', () => {
    const src = readFileSync(path.join(ROOT, 'scripts/check-packaged-launch.mjs'), 'utf8');
    const cli = src.slice(src.indexOf('if (import.meta.url ==='));
    expect(cli).toMatch(/await checkApp\(/);
    expect(cli).not.toMatch(/checkLaunch\(/);
  });

  it('dist:mac chạy check-packaged-launch (nơi kiểm fuse) sau electron-builder', () => {
    const dist = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')).scripts['dist:mac'] as string;
    expect(dist.indexOf('node scripts/check-packaged-launch.mjs')).toBeGreaterThan(dist.indexOf('electron-builder --mac'));
  });
});

describe('#79: Electron đi kèm app', () => {
  const MIN = [44, 9, 1]; // GHSA-jr5w-w6x2-84p9 (eMudhra intermediate certificates) sửa ở 44.9.1
  const atLeast = (v: string) => { const p = v.split('.').map(Number); for (let i = 0; i < 3; i++) if (p[i] !== MIN[i]) return p[i] > MIN[i]; return true; };

  it('package-lock.json khoá electron ≥ 44.9.1', () => {
    const lock = JSON.parse(readFileSync(path.join(ROOT, 'package-lock.json'), 'utf8'));
    const v = lock.packages['node_modules/electron'].version as string;
    expect(atLeast(v), v).toBe(true);
  });

  it('package.json không cho cài lại bản cũ hơn 44.9.1', () => {
    const range = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')).devDependencies.electron as string;
    expect(range).toMatch(/^\^?\d+\.\d+\.\d+$/);
    expect(atLeast(range.replace('^', '')), range).toBe(true);
  });

  it('so phiên bản đúng', () => {
    expect(['44.9.1', '44.9.2', '44.12.0', '45.0.0'].map(atLeast)).toEqual([true, true, true, true]);
    expect(['44.6.0', '44.9.0', '43.20.0'].map(atLeast)).toEqual([false, false, false]);
  });
});
