import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/* Popup họp nổi (electron/meeting-popup.ts): vị trí góc phải trên, chiều cao, kiểm thẻ, hẹn giờ tự ẩn và tạm dừng khi rê chuột. */

vi.mock('electron', () => ({ BrowserWindow: class {}, screen: {} }));
const { AUTO_HIDE_MS, POPUP_MARGIN, autoHideTimer, isPopupAction, parsePopupCard, popupBounds, popupHeight } = await import('../../electron/meeting-popup');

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

describe('popupHeight', () => {
  it('làm tròn lên và kẹp trong khoảng cho phép; sai kiểu thì dùng mặc định', () => {
    expect(popupHeight(140.2)).toBe(141);
    expect(popupHeight(10)).toBe(80);
    expect(popupHeight(5000)).toBe(400);
    expect(popupHeight('140')).toBe(132);
    expect(popupHeight(Number.NaN)).toBe(132);
  });
});

describe('parsePopupCard', () => {
  it('thẻ app: giữ tên app, tên ngắn mặc định là tên app, theme lạ là sáng', () => {
    expect(parsePopupCard({ kind: 'app', app: 'Zoom', consent: true, theme: 'x' }))
      .toEqual({ kind: 'app', app: 'Zoom', short: 'Zoom', consent: true, theme: 'light' });
  });

  it('thẻ lịch: số phút âm thành 0, chuỗi quá dài bị cắt', () => {
    const c = parsePopupCard({ kind: 'cal', title: 'x'.repeat(500), start: '09:30', left: -3, consent: false, theme: 'dark' });
    expect(c).toMatchObject({ kind: 'cal', start: '09:30', left: 0, consent: false, theme: 'dark' });
    expect(c && c.kind === 'cal' && c.title.length).toBe(120);
  });

  it('sai kiểu hay thiếu tên thì null', () => {
    expect(parsePopupCard(null)).toBeNull();
    expect(parsePopupCard({ kind: 'app', app: '  ' })).toBeNull();
    expect(parsePopupCard({ kind: 'cal' })).toBeNull();
    expect(parsePopupCard({ kind: 'other', app: 'Zoom' })).toBeNull();
  });

  it('chỉ nhận 3 nút của popup', () => {
    expect(['rec', 'dismiss', 'mute'].every(isPopupAction)).toBe(true);
    expect(isPopupAction('quit')).toBe(false);
  });
});

describe('autoHideTimer', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('tự ẩn sau 15 giây', () => {
    const hide = vi.fn(); const t = autoHideTimer(AUTO_HIDE_MS, hide);
    expect(AUTO_HIDE_MS).toBe(15_000);
    t.start();
    vi.advanceTimersByTime(14_999); expect(hide).not.toHaveBeenCalled();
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

  it('rê chuột vào thì tạm dừng, rời ra thì đếm lại đủ 15 giây', () => {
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
