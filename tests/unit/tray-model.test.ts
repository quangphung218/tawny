import { describe, expect, it, vi } from 'vitest';

/* Icon menubar: mô hình thuần trayModel (electron/tray.ts) cho từng trạng thái ghi. */

vi.mock('electron', () => ({ app: {}, Menu: {}, nativeImage: {}, Tray: class {} }));
const { trayModel, trayTimer } = await import('../../electron/tray');

const labels = (m: ReturnType<typeof trayModel>) => m.items.map(i => (i.separator ? '---' : i.label));

describe('trayModel', () => {
  it('không ghi: icon thường, không có chữ, tooltip Cú Nốt, menu có Bắt đầu ghi', () => {
    const m = trayModel({ active: false, paused: false, seconds: 0, title: '' });
    expect(m.icon).toBe('trayTemplate.png');
    expect(m.title).toBe('');
    expect(m.tooltip).toBe('Cú Nốt');
    expect(labels(m)).toEqual(['Không ghi', 'Bắt đầu ghi', 'Mở Cú Nốt', '---', 'Thoát Cú Nốt']);
    expect(m.items[0].enabled).toBe(false);
    expect(m.items[1].action).toBe('start');
    expect(m.items[2].action).toBe('open');
    expect(m.items[4].action).toBe('quit');
  });

  it('đang ghi: icon ghi, đồng hồ mm:ss, dòng trạng thái có tiêu đề, menu có Dừng ghi', () => {
    const m = trayModel({ active: true, paused: false, seconds: 125, title: 'Họp tuần' });
    expect(m.icon).toBe('trayRecTemplate.png');
    expect(m.title).toBe('02:05');
    expect(labels(m)).toEqual(['Đang ghi: Họp tuần', 'Dừng ghi', 'Mở Cú Nốt', '---', 'Thoát Cú Nốt']);
    expect(m.items[0].enabled).toBe(false);
    expect(m.items[1].action).toBe('stop');
  });

  it('tạm dừng: đồng hồ thêm ⏸, vẫn có Dừng ghi', () => {
    const m = trayModel({ active: true, paused: true, seconds: 61, title: 'Họp tuần' });
    expect(m.icon).toBe('trayRecTemplate.png');
    expect(m.title).toBe('01:01 ⏸');
    expect(labels(m)).toEqual(['Tạm dừng: Họp tuần', 'Dừng ghi', 'Mở Cú Nốt', '---', 'Thoát Cú Nốt']);
  });

  it('ghi chú không có tiêu đề và cuộc ghi quá 1 giờ', () => {
    const m = trayModel({ active: true, paused: false, seconds: 3725, title: '  ' });
    expect(m.items[0].label).toBe('Đang ghi: Không có tiêu đề');
    expect(m.title).toBe('62:05');
    expect(trayTimer(-3)).toBe('00:00');
  });
});
