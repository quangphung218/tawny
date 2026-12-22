import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PopupView } from '../../src/platform/bridge';
import { setLocale } from '../../src/i18n';

/* Trang cửa sổ nổi khi vào họp (popup.html, src/popup/main.ts, #288): thẻ mời ghi, thanh ghi gọn, câu hỏi kết thúc. */

const { mountPopup } = await import('../../src/popup/main');

type Card = Extract<PopupView, { kind: 'card' }>;
type Bar = Extract<PopupView, { kind: 'bar' }>;
const MEET: Card = { kind: 'card', app: 'Google Meet', title: 'Sprint review', start: '10:30', people: 4, always: true, checked: false, theme: 'light' };
const LOOSE: Card = { kind: 'card', app: 'Google Chrome', title: '', start: '', people: 0, always: false, checked: false, theme: 'dark' };
const BAR: Bar = { kind: 'bar', title: 'Google Meet · Sprint review', other: 'on', quiet: false, remind: false, end: '', warn: '', theme: 'light' };

function setup() {
  document.body.innerHTML = '<div id="popup-root"></div>';
  const root = document.getElementById('popup-root')!;
  let show: (c: unknown) => void = () => {};
  let leave: () => void = () => {};
  let live: (v: unknown) => void = () => {};
  const api = {
    onShow: (cb: (c: unknown) => void) => { show = cb; },
    onLive: (cb: (v: unknown) => void) => { live = cb; },
    onLeave: (cb: () => void) => { leave = cb; },
    act: vi.fn(), hover: vi.fn(), resize: vi.fn(),
  };
  mountPopup(api, root);
  const acts = () => api.act.mock.calls.map(c => c[0]);
  const btn = (act: string) => root.querySelector<HTMLButtonElement>(`button[data-act="${act}"]:not(.btn-icon)`) || root.querySelector<HTMLButtonElement>(`button[data-act="${act}"]`)!;
  return { root, api, acts, btn, show: (c: unknown) => show(c), leave: () => leave(), live: (v: unknown) => live(v) };
}
const labels = (root: HTMLElement) => [...root.querySelectorAll('button')].map(b => b.textContent!.trim() || b.getAttribute('aria-label'));
const text = (root: HTMLElement, s: string) => root.querySelector(s)?.textContent?.trim();

beforeEach(() => { document.documentElement.removeAttribute('data-theme'); });
afterEach(() => { setLocale('en'); });

describe('thẻ khi vào họp', () => {
  it('khớp lịch: tên app · tên cuộc họp, giờ và số người theo lịch, một nút chính', () => {
    const { root, show } = setup(); show(MEET);
    expect(text(root, '#popup-title')).toBe('Google Meet · Sprint review');
    expect(text(root, '.popup-sub')).toBe('From the calendar at 10:30 · 4 people');
    expect(text(root, '.popup-tile')).toBe('M');
    expect(labels(root)).toEqual(['Dismiss', 'Dismiss', 'Record']);
    expect(root.querySelectorAll('.btn-primary')).toHaveLength(1);
    expect(root.querySelector('.btn-primary')!.getAttribute('data-act')).toBe('rec');
    expect(text(root, '.popup-always')).toBe('Always record Google Meet');
  });

  it('không khớp lịch: tên app, "Looks like you are joining a meeting"; trình duyệt không có ô Luôn ghi', () => {
    const { root, show } = setup(); show(LOOSE);
    expect(text(root, '#popup-title')).toBe('Google Chrome');
    expect(text(root, '.popup-sub')).toBe('Looks like you are joining a meeting');
    expect(root.querySelector('[data-always]')).toBeNull();
    expect(document.documentElement.dataset.theme).toBe('dark');
  });

  it('cuộc họp trong lịch không có link: chỉ có tên cuộc họp và icon lịch, một mình thì không ghi số người', () => {
    const { root, show } = setup(); show({ ...MEET, app: '', people: 1, always: false });
    expect(text(root, '#popup-title')).toBe('Sprint review');
    expect(text(root, '.popup-sub')).toBe('From the calendar at 10:30');
    expect(root.querySelector('.popup-tile use')!.getAttribute('href')).toBe('#i-calendar');
  });

  it('chữ tiếng Việt theo thiết kế khi main gửi locale vi', () => {
    const { root, show } = setup(); show({ ...MEET, locale: 'vi' });
    expect(text(root, '.popup-sub')).toBe('Theo lịch lúc 10:30 · 4 người');
    expect(labels(root)).toEqual(['Bỏ qua', 'Bỏ qua', 'Ghi lại']);
    expect(text(root, '.popup-always')).toBe('Luôn ghi với Google Meet');
    show({ ...LOOSE, locale: 'vi' });
    expect(text(root, '.popup-sub')).toBe('Có vẻ bạn đang vào họp');
  });

  it('escape mọi chữ từ dữ liệu', () => {
    const { root, show } = setup();
    show({ ...MEET, app: '<img src=x onerror=alert(1)>', title: '<b>x</b>', start: '<i>' });
    expect(root.querySelector('img, b, .popup-sub i')).toBeNull();
    expect(text(root, '#popup-title')).toBe('<img src=x onerror=alert(1)> · <b>x</b>');
    show({ ...BAR, title: '<b>x</b>', end: '<b>Zoom</b>' });
    expect(root.querySelector('b')).toBeNull();
  });

  it('dữ liệu không phải thẻ hay thanh ghi thì không vẽ', () => {
    const { root, show, api } = setup(); show({ kind: 'app', app: 'Zoom' }); show(null);
    expect(root.innerHTML).toBe('');
    expect(api.resize).not.toHaveBeenCalled();
  });

  it('nút gửi đúng hành động; ô Luôn ghi gửi always rồi ask', () => {
    const { root, acts, btn, show } = setup(); show(MEET);
    btn('dismiss').click(); root.querySelector<HTMLButtonElement>('.btn-icon')!.click();
    const box = root.querySelector<HTMLInputElement>('[data-always]')!; box.click(); box.click();
    expect(acts()).toEqual(['dismiss', 'dismiss', 'always', 'ask']);
  });

  it('bấm đúp Ghi lại chỉ gửi một lần, các nút khoá tới khi đổi nội dung', () => {
    const { root, acts, btn, show } = setup(); show(MEET);
    btn('rec').click(); btn('rec').click(); btn('dismiss').click();
    expect(acts()).toEqual(['rec']);
    show(BAR);
    expect(root.querySelector('button:disabled')).toBeNull();
  });
});

