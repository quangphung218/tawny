import { freezeTime, mem, mountApp } from './helpers/env';
import { chmodSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { BROWSERS, detectCfg, setMeetChoice } from '../../src/config/detect';
import { rec, replaceState, state } from '../../src/core/state';
import { fresh } from '../../src/data/store';
import { det, detectRec, meet, onMicApps, ongoingCalNote, REJOIN_MS, renderDetect, syncMeetingWatch } from '../../src/detect';
import type { MeetingWatchEvent } from '../../src/platform/bridge';
import { renderSettings } from '../../src/screens/settings';

/* Phát hiện app họp thật: electron/meeting-detect.ts (tawny-helper mic-users --watch, chạy với helper giả) và luồng thẻ ở src/detect. */

vi.mock('electron', () => ({ ipcMain: { handle: vi.fn() }, app: { getAppPath: () => '/khong-co', getAppMetrics: () => [] } }));
const { BROWSERS: MAIN_BROWSERS, meetingAppName, meetingApps, parseMicUsers, watchMicUsers } = await import('../../electron/meeting-detect');

const FAKE = path.join(path.resolve(import.meta.dirname, '../..'), 'tests/e2e/electron/fake-helper.mjs');
const $ = (s: string) => document.querySelector<HTMLElement>(s);
const calNote = (id: string, start: string, end: string, extra: Record<string, any> = {}) =>
  ({ id, title: 'Họp ' + id, date: '2026-10-02', start, end, calendar: true, attendees: ['me'], folder: '', tags: [], template: 'general', duration: 0, raw: '', transcript: [], enhanced: null, ...extra });

let watch: ReturnType<typeof vi.fn>;
let push: (ev: MeetingWatchEvent) => void = () => {};

beforeAll(() => { chmodSync(FAKE, 0o755); });
beforeEach(() => {
  freezeTime(true); mem.clear(); mountApp();
  replaceState(fresh()); state.settings.onboarded = true;
  state.settings.firstRun = { dismissed: false, done: {} };
  Object.assign(rec, { active: false, noteId: null, fromCard: false });
  Object.assign(det, { card: null, seen: new Set(), auto: new Set(), loose: new Set(), calAt: new Map(), skip: new Map(), next: null, endTimer: null, end: '', bar: null });
  state.notes = state.notes.filter(n => !n.calendar);
  Object.assign(meet, { on: false, status: 'off', apps: new Set(), left: new Map() });
  watch = vi.fn(async (on: boolean, cb?: (ev: MeetingWatchEvent) => void) => { if (on && cb) push = cb; return { status: on ? 'watching' : 'off', apps: [] } as MeetingWatchEvent; });
  (window as any).tawny = { platform: 'darwin', meetingDetect: { watch } };
});
afterEach(() => { delete (window as any).tawny; vi.clearAllTimers(); vi.useRealTimers(); });

describe('meetingAppName', () => {
  it('map bundleId sang tên, kể cả tiến trình phụ; app khác trả rỗng', () => {
    expect(meetingAppName('us.zoom.xos')).toBe('Zoom');
    expect(meetingAppName('com.microsoft.teams2')).toBe('Microsoft Teams');
    expect(meetingAppName('com.microsoft.teams')).toBe('Microsoft Teams');
    expect(meetingAppName('com.google.Chrome')).toBe('Google Chrome');
    expect(meetingAppName('com.google.Chrome.helper')).toBe('Google Chrome');
    expect(meetingAppName('com.microsoft.edgemac')).toBe('Microsoft Edge');
    expect(meetingAppName('com.apple.Safari')).toBe('Safari');
    expect(meetingAppName('company.thebrowser.Browser')).toBe('Arc');
    expect(meetingAppName('com.tinyspeck.slackmacgap')).toBe('Slack');
    expect(meetingAppName('com.tinyspeck.slackmacgap.helper')).toBe('Slack');
    expect(meetingAppName('Cisco-Systems.Spark')).toBe('Webex');
    expect(meetingAppName('com.apple.FaceTime')).toBe('FaceTime');
    expect(meetingAppName('org.mozilla.firefox')).toBe('Firefox');
    expect(meetingAppName('com.brave.Browser')).toBe('Brave');
    expect(meetingAppName('com.brave.Browser.helper')).toBe('Brave');
    expect(meetingAppName('com.apple.siri')).toBe('');
    expect(meetingAppName('com.apple.FaceTimeX')).toBe('');
    expect(meetingAppName('com.apple.VoiceMemos')).toBe('');
    expect(meetingAppName('us.zoom.xosx')).toBe('');
    expect(meetingAppName('')).toBe('');
  });

  it('renderer nhận ra đúng những trình duyệt main gửi', () => {
    expect([...BROWSERS].sort()).toEqual(Object.values(MAIN_BROWSERS).sort());
  });

  it('bỏ tiến trình của chính Tawny và helper, app không phải app họp, và tên trùng', () => {
    const users = [
      { pid: 10, bundleId: 'app.tawny.desktop.helper', name: 'Tawny Helper' },
      { pid: 11, bundleId: 'us.zoom.xos', name: 'zoom.us' },
      { pid: 12, bundleId: 'com.google.Chrome', name: 'Google Chrome' },
      { pid: 13, bundleId: 'com.google.Chrome.helper', name: 'Google Chrome Helper' },
      { pid: 14, bundleId: 'com.apple.VoiceMemos', name: 'Voice Memos' },
    ];
    expect(meetingApps(users, new Set([10, 11]))).toEqual(['Google Chrome']);
    expect(meetingApps(users, new Set())).toEqual(['Zoom', 'Google Chrome']);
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
    expect(det.card).toMatchObject({ kind: 'app', app: 'Zoom' });
    renderDetect();
    expect($('#detect-title')?.textContent).toBe('Zoom is using the mic');
    expect($('.detect-card .badge')).toBeNull();
  });

  it('chống lặp: mỗi app chỉ nhắc một lần cho mỗi phiên dùng micro', () => {
    onMicApps(['Zoom']); det.card = null;
    onMicApps(['Zoom']);
    onMicApps(['Zoom', 'Microsoft Teams']);
    expect(det.card).toMatchObject({ kind: 'app', app: 'Microsoft Teams' }); det.card = null;
    onMicApps(['Zoom', 'Microsoft Teams']);
    expect(det.card).toBeNull();
    // Zoom tắt micro rồi bật lại ngay (đổi tai nghe): vẫn cuộc họp đó, không nhắc. Quá 2 phút là phiên mới, nhắc lại
    onMicApps(['Microsoft Teams']); vi.advanceTimersByTime(REJOIN_MS - 1);
    onMicApps(['Microsoft Teams', 'Zoom']); expect(det.card).toBeNull();
    onMicApps(['Microsoft Teams']); vi.advanceTimersByTime(REJOIN_MS);
    onMicApps(['Microsoft Teams', 'Zoom']);
    expect(det.card).toMatchObject({ kind: 'app', app: 'Zoom' });
  });

  it('không nhắc khi app đặt Không ghi, khi đang ghi, khi tắt Hỏi khi có cuộc họp hay chưa qua onboarding', () => {
    setMeetChoice('Zoom', 'never');
    onMicApps(['Zoom']); expect(det.card).toBeNull();
    onMicApps([]);
    setMeetChoice('Zoom', 'ask'); meet.left.clear();
    rec.active = true;
    onMicApps(['Zoom']); expect(det.card).toBeNull();
    // Nhả micro khi đang ghi thì hẹn hỏi kết thúc, không hiện thẻ (tests/unit/meeting-end.test.ts)
    onMicApps([]); expect(det.card).toBeNull(); expect(det.endTimer).toBeTruthy();
    clearTimeout(det.endTimer); det.endTimer = null; rec.active = false; meet.left.clear();
    detectCfg().on = false;
    onMicApps(['Zoom']); expect(det.card).toBeNull();
    onMicApps([]); detectCfg().on = true; meet.left.clear();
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
    expect(det.card).toMatchObject({ kind: 'app', app: 'Zoom' });
    detectCfg().on = false; syncMeetingWatch();
    expect(watch).toHaveBeenLastCalledWith(false);
    expect(meet.status).toBe('off');
  });

  it('chưa qua onboarding thì không bật theo dõi', () => {
    state.settings.onboarded = false; syncMeetingWatch();
    expect(watch).not.toHaveBeenCalled();
  });

  it('Cài đặt › Tự phát hiện ghi trạng thái, không có Chạy thử trên desktop', () => {
    const hint = () => { document.body.innerHTML = renderSettings(); return $('[data-key="detect.on"]')!.closest('label')!.textContent; };
    meet.on = true;
    for (const [st, text] of [['unsupported', 'not supported in this Tawny build'], ['error', 'couldn’t watch']] as const) {
      meet.status = st;
      expect(hint()).toContain(text);
    }
    expect($('[data-action="detect-sim"]')).toBeNull();
  });
});

describe('Ghi âm từ thẻ app ưu tiên ghi chú lịch đang diễn ra', () => {
  // Lần trước để lại #/note/…?rec=1 mà không có router xử lý: coi như đã có một lần bắt đầu ghi đang chờ (recOpening)
  beforeEach(() => { state.notes = state.notes.filter(n => !n.calendar); history.replaceState(null, '', '#/home'); });

  it('có cuộc họp trong lịch trong khoảng ±10 phút thì mở ghi chú đó, không tạo Zoom meeting', () => {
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

  it('cuộc họp đã có bản ghi thì bỏ qua, tạo ghi chú Zoom meeting 13:45', () => {
    state.notes.unshift(calNote('c-done', '13:30', '14:30', { transcript: [{ t: 0, text: 'x' }] }) as any);
    det.card = { kind: 'app', app: 'Zoom' };
    detectRec();
    expect(state.notes[0].title).toBe('Zoom meeting 13:45');
    expect(location.hash).toBe(`#/note/${state.notes[0].id}?rec=1`);
  });
});
