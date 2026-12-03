import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { acceleratorKeys, captureAccelerator, completeShortcut, DEFAULT_SHORTCUT, validateAccelerator } from '../../src/config/shortcut';
import { DATA_VERSION, migrate } from '../../src/data/migrate';
import { fresh } from '../../src/data/store';
import { replaceState, state } from '../../src/core/state';
import { applySavedShortcut, applyShortcut, resetShortcut, shortcutCfg, shortcutUi, toggleShortcut } from '../../src/desktop/shortcut';
import type { ShortcutResult } from '../../src/platform/bridge';

vi.hoisted(() => { (window as any).matchMedia ??= () => ({ matches: false, addEventListener() {}, removeEventListener() {} }); });
vi.mock('../../src/router', () => ({ render: vi.fn(), go: vi.fn(), route: vi.fn() }));
vi.mock('../../src/data/save', () => ({ save: vi.fn() }));
const toastMock = vi.hoisted(() => vi.fn());
vi.mock('../../src/core/toast', () => ({ toast: toastMock }));

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));
const key = (code: string, o: Partial<{ ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean }> = {}) => ({ code, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...o });

describe('migrate: settings.shortcut', () => {
  it('dữ liệu cũ thiếu field → phím mặc định, bật', () => {
    const s: any = clone(fresh()); delete s.settings.shortcut; s.schemaVersion = 6;
    migrate(s);
    expect(s.schemaVersion).toBe(DATA_VERSION);
    expect(s.settings.shortcut).toEqual({ enabled: true, accelerator: DEFAULT_SHORTCUT });
  });
  it('v0 không có schemaVersion cũng lên được', () => {
    const s: any = clone(fresh()); delete s.settings.shortcut; delete s.schemaVersion;
    expect(migrate(s).settings.shortcut).toEqual({ enabled: true, accelerator: DEFAULT_SHORTCUT });
  });
  it('giữ giá trị người dùng đã chọn, chỉ sửa trường thiếu/hỏng', () => {
    expect(completeShortcut({ enabled: false, accelerator: 'Alt+F5' })).toEqual({ enabled: false, accelerator: 'Alt+F5' });
    expect(completeShortcut({ enabled: false })).toEqual({ enabled: false, accelerator: DEFAULT_SHORTCUT });
    expect(completeShortcut({ accelerator: 'Alt+F5' })).toEqual({ enabled: true, accelerator: 'Alt+F5' });
    expect(completeShortcut({ enabled: 'yes', accelerator: 'R' })).toEqual({ enabled: true, accelerator: DEFAULT_SHORTCUT });
    for (const bad of [null, undefined, 5, 'x', []]) expect(completeShortcut(bad)).toEqual({ enabled: true, accelerator: DEFAULT_SHORTCUT });
  });
  it('dữ liệu v7 đã có field thì migrate không đổi', () => {
    const s: any = clone(fresh()); s.settings.shortcut = { enabled: false, accelerator: 'Control+Alt+K' };
    migrate(s);
    expect(s.settings.shortcut).toEqual({ enabled: false, accelerator: 'Control+Alt+K' });
  });
});

describe('accelerator: ghi phím, kiểm hợp lệ', () => {
  it('Mac: ⌘⇧R → CommandOrControl+Shift+R; Ctrl → Control', () => {
    expect(captureAccelerator(key('KeyR', { metaKey: true, shiftKey: true }), true)).toEqual({ kind: 'ok', accelerator: 'CommandOrControl+Shift+R' });
    expect(captureAccelerator(key('Digit5', { ctrlKey: true, altKey: true }), true)).toEqual({ kind: 'ok', accelerator: 'Control+Alt+5' });
  });
  it('Windows/Linux: Ctrl → CommandOrControl, Win → Super; phím F, mũi tên', () => {
    expect(captureAccelerator(key('F9', { ctrlKey: true }), false)).toEqual({ kind: 'ok', accelerator: 'CommandOrControl+F9' });
    expect(captureAccelerator(key('ArrowUp', { metaKey: true, altKey: true }), false)).toEqual({ kind: 'ok', accelerator: 'Super+Alt+Up' });
  });
  it('chỉ bấm phím bổ trợ thì chờ tiếp; Esc trần thì huỷ', () => {
    expect(captureAccelerator(key('ShiftLeft', { shiftKey: true }), true).kind).toBe('wait');
    expect(captureAccelerator(key('MetaRight', { metaKey: true }), true).kind).toBe('wait');
    expect(captureAccelerator(key('Escape'), true).kind).toBe('cancel');
  });
  it('thiếu phím bổ trợ, chỉ Shift, hay phím lạ → báo lỗi', () => {
    for (const k of [key('KeyR'), key('KeyR', { shiftKey: true }), key('F5')]) {
      const r = captureAccelerator(k, true);
      expect(r.kind).toBe('invalid'); expect((r as any).error).toMatch(/Hold Ctrl, Alt or ⌘ with the main key/);
    }
    expect(captureAccelerator(key('CapsLock', { metaKey: true }), true).kind).toBe('invalid');
  });
  it('validateAccelerator', () => {
    expect(validateAccelerator('CommandOrControl+Shift+R')).toBeNull();
    expect(validateAccelerator('Alt+F24')).toBeNull();
    expect(validateAccelerator('Shift+R')).not.toBeNull();
    expect(validateAccelerator('R')).not.toBeNull();
    expect(validateAccelerator('Ctrl+')).not.toBeNull();
    expect(validateAccelerator('Alt+A+B')).not.toBeNull();
    expect(validateAccelerator('Alt+F25')).not.toBeNull();
    expect(validateAccelerator('Alt+Alt+R')).not.toBeNull();
    expect(validateAccelerator('')).not.toBeNull();
  });
  it('acceleratorKeys: chữ hiện theo nền tảng', () => {
    expect(acceleratorKeys(DEFAULT_SHORTCUT, true)).toEqual(['⌘', '⌥', '⇧', 'R']);
    expect(acceleratorKeys(DEFAULT_SHORTCUT, false)).toEqual(['Ctrl', 'Alt', 'Shift', 'R']);
  });
});

