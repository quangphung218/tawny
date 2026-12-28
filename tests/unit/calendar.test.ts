import { freezeTime, mem, mountApp } from './helpers/env';
import { chmodSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cal, calNoteId, syncCalendar, upsertEvents } from '../../src/calendar/sync';
import { rec, replaceState, state } from '../../src/core/state';
import { fresh } from '../../src/data/store';
import type { Note } from '../../src/data/types';
import { det, detectCheck } from '../../src/detect';
import type { CalendarEvent, CalendarFetch, CalendarStatus } from '../../src/platform/bridge';
import { renderSettings } from '../../src/screens/settings';

/* Mac calendar: src/calendar/sync.ts (ghi chú theo sự kiện) và electron/calendar.ts (tawny-helper events, chạy với helper giả). */

vi.mock('electron', () => ({ ipcMain: { handle: vi.fn() }, app: { getAppPath: () => '/khong-co' } }));
const { calendarFetch, calendarStatus, meetAppOf, parseEvents } = await import('../../electron/calendar');

const FAKE = path.join(path.resolve(import.meta.dirname, '../..'), 'tests/e2e/electron/fake-helper.mjs');
const TODAY = '2026-10-02', TOMORROW = '2026-10-03';
const DAYS = [TODAY, TOMORROW];
const ev = (id: string, start: string, end: string, extra: Partial<CalendarEvent> = {}): CalendarEvent =>
  ({ id, title: 'Họp ' + id, start: new Date(start).toISOString(), end: new Date(end).toISOString(), allDay: false, calendar: 'Công việc', attendees: [], ...extra });
const calNotes = () => state.notes.filter(n => n.id.startsWith('cal-'));

let status: CalendarStatus = { ok: true, status: 'granted', calendars: 2 };
let fetched: CalendarFetch = { ok: true, calendars: 2, events: [] };
const api = { status: vi.fn(async () => status), fetch: vi.fn(async (_f: string, _t: string) => fetched) };

beforeAll(() => { chmodSync(FAKE, 0o755); });
beforeEach(() => {
  freezeTime(); mem.clear(); mountApp();
  replaceState(fresh()); state.settings.onboarded = true;
  state.settings.calendars = { google: false, outlook: false, macos: true };
  Object.assign(rec, { active: false, noteId: null });
  det.card = null; det.seen = new Set();
  Object.assign(cal, { state: 'off', calendars: 0 });
  status = { ok: true, status: 'granted', calendars: 2 };
  fetched = { ok: true, calendars: 2, events: [] };
  api.status.mockClear(); api.fetch.mockClear();
  (window as any).tawny = { platform: 'darwin', calendar: api };
});
afterEach(() => { delete (window as any).tawny; vi.clearAllTimers(); vi.useRealTimers(); });

