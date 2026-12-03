import { freezeTime, mem, mountApp, toasts } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { detectCfg } from '../../src/config/detect';
import { recCfg } from '../../src/config/recording';
import { rec, replaceState, state } from '../../src/core/state';
import { fresh } from '../../src/data/store';
import type { PopupAction, PopupCard } from '../../src/platform/bridge';
import { proc } from '../../src/processing';

/* Thẻ phát hiện họp gửi popup nổi (window.cuNot.popup giả) khi cửa sổ chính không ở trước mặt; nút trên popup đi cùng luồng với thẻ. */

import { det, detectCheck, meet, onMicApps } from '../../src/detect';
import { render } from '../../src/router';

const ZOOM = 'zoom.us';
const CHROME = 'Google Chrome (maybe Google Meet)';
const $ = (s: string) => document.querySelector<HTMLElement>(s);
let shown: PopupCard[] = [];
let hide = vi.fn();
let onAction: ((a: PopupAction) => void) | null = null;

let visible = true; let focused = true;
/** Cửa sổ chính: ẩn (visibilityState hidden), mở nhưng không focus, hoặc ở trước mặt */
const win = (v: boolean, f: boolean) => { visible = v; focused = f; };

beforeEach(() => {
  freezeTime(); mem.clear(); mountApp();
  replaceState(fresh()); state.settings.onboarded = true; state.notes.length = 0;
  Object.assign(rec, { active: false, paused: false, noteId: null, seconds: 0, mode: null, fromCard: false });
  Object.assign(proc, { noteId: null, stage: '', detail: '' });
  det.card = null; det.seen = new Set(); det.endTimer = null; det.popup = false;
  Object.assign(meet, { on: false, status: 'off', apps: new Set() });
  history.replaceState(null, '', '#/');
  shown = []; hide = vi.fn(); onAction = null;
  (window as any).cuNot = { platform: 'darwin', popup: { show: (c: PopupCard) => shown.push(c), hide, onAction: (cb: (a: PopupAction) => void) => { onAction = cb; } } };
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visible ? 'visible' : 'hidden' });
  vi.spyOn(document, 'hasFocus').mockImplementation(() => focused);
  win(false, false);
});
afterEach(() => { delete (window as any).cuNot; delete (document as any).visibilityState; vi.restoreAllMocks(); vi.clearAllTimers(); vi.useRealTimers(); });

describe('popup nổi khi phát hiện họp', () => {
  it('cửa sổ chính đang ẩn: hiện popup cùng chữ với thẻ trong app, thẻ trong app vẫn giữ', () => {
    recCfg().consentAsk = true;
    onMicApps([CHROME]);
    expect(shown).toEqual([{ kind: 'app', app: CHROME, short: 'Chrome', consent: true, theme: 'light' }]);
    expect($('#detect-title')!.textContent).toBe(`${CHROME} is using the mic`);
    expect($('[data-action="detect-mute"]')!.textContent).toBe('Don’t ask for Chrome');
  });

  it('cửa sổ chính mở nhưng không focus (đang ở Zoom): vẫn hiện popup', () => {
    win(true, false);
    onMicApps([ZOOM]);
    expect(shown).toHaveLength(1);
  });

  it('cuộc họp trong lịch sắp bắt đầu: popup kind cal với tiêu đề, giờ và số phút còn lại', () => {
    state.settings.calendars = { macos: true };
    recCfg().consentAsk = false; document.documentElement.dataset.theme = 'dark';
    state.notes.push({ id: 'c1', title: 'Họp tuần', date: '2026-10-02', start: '13:55', end: '14:30', calendar: true, attendees: [], folder: '', tags: [], template: 'general', duration: 0, raw: '', transcript: [], enhanced: null } as any);
    detectCheck();
    expect(shown).toEqual([{ kind: 'cal', title: 'Họp tuần', start: '13:55', left: 10, consent: false, theme: 'dark' }]);
    expect($('#detect-title')!.textContent).toBe('Meeting soon: Họp tuần');
    delete document.documentElement.dataset.theme;
  });

  it('cửa sổ chính ở trước mặt và có focus: chỉ hiện thẻ trong app', () => {
    win(true, true);
    onMicApps([ZOOM]);
    expect(shown).toHaveLength(0);
    expect($('#detect-root .detect-card')).not.toBeNull();
  });

  it('đã tắt popup trong Cài đặt: không hiện popup, thẻ trong app vẫn hiện', () => {
    detectCfg().popup = false;
    onMicApps([ZOOM]);
    expect(shown).toHaveLength(0);
    expect($('#detect-root .detect-card')).not.toBeNull();
  });

  it('dữ liệu cũ không có popup: coi như bật', () => {
    const d = detectCfg(); delete d.popup;
    onMicApps([ZOOM]);
    expect(shown).toHaveLength(1);
  });

  it('đang ghi, chưa qua onboarding, đã tắt Meeting apps using the mic hay app trong muted: không hiện popup', () => {
    Object.assign(rec, { active: true, noteId: 'x' });
    onMicApps([ZOOM]);
    Object.assign(rec, { active: false, noteId: null }); meet.apps = new Set();
    state.settings.onboarded = false; onMicApps([ZOOM]);
    state.settings.onboarded = true; meet.apps = new Set();
    detectCfg().apps = false; onMicApps([ZOOM]);
    detectCfg().apps = true; meet.apps = new Set();
    detectCfg().muted = [ZOOM]; onMicApps([ZOOM]);
    expect(shown).toHaveLength(0);
  });
});

