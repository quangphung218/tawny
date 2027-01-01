// @vitest-environment node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { merge, readLog } from '../../scripts/e2e-durations.mjs';
import seconds from '../e2e/durations.json';
import { portFree, PREFERRED_PORT } from '../../electron/whisper-port';
import electronConfig from '../../playwright.electron.config';
import holdPort from '../e2e/electron/hold-port';
import { linuxHooks, workerDisplay } from '../e2e/electron/launch';
import { DIR, electronGroup, linuxSpecs, MACOS, MACOS_GREP, planShards, shardMatch, specFiles } from '../e2e/groups';

/* Chia spec e2e cho CI (tests/e2e/groups.ts): không spec nào bị bỏ sót hay chạy hai lần, và spec chỉ chạy được trên macOS không lọt
   sang Linux, nơi test.skip làm nó im lặng. */
const WEB = specFiles('web'); const ELECTRON = specFiles('electron');
const read = (f: string) => readFileSync(path.join(DIR, f), 'utf8');
/** Chuỗi Playwright đem so với grep */
const line = (spec: string, title: string) => `chromium ${spec} ${title}`;
const sum = (files: string[], s: Record<string, number>) => files.reduce((n, f) => n + (s[f] ?? 0), 0);

describe('nhóm macOS', () => {
  it('mỗi mục trỏ tới một spec có thật, một spec một mục, có lý do', () => {
    expect(ELECTRON.length).toBeGreaterThan(50);
    expect(MACOS.filter(m => !ELECTRON.includes(m.spec)).map(m => m.spec)).toEqual([]);
    expect(new Set(MACOS.map(m => m.spec)).size).toBe(MACOS.length);
    for (const m of MACOS) expect(m.reason.length, m.spec).toBeGreaterThan(20);
  });
  it('mỗi đoạn tên trong tests khớp đúng một test của spec đó (đổi tên test thì sửa groups.ts)', () => {
    for (const m of MACOS) for (const t of m.tests || []) expect(read(m.spec).split(`test('${t}`).length - 1, `${m.spec}: ${t}`).toBe(1);
  });
  it('biểu thức grep: cả file khi không ghi tests; chỉ test được nêu khi có ghi; không khớp spec cùng đuôi tên', () => {
    expect(MACOS_GREP.test(line('electron/updates.spec.ts', 'bất kỳ'))).toBe(true);
    expect(MACOS_GREP.test(line('electron/locale.spec.ts', 'chọn Tiếng Việt ở Cài đặt: lưu'))).toBe(true);
    expect(MACOS_GREP.test(line('electron/locale.spec.ts', 'nhóm chọn Tiếng Việt ở Cài đặt: lưu'))).toBe(true);
    expect(MACOS_GREP.test(line('electron/locale.spec.ts', 'cài mới trên máy vi'))).toBe(false);
    expect(MACOS_GREP.test(line('electron/smoke.spec.ts', 'chọn Tiếng Việt ở Cài đặt'))).toBe(false);
    expect(MACOS_GREP.test(line('recording/mic-silence.spec.ts', 'x'))).toBe(false);
  });
  it('mỗi test Electron thuộc đúng một trong ba nhóm linux, macos-front, macos-rest; không đặt E2E_GROUP là đủ bộ; tên nhóm sai thì báo lỗi', () => {
    const groups = ['linux', 'macos-front', 'macos-rest'].map(g => electronGroup(g));
    const runs = (g: ReturnType<typeof electronGroup>, spec: string, title: string) =>
      g.files.includes(spec) && (!g.grep || g.grep.test(line(spec, title))) && !g.grepInvert?.test(line(spec, title));
    for (const spec of ELECTRON) for (const title of ['một test khác', ...(MACOS.find(m => m.spec === spec)?.tests || [])]) {
      expect(groups.filter(g => runs(g, spec, title)).length, `${spec}: ${title}`).toBe(1);
    }
    expect(electronGroup('all')).toEqual({ files: ELECTRON });
    expect(() => electronGroup('macos')).toThrow('E2E_GROUP="macos"');
  });
  it('spec Electron có test.skip ngoài macOS (hay theo bảng nền tảng) đều nằm trong danh sách: trên Linux không test nào bỏ qua im lặng', () => {
    const skips = ELECTRON.filter(f => /test\.skip\([^\n]*process\.platform(?! === 'win32')/.test(read(f)));
    expect(skips.length).toBeGreaterThan(5);
    expect(skips.filter(f => !MACOS.some(m => m.spec === f))).toEqual([]);
  });
});

describe('hai config Playwright dùng đúng nhóm của E2E_GROUP', () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });
  /** Nạp lại config như một lượt chạy mới với biến môi trường này */
  const load = async (suite: 'electron' | 'web', env: Record<string, string> = {}) => {
    vi.resetModules(); for (const k of ['E2E_GROUP', 'E2E_SHARD']) vi.stubEnv(k, env[k] || '');
    return (suite === 'web' ? await import('../../playwright.web.config') : await import('../../playwright.electron.config')).default as { testMatch: string[]; grep?: RegExp; grepInvert?: RegExp };
  };
  const GROUPS = ['', 'linux', 'macos-front', 'macos-rest'];
  it('testMatch, grep và grepInvert của config Electron là của đúng nhóm', async () => {
    for (const g of GROUPS) {
      const c = await load('electron', { E2E_GROUP: g }); const want = electronGroup(g || 'all');
      expect({ testMatch: c.testMatch, grep: c.grep?.source, grepInvert: c.grepInvert?.source }, g).toEqual({ testMatch: want.files.map(f => `**/tests/e2e/${f}`), grep: want.grep?.source, grepInvert: want.grepInvert?.source });
    }
    await expect(load('electron', { E2E_GROUP: 'macos' })).rejects.toThrow('E2E_GROUP="macos"');
  });
  it('config web chỉ có spec web, không lọc theo tên, và không đổi theo E2E_GROUP', async () => {
    for (const g of GROUPS) { const c = await load('web', { E2E_GROUP: g }); expect(c.testMatch).toEqual(WEB.map(f => `**/tests/e2e/${f}`)); expect([c.grep, c.grepInvert]).toEqual([undefined, undefined]); }
  });
  it('các shard của nhóm linux cộng lại là đủ nhóm, mỗi shard giữ bộ lọc macOS', async () => {
    const shards: Awaited<ReturnType<typeof load>>[] = []; for (const n of [1, 2, 3]) shards.push(await load('electron', { E2E_GROUP: 'linux', E2E_SHARD: `${n}/3` }));
    expect(shards.flatMap(c => c.testMatch).sort()).toEqual(linuxSpecs().map(f => `**/tests/e2e/${f}`)); for (const c of shards) expect(c.grepInvert?.source).toBe(MACOS_GREP.source);
  });
  /* Hai spec này không có test.skip, nên chuyển sang Linux thì chỉ đỏ ở vòng e2e. Kiểm ngay ở đây. */
  it('inbox (cả file) và hai tình huống của companion nằm trong nhóm macOS', () => {
    const linux = electronGroup('linux'); const onLinux = (spec: string, title: string) => linux.files.includes(spec) && !linux.grepInvert!.test(line(spec, title));
    expect(read('electron/inbox.spec.ts')).toContain('data-action="inbox-icloud"'); expect(onLinux('electron/inbox.spec.ts', 'bất kỳ')).toBe(false);
    const titles = [...read('electron/companion.spec.ts').matchAll(/^test\('([^']+)'/gm)].map(m => m[1]!); const away = titles.filter(x => /rời cửa sổ chính|cửa sổ chính bị cửa sổ khác che kín/.test(x));
    expect(away.length).toBeGreaterThanOrEqual(3); expect(away.filter(x => onLinux('electron/companion.spec.ts', x))).toEqual([]);
    expect(MACOS.find(m => m.spec === 'electron/companion.spec.ts')?.front).toBe(true);
  });
});

