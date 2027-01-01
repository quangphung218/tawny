// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { claimSingleInstance, crashNotice, crashTracker, createQuitDeadline, isAppUrl, secondInstanceAction, shouldHideOnClose, stopJobsOf } from '../../electron/window-life';

/* Bấm đóng cửa sổ chính trên macOS chỉ ẩn để ghi âm và phát hiện app họp chạy tiếp; thoát hẳn thì cho đóng. */

describe('shouldHideOnClose', () => {
  it('macOS chưa thoát thì ẩn cửa sổ', () => {
    expect(shouldHideOnClose({ quitting: false, platform: 'darwin' })).toBe(true);
  });

  it('đang thoát (⌘Q, Thoát, app.quit()) thì cho đóng', () => {
    expect(shouldHideOnClose({ quitting: true, platform: 'darwin' })).toBe(false);
  });

  it('ngoài macOS thì cho đóng như cũ', () => {
    expect(shouldHideOnClose({ quitting: false, platform: 'win32' })).toBe(false);
    expect(shouldHideOnClose({ quitting: false, platform: 'linux' })).toBe(false);
  });
});

/* Trang popup cùng origin với app nhưng không được dùng IPC của cửa sổ chính (http, secret, quyền micro…) */
describe('isAppUrl', () => {
  const prod = { scheme: 'app', host: 'tawny' };
  const dev = { ...prod, devUrl: 'http://localhost:5173/' };

  it('nhận trang chính của app', () => {
    expect(isAppUrl('app://tawny/index.html', prod)).toBe(true);
    expect(isAppUrl('app://tawny/index.html#/settings', prod)).toBe(true);
    expect(isAppUrl('app://tawny', prod)).toBe(true);
    expect(isAppUrl('http://localhost:5173/', dev)).toBe(true);
  });

  it('từ chối popup.html', () => {
    expect(isAppUrl('app://tawny/popup.html', prod)).toBe(false);
    expect(isAppUrl('http://localhost:5173/popup.html', dev)).toBe(false);
  });

  it('từ chối origin khác và URL hỏng', () => {
    expect(isAppUrl('app://khac/index.html', prod)).toBe(false);
    expect(isAppUrl('https://tawny/index.html', prod)).toBe(false);
    expect(isAppUrl('app://tawny/index.html', dev)).toBe(false);
    expect(isAppUrl('http://localhost:5174/', dev)).toBe(false);
    expect(isAppUrl('', prod)).toBe(false);
  });
});

/* #81: một instance cho mỗi userData. Bản thứ hai chạy trên localStorage trống, mọi thứ làm ở đó mất khi thoát. */
describe('claimSingleInstance', () => {
  const fakeApp = (lock: boolean) => {
    const on = new Map<string, () => void>(); let quit = 0;
    return { app: { requestSingleInstanceLock: () => lock, quit: () => { quit++; }, on: (ev: string, fn: () => void) => on.set(ev, fn) }, on, quits: () => quit };
  };

  it('giữ được khoá: nghe second-instance, không thoát', () => {
    const f = fakeApp(true); let shown = 0;
    expect(claimSingleInstance(f.app, () => { shown++; })).toBe(true);
    expect(f.quits()).toBe(0);
    f.on.get('second-instance')!();
    expect(shown).toBe(1);
  });

  it('instance khác đang giữ khoá: thoát ngay, không nghe gì', () => {
    const f = fakeApp(false);
    expect(claimSingleInstance(f.app, () => { throw new Error('không được gọi'); })).toBe(false);
    expect(f.quits()).toBe(1);
    expect(f.on.size).toBe(0);
  });

  it('mở lần hai trước khi cửa sổ đầu tạo xong (đang chờ whisper-server) thì chờ, không tạo cửa sổ thứ hai', () => {
    expect(secondInstanceAction(false)).toBe('wait');
    expect(secondInstanceAction(true)).toBe('show');
  });
});

