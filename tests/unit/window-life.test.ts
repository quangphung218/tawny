import { describe, expect, it } from 'vitest';
import { isAppUrl, shouldHideOnClose } from '../../electron/window-life';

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
  const prod = { scheme: 'app', host: 'cu-not' };
  const dev = { ...prod, devUrl: 'http://localhost:5173/' };

  it('nhận trang chính của app', () => {
    expect(isAppUrl('app://cu-not/index.html', prod)).toBe(true);
    expect(isAppUrl('app://cu-not/index.html#/settings', prod)).toBe(true);
    expect(isAppUrl('app://cu-not', prod)).toBe(true);
    expect(isAppUrl('http://localhost:5173/', dev)).toBe(true);
  });

  it('từ chối popup.html', () => {
    expect(isAppUrl('app://cu-not/popup.html', prod)).toBe(false);
    expect(isAppUrl('http://localhost:5173/popup.html', dev)).toBe(false);
  });

  it('từ chối origin khác và URL hỏng', () => {
    expect(isAppUrl('app://khac/index.html', prod)).toBe(false);
    expect(isAppUrl('https://cu-not/index.html', prod)).toBe(false);
    expect(isAppUrl('app://cu-not/index.html', dev)).toBe(false);
    expect(isAppUrl('http://localhost:5174/', dev)).toBe(false);
    expect(isAppUrl('', prod)).toBe(false);
  });
});
