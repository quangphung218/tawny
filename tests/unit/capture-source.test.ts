// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

/* Hộp chọn màn hình hay cửa sổ (#125): electron/capture-source.ts với ipcMain giả */

const ipc = vi.hoisted(() => ({ handlers: new Map<string, (...a: any[]) => any>() }));
vi.mock('electron', () => ({ ipcMain: { handle: (ch: string, cb: (...a: any[]) => any) => ipc.handlers.set(ch, cb) } }));
const { answerDisplayMedia, createCaptureChoice, kindOf, listSources, pickVideo, pickWindow, setupCapturePicker } = await import('../../electron/capture-source');

const src = (id: string, name = id) => ({ id, name, thumbnail: { toDataURL: () => `data:image/png;base64,${id}` } });
const LIST = [src('screen:1:0', 'Entire screen'), src('screen:2:0', 'Screen 2'), src('window:42:0', 'Meeting notes — Editor')];

beforeEach(() => { ipc.handlers.clear(); });

describe('pickVideo, kindOf', () => {
  it('nguồn đã chọn nếu còn; không chọn hay không còn thì màn hình đầu tiên', () => {
    expect(kindOf('window:42:0')).toBe('window');
    expect(kindOf('screen:1:0')).toBe('screen');
    expect(pickVideo(LIST, 'window:42:0')?.id).toBe('window:42:0');
    expect(pickVideo(LIST, 'screen:2:0')?.id).toBe('screen:2:0');
    expect(pickVideo(LIST, 'window:7:0')?.id).toBe('screen:1:0');
    expect(pickVideo(LIST, null)?.id).toBe('screen:1:0');
    expect(pickVideo([src('window:1:0')], null)).toBeUndefined();
  });
});

describe('createCaptureChoice', () => {
  it('chỉ nhận id của lần liệt kê gần nhất', () => {
    const c = createCaptureChoice();
    expect(c.choose('screen:1:0')).toBe(false);
    c.listed(['screen:1:0', 'window:42:0']);
    expect(c.choose('window:99:0')).toBe(false);
    expect(c.choose(42)).toBe(false);
    expect(c.get()).toBeNull();
    expect(c.choose('window:42:0')).toBe(true);
    expect(c.get()).toBe('window:42:0');
    expect(c.choose('nope')).toBe(false);
    expect(c.get()).toBe('window:42:0');
  });
  it('nhớ trong một bản ghi: rec-state lặp lại không xoá; bắt đầu hay dừng ghi thì quên', () => {
    const c = createCaptureChoice(); c.listed(['window:42:0']);
    c.choose('window:42:0'); c.sync(false);
    expect(c.get()).toBe('window:42:0');
    c.sync(true);
    expect(c.get()).toBeNull();
    c.choose('window:42:0'); c.sync(true); c.sync(true);
    expect(c.get()).toBe('window:42:0');
    c.sync(false);
    expect(c.get()).toBeNull();
  });
});

describe('listSources', () => {
  it('trả nguồn kèm ảnh thu nhỏ và nguồn đã chọn; quyền bị từ chối thì báo lỗi quyền, không gọi desktopCapturer', async () => {
    const c = createCaptureChoice();
    const sources = vi.fn(async () => LIST);
    expect(await listSources({ screenAccess: () => 'denied', ownIds: () => [], sources }, c)).toEqual({ ok: false, error: 'permission' });
    expect(await listSources({ screenAccess: () => 'restricted', ownIds: () => [], sources }, c)).toEqual({ ok: false, error: 'permission' });
    expect(sources).not.toHaveBeenCalled();
    const r = await listSources({ screenAccess: () => 'not-determined', ownIds: () => [], sources }, c);
    expect(r).toEqual({ ok: true, chosen: null, sources: [
      { id: 'screen:1:0', name: 'Entire screen', kind: 'screen', thumb: 'data:image/png;base64,screen:1:0' },
      { id: 'screen:2:0', name: 'Screen 2', kind: 'screen', thumb: 'data:image/png;base64,screen:2:0' },
      { id: 'window:42:0', name: 'Meeting notes — Editor', kind: 'window', thumb: 'data:image/png;base64,window:42:0' },
    ] });
    c.choose('window:42:0');
    expect(await listSources({ screenAccess: () => 'granted', ownIds: () => [], sources }, c)).toMatchObject({ ok: true, chosen: 'window:42:0' });
    // Cửa sổ của chính app có cờ own: hộp chọn của tự chụp slide bỏ qua (#266)
    const mine = await listSources({ screenAccess: () => 'granted', ownIds: () => ['window:42:0'], sources }, c);
    expect(mine.ok && mine.sources.map(x => x.own)).toEqual([undefined, undefined, true]);
    expect(await listSources({ screenAccess: () => 'granted', ownIds: () => [], sources: async () => [] }, c)).toEqual({ ok: false, error: 'capture' });
    expect(await listSources({ screenAccess: () => 'granted', ownIds: () => [], sources: async () => { throw new Error('x'); } }, c)).toEqual({ ok: false, error: 'capture' });
  });
});