describe('thanh ghi gọn', () => {
  it('đồng hồ, mức âm Bạn và Người khác chạy theo dữ liệu từng kênh', () => {
    const { root, show, live } = setup(); show(BAR);
    expect([...root.querySelectorAll('.rec-meter')].map(m => m.textContent!.trim())).toEqual(['You', 'Others']);
    const scale = (ch: string) => root.querySelector<HTMLElement>(`.lvl[data-ch="${ch}"] i:nth-child(3)`)!.style.transform;
    live({ seconds: 75, paused: false, mic: 0.6, sys: 0 });
    expect(text(root, '[data-timer]')).toBe('01:15');
    expect(scale('mic')).toBe('scaleY(0.72)'); expect(scale('sys')).toBe('scaleY(0.15)');
    live({ seconds: 76, paused: true, mic: 0, sys: 0.6 });
    expect(scale('mic')).toBe('scaleY(0.15)'); expect(scale('sys')).toBe('scaleY(0.72)');
    expect(root.firstElementChild!.classList.contains('is-paused')).toBe(true);
  });

  it('không thu được người khác: không vẽ thanh Người khác, ghi rõ chỉ có giọng bạn; không có nút phụ đề', () => {
    const { root, show } = setup(); show({ ...BAR, other: 'off' });
    expect([...root.querySelectorAll('.rec-meter')].map(m => m.textContent!.trim())).toEqual(['You']);
    expect(text(root, '.popup-solo')).toBe('Only your voice');
    expect(labels(root)).toEqual(['Collapse', 'Stop recording']);
  });

  it('nhắc báo mọi người khi remind', () => {
    const { root, show } = setup(); show({ ...BAR, remind: true });
    expect(text(root, '.popup-remind')).toBe('Remember to tell everyone you’re recording.');
    show(BAR); expect(root.querySelector('.popup-remind')).toBeNull();
  });

  it('nút dừng gửi stop một lần', () => {
    const { acts, btn, show } = setup(); show(BAR);
    btn('stop').click(); btn('stop').click();
    expect(acts()).toEqual(['stop']);
  });

  it('app họp tắt micro: câu hỏi với Ghi tiếp và Dừng ghi, chỉ một nút dừng', () => {
    const { root, acts, btn, show } = setup(); show({ ...BAR, end: 'Google Meet', locale: 'vi' });
    expect(text(root, '.popup-end strong')).toBe('Cuộc họp đã kết thúc?');
    expect(text(root, '.popup-end .popup-sub')).toBe('Google Meet đã tắt micro.');
    expect(labels(root)).toEqual(['Ghi tiếp', 'Dừng ghi']);
    btn('keep').click(); btn('stop').click();
    expect(acts()).toEqual(['keep', 'stop']);
  });

  it('thẻ đổi thành thanh ghi tại chỗ: không chạy lại hiệu ứng trượt vào', () => {
    const { root, show } = setup(); show(MEET);
    expect(root.firstElementChild!.classList.contains('is-in-place')).toBe(false);
    show(BAR);
    expect(root.firstElementChild!.classList.contains('is-in-place')).toBe(true);
  });
});

