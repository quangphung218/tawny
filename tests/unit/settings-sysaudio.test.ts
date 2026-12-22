import { mem, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { replaceState, state, ui } from '../../src/core/state';
import { fresh } from '../../src/data/store';
import { onClick } from '../../src/events/click';
import { render } from '../../src/router';
import { sysProbe } from '../../src/recording/sys-perm';
import { fillPermPanel, refreshPermUI } from '../../src/screens/settings';

/* Cài đặt, hàng "Âm thanh máy" ở mục Ghi âm và ở Nâng cao › Quyền của app (#284): badge theo sysAudio.probe(), nhớ kết quả rồi vẽ lại bằng morph. */
type Probe = { ok: true; permission?: 'granted' | 'prompt' } | { ok: false; kind: 'missing' | 'permission' | 'unsupported' | 'nodata' | 'error' };
const $ = (s: string) => document.querySelector<HTMLElement>(s);
const badge = (id = '#cap-tab') => ($(id + ' .badge')?.textContent || '').trim();
const openBtn = (id: string) => $(id + ' [data-action="sys-open-settings"]');
const flush = () => new Promise(r => setTimeout(r, 0));

function desktop(probe?: () => Promise<Probe>) {
  const sysAudio = probe ? { probe: vi.fn(probe), start: vi.fn(), stop: vi.fn(async () => {}) } : undefined;
  (window as any).tawny = { platform: 'darwin', askMicrophone: async () => true, whisper: null, openSysAudioSettings: vi.fn(async () => true), ...(sysAudio ? { sysAudio } : {}) };
  return sysAudio;
}
const withDisplayMedia = () => Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getDisplayMedia: async () => null, enumerateDevices: async () => [] } });
async function openSettings() { history.replaceState(null, '', '#/settings'); render(); await flush(); await flush(); }

beforeEach(() => {
  mem.clear(); mountApp(); replaceState(fresh()); state.settings.onboarded = true;
  Object.assign(ui, { current: null, scroll: {} });
  Object.assign(sysProbe, { res: null, at: 0, pending: null });
  withDisplayMedia();
});
afterEach(() => { delete (window as any).tawny; delete (navigator as any).mediaDevices; delete (navigator as any).permissions; delete (window as any).MediaRecorder; delete (window as any).isSecureContext; history.replaceState(null, '', '#/'); });