describe('setupCapturePicker IPC', () => {
  it('trang ngoài app không liệt kê, không chọn được', async () => {
    const c = createCaptureChoice();
    setupCapturePicker({ isAppUrl: u => u.startsWith('app://'), screenAccess: () => 'granted', ownIds: () => [], sources: async () => LIST, windowIds: async () => ['window:42:0'] }, c);
    const app = { senderFrame: { url: 'app://tawny/index.html' } }; const web = { senderFrame: { url: 'https://evil.example/' } };
    expect(await ipc.handlers.get('tawny:capture-sources')!(web)).toEqual({ ok: false, error: 'capture' });
    expect(await ipc.handlers.get('tawny:capture-sources')!(app)).toMatchObject({ ok: true });
    expect(ipc.handlers.get('tawny:capture-choose')!(web, 'window:42:0')).toBe(false);
    expect(c.get()).toBeNull();
    expect(ipc.handlers.get('tawny:capture-choose')!(app, 'window:42:0')).toBe(true);
    expect(c.get()).toBe('window:42:0');
    // Tự chụp slide (#266)
    expect(ipc.handlers.get('tawny:capture-arm')!(web, 'window:42:0')).toBe(false);
    expect(c.take()).toBeNull();
    expect(ipc.handlers.get('tawny:capture-arm')!(app, 'window:42:0')).toBe(true);
    expect(c.take()).toBe('window:42:0');
    const visible = ipc.handlers.get('tawny:capture-visible')!;
    expect(await visible(web, 'window:42:0')).toBe(false);
    expect(await visible(app, 'window:42:0')).toBe(true);
    expect(await visible(app, 'window:7:0')).toBe(false);
  });
});

describe('answerDisplayMedia', () => {
  const sources = vi.fn(async (types: string[]) => LIST.filter(s => types.includes(kindOf(s.id))));
  beforeEach(() => { sources.mockClear(); });
  it('có xin âm thanh (âm thanh của máy dự phòng): màn hình chính kèm loopback, bỏ qua nguồn đã chọn', async () => {
    expect(await answerDisplayMedia({ audioRequested: true }, sources, 'window:42:0')).toEqual({ video: LIST[0], audio: 'loopback' });
    expect(sources).toHaveBeenCalledWith(['screen']);
    expect(await answerDisplayMedia({ audioRequested: true }, async () => [], null)).toEqual({});
  });
  it('chỉ hình (Chụp, Quay màn hình): nguồn đã chọn, không âm thanh; chưa chọn thì màn hình chính', async () => {
    expect(await answerDisplayMedia({ audioRequested: false }, sources, 'window:42:0')).toEqual({ video: LIST[2] });
    expect(sources).toHaveBeenLastCalledWith(['screen', 'window']);
    expect(await answerDisplayMedia({ audioRequested: false }, sources, 'screen:2:0')).toEqual({ video: LIST[1] });
    expect(sources).toHaveBeenLastCalledWith(['screen']);
    expect(await answerDisplayMedia({ audioRequested: false }, sources, null)).toEqual({ video: LIST[0] });
  });

  it('tự chụp slide (#266): đúng cửa sổ đã dành, một lần; cửa sổ không còn thì trả rỗng, không quay về màn hình', async () => {
    const c = createCaptureChoice(); c.listed(LIST.map(s => s.id));
    expect(c.arm('screen:1:0')).toBe(false); expect(c.arm('window:99:0')).toBe(false); expect(c.arm(7)).toBe(false);
    expect(c.take()).toBeNull();
    c.choose('screen:2:0'); expect(c.arm('window:42:0')).toBe(true);
    // Yêu cầu có âm thanh (âm thanh của máy) không lấy mất cửa sổ đã dành
    expect(await answerDisplayMedia({ audioRequested: true }, sources, c.get(), c.take)).toEqual({ video: LIST[0], audio: 'loopback' });
    expect(await answerDisplayMedia({ audioRequested: false }, sources, c.get(), c.take)).toEqual({ video: LIST[2] });
    expect(sources).toHaveBeenLastCalledWith(['window']);
    // Lần sau là chụp tay: nguồn chụp tay giữ nguyên
    expect(await answerDisplayMedia({ audioRequested: false }, sources, c.get(), c.take)).toEqual({ video: LIST[1] });
    c.arm('window:42:0');
    expect(await answerDisplayMedia({ audioRequested: false }, async types => LIST.slice(0, 2).filter(s => types.includes(kindOf(s.id))), 'screen:2:0', c.take)).toEqual({});
    expect(pickWindow(LIST, 'screen:1:0')).toBeUndefined();
    // Renderer bỏ cửa sổ đã dành (getDisplayMedia lỗi trước khi tới đây): lần chụp tay kế tiếp dùng nguồn của chụp tay
    c.arm('window:42:0'); c.arm(null); expect(await answerDisplayMedia({ audioRequested: false }, sources, 'screen:2:0', c.take)).toEqual({ video: LIST[1] });
    // Bắt đầu hay dừng ghi: quên cửa sổ đã dành
    c.arm('window:42:0'); c.sync(true); expect(c.take()).toBeNull();
  });
});
