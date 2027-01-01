// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

/* Phím tắt toàn cục: electron/shortcut.ts với globalShortcut giả */

const gs = vi.hoisted(() => {
  const held = new Map<string, () => void>();
  return {
    held,
    taken: new Set<string>(),
    throwOn: new Set<string>(),
    register: vi.fn((acc: string, cb: () => void) => {
      if (gs.throwOn.has(acc)) throw new Error('bad');
      if (gs.taken.has(acc) || held.has(acc)) return false;
      held.set(acc, cb); return true;
    }),
    unregister: vi.fn((acc: string) => { held.delete(acc); }),
    isRegistered: vi.fn((acc: string) => held.has(acc)),
    handlers: new Map<string, (...a: any[]) => any>(),
    quit: [] as (() => void)[],
  };
});
vi.mock('electron', () => ({
  app: { on: (ev: string, cb: () => void) => { if (ev === 'will-quit') gs.quit.push(cb); } },
  globalShortcut: gs,
  ipcMain: { handle: (ch: string, cb: (...a: any[]) => any) => gs.handlers.set(ch, cb) },
}));
const { DEFAULT_ACCELERATOR, SHOT_ACCELERATOR, canonicalAccelerator, captureShot, createShortcutController, createShotShortcut, setupShortcut, validateAccelerator } = await import('../../electron/shortcut');

beforeEach(() => {
  gs.held.clear(); gs.taken.clear(); gs.throwOn.clear(); gs.handlers.clear(); gs.quit.length = 0;
  gs.register.mockClear(); gs.unregister.mockClear();
});

describe('validateAccelerator', () => {
  it.each(['CommandOrControl+Shift+R', 'Ctrl+Alt+F5', 'F9', 'Alt+Space', 'Command+Plus', 'Shift+num5', 'Control+Shift+/'])('%s hợp lệ', a => {
    expect(validateAccelerator(a)).toEqual({ ok: true, accelerator: a });
  });
  it.each(['', '  ', 'R', 'Shift', 'Ctrl+Ctrl+R', 'Ctrl+Foo', 'Ctrl+', 'Ctrl+Shift', 'Ctrl++', 'Ctrl+R+S', 'Ctrl+F25', 123, null, undefined])('%j không hợp lệ, báo lỗi', a => {
    const v = validateAccelerator(a);
    expect(v.ok).toBe(false);
    expect((v as any).error).toContain('Invalid shortcut');
  });
  it('Ctrl và Control, thứ tự phím bổ trợ không đổi nghĩa', () => {
    expect(canonicalAccelerator('shift+ctrl+r')).toBe(canonicalAccelerator('Control+Shift+R'));
  });
});

