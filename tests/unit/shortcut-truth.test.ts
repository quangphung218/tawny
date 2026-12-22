import { mem, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/* #82, #83: phím đăng ký ở tiến trình chính phải khớp điều Cài đặt đang hiện. Nối renderer (window.tawny.shortcut) thẳng vào
   IPC của electron/shortcut.ts với globalShortcut giả, để test đi đúng đường người dùng bấm (công tắc, Xoá toàn bộ). */

const gs = vi.hoisted(() => {
  const held = new Map<string, () => void>();
  return {
    held,
    register: vi.fn((acc: string, cb: () => void) => { if (held.has(acc)) return false; held.set(acc, cb); return true; }),
    unregister: vi.fn((acc: string) => { held.delete(acc); }),
    isRegistered: vi.fn((acc: string) => held.has(acc)),
    handlers: new Map<string, (...a: any[]) => any>(),
  };
});
vi.mock('electron', () => ({
  app: { on: vi.fn() },
  globalShortcut: gs,
  ipcMain: { handle: (ch: string, cb: (...a: any[]) => any) => gs.handlers.set(ch, cb) },
}));

// Thẻ nổi khi vào họp đang hiện (#288): phím ghi là nút Ghi lại của thẻ, không mở cửa sổ, không gửi thêm lệnh ghi
it('onShortcutPress: có thẻ thì để thẻ xử lý', () => {
  const d = { recording: () => false, showWindow: vi.fn(), send: vi.fn() };
  onShortcutPress({ ...d, card: () => true }); expect(d.showWindow).not.toHaveBeenCalled(); expect(d.send).not.toHaveBeenCalled();
  onShortcutPress({ ...d, card: () => false }); expect(d.showWindow).toHaveBeenCalledTimes(1); expect(d.send).toHaveBeenCalledTimes(1);
});

const { DEFAULT_ACCELERATOR, OLD_DEFAULT_ACCELERATOR, onShortcutPress, setupShortcut } = await import('../../electron/shortcut');
const { DEFAULT_SHORTCUT } = await import('../../src/config/shortcut');
const { migrate } = await import('../../src/data/migrate');
const { blank, fresh } = await import('../../src/data/store');
const { rec, replaceState, state } = await import('../../src/core/state');
const { AudioDB } = await import('../../src/data/audio-db');
const { onClick, wipeAll } = await import('../../src/events/click');
const { onChange } = await import('../../src/events/forms');
const { applySavedShortcut, shortcutUi } = await import('../../src/desktop/shortcut');
const { closeModal } = await import('../../src/overlays/modal');
const { render } = await import('../../src/router');

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));
const frame = { senderFrame: { url: 'app://tawny/index.html' } };
const until = async (ok: () => boolean) => { for (let i = 0; i < 50 && !ok(); i++) await new Promise(r => setTimeout(r, 0)); };

/** Tiến trình chính như lúc app mở, renderer gọi qua IPC thật của setupShortcut */
function boot() {
  setupShortcut(u => u.startsWith('app://tawny'), vi.fn());
  const get = gs.handlers.get('tawny:shortcut-get')!, set = gs.handlers.get('tawny:shortcut-set')!;
  (window as any).tawny = {
    platform: 'darwin', askMicrophone: async () => true, wipe: async () => true,
    shortcut: { get: async () => get(frame), set: async (a: string | null) => set(frame, a), onToggle: vi.fn() },
  };
}

beforeEach(() => {
  gs.held.clear(); gs.handlers.clear(); gs.register.mockClear(); gs.unregister.mockClear();
  mem.clear(); mountApp();
  replaceState(fresh()); state.settings.onboarded = true;
  Object.assign(rec, { active: false, noteId: null });
  Object.assign(shortcutUi, { busy: false, capturing: false, error: '' });
  vi.spyOn(AudioDB, 'clear').mockResolvedValue(undefined);
});
afterEach(() => { closeModal(true); delete (window as any).tawny; vi.restoreAllMocks(); });

describe('#83: mặc định không còn ⌘⇧R', () => {
  it('cài mới: phím mặc định khác CommandOrControl+Shift+R, hai phía khớp nhau', () => {
    expect(DEFAULT_ACCELERATOR).not.toBe('CommandOrControl+Shift+R');
    expect(DEFAULT_SHORTCUT).toBe(DEFAULT_ACCELERATOR);
    expect(migrate(blank()).settings.shortcut.accelerator).not.toBe('CommandOrControl+Shift+R');
    expect(migrate(fresh()).settings.shortcut.accelerator).toBe(DEFAULT_ACCELERATOR);
  });

  it('lúc khởi động không đăng ký phím nào trước khi renderer gửi cấu hình đã lưu', async () => {
    boot();
    expect(gs.register).not.toHaveBeenCalled();
    state.settings.shortcut = { enabled: false, accelerator: DEFAULT_SHORTCUT };
    await applySavedShortcut();
    expect(gs.register).not.toHaveBeenCalled();
    expect(gs.held.size).toBe(0);
  });

  it('cài mới bật: renderer áp phím mặc định mới', async () => {
    boot();
    await applySavedShortcut();
    expect([...gs.held.keys()]).toEqual([DEFAULT_ACCELERATOR]);
  });
});