/* #87: renderer crash thì tải lại; crash lần thứ 3 trong 5 phút thì hỏi Tải lại / Thoát thay vì tải lại mãi */
describe('crashTracker', () => {
  it('hai lần đầu tải lại, lần thứ ba trong 5 phút thì hỏi', () => {
    let t = 0; const c = crashTracker({ now: () => t });
    expect(c.record()).toBe('reload');
    t = 60_000; expect(c.record()).toBe('reload');
    t = 4 * 60_000; expect(c.record()).toBe('ask');
  });

  it('lần crash cũ quá 5 phút không tính', () => {
    let t = 0; const c = crashTracker({ now: () => t });
    c.record(); t = 60_000; c.record();
    t = 5 * 60_000; expect(c.record()).toBe('reload');
    t = 6 * 60_000 - 1; expect(c.record()).toBe('ask');
  });

  it('reset (đã chọn Tải lại ở hộp hỏi) thì đếm lại từ đầu', () => {
    const c = crashTracker({ now: () => 0 });
    c.record(); c.record(); expect(c.record()).toBe('ask');
    c.reset();
    expect(c.record()).toBe('reload');
  });
});

describe('crashNotice', () => {
  it('trang nạp lại đọc được đúng một lần', () => {
    const n = crashNotice();
    expect(n.take()).toBeNull();
    n.set({ recording: false });
    expect(n.take()).toEqual({ recording: false });
    expect(n.take()).toBeNull();
  });

  it('crash hai lần trước khi trang kịp đọc: giữ cờ đang ghi của lần trước', () => {
    const n = crashNotice();
    n.set({ recording: true }); n.set({ recording: false });
    expect(n.take()).toEqual({ recording: true });
  });
});

describe('stopJobsOf', () => {
  it('chỉ dừng việc của đúng webContents (7:…, không phải 17:… hay 70:…)', () => {
    const jobs = new Map([['7:1', 'a'], ['7:22', 'b'], ['17:1', 'c'], ['70:1', 'd']]);
    const stopped: string[] = [];
    stopJobsOf(jobs, 7, j => { stopped.push(j); });
    expect(stopped).toEqual(['a', 'b']);
  });

  it('hàm stop tự xoá khoá khỏi map trong lúc duyệt vẫn dừng đủ', () => {
    const jobs = new Map<string, () => void>();
    for (const k of ['3:1', '3:2', '3:3']) jobs.set(k, () => { jobs.delete(k); });
    stopJobsOf(jobs, 3, stop => stop());
    expect(jobs.size).toBe(0);
  });
});

