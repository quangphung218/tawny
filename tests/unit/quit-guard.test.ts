// @vitest-environment node
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startQuitGuard } from '../../electron/quit-guard';
import { hasPs } from './helpers/ps';

/* Hạn chót thoát app ngoài tiến trình chính (#137, electron/quit-guard.ts). Script, app giả và các tiến trình con đều là tiến trình thật: app giả
   đứng trong Atomics.wait, nên hẹn giờ của nó không chạy, như luồng chính của Electron đứng trong lời gọi sang GPU process. */
const ELECTRON = path.resolve(import.meta.dirname, '../../electron');
const tmp = mkdtempSync(path.join(tmpdir(), 'tawny-guard-'));
const apps: ChildProcess[] = []; const pids: number[] = [];

/** App giả: con cùng nhóm (một con bị SIGSTOP), cháu, nhóm riêng có đăng ký, nhóm riêng không đăng ký (như script cài bản mới) */
const FAKE_APP = `
import { spawn } from 'node:child_process';
import { writeSync } from 'node:fs';
import { startQuitGuard } from './quit-guard.mjs';
const o = JSON.parse(process.argv[2]);
const run = (cmd, args, more = {}) => spawn(cmd, args, { stdio: 'ignore', ...more }).pid;
const same = run('/bin/sleep', ['120']), stopped = run('/bin/sleep', ['120']);
const nested = run('/bin/sh', ['-c', 'sleep 120 & wait']);
const link = run('/bin/sh', [o.xdg, 'https://example.com']);
const owned = run('/bin/sh', ['-c', 'sleep 120 & wait'], { detached: true }), updater = run('/bin/sleep', ['120'], { detached: true });
process.kill(stopped, 'SIGSTOP');
await new Promise(r => setTimeout(r, 300));
const guard = startQuitGuard({ seconds: o.seconds, holdSeconds: o.holdSeconds, log: o.log, stage: 'before-quit', groups: [owned] });
guard.stage('closing main window');
if (o.hold) guard.hold(true);
if (o.stop) guard.stop();
writeSync(1, JSON.stringify({ same, stopped, nested, owned, updater, link }) + '\\n');
if (o.exit) process.exit(0);
Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0);
`;
beforeAll(() => {
  writeFileSync(path.join(tmp, 'quit-guard.mjs'), stripTypeScriptTypes(readFileSync(path.join(ELECTRON, 'quit-guard.ts'), 'utf8')));
  writeFileSync(path.join(tmp, 'app.mjs'), FAKE_APP);
  writeFileSync(path.join(tmp, 'xdg-open'), 'sleep 120 &\nwait\n');
});
afterAll(() => {
  for (const p of [...apps.map(a => a.pid!), ...pids]) for (const t of [-p, p]) try { process.kill(t, 'SIGKILL'); } catch { /* đã thoát */ }
  rmSync(tmp, { recursive: true, force: true });
});

const table = () => execFileSync('ps', ['-A', '-ww', '-o', 'pid=,ppid=,pgid=,stat=,command='], { encoding: 'utf8', maxBuffer: 1 << 26 }).split('\n')
  .map(l => /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/.exec(l)).filter(m => !!m).map(m => ({ pid: +m[1], ppid: +m[2], pgid: +m[3], stat: m[4], command: m[5] }));
const alive = (pid: number) => table().some(p => p.pid === pid && !p.stat.startsWith('Z'));
const guards = (log: string) => table().filter(p => p.command.includes('tawny-quit-guard') && p.command.includes(log));

let n = 0;
async function runApp(opts: { seconds: number; holdSeconds?: number; hold?: boolean; stop?: boolean; exit?: boolean }) {
  const log = path.join(tmp, `user-${++n}`, 'logs', 'quit.log');
  const app = spawn(process.execPath, [path.join(tmp, 'app.mjs'), JSON.stringify({ ...opts, log, xdg: path.join(tmp, 'xdg-open') })], { detached: true, stdio: ['ignore', 'pipe', 'inherit'] });
  apps.push(app);
  const exited = new Promise<{ signal: string | null; at: number }>(r => { app.once('exit', (_c, signal) => r({ signal, at: Date.now() })); });
  const kids = JSON.parse(await new Promise<string>(r => { app.stdout!.once('data', d => r(String(d))); })) as Record<'same' | 'stopped' | 'nested' | 'owned' | 'updater' | 'link', number>;
  pids.push(...Object.values(kids));
  return { app, log, kids, exited, since: Date.now() };
}

