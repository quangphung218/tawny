// @vitest-environment node
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  APP_ID, bundleOf, canSelfUpdate, cleanupAfterInstall, downloadZip, extractAndCheck, githubBase, installArgv, pickZip, sideNames, zipUrl,
  type FeedFile, type Run,
} from '../../electron/mac-update';
import { UpdateError } from '../../electron/update-policy';

/* Bộ cài macOS (#198): electron/mac-update.ts. Script cài chạy thật bằng /bin/sh trên thư mục tạm (Linux CI cũng chạy:
   codesign và lệnh mở app là tham số, test thay bằng true/false/script ghi file). Phần cần ditto, codesign, plutil thật chỉ chạy
   trên macOS. */
const ROOT = path.resolve(import.meta.dirname, '../..');
let dir: string;
beforeEach(() => { dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'tawny-mac-update-'))); });
afterEach(() => {
  // Thư mục chmod 555 trong test: trả quyền trước khi xoá
  try { execFileSync('chmod', ['-R', 'u+w', dir]); } catch { /* đã xoá */ }
  rmSync(dir, { recursive: true, force: true });
});

const sha512 = (b: Buffer) => createHash('sha512').update(b).digest('base64');
/** Response giả: body là các khúc bytes; fail: ném lỗi sau khúc thứ n */
function response(chunks: Buffer[], o: { status?: number; url?: string; failAfter?: number; length?: number } = {}): Response {
  let i = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(ctrl) {
      if (o.failAfter !== undefined && i === o.failAfter) { ctrl.error(new Error('net::ERR_CONNECTION_RESET')); return; }
      if (i < chunks.length) ctrl.enqueue(new Uint8Array(chunks[i++])); else ctrl.close();
    },
  });
  const r = new Response(body, { status: o.status ?? 200, headers: o.length ? { 'content-length': String(o.length) } : {} });
  Object.defineProperty(r, 'url', { value: o.url ?? 'https://objects.githubusercontent.com/x' });
  return r;
}
const ZIP = Buffer.from('PK fake zip bytes '.repeat(1000));
const FILE: FeedFile = { url: 'Tawny-0.2.0-mac-arm64.zip', sha512: sha512(ZIP), size: ZIP.length };
const halves = [ZIP.subarray(0, 9000), ZIP.subarray(9000)];

