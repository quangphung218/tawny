// @vitest-environment node
import { mkdtempSync, existsSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PAD, SHEET_W, windowBounds } from '../../electron/popup-place';

/* Cửa sổ nổi (electron/meeting-popup.ts, #288, #328): kiểm dữ liệu, hẹn giờ tự ẩn, vị trí, kéo, chuột đi xuyên phần trong suốt. */

const fake = vi.hoisted(() => {
  const disp = (id: number, label: string, x: number) => ({ id, label, bounds: { x, y: 0, width: 1440, height: 900 }, workArea: { x, y: 25, width: 1440, height: 875 } });
  return { win: null as any, made: 0, on: {} as Record<string, () => void>, main: disp(1, 'Built-in', 0), ext: disp(2, 'DELL', 1440), all: [] as any[], cursor: 0, sent: [] as [string, any][] };
});
vi.mock('electron', () => ({
  app: { getLocale: () => 'en' },
  BrowserWindow: class {
    bounds = { x: 0, y: 0, width: 0, height: 0 }; visible = false; gone = false; ignore: unknown[] = []; ev: Record<string, () => void> = {}; wev: Record<string, () => void> = {};
    webContents = { on: (e: string, cb: () => void) => { this.wev[e] = cb; }, send: (c: string, v: any) => { fake.sent.push([c, v]); }, setWindowOpenHandler() {} };
    constructor(public options: any) { fake.win = this; fake.made++; }
    on(e: string, cb: () => void) { this.ev[e] = cb; }
    setAlwaysOnTop() {} setContentProtection() {} setVisibleOnAllWorkspaces() {} loadURL() {} setShape() {} setIgnoreMouseEvents(...a: unknown[]) { this.ignore = a; }
    destroy() { this.gone = true; this.ev.closed?.(); }
    isDestroyed() { return this.gone; } isVisible() { return this.visible; }
    getBounds() { return { ...this.bounds }; } setBounds(b: any) { this.bounds = { ...b }; }
    showInactive() { this.visible = true; } hide() { this.visible = false; }
  },
  screen: {
    on: (e: string, cb: () => void) => { fake.on[e] = cb; }, getAllDisplays: () => fake.all, getCursorScreenPoint: () => ({ x: fake.cursor, y: 0 }),
    getDisplayNearestPoint: (p: any) => fake.all.find(d => p.x >= d.bounds.x && p.x < d.bounds.x + 1440) || fake.all[0],
    getDisplayMatching: (r: any) => fake.all.find(d => r.x + r.width / 2 >= d.bounds.x && r.x + r.width / 2 < d.bounds.x + 1440) || fake.all[0],
  },
}));
const M = await import('../../electron/meeting-popup');
const { AUTO_HIDE_MS, RESULT_MS, autoHideTimer, hidePopup, isPopupAction, parsePopupLines, parsePopupLive, parsePopupView, popupCardShown, popupDrag, popupHold, popupHover, popupLines, popupResize, setupMeetingPopup, showPopup, warmPopup } = M;