describe('áp phím qua bridge (giả)', () => {
  let set: ReturnType<typeof vi.fn>, get: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    replaceState(clone(fresh()));
    delete (state.settings as any).shortcut;
    toastMock.mockClear();
    shortcutUi.error = ''; shortcutUi.busy = false; shortcutUi.capturing = false;
    set = vi.fn(); get = vi.fn();
    (window as any).cuNot = { platform: 'darwin', shortcut: { set, get, onToggle: vi.fn() } };
  });
  afterEach(() => { delete (window as any).cuNot; });

  it('thiếu cấu hình thì dùng mặc định', () => {
    expect(shortcutCfg()).toEqual({ enabled: true, accelerator: DEFAULT_SHORTCUT });
  });
  it('lúc mở app: gửi phím đã lưu; đã lưu là tắt thì gửi null', async () => {
    state.settings.shortcut = { enabled: true, accelerator: 'Alt+F5' };
    set.mockResolvedValue({ ok: true, accelerator: 'Alt+F5' } as ShortcutResult);
    expect(await applySavedShortcut()).toBe(true);
    expect(set).toHaveBeenLastCalledWith('Alt+F5');
    state.settings.shortcut = { enabled: false, accelerator: 'Alt+F5' };
    set.mockResolvedValue({ ok: true, accelerator: null } as ShortcutResult);
    await applySavedShortcut();
    expect(set).toHaveBeenLastCalledWith(null);
    expect(shortcutCfg()).toEqual({ enabled: false, accelerator: 'Alt+F5' });
  });
  it('đổi phím thành công thì lưu, không toast lỗi', async () => {
    set.mockResolvedValue({ ok: true, accelerator: 'Alt+F6' });
    expect(await applyShortcut({ enabled: true, accelerator: 'Alt+F6' })).toBe(true);
    expect(shortcutCfg()).toEqual({ enabled: true, accelerator: 'Alt+F6' });
    expect(shortcutUi.error).toBe(''); expect(toastMock).not.toHaveBeenCalled();
  });
  it('thất bại: hiện lỗi tiếng Việt, cấu hình quay về phím còn hoạt động', async () => {
    state.settings.shortcut = { enabled: true, accelerator: 'Alt+F5' };
    set.mockResolvedValue({ ok: false, error: 'Phím này đang được app khác dùng.', accelerator: 'Alt+F5' });
    expect(await applyShortcut({ enabled: true, accelerator: 'Alt+F6' })).toBe(false);
    expect(shortcutCfg()).toEqual({ enabled: true, accelerator: 'Alt+F5' });
    expect(shortcutUi.error).toBe('Phím này đang được app khác dùng.');
    expect(toastMock).toHaveBeenCalledWith('Phím này đang được app khác dùng.', 'error', expect.any(Number));
  });
  it('thất bại khi đang tắt (accelerator null) thì UI vẫn là tắt, nhớ phím cũ', async () => {
    state.settings.shortcut = { enabled: false, accelerator: 'Alt+F5' };
    set.mockResolvedValue({ ok: false, error: 'Lỗi.', accelerator: null });
    await applyShortcut({ enabled: true, accelerator: 'Alt+F6' });
    expect(shortcutCfg()).toEqual({ enabled: false, accelerator: 'Alt+F5' });
  });
  it('IPC ném lỗi: báo lỗi chung và đồng bộ lại theo get()', async () => {
    state.settings.shortcut = { enabled: true, accelerator: 'Alt+F6' };
    set.mockRejectedValue(new Error('ipc'));
    get.mockResolvedValue({ accelerator: 'Alt+F5', registered: true });
    expect(await applyShortcut({ enabled: true, accelerator: 'Alt+F6' })).toBe(false);
    expect(shortcutCfg()).toEqual({ enabled: true, accelerator: 'Alt+F5' });
    expect(shortcutUi.error).toMatch(/The old one still works/);
    expect(toastMock).toHaveBeenCalled();
  });
  it('đặt lại mặc định và tắt/bật', async () => {
    state.settings.shortcut = { enabled: true, accelerator: 'Alt+F5' };
    set.mockImplementation(async (a: string | null) => ({ ok: true, accelerator: a }));
    await resetShortcut();
    expect(set).toHaveBeenLastCalledWith(DEFAULT_SHORTCUT);
    expect(shortcutCfg()).toEqual({ enabled: true, accelerator: DEFAULT_SHORTCUT });
    await toggleShortcut(false);
    expect(set).toHaveBeenLastCalledWith(null);
    expect(shortcutCfg()).toEqual({ enabled: false, accelerator: DEFAULT_SHORTCUT });
    await toggleShortcut(true);
    expect(set).toHaveBeenLastCalledWith(DEFAULT_SHORTCUT);
  });
  it('bản web (không có bridge) không làm gì', async () => {
    delete (window as any).cuNot;
    expect(await applyShortcut({ enabled: true, accelerator: 'Alt+F6' })).toBe(false);
  });
});
