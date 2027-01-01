// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';

/* Icon menubar: mô hình thuần trayModel (electron/tray.ts) cho từng trạng thái ghi. */

vi.mock('electron', () => ({ app: {}, Menu: {}, nativeImage: {}, Tray: class {} }));
const { shortTitle, trayModel, trayTimer } = await import('../../electron/tray');

const labels = (m: ReturnType<typeof trayModel>) => m.items.map(i => (i.separator ? '---' : i.label));

describe('trayModel', () => {
  it('không ghi: icon thường, không có chữ, tooltip Tawny, menu có Bắt đầu ghi', () => {
    const m = trayModel({ active: false, paused: false, seconds: 0, title: '' });
    expect(m.icon).toBe('trayTemplate.png');
    expect(m.title).toBe('');
    expect(m.tooltip).toBe('Tawny');
    expect(labels(m)).toEqual(['Not recording', 'Start recording', 'Open Tawny', '---', 'Quit Tawny']);
    expect(m.items[0].enabled).toBe(false);
    expect(m.items[1].action).toBe('start');
    expect(m.items[2].action).toBe('main');
    expect(m.items[4].action).toBe('quit');
  });

  it('đang ghi: icon ghi, đồng hồ mm:ss, dòng trạng thái có tiêu đề, menu có Dừng ghi', () => {
    const m = trayModel({ active: true, paused: false, seconds: 125, title: 'Họp tuần' });
    expect(m.icon).toBe('trayRecTemplate.png');
    expect(m.title).toBe('02:05');
    // #176: Tạm dừng cạnh Dừng ghi, cùng nhãn với menu Ghi âm
    expect(labels(m)).toEqual(['Recording: Họp tuần', 'Pause', 'Stop recording', 'Open Tawny', '---', 'Quit Tawny']);
    expect(m.items[0].enabled).toBe(false);
    expect(m.items[1].action).toBe('pause');
    expect(m.items[2].action).toBe('stop');
  });

  it('tạm dừng: đồng hồ thêm ⏸, vẫn có Dừng ghi', () => {
    const m = trayModel({ active: true, paused: true, seconds: 61, title: 'Họp tuần' });
    expect(m.icon).toBe('trayRecTemplate.png');
    expect(m.title).toBe('01:01 ⏸');
    // #176: đang tạm dừng thì có Ghi tiếp (resume là ý định, không phải lệnh đảo)
    expect(labels(m)).toEqual(['Paused: Họp tuần', 'Resume', 'Stop recording', 'Open Tawny', '---', 'Quit Tawny']);
    expect(m.items[1].action).toBe('resume');
    expect(m.items[2].action).toBe('stop');
  });

  it('ghi chú không có tiêu đề và cuộc ghi quá 1 giờ', () => {
    const m = trayModel({ active: true, paused: false, seconds: 3725, title: '  ' });
    expect(m.items[0].label).toBe('Recording: Untitled');
    expect(m.title).toBe('1:02:05');
    expect(trayTimer(-3)).toBe('00:00');
    // #68: cùng luật với fmtTimer của renderer
    expect(trayTimer(3599)).toBe('59:59');
    expect(trayTimer(3600)).toBe('1:00:00');
    expect(trayTimer(7184.7)).toBe('1:59:44');
  });
});