describe('parsePopupView', () => {
  it('thẻ: giữ đúng trường, theme lạ là sáng, không có tên app thì không có Luôn ghi', () => {
    expect(parsePopupView({ kind: 'card', app: 'Zoom', title: 'Họp', always: true, theme: 'x', extra: 1 })).toEqual({ kind: 'card', app: 'Zoom', title: 'Họp', always: true, theme: 'light' });
    expect(parsePopupView({ kind: 'card', title: 'x'.repeat(500), always: true, theme: 'dark' })).toEqual({ kind: 'card', app: '', title: 'x'.repeat(120), always: false, theme: 'dark' });
  });

  it('đang ghi: cờ sai kiểu thành false', () => {
    expect(parsePopupView({ kind: 'bar', title: 'Họp', live: 1, other: 'on', quiet: 1, remind: true, end: 'Zoom' }))
      .toEqual({ kind: 'bar', title: 'Họp', live: false, other: 'on', quiet: false, remind: true, end: 'Zoom', warn: '', theme: 'light' });
    expect(['zero', 'quiet', 'x', 1].map(warn => (parsePopupView({ kind: 'bar', warn }) as any).warn)).toEqual(['zero', 'quiet', '', '']);
    // Tên cuộc họp vừa bắt đầu (#398) và id ghi chú của khung và của từng câu (#399) phải qua được tiến trình chính
    expect(parsePopupView({ kind: 'bar', end: 'Zoom', next: ' Họp B ', note: 'a' })).toMatchObject({ next: 'Họp B', note: 'a' }); expect(parsePopupView({ kind: 'bar', next: 1, note: 2 })).not.toHaveProperty('next'); expect(isPopupAction('switch')).toBe(true);
    expect(parsePopupLines([{ id: 1, text: 'x', note: 'a' }])[0]).toMatchObject({ note: 'a' });
    expect(parsePopupView({ kind: 'bar', warn: 'lost', other: 'them' })).toMatchObject({ warn: 'lost', other: 'them' }); expect(isPopupAction('warn-close')).toBe(true);
  });

  it('kết quả: trạng thái lạ thì null, bước và phần đã lưu được kiểm', () => {
    expect(parsePopupView({ kind: 'after', state: 'failed', title: 'Họp', line: 'x', kept: 'all', step: 9 })).toEqual({ kind: 'after', state: 'failed', title: 'Họp', line: 'x', kept: 'all', step: 2, theme: 'light' });
    expect(parsePopupView({ kind: 'after', state: 'x' })).toBeNull();
    expect((parsePopupView({ kind: 'after', state: 'busy', kept: 'x' }) as any).kept).toBe('');
  });

  it('sai kiểu hay thiếu tên thì null', () => {
    expect(parsePopupView(null)).toBeNull();
    expect(parsePopupView({ kind: 'card', app: '  ' })).toBeNull();
    expect(parsePopupView({ kind: 'other', app: 'Zoom' })).toBeNull();
  });

  it('mức âm kẹp trong 0..1, người nói lạ thành rỗng', () => {
    expect(parsePopupLive({ seconds: 61.9, paused: 'x', mic: 4, sys: Number.NaN, who: 'both', writing: 1 })).toEqual({ seconds: 61, paused: false, mic: 1, sys: 0, who: 'both', writing: false });
    expect(parsePopupLive({ who: 'x' })!.who).toBe(''); expect(parsePopupLive('x')).toBeNull();
  });

  it('lời thoại: 200 dòng cuối, bỏ dòng trống hay sai kiểu, có chỗ cho người nói và bản dịch', () => {
    const l = parsePopupLines([null, { text: ' ' }, ...Array.from({ length: 250 }, (_, i) => ({ id: i, text: 'c' + i, t: 1.5 }))]);
    expect(l).toHaveLength(200); expect(l.at(-1)).toEqual({ id: 249, text: 'c249', t: 1, voice: '', who: '', tr: '' }); expect(parsePopupLines('x')).toEqual([]);
    // Bản dịch và trạng thái chờ dịch (#287)
    expect(parsePopupLines([{ text: 'a', tr: ' b ', wait: 1 }, { text: 'a', tr: 7, wait: true }]).map(x => [x.tr, x.wait])).toEqual([['b', undefined], ['', true]]); expect([true, 1, undefined].map(tr => (parsePopupView({ kind: 'bar', tr }) as any).tr)).toEqual([true, undefined, undefined]);
    expect(parsePopupLines(['me', 'them', 'both', 7].map(voice => ({ text: 'a', voice, who: 'x'.repeat(90) }))).map(x => [x.voice, x.who.length])).toEqual([['me', 80], ['them', 80], ['', 80], ['', 80]]);
  });

  it('chỉ nhận nút của trang; timeout và fallback do tiến trình chính gửi nên không nhận', () => {
    expect(['rec', 'dismiss', 'always', 'stop', 'keep', 'mark', 'hide', 'open', 'later', 'retry'].every(isPopupAction)).toBe(true);
    expect(['quit', 'timeout', 'fallback', 'ask'].some(isPopupAction)).toBe(false);
  });
});