describe('appId và đường dẫn', () => {
  it('APP_ID khớp appId trong electron-builder.yml', () => {
    expect(readFileSync(path.join(ROOT, 'electron-builder.yml'), 'utf8')).toMatch(new RegExp(`^appId: ${APP_ID.replace(/\./g, '\\.')}$`, 'm'));
  });
  it('bundleOf: chỉ nhận <X>.app/Contents/MacOS/<bin>', () => {
    expect(bundleOf('/Applications/Tawny.app/Contents/MacOS/Tawny')).toBe('/Applications/Tawny.app');
    expect(bundleOf('/Users/a/Apps/Tawny 2.app/Contents/MacOS/Tawny')).toBe('/Users/a/Apps/Tawny 2.app');
    expect(bundleOf('/usr/lib/node_modules/electron/dist/electron')).toBeNull();
    expect(bundleOf('/Applications/Tawny.app/Contents/Frameworks/Helper')).toBeNull();
  });
  it('canSelfUpdate: App Translocation, thư mục chỉ đọc (DMG), không phải bundle thì không tự thay', () => {
    const ok = () => {};
    expect(canSelfUpdate('/Applications/Tawny.app/Contents/MacOS/Tawny', ok)).toEqual({ ok: true, bundle: '/Applications/Tawny.app' });
    expect(canSelfUpdate('/private/var/folders/x/T/AppTranslocation/ABC/d/Tawny.app/Contents/MacOS/Tawny', ok)).toEqual({ ok: false, reason: 'translocated' });
    const ro = (p: string) => { if (p.startsWith('/Volumes/Tawny')) throw Object.assign(new Error('EROFS'), { code: 'EROFS' }); };
    expect(canSelfUpdate('/Volumes/Tawny 0.2.2/Tawny.app/Contents/MacOS/Tawny', ro)).toEqual({ ok: false, reason: 'read-only' });
    expect(canSelfUpdate('/opt/tawny/tawny', ok)).toEqual({ ok: false, reason: 'not-bundle' });
  });
  it.runIf(process.getuid?.() !== 0)('canSelfUpdate với quyền thật: thư mục cha 555 thì không tự thay', () => {
    const apps = path.join(dir, 'Apps'); mkdirSync(path.join(apps, 'Tawny.app', 'Contents', 'MacOS'), { recursive: true });
    const exec = path.join(apps, 'Tawny.app', 'Contents', 'MacOS', 'Tawny');
    expect(canSelfUpdate(exec).ok).toBe(true);
    chmodSync(apps, 0o555);
    expect(canSelfUpdate(exec)).toEqual({ ok: false, reason: 'read-only' });
  });
  it('pickZip: chỉ tên file zip trần (không đường dẫn, URL, file ẩn), có sha512; ưu tiên kiến trúc máy', () => {
    const f = (url: string, extra: object = {}) => ({ url, sha512: 'abc', size: 10, ...extra });
    expect(pickZip([f('Tawny-0.2.0-mac-arm64.dmg'), f('Tawny-0.2.0-mac-arm64.zip')], 'arm64')?.url).toBe('Tawny-0.2.0-mac-arm64.zip');
    expect(pickZip([f('Tawny-0.2.0-mac-x64.zip'), f('Tawny-0.2.0-mac-arm64.zip')], 'arm64')?.url).toBe('Tawny-0.2.0-mac-arm64.zip');
    for (const bad of ['../evil.zip', 'https://evil.example/Tawny.zip', 'a/b.zip', '.hidden.zip', 'Tawny.zip?x=1', 'Tawny.dmg']) expect(pickZip([f(bad)], 'arm64'), bad).toBeNull();
    expect(pickZip([f('Tawny.zip', { sha512: '' })], 'arm64')).toBeNull();
    expect(pickZip([f('Tawny.zip', { size: -1 })], 'arm64')).toBeNull();
    expect(pickZip(null, 'arm64')).toBeNull();
  });
  it('URL tải: thư mục release của tag v<version> trên GitHub', () => {
    expect(zipUrl(githubBase('quangphung218', 'tawny', '0.3.0'), 'Tawny-0.3.0-mac-arm64.zip')).toBe('https://github.com/quangphung218/tawny/releases/download/v0.3.0/Tawny-0.3.0-mac-arm64.zip');
  });
});

