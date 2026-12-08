import { mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { replaceState } from '../../src/core/state';
import { fresh } from '../../src/data/store';
import { installEvents } from '../../src/events';
import { closeModal } from '../../src/overlays/modal';
import { micProblemModal } from '../../src/recording/errors';
import { setLocale } from '../../src/i18n';

/* #174: hộp "Mic is blocked" có nút mở mục quyền micro của hệ điều hành (macOS, Windows), Thử lại thành nút phụ.
   Linux: tiến trình chính không có mục để mở (electron/main.ts trả false), giữ Thử lại làm nút chính. */

const foot = () => [...document.querySelectorAll('#modal-root .modal-foot button')].map(b => ({ action: (b as HTMLElement).dataset.action, text: b.textContent!.trim(), primary: b.classList.contains('btn-primary') }));
function desktop(platform: string) {
  const api = { platform, openMicSettings: vi.fn(async () => true) };
  (window as any).tawny = api; return api;
}
let installed = false;
beforeEach(() => { replaceState(fresh()); mountApp(); setLocale('en'); if (!installed) { installEvents(); installed = true; } });
afterEach(() => { closeModal(true); delete (window as any).tawny; });

describe('micProblemModal denied', () => {
  it('macOS: Dùng lời thoại mẫu · Thử lại (phụ) · Mở Cài đặt hệ thống (chính); bấm thì gọi openMicSettings, hộp vẫn mở', () => {
    const api = desktop('darwin');
    micProblemModal('denied', 'n1');
    expect(foot()).toEqual([
      { action: 'rec-sample', text: 'Use sample transcript', primary: false },
      { action: 'rec-retry', text: 'Try again', primary: false },
      { action: 'mic-open-privacy', text: 'Open System Settings', primary: true },
    ]);
    (document.querySelector('#modal-root [data-action="mic-open-privacy"]') as HTMLElement).click();
    expect(api.openMicSettings).toHaveBeenCalledTimes(1);
    // Mở Cài đặt xong quay lại bấm Thử lại: hộp không tự đóng
    expect(document.querySelector('#modal-root [data-action="rec-retry"]')).not.toBeNull();
  });
  it('macOS tiếng Việt', () => {
    desktop('darwin'); setLocale('vi');
    micProblemModal('denied', 'n1');
    expect(foot().at(-1)).toEqual({ action: 'mic-open-privacy', text: 'Mở Cài đặt hệ thống', primary: true });
  });
  it('Windows: nhãn Open Windows Settings', () => {
    desktop('win32');
    micProblemModal('denied', 'n1');
    expect(foot().at(-1)).toEqual({ action: 'mic-open-privacy', text: 'Open Windows Settings', primary: true });
  });
  it('Linux: không có nút mở cài đặt, Thử lại là nút chính', () => {
    desktop('linux');
    micProblemModal('denied', 'n1');
    expect(foot().map(b => b.action)).toEqual(['rec-sample', 'rec-retry']);
    expect(foot()[1].primary).toBe(true);
  });
  it('bản web: như cũ, Thử lại là nút chính', () => {
    micProblemModal('denied', 'n1');
    expect(foot().map(b => [b.action, b.primary])).toEqual([['rec-sample', false], ['rec-retry', true]]);
  });
  it('lỗi khác trên macOS (không có micro, micro bận): không có nút mở cài đặt', () => {
    desktop('darwin');
    for (const k of ['nomic', 'busy']) {
      micProblemModal(k, 'n1');
      expect(foot().map(b => b.action), k).toEqual(['rec-sample', 'rec-retry']);
      expect(foot()[1].primary, k).toBe(true);
    }
  });
});
