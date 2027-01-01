// @vitest-environment node
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/* Nối dây cập nhật ở tiến trình chính (review #111): electron/updater.ts đặt cờ cho electron-updater và chặn khởi động lại
   khi đang ghi; electron/main.ts truyền trạng thái ghi thật (trayRecording) vào updater và phím tắt toàn cục.
   electron và electron-updater đều giả; bản đóng gói giả bằng app.isPackaged và app-update.yml trong thư mục tạm. */

const h = vi.hoisted(() => ({
  handlers: new Map<string, (e: unknown, op: unknown, arg?: unknown) => unknown>(),
  userData: '',
  au: null as null | Record<string, any>,
  appOn: [] as [string, (...a: unknown[]) => void][],
  fetch: null as null | ((url: string) => Promise<Response>),
  quit: null as null | (() => void),
}));
vi.mock('electron', () => ({
  app: { isPackaged: true, getVersion: () => '0.1.0', getPath: () => h.userData, on: (ev: string, fn: (...a: unknown[]) => void) => { h.appOn.push([ev, fn]); }, quit: () => h.quit?.() },
  ipcMain: { handle: (ch: string, fn: (e: unknown, op: unknown, arg?: unknown) => unknown) => { h.handlers.set(ch, fn); } },
  shell: { openExternal: vi.fn() },
  net: { fetch: (url: string) => h.fetch!(url) },
  powerMonitor: { on: vi.fn() },
}));
vi.mock('electron-updater', () => ({ default: { get autoUpdater() { return h.au; } } }));

const ROOT = path.resolve(import.meta.dirname, '../..');
const realPlatform = process.platform;
const realResources = (process as any).resourcesPath;
const realExec = process.execPath;
let dir: string;

function fakeAutoUpdater() {
  const listeners = new Map<string, Set<(...a: unknown[]) => void>>();
  const au = {
    autoDownload: true, autoInstallOnAppQuit: false, allowDowngrade: true, allowPrerelease: true, logger: console as unknown,
    listeners,
    on: vi.fn((ev: string, fn: (...a: unknown[]) => void) => { if (!listeners.has(ev)) listeners.set(ev, new Set()); listeners.get(ev)!.add(fn); }),
    removeListener: vi.fn((ev: string, fn: (...a: unknown[]) => void) => { listeners.get(ev)?.delete(fn); }),
    checkForUpdates: vi.fn(async () => ({ updateInfo: { version: '0.2.0', files: [{ url: 'Tawny-0.2.0-mac-arm64.zip', sha512: 'x', size: 10 }] } })),
    // electron-updater phát download-progress trong lúc tải
    downloadUpdate: vi.fn(async () => { for (const p of [10.5, 60, 100]) for (const fn of listeners.get('download-progress') || []) fn({ percent: p }); }),
    quitAndInstall: vi.fn(),
  };
  return au;
}

/** Gọi setupUpdater như main.ts, chờ phần nạp electron-updater chạy xong, trả hàm gọi IPC tawny:updates */
async function start(recording: () => boolean, states: unknown[] = [], unsaved = () => false, saving = () => false) {
  const { setupUpdater } = await import('../../electron/updater');
  const win = { isDestroyed: () => false, webContents: { send: (_ch: string, s: unknown) => { states.push(s); } } };
  setupUpdater({ isAppUrl: () => true, recording, unsaved, saving, window: () => win as any });
  await vi.waitFor(() => expect(h.au!.on).toHaveBeenCalled());
  const handler = h.handlers.get('tawny:updates')!;
  return (op: string, arg?: unknown) => handler({ senderFrame: { url: 'app://tawny/' } }, op, arg);
}

beforeEach(() => {
  vi.resetModules();
  h.handlers.clear();
  h.au = fakeAutoUpdater();
  h.appOn = [];
  h.fetch = async () => { throw new Error('net::ERR_INTERNET_DISCONNECTED'); };
  h.quit = null;
  dir = mkdtempSync(path.join(tmpdir(), 'tawny-updater-test-'));
  h.userData = dir;
  writeFileSync(path.join(dir, 'app-update.yml'), 'provider: github\n');
  (process as any).resourcesPath = dir;
  // Windows: chế độ install (tải nền, hỏi khởi động lại), là chế độ có nút Restart to update
  Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });
});
afterEach(() => {
  Object.defineProperty(process, 'platform', { value: realPlatform, configurable: true });
  Object.defineProperty(process, 'execPath', { value: realExec, configurable: true, writable: true });
  (process as any).resourcesPath = realResources;
  rmSync(dir, { recursive: true, force: true });
});

