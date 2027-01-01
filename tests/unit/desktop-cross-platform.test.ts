import { mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { replaceState } from '../../src/core/state';
import { fresh } from '../../src/data/store';
import { renderSettings } from '../../src/screens/settings';
import { updatesUi, updatesRestart } from '../../src/desktop/updates';
import { setLocale, t } from '../../src/i18n';
import type { UpdateState } from '../../src/platform/bridge';

/* Bản desktop trên Windows, Linux: không có tawny-helper (lịch macOS, app họp dùng micro, âm thanh của máy qua Core Audio),
   nên Cài đặt không hiện các mục đó. Linux còn không thu được âm thanh của máy. Cài đặt › Updates có trên mọi bản desktop. */
const updates = (over: Partial<UpdateState> = {}) => ({
  state: vi.fn(async () => ({ auto: true, mode: 'install', status: 'idle', current: '0.1.0', ...over })),
  setAuto: vi.fn(), check: vi.fn(), restart: vi.fn(async () => 'recording'), download: vi.fn(), onState: vi.fn(),
});
function desktop(platform: string, extra: Record<string, unknown> = {}) {
  (window as any).tawny = { platform, askMicrophone: async () => true, whisper: null, ...extra };
}
function settings() { const host = document.createElement('div'); host.innerHTML = renderSettings(); return host; }
const navIds = (h: HTMLElement) => [...h.querySelectorAll('[data-action="settings-jump"]')].map(a => (a as HTMLElement).dataset.target);
const keys = (h: HTMLElement) => [...h.querySelectorAll('[data-key]')].map(e => (e as HTMLElement).dataset.key);

beforeEach(() => { replaceState(fresh()); mountApp(); updatesUi.state = null; });
afterEach(() => { delete (window as any).tawny; updatesUi.state = null; });

describe('Cài đặt trên Windows và Linux: ẩn mục cần tawny-helper', () => {
  it.each(['win32', 'linux'])('%s: không có mục Lịch, Hỏi khi có cuộc họp', platform => {
    desktop(platform);
    const h = settings();
    expect(navIds(h)).not.toContain('calendar');
    expect(h.querySelector('#s-calendar')).toBeNull();
    for (const k of ['calendars.macos', 'detect.on']) expect(keys(h), k).not.toContain(k);
    expect(h.querySelector('#meet-ask')).toBeNull();
    // Mục còn dùng được vẫn ở đó
    expect(keys(h)).toContain('detect.micSwitch');
    expect(keys(h)).toContain('recording.diarizeLocal');
  });
  it('Linux: không có lựa chọn Nguồn thu, Âm thanh máy ghi Chưa hỗ trợ và không có nút (#284)', () => {
    desktop('linux');
    const h = settings();
    expect(h.querySelector('#source-select')).toBeNull();
    for (const id of ['#sys-status', '#cap-tab']) { expect(h.querySelector(id)!.textContent, id).toBe('Not supported'); expect(h.querySelector(id + ' button'), id).toBeNull(); }
  });
  it('Windows: vẫn chọn được Micro và âm thanh của máy (Chromium thu loopback)', () => {
    desktop('win32');
    const h = settings();
    expect(h.querySelector('#source-select')).not.toBeNull();
    // Loopback không cần quyền
    for (const id of ['#sys-status', '#cap-tab']) expect(h.querySelector(id)!.textContent, id).toBe('On');
  });
  it('macOS: giữ nguyên mọi mục', () => {
    desktop('darwin');
    const h = settings();
    // #189: Lịch gộp với Tự phát hiện thành một mục
    expect(navIds(h)).toContain('detect');
    expect(h.querySelector('[data-target="detect"]')!.textContent).toBe(t('settings.nav.detectCalendar'));
    for (const k of ['calendars.macos', 'detect.on']) expect(keys(h), k).toContain(k);
    expect(h.querySelector('#source-select')).not.toBeNull();
  });
  it('bản web giữ phần mô phỏng của prototype', () => {
    const h = settings();
    expect(h.querySelector('[data-target="detect"]')!.textContent).toBe(t('settings.nav.detectCalendar'));
    expect(navIds(h)).not.toContain('updates');
    expect(keys(h)).toContain('calendars.google');
    expect(keys(h)).toContain('detect.on');
  });
});

describe('Cài đặt › Updates', () => {
  it('bản desktop có bridge.updates: mục Updates trong nhóm Khác sau Phím tắt, công tắc bật mặc định, nút Check now', () => {
    desktop('win32', { updates: updates() });
    updatesUi.state = { auto: true, mode: 'install', status: 'idle', current: '0.1.0' };
    const h = settings();
    const ids = navIds(h);
    expect(ids.indexOf('updates')).toBe(ids.indexOf('shortcuts') + 1);
    const sw = h.querySelector('[data-action="updates-toggle"]') as HTMLInputElement;
    expect(sw.checked).toBe(true);
    expect(sw.closest('label')!.textContent).toContain(t('updates.autoLabel'));
    expect(h.querySelector('[data-action="updates-check"]')!.textContent).toContain(t('updates.checkNow'));
    expect(h.querySelector('#s-updates')!.textContent).toContain('Version 0.1.0');
  });
  it('đã tải xong (install): nút Restart to update; đang kiểm thì Check now bị khoá', () => {
    desktop('win32', { updates: updates() });
    updatesUi.state = { auto: true, mode: 'install', status: 'ready', current: '0.1.0', version: '0.2.0' };
    let h = settings();
    expect(h.querySelector('[data-action="updates-restart"]')!.textContent).toContain(t('updates.restart'));
    expect(h.querySelector('[data-action="updates-download"]')).toBeNull();
    updatesUi.state = { auto: true, mode: 'install', status: 'checking', current: '0.1.0' };
    h = settings();
    expect(h.querySelector('[data-action="updates-check"]')!.getAttribute('aria-disabled')).toBe('true');
  });
  it('macOS không tự thay được (notify): nút Release page và cách cài, không có Restart', () => {
    desktop('darwin', { updates: updates() });
    updatesUi.state = { auto: true, mode: 'notify', status: 'available', current: '0.1.0', version: '0.2.0' };
    const h = settings();
    expect(h.querySelector('[data-action="updates-download"]')!.textContent).toContain(t('updates.download'));
    expect(h.querySelector('[data-action="updates-restart"]')).toBeNull();
    expect(h.querySelector('#s-updates')!.textContent).toContain(t('updates.notifyHint.darwin'));
    // #281: không tả cách app kiểm bản mới hay vì sao không tự cập nhật; công tắc chỉ có nhãn, không có <span> gợi ý rỗng
    const sec = h.querySelector('#s-updates')!;
    expect(sec.textContent).not.toMatch(/GitHub Releases|disk image|read-only/);
    expect(sec.querySelector('.sw-text > strong')!.textContent).toBe(t('updates.autoLabel'));
    expect(sec.querySelector('.sw-text > span')).toBeNull();
    expect([...sec.querySelectorAll('.od-field > span')].filter(x => !x.textContent!.trim())).toEqual([]);
  });
  it('đang tải (#198): % nguyên trong câu trạng thái, Check now bị khoá; đang kiểm tra bản tải về cũng khoá', () => {
    desktop('darwin', { updates: updates() });
    updatesUi.state = { auto: true, mode: 'install', status: 'downloading', current: '0.1.0', version: '0.2.0', progress: 42 };
    let h = settings();
    expect(h.querySelector('#s-updates')!.textContent).toContain(t('updates.status.downloadingPct', { version: '0.2.0', percent: '42' }));
    expect(h.querySelector('#s-updates')!.textContent).toContain('42%');
    expect(h.querySelector('[data-action="updates-check"]')!.getAttribute('aria-disabled')).toBe('true');
    updatesUi.state = { auto: true, mode: 'install', status: 'verifying', current: '0.1.0', version: '0.2.0' };
    h = settings();
    expect(h.querySelector('#s-updates')!.textContent).toContain(t('updates.status.verifying', { version: '0.2.0' }));
    expect(h.querySelector('[data-action="updates-check"]')!.getAttribute('aria-disabled')).toBe('true');
    expect(h.querySelector('[data-action="updates-restart"]')).toBeNull();
  });
  it.each(['network', 'verify', 'disk', 'install'] as const)('tải hay cài lỗi (%s): câu lý do, Retry và Release page', kind => {
    desktop('darwin', { updates: updates() });
    updatesUi.state = { auto: true, mode: 'install', status: 'error', current: '0.1.0', version: '0.2.0', error: kind };
    const h = settings();
    expect(h.querySelector('#s-updates')!.textContent).toContain(t(`updates.error.${kind}`, { version: '0.2.0' }));
    const retry = h.querySelector('[data-action="updates-check"]')!;
    expect(retry.textContent).toContain(t('updates.retry'));
    expect(retry.getAttribute('aria-disabled')).toBeNull();
    expect(h.querySelector('[data-action="updates-download"]')!.textContent).toContain(t('updates.download'));
    expect(h.querySelector('[data-action="updates-restart"]')).toBeNull();
  });
  it('macOS, chữ ký latest-mac.yml thiếu hay sai (signature): câu lý do, Release page là nút chính, Check now thay Retry', () => {
    desktop('darwin', { updates: updates() });
    updatesUi.state = { auto: true, mode: 'install', status: 'error', current: '0.1.0', version: '0.2.0', error: 'signature' };
    const h = settings();
    expect(h.querySelector('#s-updates')!.textContent).toContain(t('updates.error.signature', { version: '0.2.0' }));
    const release = h.querySelector('[data-action="updates-download"]')!;
    expect(release.textContent).toContain(t('updates.download'));
    expect(release.classList.contains('btn-primary')).toBe(true);
    const check = h.querySelector('[data-action="updates-check"]')!;
    expect(check.textContent).toContain(t('updates.checkNow'));
    expect(check.textContent).not.toContain(t('updates.retry'));
    expect(check.getAttribute('aria-disabled')).toBeNull();
    expect(h.querySelector('[data-action="updates-restart"]')).toBeNull();
  });
  it('lỗi lúc kiểm, chưa biết phiên bản: câu chung, chỉ Check now', () => {
    desktop('win32', { updates: updates() });
    updatesUi.state = { auto: true, mode: 'install', status: 'error', current: '0.1.0' };
    const h = settings();
    expect(h.querySelector('#s-updates')!.textContent).toContain(t('updates.status.error'));
    expect(h.querySelector('[data-action="updates-check"]')!.textContent).toContain(t('updates.checkNow'));
    expect(h.querySelector('[data-action="updates-download"]')).toBeNull();
  });
  it('macOS đã tải xong: báo trước macOS có thể hỏi lại quyền; Windows không có câu này', () => {
    desktop('darwin', { updates: updates() });
    updatesUi.state = { auto: true, mode: 'install', status: 'ready', current: '0.1.0', version: '0.2.0' };
    expect(settings().querySelector('#s-updates')!.textContent).toContain(t('updates.readyHint.darwin'));
    desktop('win32', { updates: updates() });
    expect(settings().querySelector('#s-updates')!.textContent).not.toContain(t('updates.readyHint.darwin'));
  });
  it('nhãn nút mở trang release là Release page, không phải Download (#198)', () => {
    expect(t('updates.download')).toBe('Release page');
  });
  it('tắt công tắc: hiện đúng trạng thái đã lưu', () => {
    desktop('linux', { updates: updates() });
    updatesUi.state = { auto: false, mode: 'notify', status: 'idle', current: '0.1.0' };
    expect((settings().querySelector('[data-action="updates-toggle"]') as HTMLInputElement).checked).toBe(false);
  });
  it('bản không cập nhật được (chạy từ mã nguồn): công tắc và Check now bị khoá', () => {
    desktop('darwin', { updates: updates() });
    updatesUi.state = { auto: true, mode: 'notify', status: 'disabled', current: '0.1.0' };
    const h = settings();
    expect((h.querySelector('[data-action="updates-toggle"]') as HTMLInputElement).disabled).toBe(true);
    expect(h.querySelector('[data-action="updates-check"]')!.getAttribute('aria-disabled')).toBe('true');
    expect(h.querySelector('#s-updates')!.textContent).toContain(t('updates.status.disabled'));
  });
  it('giao diện tiếng Việt: mục Updates lấy chữ từ từ điển vi', () => {
    desktop('darwin', { updates: updates() });
    updatesUi.state = { auto: true, mode: 'notify', status: 'none', current: '0.1.0' };
    setLocale('vi');
    try {
      const h = settings();
      expect(h.querySelector('[data-target="updates"]')!.textContent).toBe('Cập nhật');
      expect(h.querySelector('#s-updates')!.textContent).toContain('Phiên bản 0.1.0');
      expect(h.querySelector('#s-updates')!.textContent).toContain('Đang dùng bản mới nhất');
    } finally { setLocale('en'); }
  });
  it('bấm Restart khi đang ghi: tiến trình chính từ chối, renderer báo dừng ghi trước', async () => {
    const api = updates();
    desktop('win32', { updates: api });
    await updatesRestart();
    expect(api.restart).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).toContain(t('updates.recordingBlocked'));
  });
  it('bấm Restart khi bản ghi vừa dừng đang được lưu: báo chờ, không nhắc ổ đĩa', async () => {
    desktop('win32', { updates: { ...updates(), restart: vi.fn(async () => 'saving') } }); await updatesRestart();
    expect(document.body.textContent).toContain(t('recording.savingWait')); expect(document.body.textContent).not.toContain(t('updates.unsavedBlocked'));
  });
});
