// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';

/* Thông báo xử lý xong (electron/notify.ts, #76): khi nào báo, dữ liệu renderer gửi. */

vi.mock('electron', () => ({ app: {}, ipcMain: {}, Notification: class {} }));
const { parseNotice, shouldNotify } = await import('../../electron/notify');

describe('shouldNotify', () => {
  it('cửa sổ đang hiện và focus: không báo (toast trong app là đủ)', () => {
    expect(shouldNotify({ visible: true, focused: true, minimized: false })).toBe(false);
  });
  it('ẩn, thu nhỏ, không focus hay không có cửa sổ: báo', () => {
    expect(shouldNotify({ visible: false, focused: false, minimized: false })).toBe(true);
    expect(shouldNotify({ visible: true, focused: true, minimized: true })).toBe(true);
    expect(shouldNotify({ visible: true, focused: false, minimized: false })).toBe(true);
    expect(shouldNotify(null)).toBe(true);
  });
});

describe('parseNotice', () => {
  it('nhận đúng kiểu, cắt chữ dài', () => {
    expect(parseNotice({ noteId: 'n1', title: 'Đã có bản tóm tắt', body: 'Họp quý' })).toEqual({ noteId: 'n1', title: 'Đã có bản tóm tắt', body: 'Họp quý' });
    expect(parseNotice({ noteId: 'n1', title: 'x', body: 'y'.repeat(500) })!.body).toHaveLength(240);
  });
  it('sai kiểu thì bỏ', () => {
    for (const bad of [null, 'x', {}, { noteId: 1, title: 'a', body: '' }, { noteId: 'n', title: ' ', body: '' }, { noteId: 'n', title: 'a' }]) expect(parseNotice(bad)).toBeNull();
  });
});