describe('Cài đặt › Tự phát hiện: công tắc popup', () => {
  const toggle = () => $('[data-key="detect.popup"]') as HTMLInputElement | null;
  const openSettings = () => { history.replaceState(null, '', '#/settings'); render(); };

  it('bản desktop: dòng ngay dưới Meeting apps using the mic, mặc định bật, tắt thì lưu popup:false', async () => {
    const { onChange } = await import('../../src/events/forms');
    openSettings();
    const t = toggle()!;
    expect(t.checked).toBe(true);
    expect(t.closest('.settings-row')!.previousElementSibling!.querySelector('[data-key="detect.apps"]')).not.toBeNull();
    expect(t.closest('label')!.textContent).toContain('Floating popup when a meeting starts');
    // Dòng phụ: đúng điều kiện hiện (cửa sổ ẩn hoặc mất focus) và đủ các app họp đang nhận ra
    expect(t.closest('.settings-row')!.textContent).toContain('Shows in the corner of the screen while you’re in another app');
    expect(t.closest('.settings-row')!.previousElementSibling!.textContent).toContain('Zoom, Meet, Teams, Slack, Webex, FaceTime');
    t.checked = false; onChange({ target: t });
    expect(detectCfg().popup).toBe(false);
  });

  it('bản web: không có dòng popup', () => {
    delete (window as any).cuNot;
    openSettings();
    expect(toggle()).toBeNull();
  });
});

describe('nút trên popup', () => {
  it('Ghi âm: đi luồng detectRec (tạo ghi chú, vào ghi âm) và ẩn popup', () => {
    onMicApps([ZOOM]);
    onAction!('rec');
    expect(det.card).toBeNull();
    expect(state.notes[0].title).toBe('zoom.us meeting 13:45');
    expect(location.hash).toBe('#/note/' + state.notes[0].id + '?rec=1');
    expect(hide).toHaveBeenCalled();
  });

  it('Bỏ qua: đóng thẻ trong app và ẩn popup; cuộc họp trong lịch được nhớ là đã bỏ qua', () => {
    state.settings.calendars = { macos: true };
    state.notes.push({ id: 'c1', title: 'Họp tuần', date: '2026-10-02', start: '13:55', end: '14:30', calendar: true, attendees: [], folder: '', tags: [], template: 'general', duration: 0, raw: '', transcript: [], enhanced: null } as any);
    detectCheck();
    onAction!('dismiss');
    expect(det.card).toBeNull();
    expect($('#detect-root .detect-card')).toBeNull();
    expect(detectCfg().dismissed!.ids).toEqual(['c1']);
    expect(hide).toHaveBeenCalledTimes(1);
  });

  it('Không hỏi với: thêm app vào muted như nút trong app, hoàn tác được', () => {
    onMicApps([ZOOM]);
    onAction!('mute');
    expect(detectCfg().muted).toEqual([ZOOM]);
    expect(det.card).toBeNull();
    expect(hide).toHaveBeenCalledTimes(1);
    expect(toasts().some(t => t.includes(`Won’t ask when ${ZOOM} uses the mic.`))).toBe(true);
  });

  it('bắt đầu ghi bằng cách khác khi popup đang hiện: thẻ hết việc thì ẩn popup', () => {
    onMicApps([ZOOM]);
    Object.assign(rec, { active: true, noteId: 'x' });
    render();
    expect(hide).toHaveBeenCalledTimes(1);
  });
});