describe('upsertEvents', () => {
  it('tạo ghi chú calendar:true với id cố định theo sự kiện và ngày, chạy lại không đổi gì', () => {
    const notes: Note[] = [];
    const list = [ev('a', `${TODAY}T14:00`, `${TODAY}T14:30`, { title: 'Interview', attendees: ['Lena Novak'] }), ev('b', `${TOMORROW}T09:00`, `${TOMORROW}T09:15`)];
    expect(upsertEvents(notes, list, DAYS)).toBe(true);
    expect(notes.map(n => n.id).sort()).toEqual([calNoteId('a', TODAY, '14:00'), calNoteId('b', TOMORROW, '09:00')].sort());
    const a = notes.find(n => n.id === calNoteId('a', TODAY, '14:00'))!;
    expect(a).toMatchObject({ title: 'Interview', date: TODAY, start: '14:00', end: '14:30', calendar: true, attendees: ['me', 'Lena Novak'], raw: '', transcript: [] });
    expect(a.id).toMatch(/^cal-[0-9a-z]+$/);
    expect(upsertEvents(notes, list, DAYS)).toBe(false);
    expect(notes).toHaveLength(2);
  });

  it('sự kiện lặp lại (cùng id) ở hai ngày thành hai ghi chú khác nhau', () => {
    expect(calNoteId('x', TODAY, '09:00')).not.toBe(calNoteId('x', TOMORROW, '09:00'));
  });

  it('sự kiện lặp hai lần trong một ngày ra hai ghi chú, đồng bộ lại không đổi qua đổi lại', () => {
    const notes: Note[] = [];
    const list = [ev('x', `${TODAY}T09:00`, `${TODAY}T09:15`), ev('x', `${TODAY}T15:00`, `${TODAY}T15:15`)];
    expect(upsertEvents(notes, list, DAYS)).toBe(true);
    expect(notes.map(n => [n.id, n.start]).sort()).toEqual([[calNoteId('x', TODAY, '09:00'), '09:00'], [calNoteId('x', TODAY, '15:00'), '15:00']].sort());
    const before = JSON.stringify(notes);
    for (let i = 0; i < 3; i++) expect(upsertEvents(notes, [...list].reverse(), DAYS)).toBe(false);
    expect(JSON.stringify(notes)).toBe(before);
  });

  it('ghi chú tạo theo id cũ (chưa có giờ bắt đầu) được dùng lại, không tạo thêm', () => {
    const notes: Note[] = [];
    upsertEvents(notes, [ev('x', `${TODAY}T09:00`, `${TODAY}T09:15`)], DAYS);
    // Id bản trước: FNV-1a của 'x|2026-10-02', như calNoteId lúc chưa có giờ bắt đầu
    const fnv = (s: string) => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return 'cal-' + (h >>> 0).toString(36); };
    const oldId = fnv(`x|${TODAY}`);
    notes[0].id = oldId; notes[0].raw = 'Ghi chú cũ';
    const list = [ev('x', `${TODAY}T09:00`, `${TODAY}T09:15`), ev('x', `${TODAY}T15:00`, `${TODAY}T15:15`)];
    expect(upsertEvents(notes, list, DAYS)).toBe(true);
    expect(notes.map(n => [n.id, n.start]).sort()).toEqual([[oldId, '09:00'], [calNoteId('x', TODAY, '15:00'), '15:00']].sort());
    expect(upsertEvents(notes, list, DAYS)).toBe(false);
    expect(notes).toHaveLength(2);
    // Ghi chú cũ chưa có nội dung: đổi giờ thì vẫn là ghi chú đó, giữ id (#309)
    notes.find(n => n.id === oldId)!.raw = '';
    const moved = [ev('x', `${TODAY}T10:00`, `${TODAY}T10:15`), list[1]];
    expect(upsertEvents(notes, moved, DAYS)).toBe(true);
    expect(notes.map(n => [n.id, n.start]).sort()).toEqual([[oldId, '10:00'], [calNoteId('x', TODAY, '15:00'), '15:00']].sort());
    expect(upsertEvents(notes, moved, DAYS)).toBe(false);
  });

  it('bỏ sự kiện cả ngày và sự kiện bắt đầu ngoài hôm nay, ngày mai', () => {
    const notes: Note[] = [];
    upsertEvents(notes, [ev('le', `${TODAY}T00:00`, `${TOMORROW}T00:00`, { allDay: true }), ev('cu', '2026-10-01T23:00', `${TODAY}T01:00`)], DAYS);
    expect(notes).toEqual([]);
  });

  it('đổi giờ hay tên thì cập nhật title/start/end, giữ phần còn lại', () => {
    const notes: Note[] = [];
    upsertEvents(notes, [ev('a', `${TODAY}T14:00`, `${TODAY}T14:30`)], DAYS);
    notes[0].attendees.push('Khách');
    expect(upsertEvents(notes, [ev('a', `${TODAY}T15:00`, `${TODAY}T16:00`, { title: 'Họp dời giờ' })], DAYS)).toBe(true);
    expect(notes[0]).toMatchObject({ title: 'Họp dời giờ', start: '15:00', end: '16:00', date: TODAY });
    expect(notes[0].attendees).toEqual(['me', 'Khách']);
  });

  it('ghi chú đã ghi âm: sự kiện đổi giờ, đổi tên thì không sửa gì', () => {
    const notes: Note[] = [];
    upsertEvents(notes, [ev('a', `${TODAY}T14:00`, `${TODAY}T14:30`)], DAYS);
    notes[0].raw = 'Chuẩn bị câu hỏi'; notes[0].audio = { id: 'a-1', mime: 'audio/webm', size: 1, duration: 60, createdAt: 0 };
    expect(upsertEvents(notes, [ev('a', `${TODAY}T15:00`, `${TODAY}T16:00`, { title: 'Khác' })], DAYS)).toBe(false);
    expect(notes[0]).toMatchObject({ title: 'Họp a', start: '14:00', end: '14:30', raw: 'Chuẩn bị câu hỏi' });
  });

  it('sự kiện bị huỷ: xoá ghi chú trống, giữ ghi chú có nội dung và ghi chú không đến từ lịch thật', () => {
    const notes: Note[] = [];
    upsertEvents(notes, [ev('a', `${TODAY}T14:00`, `${TODAY}T14:30`), ev('b', `${TODAY}T16:00`, `${TODAY}T16:30`)], DAYS);
    notes.find(n => n.id === calNoteId('b', TODAY, '16:00'))!.transcript = [['me', 'Xin chào', 0]];
    notes.push({ ...notes[0], id: 'n-mau', calendar: true });
    expect(upsertEvents(notes, [], DAYS)).toBe(true);
    expect(notes.map(n => n.id).sort()).toEqual([calNoteId('b', TODAY, '16:00'), 'n-mau'].sort());
  });

  it('ghi chú chỉ có tài liệu (#57) hoặc ảnh chụp màn hình (#58): sự kiện bị huỷ thì ở lại; đổi giờ thì chỉ ghi chú có tài liệu theo giờ mới (#359)', () => {
    const notes: Note[] = [];
    upsertEvents(notes, [ev('a', `${TODAY}T14:00`, `${TODAY}T14:30`), ev('b', `${TODAY}T16:00`, `${TODAY}T16:30`)], DAYS);
    const a = notes.find(n => n.id === calNoteId('a', TODAY, '14:00'))!;
    const b = notes.find(n => n.id === calNoteId('b', TODAY, '16:00'))!;
    a.doc = { tpl: 'doc-minutes', name: 'Biên bản', at: 0, sections: [{ title: 'Quyết định', body: 'Chốt ngày ra mắt' }] };
    b.shots = [{ id: 'm-1', t: 30 }];
    expect(upsertEvents(notes, [], DAYS)).toBe(false);
    expect(upsertEvents(notes, [ev('a', `${TODAY}T15:00`, `${TODAY}T15:30`, { title: 'Khác' }), ev('b', `${TODAY}T17:00`, `${TODAY}T17:30`)], DAYS)).toBe(true);
    expect(notes.map(n => n.id).sort()).toEqual([a.id, b.id].sort());
    expect(a).toMatchObject({ title: 'Họp a', start: '15:00', end: '15:30' });
    expect(b).toMatchObject({ start: '16:00', end: '16:30' });
  });

  it('không đụng ghi chú đang ghi', () => {
    const notes: Note[] = [];
    upsertEvents(notes, [ev('a', `${TODAY}T14:00`, `${TODAY}T14:30`)], DAYS);
    const id = notes[0].id;
    expect(upsertEvents(notes, [], DAYS, x => x === id)).toBe(false);
    expect(notes).toHaveLength(1);
    // Sự kiện dời giờ hay sang ngày mai giữa lúc ghi: ngày, giờ và id đứng yên
    const moved: string[] = [];
    expect(upsertEvents(notes, [ev('a', `${TODAY}T16:00`, `${TODAY}T16:30`)], DAYS, x => x === id, { moved })).toBe(false);
    upsertEvents(notes, [ev('a', `${TOMORROW}T16:00`, `${TOMORROW}T16:30`)], DAYS, x => x === id, { moved });
    expect(notes.find(n => n.id === id)).toMatchObject({ date: TODAY, start: '14:00', end: '14:30' }); expect(moved).toEqual([]);
    expect(notes).toHaveLength(2);
  });
});

