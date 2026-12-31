// @vitest-environment node
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';

/* #400: server của lần chạy trước (electron/server-pids.ts). Tiến trình ở đây là thật: ps và kill không giả. */
const tmp = mkdtempSync(path.join(tmpdir(), 'tawny-pids-')); let dir = ''; let k = 0;
vi.mock('electron', () => ({ app: { isPackaged: false, getPath: () => dir, getAppPath: () => dir } }));
type Mod = typeof import('../../electron/server-pids');
/** Một lần mở app: module mới, chưa nhớ gì */
const boot = async (): Promise<Mod> => { vi.resetModules(); return import('../../electron/server-pids'); };
const FILE = () => path.join(dir, 'servers.json');
const list = () => (existsSync(FILE()) ? JSON.parse(readFileSync(FILE(), 'utf8')) : []) as any[];
const all: ChildProcess[] = [];
const alive = (p: ChildProcess) => p.exitCode === null && p.signalCode === null;
const args = (port: number) => ['-m', '/models/ggml-small.bin', '--host', '127.0.0.1', '--port', String(port), '--request-path', '/bi-mat'];
/** Server giả chạy mãi. Tên thư mục có dấu cách và chữ tiếng Việt */
function bin(name = 'whisper-server') {
  const d = path.join(dir, 'Ứng dụng của tôi'); mkdirSync(d, { recursive: true }); const f = path.join(d, name);
  writeFileSync(f, `#!${process.execPath}\nsetInterval(() => {}, 1000);\n`, { mode: 0o755 }); return f;
}
const start = async (f: string, a: string[]) => { const p = spawn(f, a, { stdio: 'ignore' }); all.push(p); await new Promise(r => setTimeout(r, 300)); return p; };
const fresh = () => { dir = path.join(tmp, String(k++)); mkdirSync(dir); };
const dead = (p: ChildProcess) => vi.waitFor(() => expect(alive(p)).toBe(false), { timeout: 3000 });

/** Có nơi cấm chạy ps (ps là setuid, sandbox của macOS chặn): các ca so tiến trình thật bỏ qua ở đó. Trên GitHub Actions thì luôn chạy, không có ps là đỏ */
const hasPs = !!process.env.GITHUB_ACTIONS || (() => { try { execFileSync('/bin/ps', ['-p', String(process.pid)], { stdio: 'ignore' }); return true; } catch { return false; } })();

