// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

/* #78: bản đóng gói không nhận đầu vào lúc khởi động từ tiến trình khác (biến môi trường dev, switch Chromium).
   electron/launch-guard.ts; fuse của Node nằm ở tests/unit/packaging-security.test.ts. */

const ROOT = path.resolve(import.meta.dirname, '../..');
const el = vi.hoisted(() => ({ packaged: false }));
vi.mock('electron', () => ({ app: { get isPackaged() { return el.packaged; } } }));

const { ALLOWED_SWITCHES, DEV_ENV, devEnv, stripSwitches, switchNames } = await import('../../electron/launch-guard');

afterEach(() => { el.packaged = false; vi.unstubAllEnvs(); });

describe('devEnv: biến dev và e2e', () => {
  const env = Object.fromEntries(DEV_ENV.map(n => [n, `/tmp/ke-gian/${n}`]));

  it('đủ các biến mà electron/ từng đọc', () => {
    expect([...DEV_ENV].sort()).toEqual(['TAWNY_AGENT_PATH', 'TAWNY_DIARIZE_CATALOG', 'TAWNY_DIARIZE_DIR', 'TAWNY_HELPER', 'TAWNY_ICLOUD_DIR', 'TAWNY_LLAMA_BIN', 'TAWNY_LLAMA_MODEL', 'TAWNY_SEND_SERVER', 'TAWNY_UPDATE_FEED', 'TAWNY_UPDATE_PUBKEY', 'TAWNY_UPDATE_TARGET', 'TAWNY_USER_DATA', 'TAWNY_WHISPER_BIN', 'TAWNY_WHISPER_CATALOG', 'TAWNY_WHISPER_IDLE_MS', 'TAWNY_WHISPER_MODEL', 'TAWNY_WHISPER_VAD', 'VITE_DEV_SERVER_URL']);
  });

  for (const name of DEV_ENV) {
    it(`${name}: chạy từ mã nguồn thì đọc, bản đóng gói thì bỏ qua`, () => {
      expect(devEnv(name, { packaged: false, env })).toBe(env[name]);
      expect(devEnv(name, { packaged: true, env })).toBeUndefined();
    });
  }

  it('mặc định lấy app.isPackaged và process.env', () => {
    vi.stubEnv('TAWNY_HELPER', '/bin/sh');
    expect(devEnv('TAWNY_HELPER')).toBe('/bin/sh');
    el.packaged = true;
    expect(devEnv('TAWNY_HELPER')).toBeUndefined();
  });
});

describe('stripSwitches: switch Chromium', () => {
  // Switch chạy được lệnh hay mở cổng điều khiển mà fuse không chặn; inspect: fuse đã chặn, gỡ thêm cho chắc
  const DANGEROUS = ['--remote-debugging-port=9222', '--remote-debugging-pipe', '--gpu-launcher=/tmp/x.sh', '--renderer-cmd-prefix=/tmp/x.sh',
    '--utility-cmd-prefix=/tmp/x.sh', '--inspect=9229', '--inspect-brk', '--remote-allow-origins=*', '--disable-web-security', '--no-sandbox', '-js-flags=--x'];
  const argv = ['/Applications/Tawny.app/Contents/MacOS/Tawny', ...DANGEROUS, '--user-data-dir=/tmp/u'];
  const names = (a: string[]) => a.map(x => /^--?([^=]+)/.exec(x)![1]);

  it('đọc tên switch: --a, --a=b, -a; bỏ tham số thường và phần sau "--"', () => {
    expect(switchNames(['--a', '--b=1', '-c', 'file.txt', '--a', '--', '--d'])).toEqual(['a', 'b', 'c']);
    expect(switchNames(['-', '--', '---x'])).toEqual([]);
  });

  it('bản đóng gói: gỡ mọi switch ngoài danh sách cho phép, giữ --user-data-dir', () => {
    const cl = { removeSwitch: vi.fn() };
    const removed = stripSwitches(argv, cl, true);
    expect(removed).toEqual(names(DANGEROUS));
    expect(cl.removeSwitch.mock.calls.map(c => c[0])).toEqual(names(DANGEROUS));
    expect(cl.removeSwitch).not.toHaveBeenCalledWith('user-data-dir');
    expect([...ALLOWED_SWITCHES]).toEqual(['user-data-dir']);
  });

  it('không đọc argv[0] (đường dẫn file thực thi)', () => {
    const cl = { removeSwitch: vi.fn() };
    expect(stripSwitches(['--gpu-launcher=/tmp/x.sh'], cl, true)).toEqual([]);
  });

  it('chạy từ mã nguồn (electron:dev, e2e Playwright dùng --remote-debugging-port, --inspect): không gỡ gì', () => {
    const cl = { removeSwitch: vi.fn() };
    expect(stripSwitches(argv, cl, false)).toEqual([]);
    expect(cl.removeSwitch).not.toHaveBeenCalled();
  });
});