/* #137: thoát luôn xong trong hạn; quá hạn thì ghi bước đang dừng rồi buộc thoát */
describe('createQuitDeadline', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });
  const make = (over: Partial<Parameters<typeof createQuitDeadline>[0]> = {}) => {
    const calls: string[] = [];
    const d = createQuitDeadline({
      ms: 10_000,
      log: (stage, ms) => calls.push(`log ${stage} ${ms}`),
      flush: () => calls.push('flush'),
      exit: () => calls.push('exit'),
      now: () => Date.now(),
      ...over,
    });
    return { d, calls };
  };

  it('quá hạn: ghi bước cuối cùng đã tới, flush, rồi thoát', () => {
    const { d, calls } = make();
    d.arm('before-quit');
    vi.advanceTimersByTime(3_000);
    d.stage('closing main window (beforeunload)');
    vi.advanceTimersByTime(6_999);
    expect(calls).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(calls).toEqual(['log closing main window (beforeunload) 10000', 'flush', 'exit']);
    expect(d.armed()).toBe(false);
  });

  it('arm lần hai (before-quit bị chặn lúc viết lại Local Storage rồi gọi lại quit) không đặt lại giờ', () => {
    const { d, calls } = make();
    d.arm('before-quit');
    vi.advanceTimersByTime(5_000);
    d.arm('before-quit');
    vi.advanceTimersByTime(5_000);
    expect(calls).toContain('exit');
  });

  it('disarm (Ở lại ở hộp hỏi khi đang ghi): không thoát', () => {
    const { d, calls } = make();
    d.arm('before-quit');
    vi.advanceTimersByTime(9_000);
    d.disarm();
    vi.advanceTimersByTime(60_000);
    expect(calls).toEqual([]);
  });

  it('Ở lại rồi ⌘Q lần hai, hay Vẫn đóng sau hộp hỏi: arm lại đếm lại đủ hạn (còn đủ 10 s cho whisper-server 2 s)', () => {
    const { d, calls } = make();
    d.arm('before-quit');
    vi.advanceTimersByTime(9_000);
    d.disarm();
    d.arm('closing main window (after quit-while-recording dialog)');
    vi.advanceTimersByTime(9_999);
    expect(calls).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(calls[0]).toBe('log closing main window (after quit-while-recording dialog) 10000');
    expect(calls.at(-1)).toBe('exit');
  });

  it('stage khi chưa arm không bắt đầu đếm', () => {
    const { d, calls } = make();
    d.stage('main window closed');
    vi.advanceTimersByTime(60_000);
    expect(calls).toEqual([]);
    expect(d.armed()).toBe(false);
  });

  it('log hay flush ném lỗi (chưa ready, ổ đầy) thì vẫn thoát', () => {
    const exit = vi.fn();
    const { d } = make({ log: () => { throw new Error('ENOSPC'); }, flush: () => { throw new Error('no session'); }, exit });
    d.arm('before-quit');
    vi.advanceTimersByTime(10_000);
    expect(exit).toHaveBeenCalledTimes(1);
  });

  /* Hạn chót ngoài tiến trình chính (electron/quit-guard.ts) đi cùng hẹn giờ này */
  const withGuard = () => {
    const seen: string[] = []; let n = 0;
    const r = make({ guard: stage => { const id = ++n; seen.push(`start${id} ${stage}`); return { stage: s => { seen.push(`${id} ${s}`); }, hold: on => { seen.push(`${id} ${on ? 'hold' : 'go'}`); }, stop: () => { seen.push(`stop${id}`); } }; } });
    return { ...r, seen };
  };

  it('guard: chạy một lần lúc arm, nhận từng bước, dừng khi disarm, chạy lại khi arm lại', () => {
    const { d, seen } = withGuard();
    d.stage('chưa thoát'); d.arm('before-quit'); d.arm('before-quit'); d.stage('closing'); d.disarm(); d.stage('đang hỏi'); d.arm('after question');
    expect(seen).toEqual(['start1 before-quit', '1 before-quit', '1 closing', 'stop1', 'start2 after question']);
  });

  it('guard: quá hạn 10 giây thì vẫn chạy, vì app.exit cũng có thể đứng ở bước đóng cửa sổ', () => {
    const { d, seen, calls } = withGuard();
    d.arm('before-quit'); vi.advanceTimersByTime(10_000);
    expect(calls.at(-1)).toBe('exit'); expect(seen).toEqual(['start1 before-quit']);
  });

  it('quit: đang cài bản mới (AppImage) thì bỏ hạn chót và dừng guard; không thì ghi bước', () => {
    const a = withGuard(); a.d.arm('before-quit'); a.d.quit(false);
    expect(a.seen).toEqual(['start1 before-quit', '1 Chromium shutdown (after quit)']); expect(a.d.armed()).toBe(true);
    const b = withGuard(); b.d.arm('before-quit'); b.d.quit(true); vi.advanceTimersByTime(60_000);
    expect(b.seen).toEqual(['start1 before-quit', 'stop1']); expect(b.calls).toEqual([]);
  });

  it('saving: báo guard trước và sau lần ghi, kể cả khi ghi lỗi; không đang thoát thì chỉ chạy hàm', () => {
    const { d, seen } = withGuard();
    expect(d.saving(() => 7)).toBe(7); expect(seen).toEqual([]);
    d.arm('before-quit');
    expect(() => d.saving(() => { throw new Error('ENOSPC'); })).toThrow('ENOSPC');
    expect(seen).toEqual(['start1 before-quit', '1 hold', '1 go']);
  });
});