describe('file nạp trước app trên Linux (launch.ts linuxHooks)', () => {
  const names = (env: Record<string, string>, platform: string, inner: string) => linuxHooks(env, platform, inner).filter(a => a !== '-r').map(f => path.basename(f));
  it('keyring thật của người dùng không bị dùng: keyring-hook.cjs chỉ nạp trong scripts/e2e-linux.sh, nơi keyring là bản tạm', () => {
    expect(names({}, 'linux', '')).toEqual([]);
    expect(names({}, 'linux', '1')).toEqual(['keyring-hook.cjs']);
    const script = readFileSync(path.join(DIR, '../../scripts/e2e-linux.sh'), 'utf8');
    expect(script).toContain('export E2E_LINUX_INNER=1');
    expect(script.indexOf('XDG_DATA_HOME=$(mktemp -d)')).toBeGreaterThan(0);
    expect(script.indexOf('XDG_DATA_HOME=$(mktemp -d)')).toBeLessThan(script.indexOf('gnome-keyring-daemon --unlock'));
  });
  it('e2e-linux.sh chờ daemon đăng ký tên trên D-Bus trước lần gọi đầu: gọi sớm thì D-Bus mở daemon thứ hai, chưa mở khoá', () => {
    const script = readFileSync(path.join(DIR, '../../scripts/e2e-linux.sh'), 'utf8');
    const at = ['gnome-keyring-daemon --unlock', 'gdbus wait --session --timeout 20 org.freedesktop.secrets', 'gdbus call --session', '\n"$@"'].map(x => script.indexOf(x));
    expect(at[0]).toBeGreaterThan(0); expect(at).toEqual([...at].sort((a, b) => a - b));
  });
  it('mac-bridge-hook.cjs chỉ nạp khi có helper giả; macOS không nạp file nào', () => {
    expect(names({ TAWNY_HELPER: '/x/fake-helper.mjs' }, 'linux', '')).toEqual(['mac-bridge-hook.cjs']);
    expect(names({ TAWNY_HELPER: 'off' }, 'linux', '')).toEqual([]);
    expect(names({ TAWNY_HELPER: '/x/fake-helper.mjs' }, 'darwin', '1')).toEqual([]);
  });
});

