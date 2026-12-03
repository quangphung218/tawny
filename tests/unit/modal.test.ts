import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeModal, confirmModal, openModal } from '../../src/overlays/modal';

// Khung tối thiểu mà overlays/focus.ts cần
const SHELL = '<div id="app"><button id="opener">Mở</button></div><div id="bottom-nav"></div><div id="recbar-root"></div><div id="onboard-root"></div><div id="detect-root"></div><div id="view" tabindex="-1"></div><div id="drawer-root"><nav id="drawer"></nav></div><div id="modal-root"></div><div id="palette-root"></div>';

describe('hộp thoại: mở hộp mới khi đang có hộp thì đổi tại chỗ', () => {
  beforeEach(() => { document.body.innerHTML = SHELL; vi.useFakeTimers(); });
  afterEach(() => { closeModal(true); vi.useRealTimers(); });

  it('giữ scrim và khung hộp, chạy onClose của hộp cũ, focus ô đầu khi là hộp khác', () => {
    const closed = vi.fn();
    openModal({ title: 'Đang chạy', body: '<p>…</p>', foot: '<button class="btn" data-action="close-modal">Huỷ</button>', onClose: closed });
    const scrim = document.querySelector('#modal-root .scrim'); const box = document.querySelector('#modal-root .modal');
    openModal({ title: 'Compare', body: '<select id="s"><option>1</option></select>', size: 'modal-lg' });
    expect(closed).toHaveBeenCalledOnce();
    expect(document.querySelector('#modal-root .scrim')).toBe(scrim);
    expect(document.querySelector('#modal-root .modal')).toBe(box);
    expect(box!.classList.contains('modal-lg')).toBe(true);
    expect(document.getElementById('modal-title')!.textContent).toBe('Compare');
    expect(document.activeElement).toBe(document.getElementById('s'));
  });

  it('cùng hộp vẽ lại: ô đang focus giữ nguyên', () => {
    const body = '<input id="a"><input id="b">';
    openModal({ title: 'Edit', body });
    const b = document.getElementById('b') as HTMLInputElement; b.focus();
    openModal({ title: 'Edit', body });
    expect(document.getElementById('b')).toBe(b);
    expect(document.activeElement).toBe(b);
  });

  it('đóng có hiệu ứng rồi mở hộp khác ngay: hẹn giờ gỡ hộp cũ không xoá hộp mới', () => {
    openModal({ title: 'A', body: '<p>a</p>' });
    closeModal();
    openModal({ title: 'B', body: '<p>b</p>' });
    vi.advanceTimersByTime(500);
    expect(document.getElementById('modal-title')!.textContent).toBe('B');
    expect(document.querySelector('#modal-root .scrim')!.classList.contains('is-leaving')).toBe(false);
  });

  it('xác nhận chồng lên xác nhận: nút OK chỉ chạy hành động của hộp mới', () => {
    const first = vi.fn(); const second = vi.fn();
    confirmModal({ title: 'Xoá A?', text: 'a', onOk: first });
    confirmModal({ title: 'Xoá B?', text: 'b', onOk: second });
    (document.querySelector('[data-action="confirm-ok"]') as HTMLElement).click();
    expect(second).toHaveBeenCalledOnce();
    expect(first).not.toHaveBeenCalled();
  });
});
