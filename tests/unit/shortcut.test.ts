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
const { DEFAULT_ACCELERATOR, canonicalAccelerator, createShortcutController, setupShortcut, validateAccelerator } = await import('../../electron/shortcut');

beforeEach(() => {
  gs.held.clear(); gs.taken.clear(); gs.throwOn.clear(); gs.handlers.clear(); gs.quit.length = 0;
  gs.register.mockClear(); gs.unregister.mockClear();
});

describe('validateAccelerator', () => {
  it.each(['CommandOrControl+Shift+R', 'Ctrl+Alt+F5', 'F9', 'Alt+Space', 'Command+Plus', 'Shift+num5', 'Control+Shift+/'])('%s hợp lệ', a => {
    expect(validateAccelerator(a)).toEqual({ ok: true, accelerator: a });
  });
  it.each(['', '  ', 'R', 'Shift', 'Ctrl+Ctrl+R', 'Ctrl+Foo', 'Ctrl+', 'Ctrl+Shift', 'Ctrl++', 'Ctrl+R+S', 'Ctrl+F25', 123, null, undefined])('%j không hợp lệ, báo tiếng Việt', a => {
    const v = validateAccelerator(a);
    expect(v.ok).toBe(false);
    expect((v as any).error).toContain('Phím tắt không hợp lệ');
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

  it('register trả false (app khác chiếm): báo lỗi tiếng Việt, giữ phím cũ', () => {
    const c = createShortcutController(vi.fn());
    gs.taken.add('Alt+Shift+K');
    const r = c.set('Alt+Shift+K');
    expect(r.ok).toBe(false);
    expect((r as any).error).toContain('Không đăng ký được phím tắt Alt+Shift+K');
    expect((r as any).error).toContain(`vẫn giữ phím ${DEFAULT_ACCELERATOR}`);
    expect(r.accelerator).toBe(DEFAULT_ACCELERATOR);
    expect([...gs.held.keys()]).toEqual([DEFAULT_ACCELERATOR]);
  });

  it('register ném lỗi: báo lỗi tiếng Việt, giữ phím cũ, không ném ra ngoài', () => {
    const c = createShortcutController(vi.fn());
    gs.throwOn.add('Alt+Shift+K');
    const r = c.set('Alt+Shift+K');
    expect(r.ok).toBe(false);
    expect((r as any).error).toContain('Không đăng ký được');
    expect([...gs.held.keys()]).toEqual([DEFAULT_ACCELERATOR]);
    expect(c.state().accelerator).toBe(DEFAULT_ACCELERATOR);
  });

  it('accelerator sai cú pháp: không đụng globalShortcut, giữ phím cũ', () => {
    const c = createShortcutController(vi.fn());
    gs.register.mockClear();
    const r = c.set('R');
    expect(r.ok).toBe(false);
    expect((r as any).error).toContain('Phím tắt không hợp lệ');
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
    expect((c.set('Alt+K') as any).error).toContain('đang tắt');
  });

  it('dispose gỡ phím đang giữ', () => {
    const c = createShortcutController(vi.fn());
    c.dispose();
    expect(gs.held.size).toBe(0);
  });
});

describe('setupShortcut: IPC và will-quit', () => {
  const ok = { senderFrame: { url: 'app://cu-not/index.html' } };
  const evil = { senderFrame: { url: 'https://evil.example/' } };
  const isApp = (u: string) => u.startsWith('app://cu-not');

  it('get/set qua IPC, chỉ nhận từ trang của app', () => {
    setupShortcut(isApp, vi.fn());
    const get = gs.handlers.get('cu-not:shortcut-get')!, set = gs.handlers.get('cu-not:shortcut-set')!;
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
    gs.handlers.get('cu-not:shortcut-set')!(ok, DEFAULT_ACCELERATOR);
    expect(gs.held.size).toBe(1);
    gs.quit.forEach(f => f());
    expect(gs.held.size).toBe(0);
  });
});