describe('cửa sổ', () => {
  const CARD = { kind: 'card', app: 'Zoom' }; const BAR = { kind: 'bar', title: 'Họp' }; const DONE = { kind: 'after', state: 'notes', title: 'Họp' };
  const dir = mkdtempSync(path.join(tmpdir(), 'tawny-popup-')); const placeFile = path.join(dir, 'popup-place.json');
  const cards: boolean[] = []; const timeout = vi.fn(); const SHEET = { x: PAD.x, y: PAD.top, width: SHEET_W, height: 154 };
  const at = (d: any, c: any) => windowBounds(d.workArea, c);
  const ready = () => { fake.win.wev['did-finish-load'](); popupResize(SHEET); };
  const drop = (x: number, y: number) => { const b = fake.win.getBounds(); popupDrag({ phase: 'start', x: 100, y: 100 }); popupDrag({ phase: 'move', x: 110, y: 110 }); popupDrag({ phase: 'end', x: 100 + x - b.x - SHEET.x, y: 100 + y - b.y - SHEET.y }); };
  /** Ghi file là việc thật, không theo đồng hồ giả */
  const io = async () => { for (let i = 0; i < 20; i++) await new Promise(r => setImmediate(r)); };
  /** Chờ tới khi đúng (máy CI đọc, ghi file chậm hơn); hết 5 giây thì để expect sau đó báo đỏ */
  const until = async (ok: () => boolean) => { const end = performance.now() + 5000; while (!ok() && performance.now() < end) await io(); };
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] }); cards.length = 0; timeout.mockClear(); fake.all = [fake.main, fake.ext]; fake.cursor = 0; fake.sent.length = 0;
    M.destroyPopup(); setupMeetingPopup({ url: 'x', preload: 'x', placeFile, onTimeout: timeout, onCard: on => cards.push(on) }); await M.forgetPopupPlace();
  });
  afterEach(() => { M.destroyPopup(); vi.useRealTimers(); });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('không nhận focus, chuột đi xuyên tới khi con trỏ ở trên tờ giấy', () => {
    showPopup(BAR); expect(fake.win.options).toMatchObject({ focusable: false, acceptFirstMouse: true, transparent: true, show: false });
    expect(fake.win.visible).toBe(false); ready(); expect(fake.win.visible).toBe(true);
    if (process.platform === 'linux') return;
    expect(fake.win.ignore).toEqual([true, { forward: true }]);
    popupHover(true); expect(fake.win.ignore).toEqual([false]);
    popupHover(false); expect(fake.win.ignore).toEqual([true, { forward: true }]);
  });

  it('warmPopup chỉ tạo cửa sổ ẩn; lúc cần thì dùng lại', () => {
    const n = fake.made; warmPopup(); fake.win.wev['did-finish-load'](); expect([fake.made - n, fake.win.visible]).toEqual([1, false]);
    showPopup(BAR); popupResize(SHEET); expect([fake.made - n, fake.win.visible]).toEqual([1, true]);
  });

  it('app tự dừng ghi (#361, #366): không tự ẩn như kết quả thường, ở lại tới khi người dùng bấm', () => {
    for (const state of ['lost-mic', 'lost-both', 'stop-error', 'stop-max', 'stop-silence', 'stop-calendar', 'stop-sleep']) { showPopup({ ...DONE, state }); if (state === 'lost-mic') ready(); else popupResize(SHEET); vi.advanceTimersByTime(M.RESULT_MS * 10); expect(fake.win.visible).toBe(true); expect(timeout).not.toHaveBeenCalled(); }
    showPopup(DONE); popupResize(SHEET); vi.advanceTimersByTime(M.RESULT_MS + 500); expect(fake.win.visible).toBe(false); expect(timeout).toHaveBeenCalledTimes(1);
  });

  it('khung cửa sổ đứng yên khi tờ giấy đổi cỡ; chưa kéo thì ở góc phải trên màn hình có con trỏ', () => {
    fake.cursor = 2000; showPopup(BAR); ready(); expect(fake.win.getBounds()).toEqual(at(fake.ext, 'tr'));
    fake.cursor = 0; popupResize({ ...SHEET, width: 176, height: 42 }); showPopup({ ...BAR, end: 'Zoom' }); expect(fake.win.getBounds()).toEqual(at(fake.ext, 'tr'));
  });

  it('kéo tới góc dưới trái màn hình hai: hút vào góc, nhớ qua lần mở sau; rút màn hình thì sang màn còn lại, cắm lại thì về (check 7)', async () => {
    showPopup(BAR); ready(); drop(1500, 560); expect(fake.win.getBounds()).toEqual(at(fake.ext, 'bl'));
    expect(fake.sent.filter(x => x[0] === 'tawny:popup-place').at(-1)![1].corner).toBe('bl');
    await until(() => existsSync(placeFile) && readFileSync(placeFile, 'utf8').endsWith('}')); expect(JSON.parse(readFileSync(placeFile, 'utf8'))).toMatchObject({ corner: 'bl', id: 2, label: 'DELL' });
    fake.all = [fake.main]; fake.on['display-removed'](); expect(fake.win.getBounds()).toEqual(at(fake.main, 'bl'));
    fake.all = [fake.main, { ...fake.ext, id: 7 }]; fake.on['display-added'](); expect(fake.win.getBounds()).toEqual(at(fake.ext, 'bl'));
    // Mở lại app: module mới đọc file
    M.destroyPopup(); vi.resetModules(); const again = await import('../../electron/meeting-popup');
    again.setupMeetingPopup({ url: 'x', preload: 'x', placeFile, onTimeout() {} }); again.showPopup(BAR);
    await until(() => fake.win.getBounds().x === at(fake.ext, 'bl').x); expect(fake.win.getBounds()).toEqual(at(fake.ext, 'bl')); again.destroyPopup();
  });

  it('kéo rồi Xoá toàn bộ dữ liệu ngay: không để lại file vị trí', async () => {
    showPopup(BAR); ready(); drop(50, 60); await M.forgetPopupPlace(); await io(); expect(existsSync(placeFile)).toBe(false);
  });

  it('kéo: move hay end mà chưa có start, hay số sai, thì cửa sổ đứng yên', () => {
    showPopup(BAR); ready(); const b = fake.win.getBounds();
    for (const m of [{ phase: 'move', x: 5, y: 5 }, { phase: 'end', x: 5, y: 5 }, { phase: 'start', x: Number.NaN, y: 1 }, { phase: 'move', x: 9, y: 9 }, null]) expect(() => popupDrag(m)).not.toThrow();
    expect(fake.win.getBounds()).toEqual(b);
  });

  it('đang mờ ra mà có nội dung mới: không bị ẩn, lần ẩn sau vẫn chạy đủ', () => {
    showPopup(BAR); ready(); hidePopup(); showPopup(CARD); popupResize(SHEET); vi.advanceTimersByTime(1000); expect(fake.win.visible).toBe(true);
    fake.sent.length = 0; hidePopup(); expect(fake.sent.map(x => x[0])).toContain('tawny:popup-leave'); vi.advanceTimersByTime(1000); expect(fake.win.visible).toBe(false);
  });

  it('ẩn, hiện lại rồi ẩn ngay trong lúc còn đang mờ ra: trang nhận lệnh mờ ra lần nữa', () => {
    showPopup(BAR); ready(); hidePopup(); showPopup(BAR); fake.sent.length = 0; hidePopup(); expect(fake.sent.map(x => x[0])).toContain('tawny:popup-leave');
  });

  it('thẻ tự ẩn sau 10 giây; phím tắt của thẻ chỉ mở khi thẻ chờ trả lời', () => {
    showPopup(CARD); expect(popupCardShown()).toBe(true); ready(); vi.advanceTimersByTime(AUTO_HIDE_MS - 1); expect(timeout).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1); expect(timeout.mock.calls).toEqual([[false]]); expect(popupCardShown()).toBe(false);
    showPopup(CARD); popupHold(); showPopup(BAR); showPopup(CARD); hidePopup(); expect(cards).toEqual([true, false, true, false, true, false]);
  });

  it('kết quả ở lại 20 giây, rê chuột thì ở lại; đang ghi, đang viết và lỗi thì không tự ẩn', () => {
    showPopup(DONE); ready(); vi.advanceTimersByTime(RESULT_MS - 1); popupHover(true); vi.advanceTimersByTime(60_000); expect(timeout).not.toHaveBeenCalled();
    popupHover(false); vi.advanceTimersByTime(RESULT_MS); expect(timeout.mock.calls).toEqual([[true]]);
    for (const v of [BAR, { ...DONE, state: 'busy' }, { ...DONE, state: 'failed' }]) { showPopup(v); popupResize(SHEET); vi.advanceTimersByTime(600_000); }
    expect(timeout).toHaveBeenCalledTimes(1);
  });

  it('cùng một kết quả gửi lại (đổi theme): không đếm lại 20 giây', () => {
    showPopup(DONE); ready(); vi.advanceTimersByTime(15_000); showPopup({ ...DONE, theme: 'dark' }); popupResize(SHEET); vi.advanceTimersByTime(5000); expect(timeout).toHaveBeenCalledTimes(1);
  });

  it('trang popup crash: tạo cửa sổ mới với đúng nội dung và lời thoại đang có; crash liền lần nữa thì thôi', async () => {
    showPopup(BAR); popupLines([{ id: 0, text: 'một' }]); ready(); const old = fake.win; const n = fake.made;
    old.wev['render-process-gone'](); await io(); expect(fake.made).toBe(n + 1); fake.sent.length = 0; ready();
    expect(fake.win.visible).toBe(true); expect(fake.sent.map(x => x[0])).toEqual(expect.arrayContaining(['tawny:popup-show', 'tawny:popup-lines'])); expect(fake.sent.find(x => x[0] === 'tawny:popup-lines')![1]).toHaveLength(1);
    fake.win.wev['render-process-gone'](); await io(); expect(fake.made).toBe(n + 1);
  });
});