describe('setupUpdater: cờ của electron-updater', () => {
  it('không tự tải (autoDownload false), không nhận bản thấp hơn (allowDowngrade false), không nhận prerelease', async () => {
    await start(() => false);
    expect(h.au).toMatchObject({ autoDownload: false, allowDowngrade: false, allowPrerelease: false, autoInstallOnAppQuit: true, logger: null });
  });
  it('tải chỉ khi controller gọi (sau khi kiểm thấy bản mới hơn)', async () => {
    const ipc = await start(() => false);
    expect(h.au!.downloadUpdate).not.toHaveBeenCalled();
    expect(await ipc('check')).toMatchObject({ status: 'ready', version: '0.2.0', mode: 'install' });
    expect(h.au!.downloadUpdate).toHaveBeenCalledTimes(1);
  });
  it('installsAtQuit: chỉ đúng khi electron-updater đã tải xong, vì nó cài ngay trong sự kiện quit (#137)', async () => {
    const ipc = await start(() => false); const { installsAtQuit } = await import('../../electron/updater');
    expect(installsAtQuit()).toBe(false);
    h.au!.downloadUpdate.mockRejectedValueOnce(new Error('net')); await ipc('check'); expect(installsAtQuit()).toBe(false);
    await ipc('check'); expect(installsAtQuit()).toBe(true);
  });
});

describe('setupUpdater: % tải trên Windows, AppImage (#198)', () => {
  it('nghe download-progress lúc tải, gửi % nguyên cho renderer, gỡ listener khi xong', async () => {
    const states: any[] = [];
    const ipc = await start(() => false, states);
    await ipc('check');
    expect(states.filter(s => s.status === 'downloading').map(s => s.progress)).toEqual([undefined, 10, 60, 100]);
    expect(h.au!.listeners.get('download-progress')?.size ?? 0).toBe(0);
    expect(h.au!.removeListener).toHaveBeenCalledWith('download-progress', expect.any(Function));
  });
});

describe('setupUpdater: macOS (#198)', () => {
  /** Bundle giả trong thư mục tạm; process.execPath trỏ vào file chạy của nó */
  function macBundle(writable = true) {
    const apps = path.join(dir, 'Applications');
    const bin = path.join(apps, 'Tawny.app', 'Contents', 'MacOS');
    mkdirSync(bin, { recursive: true });
    writeFileSync(path.join(bin, 'Tawny'), '');
    Object.defineProperty(process, 'execPath', { value: path.join(bin, 'Tawny'), configurable: true, writable: true });
    Object.defineProperty(process, 'platform', { value: 'darwin', configurable: true });
    if (!writable) chmodSync(apps, 0o555);
    return apps;
  }
  it('app thay được bundle: mode install, không dùng Squirrel.Mac (không autoInstallOnAppQuit, downloadUpdate, quitAndInstall)', async () => {
    macBundle();
    const states: any[] = [];
    const ipc = await start(() => false, states);
    expect(h.au!.autoInstallOnAppQuit).toBe(false);
    // Mạng lỗi lúc tải (latest-mac.yml): lỗi network kèm phiên bản, có Release page
    expect(await ipc('check')).toMatchObject({ mode: 'install', status: 'error', version: '0.2.0', error: 'network' });
    expect(h.au!.downloadUpdate).not.toHaveBeenCalled();
    expect(await ipc('restart')).toBe('not-ready');
    expect(h.au!.quitAndInstall).not.toHaveBeenCalled();
    expect(await ipc('download')).toBe(true);
    // Cài lúc thoát qua will-quit
    expect(h.appOn.some(([ev]) => ev === 'will-quit')).toBe(true);
  });
  it('tải latest-mac.yml rồi .sig từ release trên GitHub (https, tag v<version>); release không có .sig: lỗi signature, không tải zip', async () => {
    macBundle();
    const urls: string[] = [];
    h.fetch = async url => { urls.push(url); return url.endsWith('/latest-mac.yml') ? new Response('version: 0.2.0\nfiles: []\n') : new Response(null, { status: 404 }); };
    const ipc = await start(() => false);
    expect(await ipc('check')).toMatchObject({ mode: 'install', status: 'error', version: '0.2.0', error: 'signature' });
    const base = 'https://github.com/quangphung218/tawny/releases/download/v0.2.0/';
    expect(urls).toEqual([base + 'latest-mac.yml', base + 'latest-mac.yml.sig']);
    // Như chế độ báo: Release page mở trang release
    expect(await ipc('download')).toBe(true);
  });
  it('bản đóng gói bỏ qua TAWNY_UPDATE_PUBKEY: feed ký bằng khoá thử vẫn bị từ chối (signature)', async () => {
    macBundle();
    const { generateKeyPairSync, sign } = await import('node:crypto');
    const k = generateKeyPairSync('ed25519');
    const yml = Buffer.from('version: 0.2.0\nfiles: []\n');
    process.env.TAWNY_UPDATE_PUBKEY = k.publicKey.export({ type: 'spki', format: 'pem' }) as string;
    try {
      h.fetch = async url => new Response(url.endsWith('/latest-mac.yml') ? yml : url.endsWith('.sig') ? sign(null, yml, k.privateKey).toString('base64') : null);
      const ipc = await start(() => false);
      expect(await ipc('check')).toMatchObject({ status: 'error', error: 'signature' });
    } finally { delete process.env.TAWNY_UPDATE_PUBKEY; }
  });
  it.runIf(process.getuid?.() !== 0)('chạy từ thư mục không ghi được (DMG, /Applications của tài khoản thường): chỉ báo, nút Release page', async () => {
    const apps = macBundle(false);
    try {
      const ipc = await start(() => false);
      expect(await ipc('check')).toMatchObject({ mode: 'notify', status: 'available', version: '0.2.0' });
      expect(h.appOn.some(([ev]) => ev === 'will-quit')).toBe(false);
    } finally { chmodSync(apps, 0o755); }
  });
});

