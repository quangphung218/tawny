import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/* Cửa sổ nổi khi vào họp (electron/meeting-popup.ts, #288): vị trí góc phải trên, chiều cao, kiểm dữ liệu, hẹn giờ tự ẩn và tạm dừng khi rê chuột. */

/** Cửa sổ giả: nhớ khung, hiện/ẩn; drag() là người dùng kéo */
const fake = vi.hoisted(() => ({ win: null as any, area: { x: 0, y: 25, width: 1440, height: 875 } }));
vi.mock('electron', () => ({
  app: { getLocale: () => 'en' },
  BrowserWindow: class {
    bounds = { x: 0, y: 0, width: 0, height: 0 }; visible = false; loaded: () => void = () => {};
    webContents = { on: (e: string, cb: () => void) => { if (e === 'did-finish-load') this.loaded = cb; }, send() {}, setWindowOpenHandler() {} };
    constructor(public options: any) { fake.win = this; }
    on() {} setAlwaysOnTop() {} setContentProtection() {} setVisibleOnAllWorkspaces() {} loadURL() {} destroy() {}
    isDestroyed() { return false; } isVisible() { return this.visible; }
    getBounds() { return { ...this.bounds }; } setBounds(b: any) { this.bounds = { ...b }; }
    showInactive() { this.visible = true; } hide() { this.visible = false; }
    drag(x: number, y: number) { Object.assign(this.bounds, { x, y }); }
  },
  screen: { getCursorScreenPoint: () => ({ x: 0, y: 0 }), getDisplayNearestPoint: () => ({ workArea: fake.area }), getDisplayMatching: () => ({ workArea: fake.area }) },
}));
const { AUTO_HIDE_MS, POPUP_MARGIN, POPUP_W, autoHideTimer, hidePopup, isPopupAction, movedBounds, parsePopupLive, parsePopupView, popupBounds, popupCardShown, popupHeight, popupHold, popupResize, popupWidth, setupMeetingPopup, showPopup } = await import('../../electron/meeting-popup');

describe('popupBounds', () => {
  it('đặt ở góc phải trên của vùng làm việc, cách mép 12px', () => {
    expect(POPUP_MARGIN).toBe(12);
    expect(popupBounds({ x: 0, y: 25, width: 1440, height: 875 }, { width: 376, height: 132 }))
      .toEqual({ x: 1440 - 376 - 12, y: 25 + 12, width: 376, height: 132 });
  });

  it('màn hình chính không bắt đầu ở 0 (màn phụ bên trái): cộng gốc toạ độ', () => {
    expect(popupBounds({ x: -1920, y: 0, width: 1920, height: 1050 }, { width: 360, height: 120.4 }))
      .toEqual({ x: -1920 + 1920 - 360 - 12, y: 12, width: 360, height: 120 });
  });

  it('màn phụ bên phải, lệch dọc: góc phải trên của chính màn đó', () => {
    const wa = { x: 1440, y: -200, width: 2560, height: 1415 };
    const b = popupBounds(wa, { width: 376, height: 132 });
    expect(b).toEqual({ x: 1440 + 2560 - 376 - 12, y: -200 + 12, width: 376, height: 132 });
    expect(b.x).toBeGreaterThanOrEqual(wa.x);
    expect(b.x + b.width).toBe(wa.x + wa.width - 12);
  });

  it('màn phụ bên trái, thấp hơn màn chính: popup nằm trong màn phụ', () => {
    const wa = { x: -1680, y: 300, width: 1680, height: 1025 };
    const b = popupBounds(wa, { width: 376, height: 132 });
    expect(b).toEqual({ x: -376 - 12, y: 300 + 12, width: 376, height: 132 });
    expect(b.x + b.width).toBeLessThan(0);
  });
});

describe('popupBounds: nằm trong 75% phía trên', () => {
  for (const wa of [{ x: 0, y: 25, width: 1440, height: 875 }, { x: 0, y: 25, width: 1024, height: 400 }]) {
    it(`màn cao ${wa.height}: trọn trong vùng làm việc, không chạm 25% dưới`, () => {
      const b = popupBounds(wa, { width: 402, height: 400 });
      expect(b.x).toBeGreaterThanOrEqual(wa.x); expect(b.x + b.width).toBeLessThanOrEqual(wa.x + wa.width);
      expect(b.y).toBeGreaterThanOrEqual(wa.y); expect(b.y + b.height).toBeLessThanOrEqual(wa.y + wa.height * 0.75);
    });
  }
});

describe('popupHeight', () => {
  it('làm tròn lên và kẹp trong khoảng cho phép; sai kiểu thì dùng mặc định', () => {
    expect(popupHeight(140.2)).toBe(141);
    expect(popupHeight(10)).toBe(60);
    expect(popupHeight(5000)).toBe(400);
    expect(popupHeight('140')).toBe(170);
    expect(popupHeight(Number.NaN)).toBe(170);
  });
});

