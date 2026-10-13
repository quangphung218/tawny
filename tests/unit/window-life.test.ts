import { describe, expect, it } from 'vitest';
import { shouldHideOnClose } from '../../electron/window-life';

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