describe('desktop có tawny-helper: badge theo probe', () => {
  it.each([
    [{ ok: true, permission: 'granted' }, 'On', 'badge-done'],
    [{ ok: true, permission: 'prompt' }, 'Not on', 'badge-soon'],
    // Helper cũ không báo quyền, helper hỏng, thiếu helper: không chắc thì không ghi "On"
    [{ ok: true }, 'Not on', 'badge-soon'],
    [{ ok: false, kind: 'permission' }, 'Not on', 'badge-soon'],
    [{ ok: false, kind: 'error' }, 'Not on', 'badge-soon'],
    [{ ok: false, kind: 'missing' }, 'Not on', 'badge-soon'],
    [{ ok: false, kind: 'unsupported' }, 'Requires macOS 14.2 or later, using the older capture method', 'badge-later'],
  ] as [Probe, string, string][])('probe %j → %s', async (res, text, cls) => {
    const api = desktop(async () => res);
    await openSettings();
    expect(api!.probe).toHaveBeenCalledTimes(1);
    for (const id of ['#sys-status', '#cap-tab']) {
      expect(badge(id), id).toBe(text);
      expect($(id + ' .badge')!.classList.contains(cls), id).toBe(true);
      // Mở Cài đặt có ở mọi trạng thái trừ Đã bật
      expect(!!openBtn(id), id).toBe(text !== 'On');
    }
    expect($('.modal')).toBeNull();
  });

  it('Mở Cài đặt gọi bridge; cửa sổ có focus lại thì đọc lại quyền và đổi thành On', async () => {
    let res: Probe = { ok: false, kind: 'permission' };
    const api = desktop(async () => res);
    await openSettings();
    const b = openBtn('#sys-status')!; onClick({ target: b, preventDefault() {} } as any);
    expect((window as any).tawny.openSysAudioSettings).toHaveBeenCalledTimes(1);
    // Đã bị từ chối: macOS không hỏi lại, không chạy helper để xin
    expect(api!.start).not.toHaveBeenCalled();
    res = { ok: true, permission: 'granted' };
    window.dispatchEvent(new Event('focus')); await flush(); await flush();
    expect(badge('#sys-status')).toBe('On'); expect(badge()).toBe('On');
    expect(openBtn('#sys-status')).toBeNull();
  });

  it('mục Ghi âm: không còn Nguồn thu và Kiểm tra micro; Nguồn thu là hàng đầu của Xử lý âm thanh', async () => {
    desktop(async () => ({ ok: true, permission: 'granted' }));
    await openSettings();
    const mic = $('#s-mic')!;
    expect(mic.querySelector('h2')!.textContent).toBe('Recording');
    expect(mic.querySelector('#source-select')).toBeNull();
    expect([...mic.querySelectorAll('strong')].map(x => x.textContent).slice(0, 4)).toEqual(['Microphone', 'System audio', '10-second test', 'Quality']);
    const src = $('#s-audio .settings-row')!;
    expect(src.textContent).toContain('Select Microphone only for in-person meetings without a meeting app.');
    expect([...src.querySelectorAll('#source-select option')].map(o => o.textContent)).toEqual(['Microphone only', 'Microphone and system audio']);
  });

  it.each([
    ['denied', 'Not on', 'mic-open-privacy'], ['restricted', 'Not on', 'mic-open-privacy'], ['not-determined', 'Not on', 'perm-ask'], ['granted', 'On', null],
  ])('hàng Micro khi macOS trả %s: badge %s, nút %s', async (os, text, action) => {
    desktop(async () => ({ ok: true, permission: 'granted' }));
    Object.assign(navigator.mediaDevices, { getUserMedia: async () => null });
    Object.assign(window, { MediaRecorder: class {} }); Object.defineProperty(window, 'isSecureContext', { configurable: true, value: true });
    Object.defineProperty(navigator, 'permissions', { configurable: true, value: { query: async () => ({ state: 'granted' }) } });
    Object.assign((window as any).tawny, { micAccess: async () => os, openMicSettings: async () => true });
    await openSettings(); await refreshPermUI();
    expect(badge('#mic-status')).toBe(text);
    expect($('#mic-status button')?.dataset.action ?? null).toBe(action);
  });

  it('chưa có kết quả: Đang kiểm tra, xong thì morph cập nhật đúng node', async () => {
    let done: (r: Probe) => void = () => {};
    desktop(() => new Promise<Probe>(r => { done = r; }));
    await openSettings();
    expect(badge()).toBe('Checking');
    const row = $('#cap-tab')!.closest('.settings-row');
    done({ ok: true, permission: 'granted' }); await flush(); await flush();
    expect(badge()).toBe('On');
    expect($('#cap-tab')!.closest('.settings-row')).toBe(row);
  });

  it('vẽ lại trong thời gian nhớ: không probe lại, fillPermPanel không ghi đè badge', async () => {
    const api = desktop(async () => ({ ok: false, kind: 'permission' }));
    await openSettings();
    render(); await fillPermPanel(); await flush();
    expect(api!.probe).toHaveBeenCalledTimes(1);
    expect(badge()).toBe('Not on');
  });

  it('probe ném lỗi: Chưa bật', async () => {
    desktop(async () => { throw new Error('ipc'); });
    await openSettings();
    expect(badge()).toBe('Not on');
  });
});

describe('không có cầu nối sysAudio', () => {
  it('desktop: Chưa bật', async () => {
    desktop();
    await openSettings();
    expect(badge()).toBe('Not on');
  });
  it('bản web giữ chữ cũ', async () => {
    await openSettings();
    expect(badge()).toBe('Asks each recording');
  });
});
