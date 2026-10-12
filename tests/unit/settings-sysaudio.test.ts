import { mem, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { replaceState, state, ui } from '../../src/core/state';
import { fresh } from '../../src/data/store';
import { render } from '../../src/router';
import { fillPermPanel, sysProbe } from '../../src/screens/settings';

/* Cài đặt › Quyền của app, hàng "Âm thanh của máy" (desktop có cunot-helper): badge theo sysAudio.probe(), nhớ kết quả rồi vẽ lại bằng morph. */
type Probe = { ok: true } | { ok: false; kind: 'missing' | 'permission' | 'unsupported' | 'nodata' | 'error' };
const $ = (s: string) => document.querySelector<HTMLElement>(s);
const badge = () => ($('#cap-tab')?.textContent || '').trim();
const flush = () => new Promise(r => setTimeout(r, 0));

function desktop(probe?: () => Promise<Probe>) {
  const sysAudio = probe ? { probe: vi.fn(probe), start: vi.fn(), stop: vi.fn(async () => {}) } : undefined;
  (window as any).cuNot = { platform: 'darwin', askMicrophone: async () => true, whisper: null, ...(sysAudio ? { sysAudio } : {}) };
  return sysAudio;
}
const withDisplayMedia = () => Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getDisplayMedia: async () => null, enumerateDevices: async () => [] } });
async function openSettings() { history.replaceState(null, '', '#/settings'); render(); await flush(); await flush(); }

beforeEach(() => {
  mem.clear(); mountApp(); replaceState(fresh()); state.settings.onboarded = true;
  Object.assign(ui, { current: null, scroll: {} });
  Object.assign(sysProbe, { res: null, at: 0, pending: false });
  withDisplayMedia();
});
afterEach(() => { delete (window as any).cuNot; delete (navigator as any).mediaDevices; history.replaceState(null, '', '#/'); });

describe('desktop có cunot-helper: badge theo probe', () => {
  it.each([
    [{ ok: true }, 'Thu khi chọn nguồn này', 'badge-done'],
    [{ ok: false, kind: 'permission' }, 'Đang bị chặn', 'badge-raw'],
    [{ ok: false, kind: 'unsupported' }, 'Cần macOS 14.2 trở lên, dùng cách thu cũ', 'badge-later'],
    [{ ok: false, kind: 'error' }, 'Không dùng được', 'badge-raw'],
  ] as [Probe, string, string][])('probe %j → %s', async (res, text, cls) => {
    const api = desktop(async () => res);
    await openSettings();
    expect(api!.probe).toHaveBeenCalledTimes(1);
    expect(badge()).toBe(text);
    expect($('#cap-tab .badge')!.classList.contains(cls)).toBe(true);
    // Chỉ thiếu quyền mới hiện hướng dẫn, ngay dưới hàng, không mở hộp thoại
    expect(!!$('#cap-tab-help')).toBe(res.ok === false && res.kind === 'permission');
    expect($('.modal')).toBeNull();
  });

  it('thiếu quyền: hướng dẫn mở Cài đặt hệ thống ngay dưới hàng', async () => {
    desktop(async () => ({ ok: false, kind: 'permission' }));
    await openSettings();
    expect($('#cap-tab-help')!.textContent).toContain('Cài đặt hệ thống › Quyền riêng tư và bảo mật › Ghi màn hình và âm thanh hệ thống');
  });

  it('chưa có kết quả: Đang kiểm tra, xong thì morph cập nhật đúng node', async () => {
    let done: (r: Probe) => void = () => {};
    desktop(() => new Promise<Probe>(r => { done = r; }));
    await openSettings();
    expect(badge()).toBe('Đang kiểm tra');
    const row = $('#cap-tab')!.closest('.settings-row');
    done({ ok: true }); await flush(); await flush();
    expect(badge()).toBe('Thu khi chọn nguồn này');
    expect($('#cap-tab')!.closest('.settings-row')).toBe(row);
  });

  it('vẽ lại trong thời gian nhớ: không probe lại, fillPermPanel không ghi đè badge', async () => {
    const api = desktop(async () => ({ ok: false, kind: 'permission' }));
    await openSettings();
    render(); await fillPermPanel(); await flush();
    expect(api!.probe).toHaveBeenCalledTimes(1);
    expect(badge()).toBe('Đang bị chặn');
  });

  it('probe ném lỗi: Không dùng được', async () => {
    desktop(async () => { throw new Error('ipc'); });
    await openSettings();
    expect(badge()).toBe('Không dùng được');
  });

  it('helper không có (missing): badge như trước theo getDisplayMedia', async () => {
    desktop(async () => ({ ok: false, kind: 'missing' }));
    await openSettings();
    expect(badge()).toBe('Thu khi chọn nguồn này');
    expect($('#cap-tab')!.hasAttribute('data-probe')).toBe(false);
  });
});

describe('không có cầu nối sysAudio', () => {
  it('desktop: badge như trước', async () => {
    desktop();
    await openSettings();
    expect(badge()).toBe('Thu khi chọn nguồn này');
  });
  it('bản web giữ chữ cũ', async () => {
    await openSettings();
    expect(badge()).toBe('Hỏi mỗi lần ghi');
  });
});