describe('downloadZip: tải và kiểm sha512, size', () => {
  const dest = () => path.join(dir, 'w', FILE.url);
  const left = () => readdirSync(path.join(dir, 'w'));
  it('đúng: ghi file, báo % tăng dần tới 100, không còn .part', async () => {
    const pct: number[] = [];
    await downloadZip({ url: 'https://x/z.zip', dest: dest(), file: FILE, fetch: async () => response(halves), onPercent: p => pct.push(p), freeBytes: () => 1e12 });
    expect(readFileSync(dest())).toEqual(ZIP);
    expect(pct.at(-1)).toBe(100);
    expect(pct[0]).toBeGreaterThan(0);
    expect(left()).toEqual([FILE.url]);
  });
  it('sha512 sai: lỗi verify, không để lại file nào', async () => {
    const bad = Buffer.from(ZIP); bad[5] ^= 1;
    await expect(downloadZip({ url: 'https://x', dest: dest(), file: FILE, fetch: async () => response([bad]), onPercent: () => {}, freeBytes: () => 1e12 }))
      .rejects.toMatchObject({ kind: 'verify' });
    expect(left()).toEqual([]);
  });
  it('dài hơn size đã báo: dừng, lỗi verify', async () => {
    await expect(downloadZip({ url: 'https://x', dest: dest(), file: FILE, fetch: async () => response([ZIP, Buffer.from('extra')]), onPercent: () => {}, freeBytes: () => 1e12 }))
      .rejects.toMatchObject({ kind: 'verify' });
    expect(left()).toEqual([]);
  });
  it('server gửi mãi không dừng: dừng đọc ngay khi vượt size đã báo (không ghi đầy đĩa)', async () => {
    let pulls = 0;
    const body = new ReadableStream<Uint8Array>({ pull(ctrl) { pulls++; ctrl.enqueue(new Uint8Array(4096)); } });
    const r = new Response(body); Object.defineProperty(r, 'url', { value: 'https://x/z' });
    await expect(downloadZip({ url: 'https://x', dest: dest(), file: FILE, fetch: async () => r, onPercent: () => {}, freeBytes: () => 1e12 }))
      .rejects.toMatchObject({ kind: 'verify', message: 'larger than announced' });
    expect(pulls).toBeLessThan(Math.ceil(ZIP.length / 4096) + 5);
    expect(left()).toEqual([]);
  });
  it('server ngừng gửi giữa chừng (#198 review): sau stallMs báo lỗi network stalled để hiện Retry, không để lại .part', async () => {
    let sent = false;
    const body = new ReadableStream<Uint8Array>({ pull(ctrl) { if (!sent) { sent = true; ctrl.enqueue(new Uint8Array(halves[0])); } return new Promise(() => {}); } });
    const r = new Response(body); Object.defineProperty(r, 'url', { value: 'https://x/z' });
    await expect(downloadZip({ url: 'https://x', dest: dest(), file: FILE, fetch: async () => r, onPercent: () => {}, freeBytes: () => 1e12, stallMs: 50 }))
      .rejects.toMatchObject({ kind: 'network', message: 'stalled' });
    expect(left()).toEqual([]);
  });
  it('server không trả phản hồi: sau stallMs báo lỗi network stalled', async () => {
    await expect(downloadZip({ url: 'https://x', dest: dest(), file: FILE, fetch: () => new Promise<Response>(() => {}), onPercent: () => {}, freeBytes: () => 1e12, stallMs: 50 }))
      .rejects.toMatchObject({ kind: 'network', message: 'stalled' });
  });
  it('mạng đứt giữa chừng hay đóng sớm: lỗi network (Retry), không để lại .part', async () => {
    await expect(downloadZip({ url: 'https://x', dest: dest(), file: FILE, fetch: async () => response(halves, { failAfter: 1 }), onPercent: () => {}, freeBytes: () => 1e12 }))
      .rejects.toMatchObject({ kind: 'network' });
    expect(left()).toEqual([]);
    await expect(downloadZip({ url: 'https://x', dest: dest(), file: FILE, fetch: async () => response([halves[0]]), onPercent: () => {}, freeBytes: () => 1e12 }))
      .rejects.toMatchObject({ kind: 'network' });
    expect(left()).toEqual([]);
  });
  it('HTTP 404 hay fetch lỗi: network', async () => {
    await expect(downloadZip({ url: 'https://x', dest: dest(), file: FILE, fetch: async () => response([], { status: 404 }), onPercent: () => {}, freeBytes: () => 1e12 }))
      .rejects.toMatchObject({ kind: 'network' });
    await expect(downloadZip({ url: 'https://x', dest: dest(), file: FILE, fetch: async () => { throw new Error('ENOTFOUND'); }, onPercent: () => {}, freeBytes: () => 1e12 }))
      .rejects.toMatchObject({ kind: 'network' });
  });
  it('chuyển hướng sang http: lỗi verify; feed loopback của e2e (allowHttp) thì nhận', async () => {
    await expect(downloadZip({ url: 'https://x', dest: dest(), file: FILE, fetch: async () => response([ZIP], { url: 'http://evil.example/z.zip' }), onPercent: () => {}, freeBytes: () => 1e12 }))
      .rejects.toMatchObject({ kind: 'verify' });
    await downloadZip({ url: 'http://127.0.0.1:1/z.zip', dest: dest(), file: FILE, fetch: async () => response([ZIP], { url: 'http://127.0.0.1:1/z.zip' }), onPercent: () => {}, freeBytes: () => 1e12, allowHttp: true });
    expect(existsSync(dest())).toBe(true);
  });
  it('không đủ chỗ trống (dưới 3 lần cỡ zip): lỗi disk, không tải', async () => {
    let fetched = false;
    await expect(downloadZip({ url: 'https://x', dest: dest(), file: FILE, fetch: async () => { fetched = true; return response([ZIP]); }, onPercent: () => {}, freeBytes: () => ZIP.length * 2 }))
      .rejects.toMatchObject({ kind: 'disk' });
    expect(fetched).toBe(false);
  });
  it('hết chỗ lúc ghi (ENOSPC): lỗi disk, xoá .part', async () => {
    const openFile = async (p: string) => {
      writeFileSync(p, 'partial');
      return { write: async () => { throw Object.assign(new Error('no space'), { code: 'ENOSPC' }); }, close: async () => {} };
    };
    await expect(downloadZip({ url: 'https://x', dest: dest(), file: FILE, fetch: async () => response(halves), onPercent: () => {}, freeBytes: () => 1e12, openFile }))
      .rejects.toMatchObject({ kind: 'disk' });
    expect(left()).toEqual([]);
  });
  it('.part còn sót hay symlink đặt sẵn ở chỗ .part: xoá chính nó (không theo link) rồi tải', async () => {
    mkdirSync(path.join(dir, 'w'));
    const victim = path.join(dir, 'victim'); writeFileSync(victim, 'keep');
    symlinkSync(victim, dest() + '.part');
    await downloadZip({ url: 'https://x', dest: dest(), file: FILE, fetch: async () => response([ZIP]), onPercent: () => {}, freeBytes: () => 1e12 });
    expect(readFileSync(victim, 'utf8')).toBe('keep');
    expect(readFileSync(dest())).toEqual(ZIP);
  });
});

