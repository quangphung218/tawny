import { freezeTime, mem, mountApp } from './helpers/env';
import { chmodSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { detectCfg } from '../../src/config/detect';
import { rec, replaceState, state } from '../../src/core/state';
import { fresh } from '../../src/data/store';
import { det, detectRec, meet, onMicApps, ongoingCalNote, renderDetect, syncMeetingWatch } from '../../src/detect';
import type { MeetingWatchEvent } from '../../src/platform/bridge';
import { renderSettings } from '../../src/screens/settings';

/* Phát hiện app họp thật: electron/meeting-detect.ts (cunot-helper mic-users --watch, chạy với helper giả) và luồng thẻ ở src/detect. */

vi.mock('electron', () => ({ ipcMain: { handle: vi.fn() }, app: { getAppPath: () => '/khong-co', getAppMetrics: () => [] } }));
const { meetingAppName, meetingApps, parseMicUsers, watchMicUsers } = await import('../../electron/meeting-detect');

const FAKE = path.join(path.resolve(import.meta.dirname, '../..'), 'tests/e2e/electron/fake-helper.mjs');
const $ = (s: string) => document.querySelector<HTMLElement>(s);
const calNote = (id: string, start: string, end: string, extra: Record<string, any> = {}) =>
  ({ id, title: 'Họp ' + id, date: '2026-10-02', start, end, calendar: true, attendees: ['me'], folder: '', tags: [], template: 'general', duration: 0, raw: '', transcript: [], enhanced: null, ...extra });

let watch: ReturnType<typeof vi.fn>;
let push: (ev: MeetingWatchEvent) => void = () => {};

beforeAll(() => { chmodSync(FAKE, 0o755); });
beforeEach(() => {
  freezeTime(); mem.clear(); mountApp();
  replaceState(fresh()); state.settings.onboarded = true;
  state.settings.firstRun = { dismissed: false, done: {} };
  Object.assign(rec, { active: false, noteId: null, fromCard: false });
  det.card = null; det.seen = new Set();
  Object.assign(meet, { on: false, status: 'off', apps: new Set() });
  watch = vi.fn(async (on: boolean, cb?: (ev: MeetingWatchEvent) => void) => { if (on && cb) push = cb; return { status: on ? 'watching' : 'off', apps: [] } as MeetingWatchEvent; });
  (window as any).cuNot = { platform: 'darwin', meetingDetect: { watch } };
});
afterEach(() => { delete (window as any).cuNot; vi.clearAllTimers(); vi.useRealTimers(); });

describe('meetingAppName', () => {
  it('map bundleId sang tên, kể cả tiến trình phụ; app khác trả rỗng', () => {
    expect(meetingAppName('us.zoom.xos')).toBe('Zoom');
    expect(meetingAppName('com.microsoft.teams2')).toBe('Microsoft Teams');
    expect(meetingAppName('com.microsoft.teams')).toBe('Microsoft Teams');
    expect(meetingAppName('com.google.Chrome')).toBe('Google Chrome (có thể là Google Meet)');
    expect(meetingAppName('com.google.Chrome.helper')).toBe('Google Chrome (có thể là Google Meet)');
    expect(meetingAppName('com.microsoft.edgemac')).toBe('Microsoft Edge (có thể là Google Meet)');
    expect(meetingAppName('com.apple.Safari')).toBe('Safari (có thể là Google Meet)');
    expect(meetingAppName('company.thebrowser.Browser')).toBe('Arc (có thể là Google Meet)');
    expect(meetingAppName('com.tinyspeck.slackmacgap')).toBe('Slack');
    expect(meetingAppName('com.tinyspeck.slackmacgap.helper')).toBe('Slack');
    expect(meetingAppName('Cisco-Systems.Spark')).toBe('Webex');
    expect(meetingAppName('com.apple.FaceTime')).toBe('FaceTime');
    expect(meetingAppName('org.mozilla.firefox')).toBe('Firefox (có thể là Google Meet)');
    expect(meetingAppName('com.brave.Browser')).toBe('Brave (có thể là Google Meet)');
    expect(meetingAppName('com.brave.Browser.helper')).toBe('Brave (có thể là Google Meet)');
    expect(meetingAppName('com.apple.siri')).toBe('');
    expect(meetingAppName('com.apple.FaceTimeX')).toBe('');
    expect(meetingAppName('com.apple.VoiceMemos')).toBe('');
    expect(meetingAppName('us.zoom.xosx')).toBe('');
    expect(meetingAppName('')).toBe('');
  });

  it('bỏ tiến trình của chính Cú Nốt và helper, app không phải app họp, và tên trùng', () => {
    const users = [
      { pid: 10, bundleId: 'app.cunot.desktop.helper', name: 'CuNot Helper' },
      { pid: 11, bundleId: 'us.zoom.xos', name: 'zoom.us' },
      { pid: 12, bundleId: 'com.google.Chrome', name: 'Google Chrome' },
      { pid: 13, bundleId: 'com.google.Chrome.helper', name: 'Google Chrome Helper' },
      { pid: 14, bundleId: 'com.apple.VoiceMemos', name: 'Voice Memos' },
    ];
    expect(meetingApps(users, new Set([10, 11]))).toEqual(['Google Chrome (có thể là Google Meet)']);
    expect(meetingApps(users, new Set())).toEqual(['Zoom', 'Google Chrome (có thể là Google Meet)']);
  });

  it('parseMicUsers bỏ dòng hỏng và mục thiếu pid/bundleId', () => {
    expect(parseMicUsers('không phải JSON')).toBeNull();
    expect(parseMicUsers('{"ok":true}')).toBeNull();
    expect(parseMicUsers('{"apps":[{"pid":1,"bundleId":"us.zoom.xos","name":"zoom.us"},{"pid":"x","bundleId":"a"},{"pid":2}]}'))
      .toEqual([{ pid: 1, bundleId: 'us.zoom.xos', name: 'zoom.us' }]);
  });
});

describe('watchMicUsers với helper giả', () => {
  it('nhận lần lượt [] → [Zoom] → [], stop() thì không báo lỗi', async () => {
    vi.useRealTimers();
    Object.assign(process.env, { FAKE_HELPER_MODE: 'mic-users', FAKE_MIC_STEP_MS: '50' });
    const seen: string[][] = [];
    const onExit = vi.fn();
    try {
      const w = watchMicUsers(FAKE, users => seen.push(meetingApps(users, new Set())), onExit);
      await vi.waitFor(() => expect(seen).toHaveLength(3), { timeout: 5000 });
      expect(seen).toEqual([[], ['Zoom'], []]);
      await w.stop();
      expect(onExit).not.toHaveBeenCalled();
    } finally { delete process.env.FAKE_HELPER_MODE; delete process.env.FAKE_MIC_STEP_MS; }
  });

  it('helper thoát ngang thì gọi onExit', async () => {
    vi.useRealTimers();
    const onExit = vi.fn();
    watchMicUsers(path.join(path.dirname(FAKE), 'khong-co-helper'), () => {}, onExit);
    await vi.waitFor(() => expect(onExit).toHaveBeenCalledTimes(1));
  });
});

describe('thẻ app họp trên desktop', () => {
  it('app mới bật micro thì hiện thẻ, không có nhãn Mô phỏng', () => {
    onMicApps(['Zoom']);
    expect(det.card).toEqual({ kind: 'app', app: 'Zoom' });
    renderDetect();
    expect($('#detect-title')?.textContent).toBe('Zoom đang dùng micro');
    expect($('.detect-card .badge')).toBeNull();
  });

  it('chống lặp: mỗi app chỉ nhắc một lần cho mỗi phiên dùng micro', () => {
    onMicApps(['Zoom']); det.card = null;
    onMicApps(['Zoom']);
    onMicApps(['Zoom', 'Microsoft Teams']);
    expect(det.card).toEqual({ kind: 'app', app: 'Microsoft Teams' }); det.card = null;
    onMicApps(['Zoom', 'Microsoft Teams']);
    expect(det.card).toBeNull();
    // Zoom tắt micro rồi bật lại: phiên mới, nhắc lại
    onMicApps(['Microsoft Teams']);
    onMicApps(['Microsoft Teams', 'Zoom']);
    expect(det.card).toEqual({ kind: 'app', app: 'Zoom' });
  });

  it('không nhắc khi app nằm trong muted, khi đang ghi, khi tắt App họp dùng micro hay chưa qua onboarding', () => {
    detectCfg().muted = ['Zoom'];
    onMicApps(['Zoom']); expect(det.card).toBeNull();
    onMicApps([]);
    detectCfg().muted = [];
    rec.active = true;
    onMicApps(['Zoom']); expect(det.card).toBeNull();
    // Nhả micro khi đang ghi thì hẹn tự dừng, không hiện thẻ (tests/unit/meeting-end.test.ts)
    onMicApps([]); expect(det.card).toBeNull(); expect(det.endTimer).toBeTruthy();
    clearTimeout(det.endTimer); det.endTimer = null; rec.active = false;
    detectCfg().apps = false;
    onMicApps(['Zoom']); expect(det.card).toBeNull();
    onMicApps([]); detectCfg().apps = true;
    state.settings.onboarded = false;
    onMicApps(['Zoom']); expect(det.card).toBeNull();
  });

  it('syncMeetingWatch bật theo dõi một lần khi bật và đã onboarding, tắt khi công tắc tắt; sự kiện từ main hiện thẻ', async () => {
    syncMeetingWatch(); syncMeetingWatch();
    expect(watch).toHaveBeenCalledTimes(1);
    expect(watch).toHaveBeenLastCalledWith(true, expect.any(Function));
    await Promise.resolve(); await Promise.resolve();
    expect(meet.status).toBe('watching');
    push({ status: 'watching', apps: ['Zoom'] });
    expect(det.card).toEqual({ kind: 'app', app: 'Zoom' });
    detectCfg().apps = false; syncMeetingWatch();
    expect(watch).toHaveBeenLastCalledWith(false);
    expect(meet.status).toBe('off');
  });

  it('chưa qua onboarding thì không bật theo dõi', () => {
    state.settings.onboarded = false; syncMeetingWatch();
    expect(watch).not.toHaveBeenCalled();
  });

  it('Cài đặt › Tự phát hiện ghi trạng thái, không có Chạy thử trên desktop', () => {
    const hint = () => { document.body.innerHTML = renderSettings(); return $('[data-key="detect.apps"]')!.closest('label')!.textContent; };
    meet.on = true;
    for (const [st, text] of [['watching', 'đang theo dõi'], ['unsupported', 'máy này không hỗ trợ'], ['error', 'lỗi khi theo dõi']] as const) {
      meet.status = st;
      expect(hint()).toContain(text);
    }
    expect($('[data-action="detect-sim"]')).toBeNull();
  });
});

describe('Ghi âm từ thẻ app ưu tiên ghi chú lịch đang diễn ra', () => {
  // Lần trước để lại #/note/…?rec=1 mà không có router xử lý: coi như đã có một lần bắt đầu ghi đang chờ (recOpening)
  beforeEach(() => { state.notes = state.notes.filter(n => !n.calendar); history.replaceState(null, '', '#/home'); });

  it('có cuộc họp trong lịch trong khoảng ±10 phút thì mở ghi chú đó, không tạo Họp Zoom', () => {
    state.notes.unshift(calNote('c-now', '13:30', '14:30') as any, calNote('c-later', '15:00', '15:30') as any);
    const before = state.notes.length;
    det.card = { kind: 'app', app: 'Zoom' };
    detectRec();
    expect(state.notes).toHaveLength(before);
    expect(location.hash).toBe('#/note/c-now?rec=1');
  });

  it('ranh giới: 10 phút trước giờ bắt đầu và 10 phút sau giờ kết thúc vẫn tính, ngoài đó thì không', () => {
    state.notes.unshift(calNote('c-soon', '13:55', '14:30') as any);
    expect(ongoingCalNote()?.id).toBe('c-soon');
    state.notes[0].start = '13:56';
    expect(ongoingCalNote()).toBeNull();
    state.notes[0] = calNote('c-past', '13:00', '13:35') as any;
    expect(ongoingCalNote()?.id).toBe('c-past');
    state.notes[0].end = '13:34';
    expect(ongoingCalNote()).toBeNull();
  });

  it('cuộc họp đã có bản ghi thì bỏ qua, tạo ghi chú Họp Zoom 13:45', () => {
    state.notes.unshift(calNote('c-done', '13:30', '14:30', { transcript: [{ t: 0, text: 'x' }] }) as any);
    det.card = { kind: 'app', app: 'Zoom' };
    detectRec();
    expect(state.notes[0].title).toBe('Họp Zoom 13:45');
    expect(location.hash).toBe(`#/note/${state.notes[0].id}?rec=1`);
  });
});