describe('menu có mọi nút của cửa sổ nổi (#328)', () => {
  const base = { active: true, paused: false, seconds: 5, title: 'Họp' }; const none = { ask: '', hidden: false, last: '' } as const;
  const acts = (s: any) => trayModel(s).items.map(i => i.action).filter(Boolean);
  it('đang ghi: tạm dừng, đánh dấu, dừng, ẩn hoặc hiện lại; đang hỏi kết thúc thì có Ghi tiếp', () => {
    expect(acts({ ...base, companion: none })).toEqual(['pause', 'mark', 'stop', 'hide', 'main', 'quit']);
    expect(acts({ ...base, companion: { ...none, hidden: true } })).toContain('show');
    expect(acts({ ...base, companion: { ...none, ask: 'end' } })).toEqual(['pause', 'mark', 'stop', 'keep', 'hide', 'main', 'quit']);
    // Đang tạm dừng: mục Ghi tiếp của tạm dừng đã có cùng nhãn
    const m = trayModel({ ...base, paused: true, companion: { ...none, ask: 'end' } }).items.map(i => i.label).filter(Boolean); expect(new Set(m).size).toBe(m.length);
  });
  it('đang hỏi ghi: Ghi lại, Bỏ qua, và Luôn ghi khi app cho phép', () => {
    const idle = { active: false, paused: false, seconds: 0, title: '' };
    expect(acts({ ...idle, companion: { ...none, ask: 'card' } })).toEqual(['rec', 'dismiss', 'start', 'main', 'quit']);
    expect(acts({ ...idle, companion: { ...none, ask: 'always' } })).toEqual(['rec', 'dismiss', 'always', 'start', 'main', 'quit']);
  });
  it('có kết quả: mở biên bản hay ghi chú; lỗi thì có Thử lại', () => {
    const idle = { active: false, paused: false, seconds: 0, title: '' };
    expect(acts({ ...idle, companion: { ...none, last: 'notes' } })).toEqual(['start', 'open', 'main', 'quit']);
    expect(acts({ ...idle, companion: { ...none, last: 'failed' } })).toEqual(['start', 'retry', 'open', 'main', 'quit']);
  });
});

describe('shortTitle (#176): cắt ở ranh giới từ, khoảng 40 ký tự, thêm …', () => {
  const LONG = 'Weekly product sync with the Dawnlight Co. design and engineering leads, Q1 roadmap review';
  it('tiêu đề 95 ký tự của issue', () => {
    expect(shortTitle(LONG)).toBe('Weekly product sync with the Dawnlight…');
    expect(Array.from(shortTitle(LONG)).length).toBeLessThanOrEqual(41);
    const m = trayModel({ active: true, paused: true, seconds: 65, title: LONG });
    expect(m.items[0].label).toBe('Paused: Weekly product sync with the Dawnlight…');
    expect(m.tooltip).toBe('Tawny · Paused: Weekly product sync with the Dawnlight…');
  });
  it('ngắn hơn 40 thì giữ nguyên (gộp khoảng trắng)', () => {
    expect(shortTitle('Họp  tuần ')).toBe('Họp tuần');
    expect(shortTitle('x'.repeat(40))).toBe('x'.repeat(40));
  });
  it('chỗ cắt rơi đúng ranh giới từ: không bỏ thêm từ; bỏ dấu câu ở cuối', () => {
    expect(shortTitle('a'.repeat(40) + ' tiếp')).toBe('a'.repeat(40) + '…');
    expect(shortTitle('Họp với khách hàng, chốt hợp đồng năm sau và phụ lục')).toBe('Họp với khách hàng, chốt hợp đồng năm…');
    expect(shortTitle('Một hai ba bốn năm sáu bảy tám chín mười, mười một')).toBe('Một hai ba bốn năm sáu bảy tám chín mười…');
  });
  it('một từ dài hơn 40 thì cắt giữa từ; tiếng Việt và emoji đếm theo ký tự', () => {
    expect(shortTitle('y'.repeat(60))).toBe('y'.repeat(40) + '…');
    expect(shortTitle('🎙️'.repeat(30))).toBe(Array.from('🎙️'.repeat(30)).slice(0, 40).join('') + '…');
  });
});

it('đang hỏi kết thúc mà cuộc họp khác đã bắt đầu (#398): có mục Dừng và ghi, cả khi đang tạm dừng', () => {
  const items = (next: string | undefined, paused = false) => trayModel({ active: true, paused, seconds: 1, title: 'A', companion: { ask: 'end', hidden: false, last: '', ...(next ? { next } : {}) } }).items;
  expect(items('Họp B').find(i => i.action === 'switch')?.label).toContain('Họp B'); expect(items('Họp B', true).some(i => i.action === 'switch')).toBe(true); expect(items(undefined).some(i => i.action === 'switch')).toBe(false);
});