describe('extractAndCheck: giải nén và kiểm bundle', () => {
  /** run giả: ditto tạo các bundle trong `apps`; codesign và plutil trả theo bảng */
  function fakeRun(o: { apps?: readonly string[]; codesign?: boolean; id?: string; version?: string; symlink?: boolean } = {}): Run {
    return async (cmd, args) => {
      if (cmd.endsWith('ditto')) {
        const out = args[3];
        for (const a of o.apps ?? ['Tawny.app']) {
          if (o.symlink) { symlinkSync(dir, path.join(out, a)); continue; }
          mkdirSync(path.join(out, a, 'Contents'), { recursive: true });
        }
        return '';
      }
      if (cmd.endsWith('codesign')) { if (o.codesign === false) throw new Error('invalid signature'); return ''; }
      if (cmd.endsWith('plutil')) return (args[1] === 'CFBundleIdentifier' ? o.id ?? APP_ID : o.version ?? '0.2.0') + '\n';
      throw new Error(`unexpected ${cmd}`);
    };
  }
  const go = (run: Run) => extractAndCheck({ zip: path.join(dir, 'z.zip'), stagedDir: path.join(dir, 'staged'), version: '0.2.0', run, freeBytes: () => 1e12 });
  it('đúng: trả đường dẫn bundle', async () => {
    expect(await go(fakeRun())).toBe(path.join(dir, 'staged', 'Tawny.app'));
  });
  it.each([
    ['codesign hỏng', { codesign: false }],
    ['bundle id khác', { id: 'com.evil.app' }],
    ['phiên bản khác phiên bản đã báo', { version: '0.1.9' }],
    ['hai bundle', { apps: ['Tawny.app', 'Other.app'] }],
    ['không phải .app', { apps: ['Tawny'] }],
    ['bundle là symlink', { symlink: true }],
  ] as const)('%s: lỗi verify', async (_n, o) => {
    await expect(go(fakeRun(o))).rejects.toMatchObject({ kind: 'verify' });
  });
  it('ditto lỗi khi gần hết chỗ: disk; còn chỗ: verify (zip hỏng)', async () => {
    const run: Run = async () => { throw new Error('ditto: Couldn\'t read PKZip signature'); };
    await expect(extractAndCheck({ zip: 'z', stagedDir: path.join(dir, 's'), version: '0.2.0', run, freeBytes: () => 1000 })).rejects.toMatchObject({ kind: 'disk' });
    await expect(extractAndCheck({ zip: 'z', stagedDir: path.join(dir, 's'), version: '0.2.0', run, freeBytes: () => 1e12 })).rejects.toMatchObject({ kind: 'verify' });
  });
  it.runIf(process.platform === 'darwin')('macOS thật: zip của bundle ký ad-hoc qua được ditto, codesign, plutil; sửa một byte sau khi ký thì hỏng', async () => {
    const app = fakeApp(path.join(dir, 'src'), '0.2.0');
    const zip = path.join(dir, 'z.zip');
    execFileSync('/usr/bin/ditto', ['-c', '-k', '--keepParent', app, zip]);
    expect(await extractAndCheck({ zip, stagedDir: path.join(dir, 'staged'), version: '0.2.0' })).toBe(path.join(dir, 'staged', 'Tawny.app'));
    await expect(extractAndCheck({ zip, stagedDir: path.join(dir, 'staged'), version: '0.3.0' })).rejects.toMatchObject({ kind: 'verify' });
    writeFileSync(path.join(app, 'Contents', 'Resources', 'data.txt'), 'tampered');
    rmSync(zip); execFileSync('/usr/bin/ditto', ['-c', '-k', '--keepParent', app, zip]);
    await expect(extractAndCheck({ zip, stagedDir: path.join(dir, 'staged'), version: '0.2.0' })).rejects.toMatchObject({ kind: 'verify', message: expect.stringContaining('codesign') });
  });
});