describe('thanh ghi gọn: báo đủ trạng thái, thu gọn được (vòng sửa 1)', () => {
  it('tạm dừng có chữ, không chỉ đổi màu; chạy tiếp thì bỏ', () => {
    const { root, show, live } = setup(); show(BAR);
    expect(text(root, '.popup-paused')).toBe('Paused');
    live({ seconds: 5, paused: true, mic: 0, sys: 0 }); expect(root.firstElementChild!.classList.contains('is-paused')).toBe(true);
    live({ seconds: 5, paused: false, mic: 0, sys: 0 }); expect(root.firstElementChild!.classList.contains('is-paused')).toBe(false);
    show({ ...BAR, locale: 'vi' }); expect(text(root, '.popup-paused')).toBe('Tạm dừng');
  });

  it('micro im lặng: một dòng cảnh báo thay cho dòng nhắc; đang hỏi kết thúc thì không', () => {
    const { root, show } = setup();
    show({ ...BAR, remind: true, warn: 'zero' });
    expect(text(root, '.popup-warn')).toBe('The microphone is sending pure silence'); expect(root.querySelectorAll('.popup-remind')).toHaveLength(1);
    show({ ...BAR, warn: 'quiet' }); expect(text(root, '.popup-warn')).toBe('Almost no sound from the microphone');
    show({ ...BAR, warn: 'quiet', end: 'Zoom' }); expect(root.querySelector('.popup-warn')).toBeNull();
  });

  it('Thu gọn: chỉ còn đồng hồ và nút Mở rộng, báo khung hẹp; Mở rộng thì về cỡ đầy đủ', () => {
    const { root, show, live, api, acts } = setup(); show(BAR); live({ seconds: 65, paused: false, mic: 0, sys: 0 });
    const size = () => root.querySelector<HTMLButtonElement>('[data-size]')!;
    const width = () => api.resize.mock.calls.at(-1)![1];
    expect(width()).toBe(402); expect(size().getAttribute('aria-label')).toBe('Collapse');
    size().click();
    expect(root.querySelector('.rec-meter, [data-act]')).toBeNull(); expect(text(root, '[data-timer]')).toBe('01:05');
    expect(size().getAttribute('aria-label')).toBe('Expand'); expect(width()).toBeLessThan(402);
    // Nội dung đổi (hết dòng nhắc): vẫn thu gọn
    show({ ...BAR, title: 'Khác' }); expect(root.querySelector('.is-mini')).toBeTruthy();
    size().click(); expect(root.querySelector('.is-mini')).toBeNull(); expect(width()).toBe(402);
    expect(acts()).toEqual([]);
  });

  it('đang thu gọn mà cần hỏi kết thúc hay cảnh báo micro: tự mở ra; bản ghi sau về cỡ đầy đủ', () => {
    const { root, show } = setup(); show(BAR); root.querySelector<HTMLButtonElement>('[data-size]')!.click();
    show({ ...BAR, end: 'Zoom' }); expect(root.querySelector('[data-act="stop"]')).toBeTruthy(); expect(root.querySelector('.is-mini')).toBeNull();
    show(BAR); expect(root.querySelector('.is-mini')).toBeTruthy();
    show({ ...BAR, warn: 'zero' }); expect(text(root, '.popup-warn')).toBeTruthy();
    show(MEET); show(BAR); expect(root.querySelector('.is-mini')).toBeNull();
  });

  it('ô Luôn ghi hiện đúng lựa chọn đang có', () => {
    const { root, show } = setup(); const box = () => root.querySelector<HTMLInputElement>('[data-always]')!;
    show(MEET); expect(box().checked).toBe(false);
    show({ ...MEET, checked: true }); expect(box().checked).toBe(true);
  });
});

describe('cửa sổ', () => {
  it('vẽ xong thì báo chiều cao cho tiến trình chính', () => {
    const { api, show } = setup(); show(MEET);
    expect(api.resize).toHaveBeenCalledTimes(1);
    expect(typeof api.resize.mock.calls[0][0]).toBe('number');
  });

  it('rê chuột vào/ra báo hover, vạch thời gian đứng theo', () => {
    const { root, api, show } = setup(); show(MEET);
    root.dispatchEvent(new MouseEvent('mouseenter'));
    expect(root.firstElementChild!.classList.contains('is-held')).toBe(true);
    root.dispatchEvent(new MouseEvent('mouseleave'));
    expect(root.firstElementChild!.classList.contains('is-held')).toBe(false);
    expect(api.hover.mock.calls.map(c => c[0])).toEqual([true, false]);
  });

  it('sắp ẩn thì chạy hiệu ứng mờ ra', () => {
    const { root, show, leave } = setup(); show(MEET); leave();
    expect(root.firstElementChild!.classList.contains('is-leaving')).toBe(true);
  });
});