describe('setupUpdater: Restart to update', () => {
  it('đang ghi âm: restart trả recording, không gọi quitAndInstall', async () => {
    let recording = true;
    const ipc = await start(() => recording);
    await ipc('check');
    expect(await ipc('restart')).toBe('recording');
    expect(h.au!.quitAndInstall).not.toHaveBeenCalled();
    // Dừng ghi rồi bấm lại: cài, mở lại app sau khi cài
    recording = false;
    expect(await ipc('restart')).toBe('restarting');
    expect(h.au!.quitAndInstall).toHaveBeenCalledWith(false, true);
  });
});

describe('setupUpdater: còn thứ chưa lưu (#405)', () => {
  it('restart trả unsaved, không gọi quitAndInstall; lưu xong thì cài được', async () => {
    let unsaved = true;
    const ipc = await start(() => false, [], () => unsaved);
    await ipc('check');
    expect(await ipc('restart')).toBe('unsaved');
    expect(h.au!.quitAndInstall).not.toHaveBeenCalled();
    unsaved = false;
    expect(await ipc('restart')).toBe('restarting');
  });
  it('bản ghi vừa dừng đang được lưu: trả saving, không gọi quitAndInstall', async () => {
    const ipc = await start(() => false, [], () => true, () => true); await ipc('check');
    expect(await ipc('restart')).toBe('saving'); expect(h.au!.quitAndInstall).not.toHaveBeenCalled();
  });
});

describe('electron/main.ts truyền trạng thái ghi thật', () => {
  const main = readFileSync(path.join(ROOT, 'electron/main.ts'), 'utf8');
  /** Phần cấp ngoài cùng của object trong lời gọi fn({ ... }) đầu tiên: bỏ chữ nằm trong ngoặc lồng, để recording của
      một object con không bị tính là của lời gọi */
  function callArg(src: string, fn: string): string {
    const at = src.indexOf(`${fn}({`);
    expect(at, `${fn}({ không có trong main.ts`).toBeGreaterThan(-1);
    let depth = 0; let out = '';
    for (let i = at + fn.length + 1; i < src.length; i++) {
      const ch = src[i];
      if (ch === '{' || ch === '(' || ch === '[') depth++;
      if (depth === 1) out += ch;
      if ((ch === '}' || ch === ')' || ch === ']') && --depth === 0) return out + ch;
    }
    throw new Error(`không đóng ngoặc ${fn}`);
  }
  it.each(['setupUpdater', 'onShortcutPress'])('%s nhận recording: trayRecording', fn => {
    expect(callArg(main, fn)).toMatch(/\brecording:\s*trayRecording\s*[,}]/);
  });
  it('setupUpdater nhận unsaved: hasUnsaved; renderer mất thì xoá trạng thái (#405)', () => {
    expect(callArg(main, 'setupUpdater')).toMatch(/\bunsaved:\s*hasUnsaved\s*[,}]/);
    expect(callArg(main, 'setupUpdater')).toMatch(/\bsaving:\s*isSaving\s*[,}]/);
    expect(main.slice(main.indexOf('function onRendererGone'))).toMatch(/^[^}]*?[\s\S]{0,900}forgetUnsaved\(\)/);
  });
  it('bộ đọc nguồn nhận cách viết xuống dòng, object lồng', () => {
    const ok = /\brecording:\s*trayRecording\s*[,}]/;
    expect(callArg('setupUpdater({\n  isAppUrl,\n  window: () => { return w; },\n  recording: trayRecording\n});', 'setupUpdater')).toMatch(ok);
    expect(callArg('onShortcutPress({ send: () => { x({ recording: trayRecording }); }, recording: trayRecording })', 'onShortcutPress')).toMatch(ok);
  });
  it('bộ đọc nguồn bắt khi recording bị thay bằng hàm khác', () => {
    expect(callArg('setupUpdater({ isAppUrl, recording: () => false, window: () => w });', 'setupUpdater')).not.toMatch(/\brecording:\s*trayRecording\s*[,}]/);
    expect(callArg('setupUpdater({ isAppUrl, window: () => w });', 'setupUpdater')).not.toMatch(/\brecording:\s*trayRecording\s*[,}]/);
    expect(callArg('onShortcutPress({ send: () => { x({ recording: trayRecording }); }, recording: () => true })', 'onShortcutPress')).not.toMatch(/\brecording:\s*trayRecording\s*[,}]/);
  });
});

