// @vitest-environment node
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

/* System audio qua tawny-helper (electron/system-audio.ts), chạy với helper giả tests/e2e/electron/fake-helper.mjs. */

const ROOT = path.resolve(import.meta.dirname, '../..');
const FAKE = path.join(ROOT, 'tests/e2e/electron/fake-helper.mjs');

const ipc = vi.hoisted(() => ({ handlers: new Map<string, (...a: any[]) => any>(), appOn: new Map<string, (...a: any[]) => any>() }));
vi.mock('electron', () => {
  class MessageChannelMain {
    port1 = { postMessage: vi.fn(), close: vi.fn() };
    port2 = { close: vi.fn() };
  }
  return {
    app: { getAppPath: () => '/khong-co', on: (ev: string, fn: (...a: any[]) => any) => ipc.appOn.set(ev, fn) },
    ipcMain: { handle: (ch: string, fn: (...a: any[]) => any) => ipc.handlers.set(ch, fn) },
    MessageChannelMain,
  };
});

const { findHelper, killSystemAudioNow, probeHelper, setupSystemAudio, startTap } = await import('../../electron/system-audio');
type Msg = import('../../electron/system-audio').SysAudioMessage;

let dir = '';
let pidsFile = '';
const pids = () => (readFileSync(pidsFile, 'utf8').trim().split('\n').filter(Boolean).map(Number));
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const waitFor = async (cond: () => boolean, ms = 3000) => { const t = Date.now(); while (!cond()) { if (Date.now() - t > ms) throw new Error('hết giờ chờ'); await new Promise(r => setTimeout(r, 20)); } };

beforeAll(() => { chmodSync(FAKE, 0o755); });
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'tawny-sysaudio-'));
  pidsFile = path.join(dir, 'pids');
  writeFileSync(pidsFile, '');
  vi.stubEnv('FAKE_HELPER_PIDS', pidsFile);
  vi.stubEnv('FAKE_HELPER_MODE', '');
});
afterEach(async () => {
  killSystemAudioNow();
  // Không để tiến trình mồ côi sau mỗi ca
  for (const pid of pids()) await waitFor(() => !alive(pid));
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});
afterAll(() => { ipc.handlers.clear(); });

describe('findHelper', () => {
  it('TAWNY_HELPER=off thì tắt hẳn, kể cả khi có bản đóng gói', () => {
    mkdirSync(path.join(dir, 'res/native'), { recursive: true });
    writeFileSync(path.join(dir, 'res/native/tawny-helper'), '');
    expect(findHelper({ env: 'off', resourcesPath: path.join(dir, 'res'), appPath: dir })).toBeNull();
  });

  it('TAWNY_HELPER trỏ tới file có thật thì dùng nó, không có file thì null', () => {
    expect(findHelper({ env: FAKE })).toBe(FAKE);
    expect(findHelper({ env: path.join(dir, 'khong-co') })).toBeNull();
  });

  it('ưu tiên bản đóng gói (resourcesPath/native), rồi tới resources/native trong appPath', () => {
    const packaged = path.join(dir, 'res/native/tawny-helper');
    const dev = path.join(dir, 'app/resources/native/tawny-helper');
    mkdirSync(path.dirname(dev), { recursive: true });
    writeFileSync(dev, '');
    expect(findHelper({ env: undefined, resourcesPath: path.join(dir, 'res'), appPath: path.join(dir, 'app') })).toBe(dev);
    mkdirSync(path.dirname(packaged), { recursive: true });
    writeFileSync(packaged, '');
    expect(findHelper({ env: undefined, resourcesPath: path.join(dir, 'res'), appPath: path.join(dir, 'app') })).toBe(packaged);
    expect(findHelper({ env: undefined, resourcesPath: path.join(dir, 'x'), appPath: path.join(dir, 'y') })).toBeNull();
  });
});

/** Helper hỏng trong thư mục tạm: script sh, hoặc file không chạy được (giả sai kiến trúc) */
function brokenHelper(kind: 'dyld' | 'started-then-die' | 'hang' | 'not-exec') {
  const f = path.join(dir, `helper-${kind}`);
  const body = {
    // dyld thiếu symbol trên macOS cũ: in chữ (không phải JSON) ra stderr rồi chết vì SIGABRT
    'dyld': '#!/bin/sh\necho "dyld[1]: Symbol not found: _AudioHardwareCreateProcessTap" >&2\nkill -ABRT $$\n',
    'started-then-die': '#!/bin/sh\necho \'{"event":"started","sampleRate":48000}\' >&2\nexit 1\n',
    'hang': '#!/bin/sh\nexec sleep 5\n',
    'not-exec': 'Ïúíþ garbage',
  }[kind];
  writeFileSync(f, body, kind === 'not-exec' ? 'latin1' : 'utf8');
  chmodSync(f, 0o755);
  return f;
}