describe('hai worker mở app cùng lúc (hold-port.ts)', () => {
  it('Linux: mỗi worker một màn hình ảo, nên hai app đang ghi không tranh nhau phím tắt toàn cục; máy khác thì giữ nguyên DISPLAY', () => {
    expect([0, 1, 2].map(i => workerDisplay(':99 :1', i))).toEqual([':99', ':1', ':99']);
    expect(workerDisplay('', 0)).toBeUndefined(); expect(workerDisplay(undefined, 1)).toBeUndefined();
  });
  it('bộ Electron giữ cổng ưu tiên của whisper-server trong cả lượt chạy, nên không hai app nào cùng chọn nó', async () => {
    expect(electronConfig.globalSetup).toContain('tests/e2e/electron/hold-port.ts');
    const release = await holdPort();
    try { expect(await portFree(PREFERRED_PORT)).toBe(0); } finally { await release(); }
  });
});

describe('shard', () => {
  for (const [name, files, s, total] of [['web', WEB, seconds.web, 3], ['electron Linux', linuxSpecs(), seconds.electron, 3]] as const) {
    it(`${name}: mỗi spec ở đúng một shard; shard dài nhất dưới 1,5 lần shard ngắn nhất theo số đo`, () => {
      const plan = planShards([...files], s, total);
      expect(plan.flat().sort()).toEqual([...files]);
      const t = plan.map(p => sum(p, s));
      expect(Math.max(...t) / Math.min(...t), t.join(' / ')).toBeLessThan(1.5);
    });
  }
  it('durations.json chỉ có spec còn tồn tại', () => {
    expect(Object.keys(seconds.web).filter(f => !WEB.includes(f))).toEqual([]);
    expect(Object.keys(seconds.electron).filter(f => !ELECTRON.includes(f))).toEqual([]);
  });
  it('spec dài nhất được đặt trước, mỗi lần vào shard đang ngắn nhất', () => {
    expect(planShards(['a', 'b', 'c'], { a: 1, b: 1, c: 2 }, 2).map(x => [...x].sort())).toEqual([['c'], ['a', 'b']]);
  });
  it('spec chưa có số đo vẫn được chia, tính bằng trung bình', () => {
    expect(planShards(['a', 'b', 'new'], { a: 10, b: 10 }, 3).map(x => x.length)).toEqual([1, 1, 1]);
    expect(planShards(['new'], {}, 1)).toEqual([['new']]);
  });
  it('E2E_SHARD sai hay shard rỗng thì báo lỗi, không chạy cả bộ', () => {
    expect(shardMatch(['a', 'b'], {}, '')).toEqual(['**/tests/e2e/a', '**/tests/e2e/b']);
    for (const bad of ['0/3', '4/3', '1', 'x/3', '1/0']) expect(() => shardMatch(['a'], {}, bad), bad).toThrow(/E2E_SHARD/);
    expect(() => shardMatch(['a'], {}, '2/2')).toThrow(/no spec/);
  });
});

describe('scripts/e2e-durations.mjs', () => {
  it('cộng giây theo spec từ log của gh run view; bỏ job macOS và test đỏ', () => {
    const log = [
      'e2e-web (1/3)\tUNKNOWN STEP\t2027-01-01T03:09:12.1Z   ✓    1 [chromium] › tests/e2e/strip/a.spec.ts:10:1 › tên (1 lần) (1.5s)',
      'e2e-web (3/3)\tUNKNOWN STEP\t2027-01-01T03:09:12.1Z   \x1b[32m✓\x1b[39m   2 [chromium] › tests/e2e/strip/a.spec.ts:20:1 › b (500ms)',
      'e2e-web (3/3)\tUNKNOWN STEP\t2027-01-01T03:09:12.1Z   ✘    3 [chromium] › tests/e2e/strip/a.spec.ts:30:1 › c (30.0s)',
      'e2e-electron (2/3)\tx\t2027-01-01T03:09:12.1Z   ✓    1 [chromium] › tests/e2e/electron/x.spec.ts:1:1 › d (1.1m)',
      'e2e-electron-macos\tx\t2027-01-01T03:09:12.1Z   ✓    1 [chromium] › tests/e2e/electron/y.spec.ts:1:1 › e (9.0s)',
    ].join('\n');
    expect(readLog(log)).toEqual({ web: { 'strip/a.spec.ts': 2 }, electron: { 'electron/x.spec.ts': 66 } });
  });
  it('gộp: số mới thay số cũ, spec không có trong log giữ số cũ, spec đã xoá thì bỏ', () => {
    expect(merge({ web: { a: 1, gone: 2, keep: 3 }, electron: {} }, { web: { a: 9.26 }, electron: { e: 1 } }, (f: string) => f !== 'gone'))
      .toEqual({ web: { a: 9.3, keep: 3 }, electron: { e: 1 } });
  });
});
