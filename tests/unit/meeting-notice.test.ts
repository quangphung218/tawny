// @vitest-environment node
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/* Thông báo macOS khi vào họp (electron/notify.ts, #288): thay cho thẻ nổi, nút Ghi lại và Bỏ qua. */

class FakeNotification extends EventEmitter {
  static supported = true; static all: FakeNotification[] = [];
  static isSupported() { return FakeNotification.supported; }
  shown = false; closed = false;
  constructor(public options: any) { super(); FakeNotification.all.push(this); }
  show() { this.shown = true; }
  // macOS báo close cả khi app tự gỡ thông báo
  close() { this.closed = true; this.emit('close', {}); }
}
vi.mock('electron', () => ({ app: {}, ipcMain: {}, Notification: FakeNotification }));
const { closeMeetingNotice, showMeetingNotice } = await import('../../electron/notify');

const NOTICE = { title: 'Zoom · Sprint review', body: 'Record this meeting?', record: 'Record', dismiss: 'Dismiss' };
const act = vi.fn(); const open = vi.fn();
const show = (n: unknown = NOTICE) => { showMeetingNotice(n, { act, open }); return FakeNotification.all.at(-1)!; };
beforeEach(() => { closeMeetingNotice(); FakeNotification.all = []; FakeNotification.supported = true; act.mockClear(); open.mockClear(); });

describe('thông báo macOS khi vào họp', () => {
  it('hai nút, Ghi lại đứng trước; Info.plist có kiểu alert để nút hiện', () => {
    const n = show();
    expect(n.shown).toBe(true);
    expect(n.options).toMatchObject({ title: NOTICE.title, body: NOTICE.body, actions: [{ type: 'button', text: 'Record' }, { type: 'button', text: 'Dismiss' }] });
    expect(readFileSync('electron-builder.yml', 'utf8')).toMatch(/^    NSUserNotificationAlertStyle: alert$/m);
  });
  it.each([[0, 'rec'], [1, 'dismiss']])('nút %i → %s', (actionIndex, a) => { show().emit('action', { actionIndex }); expect(act.mock.calls).toEqual([[a]]); });
  it('bấm vào thân: mở cửa sổ chính, không ghi', () => { show().emit('click', {}); expect(act.mock.calls).toEqual([['timeout']]); expect(open).toHaveBeenCalledTimes(1); });
  it('người dùng đóng: hết thẻ', () => { show().emit('close', {}); expect(act.mock.calls).toEqual([['timeout']]); });
  it('macOS từ chối hay không hỗ trợ: quay về thẻ nổi', () => {
    show().emit('failed', {}, 'denied'); expect(act.mock.calls).toEqual([['fallback']]);
    act.mockClear(); FakeNotification.supported = false; show(); expect(act.mock.calls).toEqual([['fallback']]);
  });
  it('cuộc họp mới gỡ thông báo cũ; nút của thông báo cũ không ghi nhầm cuộc họp mới', () => {
    const old = show(); const now = show({ ...NOTICE, title: 'Slack' });
    expect(old.closed).toBe(true); old.emit('action', { actionIndex: 0 }); expect(act).not.toHaveBeenCalled();
    now.emit('action', { actionIndex: 0 }); now.emit('close', {}); expect(act.mock.calls).toEqual([['rec']]);
  });
  it('thiếu tiêu đề hay chữ của nút thì không báo', () => { showMeetingNotice({ title: 'x' }, { act, open }); expect(FakeNotification.all).toHaveLength(0); });
});