describe('probeHelper', () => {
  it('đọc dòng JSON của audio-tap --probe', async () => {
    expect(await probeHelper(FAKE)).toEqual({ ok: true, permission: 'granted' });
    vi.stubEnv('FAKE_HELPER_MODE', 'prompt');
    expect(await probeHelper(FAKE)).toEqual({ ok: true, permission: 'prompt' });
    vi.stubEnv('FAKE_HELPER_MODE', 'permission');
    expect(await probeHelper(FAKE)).toEqual({ ok: false, kind: 'permission' });
  });
  it('helper cũ không báo permission (chỉ {"ok":true}): coi như chưa hỏi, không phải đã bật (#284)', async () => {
    const bin = path.join(dir, 'old-helper'); writeFileSync(bin, '#!/bin/sh\necho \'{"ok":true}\'\n', { mode: 0o755 });
    expect(await probeHelper(bin)).toEqual({ ok: true, permission: 'prompt' });
  });

  it('không chạy được (ENOENT, file không phải binary của máy) hay thoát mà không in gì (dyld): unsupported', async () => {
    expect(await probeHelper(path.join(dir, 'khong-co'))).toEqual({ ok: false, kind: 'unsupported' });
    expect(await probeHelper(brokenHelper('not-exec'))).toEqual({ ok: false, kind: 'unsupported' });
    expect(await probeHelper(brokenHelper('dyld'))).toEqual({ ok: false, kind: 'unsupported' });
  });

  it('hết giờ mà chưa in gì: error, không phải unsupported', async () => {
    expect(await probeHelper(brokenHelper('hang'), 300)).toEqual({ ok: false, kind: 'error' });
  });
});

describe('startTap', () => {
  it('có dữ liệu thì trả ok kèm sampleRate, mỗi mẩu ~100 ms float32 sóng sin; stop thì helper thoát', async () => {
    const msgs: Msg[] = [];
    const { result, session } = await startTap(FAKE, m => msgs.push(m));
    expect(result).toEqual({ ok: true, sampleRate: 48000 });
    await waitFor(() => msgs.length >= 3);
    for (const m of msgs) {
      expect('pcm' in m).toBe(true);
      const n = (m as { pcm: ArrayBuffer }).pcm.byteLength / 4;
      expect(n).toBeGreaterThanOrEqual(4800);
      expect(n).toBeLessThan(4800 * 2);
    }
    const samples = new Float32Array((msgs[1] as { pcm: ArrayBuffer }).pcm);
    expect(Math.max(...samples)).toBeGreaterThan(0.45);
    expect(Math.max(...samples)).toBeLessThanOrEqual(0.5);
    const pid = session!.pid!;
    expect(pids()).toEqual([pid]);
    await session!.stop();
    expect(alive(pid)).toBe(false);
    // Dừng chủ động thì không báo ended
    expect(msgs.some(m => 'ended' in m)).toBe(false);
  });

  it('helper báo thiếu quyền thì trả kind permission', async () => {
    vi.stubEnv('FAKE_HELPER_MODE', 'permission');
    const { result, session } = await startTap(FAKE, () => {});
    expect(result).toEqual({ ok: false, kind: 'permission' });
    expect(session).toBeNull();
  });

  it('không spawn được hay thoát mà chưa in PCM hoặc dòng JSON nào: unsupported', async () => {
    for (const bin of [path.join(dir, 'khong-co'), brokenHelper('not-exec'), brokenHelper('dyld')]) {
      const { result, session } = await startTap(bin, () => {});
      expect(result).toEqual({ ok: false, kind: 'unsupported' });
      expect(session).toBeNull();
    }
  });

  it('đã báo started rồi thoát trước khi có PCM: error', async () => {
    expect((await startTap(brokenHelper('started-then-die'), () => {})).result).toEqual({ ok: false, kind: 'error' });
  });

  it('2 giây không có dữ liệu thì trả nodata và tắt helper', async () => {
    vi.stubEnv('FAKE_HELPER_MODE', 'nodata');
    const { result } = await startTap(FAKE, () => {}, { noDataMs: 500 });
    expect(result).toEqual({ ok: false, kind: 'nodata' });
    const [pid] = pids();
    await waitFor(() => !alive(pid));
  });

  it('signal abort lúc chưa có dữ liệu: trả kết quả ngay và tắt helper (#284: phiên xin quyền chờ tới 60 giây)', async () => {
    vi.stubEnv('FAKE_HELPER_MODE', 'nodata');
    const ctl = new AbortController();
    const p = startTap(FAKE, () => {}, { noDataMs: 60_000, signal: ctl.signal });
    await waitFor(() => pids().length === 1);
    ctl.abort();
    expect((await p).result).toEqual({ ok: false, kind: 'nodata' });
    const [pid] = pids(); await waitFor(() => !alive(pid));
  });

  it('helper chết giữa chừng thì báo ended', async () => {
    vi.stubEnv('FAKE_HELPER_MODE', 'die-after-2s');
    const msgs: Msg[] = [];
    const { result } = await startTap(FAKE, m => msgs.push(m));
    expect(result.ok).toBe(true);
    await waitFor(() => msgs.some(m => 'ended' in m), 4000);
    expect(msgs.at(-1)).toEqual({ ended: true });
    expect(alive(pids()[0])).toBe(false);
  });

  it('killSystemAudioNow (app thoát) tắt mọi helper đang chạy', async () => {
    const a = await startTap(FAKE, () => {});
    const b = await startTap(FAKE, () => {});
    expect(a.result.ok && b.result.ok).toBe(true);
    killSystemAudioNow();
    for (const pid of pids()) await waitFor(() => !alive(pid));
  });
});

