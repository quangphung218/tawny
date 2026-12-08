import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PopupCard } from '../../src/platform/bridge';
import { setLocale } from '../../src/i18n';

/* Trang popup họp nổi (popup.html, src/popup/main.ts): vẽ 2 loại thẻ, escape chữ, nút và phím Enter/Esc gọi act. */

const { mountPopup, popupHtml } = await import('../../src/popup/main');

const APP: PopupCard = { kind: 'app', app: 'Zoom', short: 'Zoom', consent: true, theme: 'light' };
const CAL: PopupCard = { kind: 'cal', title: 'Họp sprint', start: '09:30', left: 5, consent: false, theme: 'dark' };

function setup() {
  document.body.innerHTML = '<div id="popup-root"></div>';
  const root = document.getElementById('popup-root')!;
  let show: (c: unknown) => void = () => {};
  let leave: () => void = () => {};
  const api = {
    onShow: (cb: (c: unknown) => void) => { show = cb; },
    onLeave: (cb: () => void) => { leave = cb; },
    act: vi.fn(), hover: vi.fn(), resize: vi.fn(),
  };
  mountPopup(api, root);
  return { root, api, show: (c: unknown) => show(c), leave: () => leave() };
}
const key = (k: string, target: EventTarget = document.body) => target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
const labels = (root: HTMLElement) => [...root.querySelectorAll('button')].map(b => b.textContent!.trim());

describe('popupHtml', () => {
  beforeEach(() => { document.documentElement.removeAttribute('data-theme'); });

  it('thẻ app: tiêu đề "<app> is using the mic", nhắc báo mọi người, có nút Don’t ask for <app>', () => {
    const { root, show } = setup(); show(APP);
    expect(root.querySelector('#popup-title')!.textContent).toBe('Zoom is using the mic');
    expect(root.textContent).toContain('Looks like you’re joining a meeting');
    expect(root.querySelector('.popup-consent')!.textContent).toContain('Remember to tell everyone before recording.');
    expect(labels(root)).toEqual(['Dismiss', 'Don’t ask for Zoom', 'Record']);
    // #177: cùng thứ tự với thẻ trong cửa sổ chính (tests/e2e/electron/meeting-detect.spec.ts)
    expect(root.querySelector('[data-act="rec"]')!.classList.contains('btn-primary')).toBe(true);
    expect(root.querySelector('[data-act="dismiss"]')!.classList.contains('btn-ghost')).toBe(true);
    expect(root.querySelector('use')!.getAttribute('href')).toBe('#i-mic');
    expect(document.documentElement.dataset.theme).toBe('light');
  });

  it('thẻ lịch: "Meeting soon: <tiêu đề>", giờ bắt đầu và số phút còn lại, không có nút Không hỏi, theme tối', () => {
    const { root, show } = setup(); show(CAL);
    expect(root.querySelector('#popup-title')!.textContent).toBe('Meeting soon: Họp sprint');
    expect(root.textContent).toContain('Starts at 09:30 · 5 minutes left');
    expect(root.querySelector('.popup-consent')).toBeNull();
    expect(labels(root)).toEqual(['Dismiss', 'Record']);
    expect(root.querySelector('use')!.getAttribute('href')).toBe('#i-calendar');
    expect(document.documentElement.dataset.theme).toBe('dark');
  });

  it('đã tới giờ (left = 0) thì không ghi "0 minutes left"', () => {
    expect(popupHtml({ ...CAL, left: 0 } as PopupCard)).not.toContain('left');
  });

  it('escape mọi chữ từ dữ liệu', () => {
    const { root, show } = setup();
    show({ kind: 'app', app: '<img src=x onerror=alert(1)>', short: '"Zoom"&', consent: false, theme: 'light' });
    expect(root.querySelector('img')).toBeNull();
    expect(root.querySelector('#popup-title')!.textContent).toBe('<img src=x onerror=alert(1)> is using the mic');
    expect(labels(root)[1]).toBe('Don’t ask for "Zoom"&');
    show({ kind: 'cal', title: '<b>x</b>', start: '<i>', left: 1, consent: false, theme: 'light' });
    expect(root.querySelector('b, i')).toBeNull();
    expect(root.textContent).toContain('Meeting soon: <b>x</b>');
  });

  it('thẻ kèm locale vi (giao diện tiếng Việt): vẽ chữ tiếng Việt đã duyệt', () => {
    // Giữ câu chữ tiếng Việt của popup: tiến trình chính gửi locale trong payload tawny:popup-show
    try {
      const { root, show } = setup(); show({ ...CAL, locale: 'vi' });
      expect(root.querySelector('#popup-title')!.textContent).toBe('Sắp họp: Họp sprint');
      expect(root.textContent).toContain('Bắt đầu lúc 09:30 · còn 5 phút');
      expect(labels(root)).toEqual(['Bỏ qua', 'Ghi âm']);
      expect(popupHtml({ ...CAL, left: 0 } as PopupCard)).not.toContain('còn');
    } finally { setLocale('en'); }
  });

  it('dữ liệu không phải thẻ thì không vẽ', () => {
    const { root, show, api } = setup(); show({ kind: 'x' }); show(null);
    expect(root.innerHTML).toBe('');
    expect(api.resize).not.toHaveBeenCalled();
  });
});

describe('mountPopup', () => {
  it('vẽ xong thì báo chiều cao cho tiến trình chính', () => {
    const { api, show } = setup(); show(APP);
    expect(api.resize).toHaveBeenCalledTimes(1);
    expect(typeof api.resize.mock.calls[0][0]).toBe('number');
  });

  it('bấm nút gọi act tương ứng', () => {
    const { root, api, show } = setup(); show(APP);
    (root.querySelector('[data-act="rec"]') as HTMLButtonElement).click();
    (root.querySelector('[data-act="dismiss"]') as HTMLButtonElement).click();
    (root.querySelector('[data-act="mute"]') as HTMLButtonElement).click();
    expect(api.act.mock.calls.map(c => c[0])).toEqual(['rec', 'dismiss', 'mute']);
  });

  it('Enter là Ghi âm, Esc là Bỏ qua', () => {
    const { api, show } = setup(); show(CAL);
    key('Enter'); key('Escape');
    expect(api.act.mock.calls.map(c => c[0])).toEqual(['rec', 'dismiss']);
  });

  it('Enter trên nút đang focus để nút tự xử lý, không ghi âm thêm', () => {
    const { root, api, show } = setup(); show(APP);
    key('Enter', root.querySelector('[data-act="dismiss"]')!);
    expect(api.act).not.toHaveBeenCalled();
  });

  it('chưa có thẻ thì phím không làm gì', () => {
    const { api } = setup();
    key('Enter'); key('Escape');
    expect(api.act).not.toHaveBeenCalled();
  });

  it('rê chuột vào/ra báo hover', () => {
    const { root, api, show } = setup(); show(APP);
    root.dispatchEvent(new MouseEvent('mouseenter')); root.dispatchEvent(new MouseEvent('mouseleave'));
    expect(api.hover.mock.calls.map(c => c[0])).toEqual([true, false]);
  });

  it('sắp ẩn thì thẻ chạy hiệu ứng mờ ra', () => {
    const { root, show, leave } = setup(); show(APP); leave();
    expect(root.firstElementChild!.classList.contains('is-leaving')).toBe(true);
  });
});