describe('createMacInstaller: chạy script cài đúng một lần lúc thoát (#198)', () => {
  /** Feed của release v0.2.0: latest-mac.yml ký bằng khoá thử (sig: '' = không có .sig), zip */
  async function installer(o: { extractFails?: boolean; files?: unknown[]; feedVersion?: string; sig?: 'ok' | 'none' | 'other' } = {}) {
    const { createMacInstaller } = await import('../../electron/updater');
    const { createHash, generateKeyPairSync, sign } = await import('node:crypto');
    const zip = Buffer.from('zip bytes');
    const files = o.files ?? [{ url: 'Tawny-0.2.0-mac-arm64.zip', sha512: createHash('sha512').update(zip).digest('base64'), size: zip.length }];
    const yml = Buffer.from(JSON.stringify({ version: o.feedVersion ?? '0.2.0', files }));
    const k = generateKeyPairSync('ed25519'), other = generateKeyPairSync('ed25519');
    const sig = sign(null, yml, (o.sig === 'other' ? other : k).privateKey).toString('base64');
    const spawned: any[] = [];
    const quit = vi.fn();
    const fetched: string[] = [];
    const m = createMacInstaller({
      bundle: path.join(dir, 'Tawny.app'), work: path.join(dir, 'work'), base: v => `https://github.com/o/r/releases/download/v${v}/`, allowHttp: false,
      fetch: async url => {
        fetched.push(url.replace(/^.*\//, ''));
        const body = url.endsWith('/latest-mac.yml') ? yml : url.endsWith('.sig') ? (o.sig === 'none' ? null : sig) : zip;
        return Object.defineProperty(new Response(body, { status: body === null ? 404 : 200 }), 'url', { value: url });
      },
      quit, spawn: a => { spawned.push(a); }, arch: 'arm64', key: k.publicKey,
      extract: async ({ stagedDir }) => { if (o.extractFails) throw Object.assign(new Error('codesign'), { kind: 'verify' }); return path.join(stagedDir, 'Tawny.app'); },
    });
    return { m, spawned, quit, fetched };
  }
  it('chưa tải xong: thoát không chạy script, Restart không thoát', async () => {
    const { m, spawned, quit } = await installer();
    m.onWillQuit(); m.restart();
    expect(spawned).toEqual([]);
    expect(quit).not.toHaveBeenCalled();
  });
  it('will-quit phát hai lần (listener whisper gọi lại app.quit()): script chạy một lần, không mở lại app', async () => {
    const { m, spawned, fetched } = await installer();
    const reports: unknown[] = [];
    await m.download('0.2.0', r => reports.push(r));
    // latest-mac.yml và chữ ký trước, zip sau
    expect(fetched).toEqual(['latest-mac.yml', 'latest-mac.yml.sig', 'Tawny-0.2.0-mac-arm64.zip']);
    expect(reports.at(-1)).toEqual({ verifying: true });
    m.onWillQuit(); m.onWillQuit();
    expect(spawned).toHaveLength(1);
    expect(spawned[0]).toMatchObject({ pid: process.pid, bundle: path.join(dir, 'Tawny.app'), relaunch: false, version: '0.2.0', staged: path.join(dir, 'work', 'staged', 'Tawny.app') });
    // zip đã giải nén thì xoá
    expect(readdirSync(path.join(dir, 'work')).filter(n => n.endsWith('.zip'))).toEqual([]);
  });
  it('Restart to update: thoát, script mở lại app', async () => {
    const { m, spawned, quit } = await installer();
    await m.download('0.2.0', () => {});
    m.restart();
    expect(quit).toHaveBeenCalledTimes(1);
    m.onWillQuit();
    expect(spawned[0]).toMatchObject({ relaunch: true });
  });
  it('tắt máy hay đăng xuất: không cài lúc thoát', async () => {
    const { m, spawned } = await installer();
    await m.download('0.2.0', () => {});
    m.onShutdown(); m.onWillQuit();
    expect(spawned).toEqual([]);
  });
  it('kiểm bundle hỏng: lỗi verify, không có gì để cài, xoá zip', async () => {
    const { m, spawned } = await installer({ extractFails: true });
    await expect(m.download('0.2.0', () => {})).rejects.toMatchObject({ kind: 'verify' });
    m.onWillQuit();
    expect(spawned).toEqual([]);
    expect(readdirSync(path.join(dir, 'work'))).toEqual([]);
  });
  it('latest-mac.yml đã ký không có zip hợp lệ (../x.zip): lỗi verify, không tải', async () => {
    const { m, fetched } = await installer({ files: [{ url: '../x.zip', sha512: 'a', size: 1 }] });
    await expect(m.download('0.2.0', () => {})).rejects.toMatchObject({ kind: 'verify' });
    expect(fetched).toEqual(['latest-mac.yml', 'latest-mac.yml.sig']);
  });
  it.each([['none', 'thiếu .sig'], ['other', 'ký bằng khoá khác']] as const)('chữ ký %s (%s): lỗi signature, không tải zip, không cài lúc thoát', async (sig, _why) => {
    const { m, spawned, fetched } = await installer({ sig });
    await expect(m.download('0.2.0', () => {})).rejects.toMatchObject({ kind: 'signature' });
    expect(fetched).toEqual(['latest-mac.yml', 'latest-mac.yml.sig']);
    m.onWillQuit();
    expect(spawned).toEqual([]);
  });
  it('latest-mac.yml đã ký của bản khác (0.1.9 đặt trong release v0.2.0): lỗi verify, không tải zip', async () => {
    const { m, fetched } = await installer({ feedVersion: '0.1.9' });
    await expect(m.download('0.2.0', () => {})).rejects.toMatchObject({ kind: 'verify', message: expect.stringContaining('0.1.9') });
    expect(fetched).toEqual(['latest-mac.yml', 'latest-mac.yml.sig']);
  });
  it('bỏ updateInfo.files của electron-updater: zip lấy từ file đã ký, sha512 sai trong file đã ký thì verify', async () => {
    const { m } = await installer({ files: [{ url: 'Tawny-0.2.0-mac-arm64.zip', sha512: 'AAAA', size: 9 }] });
    await expect(m.download('0.2.0', () => {})).rejects.toMatchObject({ kind: 'verify', message: 'sha512 mismatch' });
  });
});

describe('updateKey: khoá kiểm chữ ký', () => {
  it('mặc định khoá nhúng; TAWNY_UPDATE_PUBKEY (PEM) thay khi chạy từ mã nguồn; PEM hỏng thì null (mọi chữ ký sai)', async () => {
    const { updateKey } = await import('../../electron/updater');
    const { UPDATE_PUBLIC_KEY } = await import('../../electron/update-key');
    const { createPublicKey, generateKeyPairSync } = await import('node:crypto');
    expect(updateKey('')!.equals(createPublicKey(UPDATE_PUBLIC_KEY))).toBe(true);
    const k = generateKeyPairSync('ed25519').publicKey;
    expect(updateKey(k.export({ type: 'spki', format: 'pem' }) as string)!.equals(k)).toBe(true);
    expect(updateKey('garbage')).toBeNull();
  });
});

describe('testFeed: feed giả của e2e chỉ nhận loopback và phải có bundle đích', () => {
  it.each([
    ['http://127.0.0.1:4555', '/tmp/T.app', true],
    ['http://localhost:4555/feed', '/tmp/T.app', true],
    ['https://evil.example/', '/tmp/T.app', false],
    ['http://127.0.0.1.evil.example/', '/tmp/T.app', false],
    ['file:///tmp/feed', '/tmp/T.app', false],
    ['http://127.0.0.1:4555', '', false],
    ['', '/tmp/T.app', false],
  ])('%s + %s: %s', async (feed, target, ok) => {
    const { testFeed } = await import('../../electron/updater');
    expect(!!testFeed(feed, target)).toBe(ok);
  });
});