describe('createShortcutController', () => {
  it('đăng ký phím mặc định CommandOrControl+Alt+Shift+R (không phải ⌘⇧R của trình duyệt) và gọi onToggle khi bấm', () => {
    const toggle = vi.fn();
    const c = createShortcutController(toggle);
    expect(DEFAULT_ACCELERATOR).toBe('CommandOrControl+Alt+Shift+R');
    expect(c.state()).toEqual({ accelerator: 'CommandOrControl+Alt+Shift+R', registered: true });
    gs.held.get('CommandOrControl+Alt+Shift+R')!();
    expect(toggle).toHaveBeenCalledTimes(1);
  });

  it('bấm lặp liền nhau chỉ tính một lần', () => {
    vi.useFakeTimers();
    const toggle = vi.fn();
    createShortcutController(toggle);
    const h = gs.held.get(DEFAULT_ACCELERATOR)!;
    h(); h();
    expect(toggle).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(500); h();
    expect(toggle).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });

  it('đổi phím: đăng ký phím mới rồi gỡ phím cũ', () => {
    const c = createShortcutController(vi.fn());
    expect(c.set('Alt+Shift+K')).toEqual({ ok: true, accelerator: 'Alt+Shift+K' });
    expect([...gs.held.keys()]).toEqual(['Alt+Shift+K']);
    expect(c.state().accelerator).toBe('Alt+Shift+K');
  });

  it('đặt lại đúng phím đang dùng (viết khác đi) thì không đăng ký lại', () => {
    const c = createShortcutController(vi.fn(), 'Control+Shift+R');
    gs.register.mockClear();
    expect(c.set('shift+ctrl+r')).toEqual({ ok: true, accelerator: 'Control+Shift+R' });
    expect(gs.register).not.toHaveBeenCalled();
    expect(gs.held.has('Control+Shift+R')).toBe(true);
  });

  it('register trả false (app khác chiếm): báo lỗi, giữ phím cũ', () => {
    const c = createShortcutController(vi.fn());
    gs.taken.add('Alt+Shift+K');
    const r = c.set('Alt+Shift+K');
    expect(r.ok).toBe(false);
    expect((r as any).error).toContain('Couldn’t register the shortcut Alt+Shift+K');
    expect((r as any).error).toContain(`Still using ${DEFAULT_ACCELERATOR}`);
    expect(r.accelerator).toBe(DEFAULT_ACCELERATOR);
    expect([...gs.held.keys()]).toEqual([DEFAULT_ACCELERATOR]);
  });

  it('register ném lỗi: báo lỗi, giữ phím cũ, không ném ra ngoài', () => {
    const c = createShortcutController(vi.fn());
    gs.throwOn.add('Alt+Shift+K');
    const r = c.set('Alt+Shift+K');
    expect(r.ok).toBe(false);
    expect((r as any).error).toContain('Couldn’t register');
    expect([...gs.held.keys()]).toEqual([DEFAULT_ACCELERATOR]);
    expect(c.state().accelerator).toBe(DEFAULT_ACCELERATOR);
  });

  it('accelerator sai cú pháp: không đụng globalShortcut, giữ phím cũ', () => {
    const c = createShortcutController(vi.fn());
    gs.register.mockClear();
    const r = c.set('R');
    expect(r.ok).toBe(false);
    expect((r as any).error).toContain('Invalid shortcut');
    expect(gs.register).not.toHaveBeenCalled();
    expect(c.state().accelerator).toBe(DEFAULT_ACCELERATOR);
  });

  it('phím mặc định bị chiếm lúc khởi động: không có phím, đặt phím khác vẫn được', () => {
    gs.taken.add(DEFAULT_ACCELERATOR);
    const c = createShortcutController(vi.fn());
    expect(c.state()).toEqual({ accelerator: null, registered: false });
    expect(c.set('Alt+Shift+K').ok).toBe(true);
  });

  it('tắt bằng null: gỡ phím, tắt lần nữa vẫn ổn, bật lại được', () => {
    const c = createShortcutController(vi.fn());
    expect(c.set(null)).toEqual({ ok: true, accelerator: null });
    expect(gs.held.size).toBe(0);
    expect(c.set(null).ok).toBe(true);
    expect(c.state()).toEqual({ accelerator: null, registered: false });
    expect(c.set(DEFAULT_ACCELERATOR).ok).toBe(true);
    expect(gs.held.size).toBe(1);
  });

  it('lỗi khi đang tắt: thông báo nói phím tắt đang tắt', () => {
    const c = createShortcutController(vi.fn(), null);
    gs.taken.add('Alt+K');
    expect((c.set('Alt+K') as any).error).toContain('The shortcut is off');
  });

  it('dispose gỡ phím đang giữ', () => {
    const c = createShortcutController(vi.fn());
    c.dispose();
    expect(gs.held.size).toBe(0);
  });
});

describe('setupShortcut: IPC và will-quit', () => {
  const ok = { senderFrame: { url: 'app://tawny/index.html' } };
  const evil = { senderFrame: { url: 'https://evil.example/' } };
  const isApp = (u: string) => u.startsWith('app://tawny');

  it('get/set qua IPC, chỉ nhận từ trang của app', () => {
    setupShortcut(isApp, vi.fn());
    const get = gs.handlers.get('tawny:shortcut-get')!, set = gs.handlers.get('tawny:shortcut-set')!;
    // Chưa đăng ký gì cho tới khi renderer gửi phím đã lưu (#83)
    expect(get(ok)).toEqual({ accelerator: null, registered: false });
    expect(gs.register).not.toHaveBeenCalled();
    expect(set(ok, 'Alt+Shift+K')).toEqual({ ok: true, accelerator: 'Alt+Shift+K' });
    const r = set(evil, null);
    expect(r.ok).toBe(false);
    expect(gs.held.has('Alt+Shift+K')).toBe(true);
    expect(get(evil)).toEqual({ accelerator: null, registered: false });
  });

  it('will-quit gỡ phím', () => {
    setupShortcut(isApp, vi.fn());
    gs.handlers.get('tawny:shortcut-set')!(ok, DEFAULT_ACCELERATOR);
    expect(gs.held.size).toBe(1);
    gs.quit.forEach(f => f());
    expect(gs.held.size).toBe(0);
  });
});