describe('syncCalendar', () => {
  it('có quyền: lấy từ 0h hôm nay tới 0h ngày kia, tạo ghi chú, báo Connected · N calendars', async () => {
    fetched = { ok: true, calendars: 3, events: [ev('a', `${TODAY}T14:00`, `${TODAY}T14:30`)] };
    await syncCalendar();
    const [from, to] = api.fetch.mock.calls[0];
    expect(new Date(from)).toEqual(new Date(`${TODAY}T00:00`));
    expect(new Date(to)).toEqual(new Date('2026-10-04T00:00'));
    expect(cal).toEqual({ state: 'ok', calendars: 3 });
    expect(calNotes().map(n => n.title)).toEqual(['Họp a']);
    expect(JSON.parse(mem.get('tawny-v1')!).notes.some((n: Note) => n.id === calNoteId('a', TODAY, '14:00'))).toBe(true);
    expect(renderSettings()).toContain('Connected · 3 calendars');
  });

  it('bị chặn: không lấy sự kiện, Cài đặt hiện hướng dẫn mở quyền Lịch', async () => {
    status = { ok: true, status: 'denied' };
    await syncCalendar();
    expect(api.fetch).not.toHaveBeenCalled();
    expect(cal.state).toBe('denied');
    expect(calNotes()).toEqual([]);
    const html = renderSettings();
    expect(html).toContain('macOS is blocking calendar access');
    expect(html).toContain('Privacy & Security › Calendars');
  });

  it('chưa hỏi quyền: báo đang xin quyền trong lúc chờ macOS', async () => {
    status = { ok: true, status: 'prompt' };
    let seen = '';
    api.fetch.mockImplementationOnce(async () => { seen = cal.state; return { ok: false, kind: 'denied' }; });
    await syncCalendar();
    expect(seen).toBe('asking');
    expect(cal.state).toBe('denied');
  });

  it('tắt công tắc: không gọi helper, Cài đặt giữ dòng mặc định', async () => {
    state.settings.calendars.macos = false;
    await syncCalendar();
    expect(api.status).not.toHaveBeenCalled();
    expect(cal.state).toBe('off');
    expect(renderSettings()).toContain('macOS Calendar');
    expect(renderSettings()).not.toContain('calendars.google');
  });

  it('bản web vẫn có Google Calendar, Outlook mô phỏng', () => {
    delete (window as any).tawny;
    const html = renderSettings();
    expect(html).toContain('data-key="calendars.google"');
    expect(html).not.toContain('calendars.macos');
  });

  it('detectCheck coi lịch máy Mac như Google/Outlook', async () => {
    fetched = { ok: true, calendars: 1, events: [ev('a', `${TODAY}T13:55`, `${TODAY}T14:30`, { title: 'Họp thật' })] };
    await syncCalendar();
    detectCheck();
    expect(det.card).toEqual({ kind: 'cal', noteId: calNoteId('a', TODAY, '13:55') });
  });
});