/** Bundle giả ký ad-hoc (chỉ macOS) */
function fakeApp(parent: string, version: string, id = APP_ID) {
  const app = path.join(parent, 'Tawny.app');
  mkdirSync(path.join(app, 'Contents', 'MacOS'), { recursive: true });
  mkdirSync(path.join(app, 'Contents', 'Resources'), { recursive: true });
  writeFileSync(path.join(app, 'Contents', 'Info.plist'), `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>CFBundleIdentifier</key><string>${id}</string><key>CFBundleShortVersionString</key><string>${version}</string>
<key>CFBundleExecutable</key><string>Tawny</string><key>CFBundlePackageType</key><string>APPL</string></dict></plist>`);
  writeFileSync(path.join(app, 'Contents', 'MacOS', 'Tawny'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  writeFileSync(path.join(app, 'Contents', 'Resources', 'data.txt'), 'v' + version);
  execFileSync('/usr/bin/codesign', ['-s', '-', '--force', app]);
  return app;
}

describe('script cài (INSTALL_SCRIPT, /bin/sh thật)', () => {
  /** Dựng Apps/Tawny.app (bản cũ), work/staged/Tawny.app (bản mới), lệnh mở app ghi lại lần gọi */
  function scene() {
    const apps = path.join(dir, 'Apps'); const target = path.join(apps, 'Tawny.app');
    const work = path.join(dir, 'work'); const staged = path.join(work, 'staged', 'Tawny.app');
    for (const [b, v] of [[target, 'old'], [staged, 'new']] as const) { mkdirSync(path.join(b, 'Contents'), { recursive: true }); writeFileSync(path.join(b, 'Contents', 'v'), v); }
    const opened = path.join(dir, 'opened');
    const opener = (writeStarted: boolean) => {
      const f = path.join(dir, `open-${writeStarted}.sh`);
      writeFileSync(f, `#!/bin/sh\necho "$(cat "$1/Contents/v")" >> "${opened}"\n${writeStarted ? `echo 0.2.0 > "${work}/started"\n` : ''}exit 0\n`, { mode: 0o755 });
      return f;
    };
    const version = () => readFileSync(path.join(target, 'Contents', 'v'), 'utf8');
    const result = () => readFileSync(path.join(work, 'result'), 'utf8').trim();
    const openedList = () => existsSync(opened) ? readFileSync(opened, 'utf8').trim().split('\n') : [];
    return { apps, target, work, staged, opener, version, result, openedList, side: sideNames(target) };
  }
  /** Chạy script, chờ thoát; trả mã thoát */
  function run(args: Parameters<typeof installArgv>[0], o: { signal?: { after: number; sig: NodeJS.Signals } } = {}) {
    return new Promise<number | null>((resolve) => {
      const child = spawn('/bin/sh', installArgv(args), { stdio: 'ignore' });
      if (o.signal) setTimeout(() => child.kill(o.signal!.sig), o.signal.after);
      child.on('exit', code => resolve(code));
    });
  }
  /** pid đã thoát */
  const gonePid = () => { const c = spawn('/bin/sh', ['-c', 'exit 0']); const pid = c.pid!; return new Promise<number>(r => c.on('exit', () => r(pid))); };
  const base = (s: ReturnType<typeof scene>, pid: number, over: Partial<Parameters<typeof installArgv>[0]> = {}) =>
    ({ pid, bundle: s.target, staged: s.staged, work: s.work, relaunch: false, version: '0.2.0', codesign: 'true', opener: s.opener(true), launchWait: 1, pidWait: 2, ...over });

  it('cài lúc thoát (không mở lại): bản mới vào đúng chỗ, bản cũ giữ ở .tawny-old tới khi bản mới chạy, không còn khoá', async () => {
    const s = scene();
    await run(base(s, await gonePid()));
    expect(s.version()).toBe('new');
    expect(s.result()).toBe('ok:0.2.0');
    expect(readFileSync(path.join(s.side.old, 'Contents', 'v'), 'utf8')).toBe('old');
    expect(existsSync(s.staged)).toBe(false);
    expect(existsSync(s.side.fresh)).toBe(false);
    expect(existsSync(path.join(s.work, 'install.lock'))).toBe(false);
    expect(s.openedList()).toEqual([]);
  });
  it('Restart to update: mở bản mới; bản mới ghi started thì script xoá bản cũ', async () => {
    const s = scene();
    await run(base(s, await gonePid(), { relaunch: true }));
    expect(s.version()).toBe('new');
    expect(s.openedList()).toEqual(['new']);
    expect(existsSync(s.side.old)).toBe(false);
  });
  it('bản mới không chạy lên (thoát ngay, không ghi started): trả bản cũ về và mở bản cũ', async () => {
    const s = scene();
    await run(base(s, await gonePid(), { relaunch: true, opener: s.opener(false) }));
    expect(s.version()).toBe('old');
    expect(s.result()).toBe('rollback:launch:0.2.0');
    expect(s.openedList()).toEqual(['new', 'old']);
    expect(existsSync(s.side.old)).toBe(false);
    expect(existsSync(s.side.fresh)).toBe(false);
  });
  it('lệnh mở bản mới lỗi: trả bản cũ về', async () => {
    const s = scene();
    await run(base(s, await gonePid(), { relaunch: true, opener: 'false' }));
    expect(s.version()).toBe('old');
    expect(s.result()).toBe('rollback:launch:0.2.0');
  });
  it('codesign của bản đã đặt vào chỗ hỏng: trả bản cũ về, xoá bản mới', async () => {
    const s = scene();
    await run(base(s, await gonePid(), { codesign: 'false', relaunch: true }));
    expect(s.version()).toBe('old');
    expect(s.result()).toBe('rollback:codesign:0.2.0');
    expect(existsSync(s.side.old)).toBe(false);
    expect(existsSync(s.side.fresh)).toBe(false);
    // Mở lại bản cũ cho người dùng
    expect(s.openedList()).toEqual(['old']);
  });
  it.runIf(process.getuid?.() !== 0)('không chuyển được bản mới ra cạnh bundle: không đụng bản cũ', async () => {
    const s = scene();
    chmodSync(path.dirname(s.staged), 0o555);
    await run(base(s, await gonePid()));
    expect(s.version()).toBe('old');
    expect(s.result()).toBe('rollback:stage:0.2.0');
    expect(existsSync(s.side.old)).toBe(false);
  });
  it.runIf(process.getuid?.() !== 0)('không đổi tên được bản cũ (thư mục chỉ đọc): không đụng gì', async () => {
    const s = scene();
    // Chuyển bản mới ra cạnh bundle cần ghi vào Apps; chặn ngay sau bước đó bằng cách đặt Apps chỉ đọc trước: script dừng ở stage
    chmodSync(s.apps, 0o555);
    await run(base(s, await gonePid()));
    expect(s.version()).toBe('old');
    expect(s.result()).toMatch(/^rollback:(stage|move-old):0\.2\.0$/);
  });
  it('không có bản mới (staged) hay đích: bỏ, không đổi gì', async () => {
    const s = scene();
    rmSync(s.staged, { recursive: true });
    await run(base(s, await gonePid()));
    expect(s.version()).toBe('old');
    expect(s.result()).toBe('skip:no-staged');
  });
  it('app cũ chưa thoát sau hạn chờ: bỏ, không đổi gì', async () => {
    const s = scene();
    const sleeper = spawn('sleep', ['30']);
    try {
      await run(base(s, sleeper.pid!, { pidWait: 1 }));
      expect(s.version()).toBe('old');
      expect(s.result()).toBe('skip:still-running');
    } finally { sleeper.kill(); }
  });
  it('nhận TERM lúc đang chờ app cũ thoát (tắt máy, đăng xuất): thoát, không đổi gì', async () => {
    const s = scene();
    const sleeper = spawn('sleep', ['30']);
    try {
      await run(base(s, sleeper.pid!, { pidWait: 20 }), { signal: { after: 500, sig: 'SIGTERM' } });
      expect(s.version()).toBe('old');
      expect(s.result()).toBe('skip:signal');
      expect(existsSync(path.join(s.work, 'install.lock'))).toBe(false);
    } finally { sleeper.kill(); }
  });
  it('hai bản script chạy cùng lúc (will-quit phát hai lần): chỉ một bản cài, bản cũ không mất', async () => {
    const s = scene();
    const sleeper = spawn('sleep', ['1']);
    const a = run(base(s, sleeper.pid!));
    await new Promise(r => setTimeout(r, 300));
    const b = run(base(s, sleeper.pid!));
    await Promise.all([a, b]);
    expect(s.version()).toBe('new');
    expect(s.result()).toBe('ok:0.2.0');
    expect(readFileSync(path.join(s.side.old, 'Contents', 'v'), 'utf8')).toBe('old');
    expect(readFileSync(path.join(s.work, 'install.log'), 'utf8')).toContain('another install is running');
  });
  it('khoá của script đã chết (pid không còn): lấy lại khoá và cài', async () => {
    const s = scene();
    mkdirSync(path.join(s.work, 'install.lock'));
    writeFileSync(path.join(s.work, 'install.lock', 'pid'), String(await gonePid()));
    await run(base(s, await gonePid()));
    expect(s.result()).toBe('ok:0.2.0');
  });
  it('.tawny-old và .tawny-new có sẵn là symlink tới thư mục khác: xoá link, không đụng thư mục kia, không chuyển bundle vào trong nó', async () => {
    const s = scene();
    const victim = path.join(dir, 'victim'); mkdirSync(victim); writeFileSync(path.join(victim, 'keep'), 'x');
    symlinkSync(victim, s.side.old); symlinkSync(victim, s.side.fresh);
    await run(base(s, await gonePid()));
    expect(s.version()).toBe('new');
    expect(readdirSync(victim)).toEqual(['keep']);
    expect(lstatSync(s.side.old).isSymbolicLink()).toBe(false);
  });
  it.runIf(process.getuid?.() !== 0)('.tawny-old có sẵn mà không xoá được (quyền): dừng, không chuyển bundle vào trong nó', async () => {
    const s = scene();
    const locked = path.join(s.side.old, 'locked'); mkdirSync(locked, { recursive: true }); writeFileSync(path.join(locked, 'f'), 'x');
    chmodSync(locked, 0o555);
    await run(base(s, await gonePid()));
    expect(s.result()).toBe('skip:side-path');
    expect(s.version()).toBe('old');
    expect(existsSync(path.join(s.side.old, 'Tawny.app'))).toBe(false);
    expect(existsSync(s.staged)).toBe(true);
  });
  it('đường dẫn có dấu cách và ngoặc (người dùng đổi tên app)', async () => {
    const s = scene();
    const odd = path.join(s.apps, 'Tawny (2) copy.app');
    execFileSync('mv', [s.target, odd]);
    await run(base(s, await gonePid(), { bundle: odd, relaunch: true, opener: s.opener(false) }));
    // Không ghi started, không có tiến trình chạy từ bundle: quay lại đúng bundle đó
    expect(readFileSync(path.join(odd, 'Contents', 'v'), 'utf8')).toBe('old');
    expect(s.result()).toBe('rollback:launch:0.2.0');
  });
});

describe('cleanupAfterInstall: lúc mở app sau khi cài', () => {
  function scene(result?: string) {
    const work = path.join(dir, 'work'); mkdirSync(path.join(work, 'staged', 'Tawny.app'), { recursive: true });
    const bundle = path.join(dir, 'Apps', 'Tawny.app'); mkdirSync(bundle, { recursive: true });
    const side = sideNames(bundle);
    mkdirSync(side.old); mkdirSync(side.fresh);
    writeFileSync(path.join(work, 'Tawny-0.2.0-mac-arm64.zip.part'), 'x');
    if (result) writeFileSync(path.join(work, 'result'), result + '\n');
    return { work, bundle, side };
  }
  it('ghi started, xoá bản cũ, bản dở và file tạm; không đụng bundle đang chạy', () => {
    const s = scene('ok:0.2.0');
    expect(cleanupAfterInstall({ work: s.work, bundle: s.bundle, version: '0.2.0' })).toEqual({});
    expect(existsSync(s.side.old) || existsSync(s.side.fresh)).toBe(false);
    expect(existsSync(s.bundle)).toBe(true);
    expect(readdirSync(s.work)).toEqual([]);
  });
  it('lần cài trước quay lại: trả phiên bản đó', () => {
    const s = scene('rollback:codesign:0.3.0');
    expect(cleanupAfterInstall({ work: s.work, bundle: s.bundle, version: '0.2.0' })).toEqual({ rolledBack: '0.3.0' });
    expect(existsSync(path.join(s.work, 'result'))).toBe(false);
  });
  it('script cài còn chạy (khoá có pid sống): chỉ ghi started, không dọn gì', () => {
    const s = scene('ok:0.2.0');
    mkdirSync(path.join(s.work, 'install.lock')); writeFileSync(path.join(s.work, 'install.lock', 'pid'), String(process.pid));
    expect(cleanupAfterInstall({ work: s.work, bundle: s.bundle, version: '0.2.0' })).toEqual({});
    expect(readFileSync(path.join(s.work, 'started'), 'utf8').trim()).toBe('0.2.0');
    expect(existsSync(s.side.old)).toBe(true);
    expect(existsSync(path.join(s.work, 'result'))).toBe(true);
  });
  it('bản cũ là symlink: chỉ xoá link', () => {
    const s = scene();
    rmSync(s.side.old, { recursive: true });
    const victim = path.join(dir, 'victim'); mkdirSync(victim); writeFileSync(path.join(victim, 'keep'), 'x');
    symlinkSync(victim, s.side.old);
    cleanupAfterInstall({ work: s.work, bundle: s.bundle, version: '0.2.0' });
    expect(readdirSync(victim)).toEqual(['keep']);
    expect(existsSync(s.side.old)).toBe(false);
  });
  it('chưa cài lần nào (không có thư mục làm việc): không tạo gì', () => {
    expect(cleanupAfterInstall({ work: path.join(dir, 'none'), bundle: null, version: '0.2.0' })).toEqual({});
    expect(existsSync(path.join(dir, 'none'))).toBe(false);
  });
});

it('UpdateError giữ lý do', () => { expect(new UpdateError('disk', 'x').kind).toBe('disk'); });