/* Guard cả lớp: tiến trình chính không đọc biến môi trường ngoài devEnv, để bản đóng gói không có cửa nào khác. */
const ENV_READ = [
  /\bprocess\s*\.\s*env\b/, // process.env.X, process.env[x], process .env
  /\bprocess\s*\[\s*['"`]env['"`]\s*\]/, // process['env']
  /\{[^}]*\benv\b[^}]*\}\s*=\s*(?:globalThis\s*\.\s*)?process\b/, // const { env } = process
  /\bglobalThis\s*\.\s*process\s*\.\s*env\b/,
  /\bfrom\s*['"](?:node:)?process['"]/, // mọi import từ 'node:process' (tên, namespace, default)
  /\b(?:require|import)\s*\(\s*['"](?:node:)?process['"]\s*\)/, // require('process'), import('node:process')
];
/** Dòng đọc biến môi trường trong mã (bỏ comment) */
function envReads(src: string): number[] {
  const code = src.replace(/\/\*[\s\S]*?\*\//g, m => m.replace(/[^\n]/g, ' ')).split('\n').map(l => l.replace(/(^|[^:])\/\/.*$/, '$1'));
  const joined = code.join('\n');
  const hits = new Set<number>();
  for (const re of ENV_READ) {
    const g = new RegExp(re.source, 'g');
    for (const m of joined.matchAll(g)) hits.add(joined.slice(0, m.index).split('\n').length);
  }
  return [...hits].sort((a, b) => a - b);
}

describe('guard: electron/*.ts chỉ đọc biến môi trường qua devEnv', () => {
  const files = readdirSync(path.join(ROOT, 'electron')).filter(f => f.endsWith('.ts'));
  // launch-guard.ts: chỗ duy nhất được đọc process.env (devEnv)
  const ALLOW = new Set(['launch-guard.ts']);

  it('không file nào đọc process.env trực tiếp', () => {
    const bad = files.filter(f => !ALLOW.has(f)).flatMap(f => envReads(readFileSync(path.join(ROOT, 'electron', f), 'utf8')).map(l => `electron/${f}:${l}`));
    expect(bad).toEqual([]);
  });

  it('bộ quét bắt mọi cách viết', () => {
    for (const src of [
      'const a = process.env.TAWNY_HELPER;',
      'const a = process.env["X"];',
      'const a = process\n  .env.X;',
      "const a = process['env'].X;",
      'const { env } = process;',
      'const { env: e } = process;',
      'const a = globalThis.process.env.X;',
      "import { env } from 'node:process';",
      "import * as p from 'node:process';",
      "import proc from 'process';",
      "const p = require('node:process');",
      'f(process.env);',
    ]) expect(envReads(src), src).not.toEqual([]);
    for (const src of ['// process.env.X trong comment', '/* process.env.X */', "const s = devEnv('TAWNY_HELPER');", 'const url = "http://x"; // process.env']) {
      expect(envReads(src), src).toEqual([]);
    }
  });

  it('không chạy lệnh hệ thống theo PATH (execFile/spawn với tên trần)', () => {
    const bare = /\b(?:execFile|execFileSync|spawn|spawnSync|exec|execSync)\s*\(\s*['"`]([^'"`/]+)['"`]/g;
    const bad = files.flatMap(f => [...readFileSync(path.join(ROOT, 'electron', f), 'utf8').matchAll(bare)].map(m => `electron/${f}: ${m[1]}`));
    expect(bad).toEqual([]);
  });

  it('electron/main.ts gỡ switch ở đầu file, trước mọi đoạn mã khác', () => {
    const src = readFileSync(path.join(ROOT, 'electron', 'main.ts'), 'utf8');
    const call = src.indexOf('stripSwitches(process.argv, app.commandLine, app.isPackaged);');
    expect(call).toBeGreaterThan(0);
    // Trước lời gọi chỉ có import và comment
    const before = src.slice(0, call).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^import\b[\s\S]*?from\s+'[^']+';$/gm, '')
      .split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('//'));
    expect(before).toEqual([]);
  });
});