describe('#83: migrate phím mặc định cũ', () => {
  const v8 = (shortcut: unknown) => { const s: any = clone(fresh()); s.schemaVersion = 8; s.settings.shortcut = shortcut; return s; };

  it('đang dùng mặc định cũ → mặc định mới, giữ bật', () => {
    expect(migrate(v8({ enabled: true, accelerator: OLD_DEFAULT_ACCELERATOR })).settings.shortcut).toEqual({ enabled: true, accelerator: DEFAULT_SHORTCUT });
  });
  it('mặc định cũ đang tắt → đổi phím, vẫn tắt', () => {
    expect(migrate(v8({ enabled: false, accelerator: OLD_DEFAULT_ACCELERATOR })).settings.shortcut).toEqual({ enabled: false, accelerator: DEFAULT_SHORTCUT });
  });
  it.each(['Control+Shift+R', 'CommandOrControl+Alt+K', 'Alt+F5'])('phím tự đặt %s → giữ nguyên', a => {
    expect(migrate(v8({ enabled: true, accelerator: a })).settings.shortcut).toEqual({ enabled: true, accelerator: a });
  });
  it('dữ liệu v6 chưa có phím tắt → mặc định mới', () => {
    const s: any = clone(fresh()); s.schemaVersion = 6; delete s.settings.shortcut;
    expect(migrate(s).settings.shortcut).toEqual({ enabled: true, accelerator: DEFAULT_SHORTCUT });
  });
});

describe('#83: bấm phím khi cửa sổ đang ẩn', () => {
  it('chưa ghi: hiện cửa sổ trước rồi mới gửi cho renderer bắt đầu ghi', () => {
    const order: string[] = [];
    onShortcutPress({ recording: () => false, showWindow: () => order.push('show'), send: () => order.push('send') });
    expect(order).toEqual(['show', 'send']);
  });
  it('đang ghi: chỉ gửi để dừng, không kéo cửa sổ lên', () => {
    const show = vi.fn(), send = vi.fn();
    onShortcutPress({ recording: () => true, showWindow: show, send });
    expect(show).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledTimes(1);
  });
});

describe('#82: công tắc ở Cài đặt › Phím tắt', () => {
  const toggle = () => document.querySelector<HTMLInputElement>('input[data-action="shortcut-toggle"]')!;
  /** Như trình duyệt: click đổi checked, rồi click và change đi qua hai bộ lắng nghe của app */
  const flip = (el: HTMLInputElement) => { el.checked = !el.checked; onClick({ target: el, preventDefault() {} }); onChange({ target: el }); };

  it('tắt thì gỡ phím ở tiến trình chính, bật lại thì đăng ký lại', async () => {
    boot();
    await applySavedShortcut();
    history.replaceState(null, '', '#/settings'); render();
    expect(toggle().checked).toBe(true);

    flip(toggle());
    await until(() => !shortcutUi.busy && !state.settings.shortcut!.enabled);
    expect(gs.unregister).toHaveBeenCalledWith(DEFAULT_ACCELERATOR);
    expect(gs.isRegistered(DEFAULT_ACCELERATOR)).toBe(false);
    expect(state.settings.shortcut).toEqual({ enabled: false, accelerator: DEFAULT_ACCELERATOR });
    expect(document.body.textContent).toContain('Off');

    flip(toggle());
    await until(() => !shortcutUi.busy && state.settings.shortcut!.enabled);
    expect(gs.isRegistered(DEFAULT_ACCELERATOR)).toBe(true);
    expect(state.settings.shortcut!.enabled).toBe(true);
  }, 20000);
});

describe('#82: Xoá toàn bộ gỡ phím đã đăng ký', () => {
  it('phím tự đặt bị gỡ, phím đăng ký khớp cấu hình sau khi xoá', async () => {
    boot();
    state.settings.shortcut = { enabled: true, accelerator: 'CommandOrControl+Alt+K' };
    await applySavedShortcut();
    expect(gs.isRegistered('CommandOrControl+Alt+K')).toBe(true);

    await wipeAll();
    await until(() => !shortcutUi.busy && !gs.isRegistered('CommandOrControl+Alt+K'));
    expect(gs.unregister).toHaveBeenCalledWith('CommandOrControl+Alt+K');
    expect(gs.isRegistered('CommandOrControl+Alt+K')).toBe(false);
    const cfg = state.settings.shortcut!;
    expect([...gs.held.keys()]).toEqual(cfg.enabled ? [cfg.accelerator] : []);
  }, 20000);
});