describe('autoHideTimer', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('tự ẩn sau 10 giây', () => {
    const hide = vi.fn(); const t = autoHideTimer(AUTO_HIDE_MS, hide);
    expect(AUTO_HIDE_MS).toBe(10_000);
    t.start();
    vi.advanceTimersByTime(9_999); expect(hide).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1); expect(hide).toHaveBeenCalledTimes(1);
    expect(t.pending).toBe(false);
  });

  it('start lại (thẻ mới) thì đếm lại từ đầu', () => {
    const hide = vi.fn(); const t = autoHideTimer(15_000, hide);
    t.start(); vi.advanceTimersByTime(10_000);
    t.start(); vi.advanceTimersByTime(10_000);
    expect(hide).not.toHaveBeenCalled();
    vi.advanceTimersByTime(5_000); expect(hide).toHaveBeenCalledTimes(1);
  });

  it('rê chuột vào thì tạm dừng, rời ra thì đếm lại đủ thời gian', () => {
    const hide = vi.fn(); const t = autoHideTimer(15_000, hide);
    t.start(); vi.advanceTimersByTime(14_000);
    t.hover(true); vi.advanceTimersByTime(60_000);
    expect(hide).not.toHaveBeenCalled();
    t.hover(false); vi.advanceTimersByTime(14_999);
    expect(hide).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1); expect(hide).toHaveBeenCalledTimes(1);
  });

  it('đã dừng (ẩn tay, bấm nút) thì rời chuột không bật lại hẹn giờ', () => {
    const hide = vi.fn(); const t = autoHideTimer(15_000, hide);
    t.start(); t.hover(true); t.stop(); t.hover(false);
    vi.advanceTimersByTime(30_000);
    expect(hide).not.toHaveBeenCalled();
    expect(t.pending).toBe(false);
  });
});