// Script gọi ps để tìm tiến trình của app, nên các ca chạy script cũng cần ps
describe.skipIf(process.platform === 'win32').concurrent('startQuitGuard', () => {
  it.runIf(hasPs)('luồng chính đứng: dừng app, ghi bước đang dừng, dừng hết tiến trình của app, không đụng script cài bản mới', async ({ expect }) => {
    const r = await runApp({ seconds: 2 });
    const before = table();
    const family = [r.kids.same, r.kids.stopped, r.kids.nested, r.kids.owned, ...before.filter(p => [r.kids.nested, r.kids.owned].includes(p.ppid)).map(p => p.pid)];
    expect(family).toHaveLength(6);
    const browser = before.find(p => p.ppid === r.kids.link)!.pid;
    expect((await r.exited).signal).toBe('SIGKILL');
    expect(readFileSync(r.log, 'utf8')).toMatch(/^\S+Z quit stalled \d+ ms at: closing main window; main thread blocked, killing the app\n$/);
    await expect.poll(() => family.filter(alive), { timeout: 5_000 }).toEqual([]);
    expect(alive(r.kids.updater)).toBe(true);
    // Trình duyệt mở từ link trong app (Linux: xdg-open giữ nó làm tiến trình con)
    expect([r.kids.link, browser].filter(alive)).toEqual([r.kids.link, browser]);
    await expect.poll(() => guards(r.log), { timeout: 5_000 }).toEqual([]);
  });

  it.runIf(hasPs)('app tự thoát trước hạn: script tự thoát, không ghi log', async ({ expect }) => {
    const r = await runApp({ seconds: 2, exit: true });
    await r.exited;
    await expect.poll(() => guards(r.log), { timeout: 5_000 }).toEqual([]);
    await new Promise(x => setTimeout(x, 3_000));
    expect(existsSync(r.log)).toBe(false);
    expect(alive(r.kids.updater)).toBe(true);
  });

  it.runIf(hasPs)('lần thoát bị huỷ (Ở lại): script dừng, app chạy tiếp quá hạn', async ({ expect }) => {
    const r = await runApp({ seconds: 1, stop: true });
    await expect.poll(() => guards(r.log), { timeout: 5_000 }).toEqual([]);
    await new Promise(x => setTimeout(x, 3_000));
    // Tiến trình con cùng nhóm cũng chạy tiếp: `mv` của electron-updater khi AppImage tự cài lúc thoát
    expect(alive(r.app.pid!)).toBe(true); expect(alive(r.kids.same)).toBe(true);
    expect(existsSync(r.log)).toBe(false);
  });

  it.runIf(hasPs)('đang ghi ghi chú xuống đĩa: chờ thêm, tối đa holdSeconds', async ({ expect }) => {
    const r = await runApp({ seconds: 1, hold: true, holdSeconds: 4 });
    const { signal, at } = await r.exited;
    expect(signal).toBe('SIGKILL');
    expect(at - r.since).toBeGreaterThan(4_000);
    expect(readFileSync(r.log, 'utf8')).toMatch(/quit stalled 5000 ms/);
  });

  it('Windows: không có script', ({ expect }) => {
    expect(startQuitGuard({ seconds: 1, log: path.join(tmp, 'x.log'), stage: 's', groups: [], platform: 'win32' })).toBeNull();
  });
});

/* Tiến trình có nhóm riêng mà không đăng ký ở child-groups.ts thì script buộc thoát để lại. Chỉ script cài bản mới và chính script này được vậy. */
it('mọi spawn detached trong electron/ gọi ownGroup, trừ tiến trình phải chạy tiếp sau khi app thoát', () => {
  const outlive = ['mac-update.ts', 'quit-guard.ts'];
  const code = (f: string) => readFileSync(path.join(ELECTRON, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
  const files = readdirSync(ELECTRON).filter(f => f.endsWith('.ts') && /\bdetached\b/.test(code(f)));
  expect(files).toEqual(expect.arrayContaining([...outlive, 'agent-runner.ts', 'diarize-worker.ts']));
  const missing = files.filter(f => !outlive.includes(f) && (code(f).match(/\bdetached\b/g) || []).length !== (code(f).match(/\bownGroup\(/g) || []).length);
  expect(missing).toEqual([]);
});
