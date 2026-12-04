import { modalTitle, mountApp, toasts } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rec } from '../../src/core/state';
import { pickCaptureSource, pickerBody } from '../../src/media/picker';
import { closeModal } from '../../src/overlays/modal';

/* Hộp chọn màn hình hay cửa sổ (#125, src/media/picker.ts) với bridge desktop giả */

const SOURCES = [
  { id: 'screen:1:0', name: 'Entire screen', kind: 'screen' as const, thumb: 'data:image/png;base64,AA' },
  { id: 'window:42:0', name: 'Design <review>', kind: 'window' as const, thumb: 'data:image/png;base64,BB' },
];
const order: string[] = [];
function mockDesktop(list: any = { ok: true, sources: SOURCES, chosen: null }, chooseOk = true) {
  const api = {
    sources: vi.fn(async () => list),
    choose: vi.fn(async (id: string) => { order.push('choose:' + id); return chooseOk; }),
  };
  const tray = { state: vi.fn((s: { active: boolean }) => { order.push('rec-state:' + s.active); }), onAction: vi.fn() };
  (window as any).tawny = { platform: 'darwin', capture: api, tray };
  return api;
}
const flush = () => new Promise(r => setTimeout(r, 0));

beforeEach(() => { mountApp(); order.length = 0; vi.useRealTimers(); });
afterEach(() => { closeModal(true); delete (window as any).tawny; Object.assign(rec, { active: false, noteId: null }); });

describe('pickerBody', () => {
  it('chia Màn hình / Cửa sổ, thoát HTML ở tên, đánh dấu nguồn đã chọn', () => {
    const div = document.createElement('div'); div.innerHTML = pickerBody(SOURCES, 'window:42:0');
    expect([...div.querySelectorAll('.cap-group')].map(h => h.textContent)).toEqual(['Screens', 'Windows']);
    expect(div.querySelector('[data-cap-src="window:42:0"] .cap-src-name')!.textContent).toBe('Design <review>');
    expect(div.querySelector('[aria-pressed="true"]')!.getAttribute('data-cap-src')).toBe('window:42:0');
    expect(div.querySelectorAll('[aria-pressed="false"]')).toHaveLength(1);
  });
});

describe('pickCaptureSource', () => {
  it('bản web (không có bridge.capture): true ngay, không mở hộp', async () => {
    expect(await pickCaptureSource()).toBe(true);
    expect(modalTitle()).toBeNull();
  });
  it('chọn một nguồn: báo trạng thái ghi cho tiến trình chính trước, rồi mới chọn; trả true', async () => {
    const api = mockDesktop();
    Object.assign(rec, { active: true, noteId: 'n-1' });
    const p = pickCaptureSource(); await flush();
    expect(modalTitle()).toBe('Choose what to capture');
    (document.querySelector('[data-cap-src="window:42:0"]') as HTMLButtonElement).click();
    expect(await p).toBe(true);
    expect(api.choose).toHaveBeenCalledWith('window:42:0');
    // rec-state (đang ghi) tới tiến trình chính trước lựa chọn: cạnh "bắt đầu ghi" không xoá mất nguồn vừa chọn
    expect(order).toEqual(['rec-state:true', 'choose:window:42:0']);
    expect(document.querySelector('.modal')).toBeNull();
  });
  it('Huỷ hay đóng hộp: false, không chọn, không báo lỗi', async () => {
    const api = mockDesktop();
    const p = pickCaptureSource(); await flush();
    (document.querySelector('.modal-foot [data-action="close-modal"]') as HTMLButtonElement).click();
    closeModal(true);
    expect(await p).toBe(false);
    expect(api.choose).not.toHaveBeenCalled();
    expect(toasts()).toEqual([]);
  });
  it('mở lại: nguồn đã chọn được focus sẵn', async () => {
    mockDesktop({ ok: true, sources: SOURCES, chosen: 'window:42:0' });
    const p = pickCaptureSource(); await flush();
    expect((document.activeElement as HTMLElement).dataset.capSrc).toBe('window:42:0');
    closeModal(true);
    expect(await p).toBe(false);
  });
  it('lỗi quyền hay không liệt kê được: báo lỗi, không mở hộp; tiến trình chính từ chối id: false, báo lỗi', async () => {
    mockDesktop({ ok: false, error: 'permission' });
    expect(await pickCaptureSource()).toBe(false);
    expect(modalTitle()).toBeNull();
    expect(toasts().join(' ')).toMatch(/Screen Recording/);
    mountApp();
    mockDesktop({ ok: false, error: 'capture' });
    expect(await pickCaptureSource()).toBe(false);
    expect(toasts()).toEqual(['Could not capture the screen.']);
    mountApp();
    mockDesktop(undefined, false);
    const p = pickCaptureSource(); await flush();
    (document.querySelector('[data-cap-src="screen:1:0"]') as HTMLButtonElement).click();
    expect(await p).toBe(false);
    expect(toasts()).toEqual(['Could not capture the screen.']);
  });
});