describe.runIf(process.platform !== 'win32')('server của lần chạy trước', () => {
  afterEach(() => { for (const p of all.splice(0)) p.kill('SIGKILL'); });
  afterAll(() => { rmSync(tmp, { recursive: true, force: true }); });

  it.runIf(hasPs)('app bị tắt đột ngột: lần mở sau dừng mọi server đã ghi lại, không đụng server người dùng tự chạy cùng binary', async () => {
    fresh(); const a = await boot(); const f = bin(); const llama = bin('llama-server');
    const mine: ChildProcess[] = [];
    for (const [b, port] of [[f, 17821], [f, 50001], [llama, 50002]] as const) { const t0 = Date.now(); const p = await start(b, args(port)); a.trackServer(p, b, args(port), t0); mine.push(p); }
    const theirs = await start(f, args(8080));
    await vi.waitFor(() => expect(list()).toHaveLength(3));
    expect(readFileSync(FILE(), 'utf8')).not.toContain('bi-mat');
    await (await boot()).stopLeftServers();
    for (const p of mine) await dead(p);
    expect(alive(theirs)).toBe(true); expect(list()).toEqual([]);
  });
  it('server tự thoát thì dòng của nó bị bỏ, dòng khác còn', async () => {
    fresh(); const a = await boot(); const f = bin(); const p = await start(f, args(1)); const q = await start(f, args(2));
    a.trackServer(p, f, args(1)); a.trackServer(q, f, args(2)); await vi.waitFor(() => expect(list()).toHaveLength(2));
    p.kill('SIGKILL'); await vi.waitFor(() => expect(list().map(x => x.pid)).toEqual([q.pid]));
  });
  it.runIf(hasPs).each([
    ['pid đã cấp lại: bắt đầu vào lúc khác', { started: Date.now() - 3600_000 }],
    ['pid đã cấp lại: chương trình khác', { bin: '/Applications/Tawny.app/Contents/Resources/whisper/bin/whisper-server' }],
    ['pid đã cấp lại: cổng khác', { args: '-m /models/ggml-small.bin --host 127.0.0.1 --port 178' }],
  ])('%s: không dừng', async (_name, wrong) => {
    fresh(); const f = bin(); const started = Date.now(); const p = await start(f, args(17821));
    const right = { pid: p.pid, started, bin: f, args: args(17821).slice(0, 6).join(' ') };
    writeFileSync(FILE(), JSON.stringify([{ ...right, ...wrong }])); await (await boot()).stopLeftServers();
    await new Promise(r => setTimeout(r, 100)); expect(alive(p)).toBe(true); expect(list()).toEqual([]);
    // Đủ cả ba điều kiện thì dừng
    writeFileSync(FILE(), JSON.stringify([right])); await (await boot()).stopLeftServers(); await dead(p);
  });
  it.each([['không có file', null], ['file hỏng', '[{"pid":'], ['không phải danh sách', '{"pid":1}'], ['dòng thiếu trường', '[null,{"pid":1,"started":0,"bin":"x","args":"y"},{"pid":99999999}]'], ['không còn tiến trình', '[{"pid":99999999,"started":1,"bin":"/x","args":"-m y"}]']])('%s: app mở bình thường', async (_n, text) => {
    fresh(); if (text) writeFileSync(FILE(), text); await expect((await boot()).stopLeftServers()).resolves.toBeUndefined();
  });
  it('không được phép chạy ps (EPERM): app mở bình thường, không dừng gì, giữ danh sách cho lần mở sau', async () => {
    fresh(); const f = bin(); const started = Date.now(); const p = await start(f, args(17821)); const old = { pid: p.pid, started, bin: f, args: args(17821).slice(0, 6).join(' ') };
    writeFileSync(FILE(), JSON.stringify([old]));
    vi.doMock('node:child_process', async real => ({ ...(await real<typeof import('node:child_process')>()), execFile: () => { throw Object.assign(new Error('spawn EPERM'), { code: 'EPERM' }); } }));
    try {
      const a = await boot(); await expect(a.stopLeftServers()).resolves.toBeUndefined(); expect(alive(p)).toBe(true); expect(list()).toEqual([old]);
      // Server mới của lần này được ghi thêm, dòng cũ vẫn còn
      const q = await start(f, args(2)); a.trackServer(q, f, args(2)); await vi.waitFor(() => expect(list().map(x => x.pid)).toEqual([p.pid, q.pid]));
    } finally { vi.doUnmock('node:child_process'); }
  });
  /* Các ca trên chạy script (#!) nên ps hiện chương trình khác và không so được đường dẫn. App thật chạy binary: ba điều kiện đều phải khớp. */
  it('binary thật: khớp đường dẫn (có dấu cách, chữ có dấu), tham số và giờ bắt đầu thì là của mình; lệch một thứ thì không', async () => {
    fresh(); const { sameServer } = await boot(); const b = '/Users/an/Ứng dụng/Tawny.app/Contents/Resources/whisper/bin/whisper-server'; const e = { pid: 7, started: 1_000_000, bin: b, args: args(17821).slice(0, 6).join(' ') };
    const cmd = (bin: string, a = args(17821)) => `${bin} ${a.join(' ')}`; const p = { pid: 7, started: 1_001_000, command: cmd(b) } as any;
    expect(sameServer(e, p, false)).toBe(true);
    expect(sameServer(e, { ...p, command: cmd('/opt/homebrew/bin/whisper-server') }, false)).toBe(false);
    expect(sameServer(e, { ...p, command: cmd(b, args(8080)) }, false)).toBe(false);
    expect(sameServer(e, { ...p, started: 1_010_000 }, false)).toBe(false);
    expect(sameServer(e, { ...p, pid: 8 }, false)).toBe(false); expect(sameServer(e, undefined, false)).toBe(false);
  });
  it('đọc tuổi tiến trình của ps', async () => {
    fresh(); const { etimeSeconds: s } = await boot();
    expect([s('00:07'), s('01:02:03'), s('8-01:00:00')]).toEqual([7, 3723, 8 * 86400 + 3600]); expect(s('-')).toBeNaN();
  });
});
