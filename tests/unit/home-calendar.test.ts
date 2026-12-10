import { freezeTime, mem, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { calendarLinked } from '../../src/config/defaults';
import { replaceState, state } from '../../src/core/state';
import { fresh } from '../../src/data/store';
import { render } from '../../src/router';

/* Nút "Kết nối lịch" ở mục Hôm nay của Trang chủ (src/screens/home.ts, calendarLinked ở src/config/defaults.ts).
   Bản desktop chỉ có Lịch trên máy Mac; bản web còn Google/Outlook mô phỏng. */
const cta = () => document.querySelector<HTMLAnchorElement>('.section-title a[href^="#/settings#detect"]');
function home(calendars: Record<string, boolean>) {
  state.settings.calendars = calendars;
  history.replaceState(null, '', '#/home'); render();
}

beforeEach(() => {
  freezeTime(); mem.clear(); mountApp();
  replaceState(fresh()); state.settings.onboarded = true;
});
const scrollIntoView = Element.prototype.scrollIntoView;
afterEach(() => { delete (window as any).tawny; Element.prototype.scrollIntoView = scrollIntoView; vi.clearAllTimers(); vi.useRealTimers(); });

describe('calendarLinked', () => {
  it('desktop: chỉ tính Lịch trên máy Mac', () => {
    expect(calendarLinked({ google: true, outlook: true }, true)).toBe(false);
    expect(calendarLinked({ google: true, outlook: false, macos: false }, true)).toBe(false);
    expect(calendarLinked({ google: false, outlook: false, macos: true }, true)).toBe(true);
  });
  it('web: bật một trong các lịch là đã kết nối', () => {
    expect(calendarLinked({ google: false, outlook: false }, false)).toBe(false);
    expect(calendarLinked({ google: true, outlook: false }, false)).toBe(true);
    expect(calendarLinked({ google: false, outlook: true }, false)).toBe(true);
    expect(calendarLinked({ google: false, outlook: false, macos: true }, false)).toBe(true);
  });
  it('chưa có nhóm calendars thì coi là chưa kết nối', () => {
    expect(calendarLinked(undefined, true)).toBe(false);
    expect(calendarLinked(undefined, false)).toBe(false);
  });
});

describe('Trang chủ, nút Kết nối lịch', () => {
  describe('bản desktop', () => {
    beforeEach(() => { (window as any).tawny = { platform: 'darwin' }; });

    it('Google bật sẵn (mặc định cũ) nhưng Lịch trên máy Mac tắt: vẫn hiện nút, dẫn tới Cài đặt › Lịch', () => {
      home({ google: true, outlook: false });
      expect(cta()).not.toBeNull();
      expect(cta()!.getAttribute('href')).toBe('#/settings#detect');
      expect(cta()!.textContent).toContain('Connect calendar');
      // Không đổi dữ liệu đã lưu
      expect(state.settings.calendars).toEqual({ google: true, outlook: false });
    });
    it('Lịch trên máy Mac bật: không hiện nút', () => {
      home({ google: false, outlook: false, macos: true });
      expect(cta()).toBeNull();
    });
    it('Cài đặt › Lịch có hàng Lịch trên máy Mac mà nút dẫn tới', () => {
      const scrolled: Element[] = [];
      Element.prototype.scrollIntoView = function (this: Element) { scrolled.push(this); };
      home({ google: true, outlook: false });
      history.replaceState(null, '', cta()!.getAttribute('href')); render();
      // #189: Lịch gộp với Tự phát hiện, nút trỏ thẳng #/settings#detect
      expect(location.hash).toBe('#/settings#detect');
      const sec = document.querySelector('#s-detect');
      expect(scrolled).toContain(sec);
      // Bản desktop phần Lịch chỉ có một hàng, đứng đầu mục: Lịch trên máy Mac
      expect(sec!.querySelector('.settings-row')!.id).toBe('cal-macos');
      expect(sec!.querySelector('#cal-macos')?.textContent).toContain('Mac calendar');
    });
  });

  describe('bản web', () => {
    it('chưa bật lịch nào: hiện nút', () => {
      home({ google: false, outlook: false });
      expect(cta()).not.toBeNull();
    });
    it('Google hoặc Outlook bật: không hiện nút', () => {
      home({ google: true, outlook: false });
      expect(cta()).toBeNull();
      home({ google: false, outlook: true });
      expect(cta()).toBeNull();
    });
  });

  // #215: Lịch chỉ có trên macOS (tawny-helper). Linux và Windows không có mục lịch nào để nút dẫn tới.
  for (const platform of ['linux', 'win32']) {
    describe(`bản desktop ${platform}`, () => {
      beforeEach(() => { (window as any).tawny = { platform }; });
      it('chưa bật lịch nào, hay dữ liệu cũ có macos/google bật: không hiện nút Kết nối lịch', () => {
        for (const c of <Record<string, boolean>[]>[{}, { google: false, outlook: false }, { google: true, outlook: true }, { macos: true }]) {
          home(c);
          expect(document.querySelector('#today-title')).not.toBeNull();
          expect(cta()).toBeNull();
          expect(document.querySelector('#view')!.textContent).not.toContain('Connect calendar');
        }
      });
    });
  }
});