describe('IPC tawny:sysaudio-*', () => {
  const sender = () => ({ id: 1, isDestroyed: () => false, once: vi.fn(), postMessage: vi.fn() });
  const event = (url: string, s = sender()) => ({ senderFrame: { url }, sender: s });
  beforeAll(() => { setupSystemAudio(url => url.startsWith('app://tawny')); });

  it('chỉ nhận từ trang của app', async () => {
    vi.stubEnv('TAWNY_HELPER', FAKE);
    for (const ch of ['tawny:sysaudio-probe', 'tawny:sysaudio-start', 'tawny:sysaudio-stop']) {
      await expect(ipc.handlers.get(ch)!(event('https://evil.example/'))).rejects.toThrow('Not allowed');
    }
    expect(pids()).toEqual([]);
  });

  it('không có helper thì probe và start trả kind missing', async () => {
    vi.stubEnv('TAWNY_HELPER', 'off');
    expect(await ipc.handlers.get('tawny:sysaudio-probe')!(event('app://tawny/index.html'))).toEqual({ ok: false, kind: 'missing' });
    expect(await ipc.handlers.get('tawny:sysaudio-start')!(event('app://tawny/index.html'))).toEqual({ ok: false, kind: 'missing' });
  });

  it('start gửi port kèm sampleRate cho renderer, PCM đi qua port; stop tắt helper', async () => {
    vi.stubEnv('TAWNY_HELPER', FAKE);
    const s = sender();
    expect(await ipc.handlers.get('tawny:sysaudio-start')!(event('app://tawny/index.html', s))).toEqual({ ok: true, sampleRate: 48000 });
    expect(s.postMessage).toHaveBeenCalledWith('tawny:sysaudio-port', { sampleRate: 48000 }, [expect.anything()]);
    const [pid] = pids();
    expect(alive(pid)).toBe(true);
    await ipc.handlers.get('tawny:sysaudio-stop')!(event('app://tawny/index.html', s));
    expect(alive(pid)).toBe(false);
  });

  it('xin quyền mà hộp hỏi của macOS chưa có trả lời: chờ quá 2 giây; stop thì start trả ngay, helper thoát (#284)', async () => {
    vi.stubEnv('TAWNY_HELPER', FAKE); vi.stubEnv('FAKE_HELPER_MODE', 'nodata');
    const s = sender(); let res: unknown = null;
    const p = ipc.handlers.get('tawny:sysaudio-start')!(event('app://tawny/index.html', s), true).then((r: unknown) => { res = r; });
    await new Promise(r => setTimeout(r, 2600));
    expect(res).toBeNull(); const [pid] = pids(); expect(alive(pid)).toBe(true);
    await ipc.handlers.get('tawny:sysaudio-stop')!(event('app://tawny/index.html', s));
    await waitFor(() => res !== null && !alive(pid));
    await p; expect(res).toEqual({ ok: false, kind: 'nodata' });
  });

  it('start lần nữa thì dừng helper cũ, chỉ còn một helper', async () => {
    vi.stubEnv('TAWNY_HELPER', FAKE);
    const s = sender();
    await ipc.handlers.get('tawny:sysaudio-start')!(event('app://tawny/index.html', s));
    await ipc.handlers.get('tawny:sysaudio-start')!(event('app://tawny/index.html', s));
    const [first, second] = pids();
    expect(alive(first)).toBe(false);
    expect(alive(second)).toBe(true);
    await ipc.handlers.get('tawny:sysaudio-stop')!(event('app://tawny/index.html', s));
    expect(alive(second)).toBe(false);
  });

  // #87: renderer crash không bắn 'destroyed' (webContents còn, chỉ renderer mất) nên helper thu tiếp âm thanh của máy
  it('renderer của cửa sổ crash thì tắt helper của cửa sổ đó, helper cửa sổ khác chạy tiếp', async () => {
    vi.stubEnv('TAWNY_HELPER', FAKE);
    const a = sender(); const b = { ...sender(), id: 11 };
    await ipc.handlers.get('tawny:sysaudio-start')!(event('app://tawny/index.html', a));
    await ipc.handlers.get('tawny:sysaudio-start')!(event('app://tawny/index.html', b));
    const [pa, pb] = pids();
    ipc.appOn.get('render-process-gone')!({}, { id: 1 }, { reason: 'crashed', exitCode: 1 });
    await waitFor(() => !alive(pa));
    expect(alive(pb)).toBe(true);
    await ipc.handlers.get('tawny:sysaudio-stop')!(event('app://tawny/index.html', b));
    expect(alive(pb)).toBe(false);
  });
});