describe('electron/calendar với tawny-helper giả', () => {
  afterEach(() => { vi.unstubAllEnvs(); });
  const from = new Date(`${TODAY}T00:00`).toISOString(), to = new Date('2026-10-04T00:00').toISOString();

  it('status và fetch: sự kiện hôm nay, ngày mai, có cả sự kiện cả ngày để renderer lọc', async () => {
    vi.stubEnv('FAKE_HELPER_MODE', '');
    expect(await calendarStatus(FAKE)).toEqual({ ok: true, status: 'granted', calendars: 2 });
    const res = await calendarFetch(FAKE, from, to);
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.events.map(e => [e.id, e.allDay])).toEqual([['fake-standup', false], ['fake-holiday', true], ['fake-review', false]]);
  });

  it('FAKE_HELPER_MODE=cal-denied: status denied, fetch kind denied', async () => {
    vi.stubEnv('FAKE_HELPER_MODE', 'cal-denied');
    expect(await calendarStatus(FAKE)).toEqual({ ok: true, status: 'denied' });
    expect(await calendarFetch(FAKE, from, to)).toEqual({ ok: false, kind: 'denied' });
  });

  it('thiếu helper hoặc khoảng ngày sai', async () => {
    expect(await calendarStatus(null)).toEqual({ ok: false, kind: 'missing' });
    expect(await calendarFetch(FAKE, to, from)).toEqual({ ok: false, kind: 'error' });
  });
});

describe('app họp theo link trong sự kiện (#288)', () => {
  const LINKS: [string, string][] = [
    ['https://meet.google.com/abc-defg-hij', 'Google Meet'], ['Join: https://us02web.zoom.us/j/123?pwd=x', 'Zoom'],
    ['https://teams.microsoft.com/l/meetup-join/19%3a', 'Microsoft Teams'], ['https://teams.live.com/meet/9', 'Microsoft Teams'],
    ['https://acme.webex.com/meet/an', 'Webex'], ['https://example.com/meet.google.com', ''], ['https://zoom.us/pricing', ''], ['Phòng họp 3', ''],
  ];
  it.each(LINKS)('%s → %s', (link, app) => { expect(meetAppOf(['', link])).toBe(app); });

  it('chỉ gửi tên app sang renderer, không gửi link, địa điểm hay ghi chú của sự kiện', () => {
    const base = { id: 'a', title: 'Họp', start: 's', end: 'e', allDay: false, calendar: 'C', attendees: [] };
    const out = parseEvents([{ ...base, url: '', location: 'https://meet.google.com/abc-defg-hij', notes: 'mật khẩu 123' }, { ...base, id: 'b', location: 'Phòng 3' }]);
    expect(out).toEqual([{ ...base, meetApp: 'Google Meet' }, { ...base, id: 'b' }]);
  });

  it('ghi vào ghi chú; link đổi hay bỏ sau đó thì cập nhật, kể cả ghi chú đã có nội dung', () => {
    const notes: any[] = []; const at = (meetApp?: string) => [{ ...ev('m', `${TODAY}T09:00`, `${TODAY}T09:15`), ...(meetApp ? { meetApp } : {}) }];
    upsertEvents(notes, at('Zoom'), DAYS); expect(notes[0].meetApp).toBe('Zoom');
    notes[0].raw = 'đã viết'; expect(upsertEvents(notes, at('Google Meet'), DAYS)).toBe(true); expect(notes[0].meetApp).toBe('Google Meet');
    expect(upsertEvents(notes, at('Google Meet'), DAYS)).toBe(false);
    upsertEvents(notes, at(), DAYS); expect('meetApp' in notes[0]).toBe(false);
  });
});
