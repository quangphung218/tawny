import { freezeTime, mem, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rec, replaceState, state } from '../../src/core/state';
import { makeNotes } from '../../src/data/sample';
import { fresh } from '../../src/data/store';
import { det, detectCheck } from '../../src/detect';
import { onClick } from '../../src/events/click';
import { render } from '../../src/router';
import { ob } from '../../src/screens/onboarding';

const $ = (s: string) => document.querySelector<HTMLElement>(s);
const at = (hm: string) => vi.setSystemTime(new Date(`2026-10-02T${hm}:00`));
const own = (id: string, extra: Record<string, any> = {}) => ({ ...makeNotes()[0], id, title: 'Họp của tôi', date: '2026-10-02', calendar: true, audio: null, transcript: [], enhanced: null, raw: '', ...extra });

beforeEach(() => {
  freezeTime(); mem.clear(); mountApp();
  replaceState(fresh()); state.settings.onboarded = true;
  Object.assign(rec, { active: false, noteId: null, fromCard: false });
  det.card = null; det.seen = new Set();
});
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); });

describe('detect: thẻ Sắp họp bỏ qua ghi chú mẫu', () => {
  beforeEach(() => { state.settings.firstRun = { dismissed: false, done: {} }; });

  it('ghi chú mẫu lúc 14:00 hôm nay không bật thẻ lúc 13:50, dù lịch Google đang bật', () => {
    state.settings.calendars = { google: true, outlook: false };
    expect(state.notes.some(n => n.id === 'n-interview-lananh' && n.calendar && n.start === '14:00')).toBe(true);
    at('13:50'); detectCheck();
    expect(det.card).toBeNull();
    expect($('.detect-card')).toBeNull();
  });

  it('ghi chú lịch của người dùng lúc 14:00 vẫn bật thẻ lúc 13:50', () => {
    state.settings.calendars = { google: true, outlook: false };
    state.notes.unshift(own('n-mine', { start: '14:00', end: '14:30' }) as any);
    at('13:50'); detectCheck();
    expect(det.card).toEqual({ kind: 'cal', noteId: 'n-mine' });
    expect($('#detect-title')?.textContent).toBe('Meeting soon: Họp của tôi');
  });

  it('dữ liệu cũ không có firstRun (như fixture parity) vẫn giữ thẻ của prototype', () => {
    delete state.settings.firstRun;
    state.settings.calendars = { google: true, outlook: false };
    at('13:50'); detectCheck();
    expect(det.card).toEqual({ kind: 'cal', noteId: 'n-interview-lananh' });
  });
});

describe('ob-finish tắt lịch mô phỏng', () => {
  it('vừa qua onboarding thì Google và Outlook đều tắt, không có thẻ Sắp họp ở giờ nào', () => {
    state.settings.onboarded = false; render();
    ob.agree = true;
    const b = document.createElement('button'); b.dataset.action = 'ob-finish'; document.body.appendChild(b);
    onClick({ target: b, preventDefault() {} });
    expect(state.settings.calendars).toEqual({ google: false, outlook: false });
    for (const hm of ['08:50', '10:20', '13:50', '15:50']) { at(hm); detectCheck(); expect(det.card).toBeNull(); }
  });
});