describe('#58 phím chụp màn hình khi đang ghi', () => {
  it('chỉ đổi phím ở cạnh bắt đầu/dừng ghi: trạng thái tới mỗi giây không đăng ký lại', () => {
    const press = vi.fn();
    const shot = createShotShortcut(press);
    shot.sync(false, DEFAULT_ACCELERATOR);
    expect(gs.register).not.toHaveBeenCalled();
    shot.sync(true, DEFAULT_ACCELERATOR); shot.sync(true, DEFAULT_ACCELERATOR); shot.sync(true, DEFAULT_ACCELERATOR);
    expect(gs.register).toHaveBeenCalledTimes(1);
    expect(gs.held.has(SHOT_ACCELERATOR)).toBe(true);
    gs.held.get(SHOT_ACCELERATOR)!();
    expect(press).toHaveBeenCalledTimes(1);
    shot.sync(false, DEFAULT_ACCELERATOR); shot.sync(false, DEFAULT_ACCELERATOR);
    expect(gs.unregister).toHaveBeenCalledTimes(1);
    expect(gs.held.has(SHOT_ACCELERATOR)).toBe(false);
    expect(shot.registered()).toBe(false);
  });
  it('phím ghi người dùng đặt trùng phím chụp (viết khác): không đăng ký phím chụp, không gỡ phím ghi', () => {
    const shot = createShotShortcut(() => {});
    gs.held.set('Alt+Shift+CmdOrCtrl+S', () => {});
    shot.sync(true, 'Alt+Shift+CmdOrCtrl+S');
    expect(gs.register).not.toHaveBeenCalled();
    shot.sync(false, 'Alt+Shift+CmdOrCtrl+S');
    expect(gs.unregister).not.toHaveBeenCalled();
    expect(gs.held.has('Alt+Shift+CmdOrCtrl+S')).toBe(true);
  });
  it('app khác giữ phím: không đăng ký được thì không thử lại mỗi giây và không gỡ phím của app khác', () => {
    gs.taken.add(SHOT_ACCELERATOR);
    const shot = createShotShortcut(() => {});
    shot.sync(true, null); shot.sync(true, null);
    expect(gs.register).toHaveBeenCalledTimes(1);
    shot.sync(false, null);
    expect(gs.unregister).not.toHaveBeenCalled();
  });
  it('dispose (app thoát) gỡ phím đang giữ', () => {
    const shot = createShotShortcut(() => {});
    shot.sync(true, null); shot.dispose();
    expect(gs.held.has(SHOT_ACCELERATOR)).toBe(false);
  });
  it('captureShot: chưa cấp quyền Ghi màn hình thì báo lỗi quyền, không chụp; chụp được thì trả PNG cỡ màn hình chính', async () => {
    const sources = vi.fn(async () => [{ id: 'screen:1:0', thumbnail: { isEmpty: () => false, toPNG: () => new Uint8Array([0x89, 0x50]) } }]);
    expect(await captureShot({ screenAccess: () => 'denied', primarySize: () => ({ width: 10, height: 5 }), sources })).toEqual({ ok: false, error: 'permission' });
    expect(sources).not.toHaveBeenCalled();
    const r = await captureShot({ screenAccess: () => 'granted', primarySize: () => ({ width: 3024, height: 1964 }), sources });
    expect(r).toEqual({ ok: true, png: new Uint8Array([0x89, 0x50]) });
    expect(sources).toHaveBeenCalledWith({ width: 3024, height: 1964 }, false);
    expect(await captureShot({ screenAccess: () => 'granted', primarySize: () => ({ width: 1, height: 1 }), sources: async () => [] })).toEqual({ ok: false, error: 'capture' });
    expect(await captureShot({ screenAccess: () => 'granted', primarySize: () => ({ width: 1, height: 1 }), sources: async () => [{ id: 'screen:1:0', thumbnail: { isEmpty: () => true, toPNG: () => new Uint8Array() } }] })).toEqual({ ok: false, error: 'capture' });
    expect(await captureShot({ screenAccess: () => 'granted', primarySize: () => ({ width: 1, height: 1 }), sources: async () => { throw new Error('x'); } })).toEqual({ ok: false, error: 'capture' });
  });
  it('captureShot (#125): chụp nguồn đã chọn trong bản ghi; cửa sổ thì lấy cả cửa sổ; nguồn không còn thì màn hình chính', async () => {
    const png = (n: number) => ({ isEmpty: () => false, toPNG: () => new Uint8Array([n]) });
    const list = [{ id: 'screen:1:0', thumbnail: png(1) }, { id: 'screen:2:0', thumbnail: png(2) }, { id: 'window:42:0', thumbnail: png(3) }];
    const sources = vi.fn(async (_size: { width: number; height: number }, withWindows: boolean) => list.filter(s => withWindows || s.id.startsWith('screen:')));
    const base = { screenAccess: () => 'granted', primarySize: () => ({ width: 8, height: 6 }), sources };
    expect(await captureShot({ ...base, chosen: () => 'window:42:0' })).toEqual({ ok: true, png: new Uint8Array([3]) });
    expect(sources).toHaveBeenLastCalledWith({ width: 8, height: 6 }, true);
    expect(await captureShot({ ...base, chosen: () => 'screen:2:0' })).toEqual({ ok: true, png: new Uint8Array([2]) });
    expect(sources).toHaveBeenLastCalledWith({ width: 8, height: 6 }, false);
    // Cửa sổ đã đóng: màn hình chính
    expect(await captureShot({ ...base, chosen: () => 'window:99:0' })).toEqual({ ok: true, png: new Uint8Array([1]) });
    expect(await captureShot({ ...base, chosen: () => null })).toEqual({ ok: true, png: new Uint8Array([1]) });
  });
});