describe('parsePopupView', () => {
  it('thẻ: giữ đúng trường, theme lạ là sáng, không có tên app thì không có Luôn ghi', () => {
    expect(parsePopupView({ kind: 'card', app: 'Zoom', title: 'Họp', start: '09:30', people: 3.7, always: true, theme: 'x', extra: 1 }))
      .toEqual({ kind: 'card', app: 'Zoom', title: 'Họp', start: '09:30', people: 3, always: true, checked: false, theme: 'light' });
    expect(parsePopupView({ kind: 'card', title: 'x'.repeat(500), people: -3, always: true, theme: 'dark' }))
      .toEqual({ kind: 'card', app: '', title: 'x'.repeat(120), start: '', people: 0, always: false, checked: false, theme: 'dark' });
  });

  it('thanh ghi: cờ sai kiểu thành false', () => {
    expect(parsePopupView({ kind: 'bar', title: 'Họp', other: 'on', quiet: 1, remind: true, end: 'Zoom' }))
      .toEqual({ kind: 'bar', title: 'Họp', other: 'on', quiet: false, remind: true, end: 'Zoom', warn: '', theme: 'light' });
    expect(['zero', 'quiet', 'x', 1].map(warn => (parsePopupView({ kind: 'bar', warn }) as any).warn)).toEqual(['zero', 'quiet', '', '']);
  });

  it('sai kiểu hay thiếu tên thì null', () => {
    expect(parsePopupView(null)).toBeNull();
    expect(parsePopupView({ kind: 'card', app: '  ' })).toBeNull();
    expect(parsePopupView({ kind: 'other', app: 'Zoom' })).toBeNull();
  });

  it('mức âm kẹp trong 0..1', () => {
    expect(parsePopupLive({ seconds: 61.9, paused: 'x', mic: 4, sys: Number.NaN })).toEqual({ seconds: 61, paused: false, mic: 1, sys: 0 });
    expect(parsePopupLive('x')).toBeNull();
  });

  it('chỉ nhận nút của trang; timeout và fallback do tiến trình chính gửi nên không nhận', () => {
    expect(['rec', 'dismiss', 'always', 'ask', 'stop', 'keep'].every(isPopupAction)).toBe(true);
    expect(['quit', 'timeout', 'fallback', 'mute'].some(isPopupAction)).toBe(false);
  });
});

describe('kéo và thu gọn thanh ghi', () => {
  const CARD = { kind: 'card', app: 'Zoom' }; const BAR = { kind: 'bar', title: 'Họp' };
  const shown: boolean[] = [];
  beforeEach(() => { vi.useFakeTimers(); shown.length = 0; setupMeetingPopup({ url: 'x', preload: 'x', onTimeout() {}, onCard: on => shown.push(on) }); });
  afterEach(() => { hidePopup(); vi.advanceTimersByTime(1000); vi.useRealTimers(); });
  const corner = (h: number, w = POPUP_W) => popupBounds(fake.area, { width: w, height: h });
  const open = () => { showPopup(CARD); fake.win.loaded(); popupResize(170, POPUP_W); showPopup(BAR); popupResize(97, POPUP_W); };

  it('chưa kéo: thanh ghi ở góc phải trên; thu gọn thì vẫn sát góc', () => {
    open(); expect(fake.win.getBounds()).toEqual(corner(97));
    popupResize(60, 180); expect(fake.win.getBounds()).toEqual(corner(60, 180));
  });

  it('đã kéo: thêm câu hỏi kết thúc hay thu gọn không đưa thanh về góc cũ, góc phải trên đứng yên', () => {
    open(); fake.win.drag(500, 300);
    showPopup({ ...BAR, end: 'Zoom' }); popupResize(200, POPUP_W);
    expect(fake.win.getBounds()).toEqual({ x: 500, y: 300, width: POPUP_W, height: 200 });
    popupResize(60, 180); expect(fake.win.getBounds()).toEqual({ x: 500 + POPUP_W - 180, y: 300, width: 180, height: 60 });
  });

  it('thẻ của cuộc họp sau về góc phải trên', () => {
    open(); fake.win.drag(500, 300); popupResize(97, POPUP_W);
    showPopup(CARD); popupResize(170, POPUP_W); expect(fake.win.getBounds()).toEqual(corner(170));
  });

  it('kéo sát mép dưới rồi cao thêm: không ra ngoài vùng làm việc', () => {
    expect(movedBounds(fake.area, { x: 1300, y: 860, width: 402, height: 97 }, { width: 402, height: 200 })).toEqual({ x: 1440 - 402, y: 900 - 200, width: 402, height: 200 });
    expect(movedBounds(fake.area, { x: -50, y: 0, width: 180, height: 60 }, { width: 402, height: 97 })).toEqual({ x: 0, y: 25, width: 402, height: 97 });
  });

  it('chiều rộng trang báo: kẹp trong khoảng cho phép, thiếu thì rộng đầy đủ', () => {
    expect([180.2, 5, 9000, undefined, '180'].map(popupWidth)).toEqual([181, 120, POPUP_W, POPUP_W, POPUP_W]);
  });

  it('onCard: chỉ bật khi thẻ mời ghi đang chờ trả lời; bấm Ghi lại, đổi thành thanh ghi hay ẩn thì tắt', () => {
    showPopup(CARD); expect(popupCardShown()).toBe(true);
    popupHold(); expect(popupCardShown()).toBe(false);
    showPopup(BAR); showPopup(CARD); showPopup(BAR); expect(popupCardShown()).toBe(false);
    showPopup(CARD); hidePopup();
    expect(shown).toEqual([true, false, true, false, true, false]);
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
