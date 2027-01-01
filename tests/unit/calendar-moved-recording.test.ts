import { freezeTime, mem, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installMedia, type FakeStream } from './helpers/media';
import { cal, syncCalendar } from '../../src/calendar/sync';
import { privCfg } from '../../src/config/privacy';
import { recCfg } from '../../src/config/recording';
import { rec, replaceState, state, ui } from '../../src/core/state';
import { fresh } from '../../src/data/store';
import type { Note } from '../../src/data/types';
import { det } from '../../src/detect';
import type { CalendarEvent, CalendarFetch } from '../../src/platform/bridge';
import { media, recStop, startCapture } from '../../src/recording/capture';
import { getMic, listMics } from '../../src/recording/devices';

/* #359: bản ghi không tự dừng theo giờ kết thúc cũ khi sự kiện đã dời ra sau. Đồng hồ giả, ghi thật bằng micro giả không có tiếng. */
/** Lưu file ghi âm mất chừng này ms; files: id các file đang có trong kho */
const disk = vi.hoisted(() => ({ ms: 0, files: new Set<string>() }));
vi.mock('../../src/data/audio-db', () => ({
  AudioDB: { put: async () => {}, putDurable: async (id: string) => { if (disk.ms) await new Promise(r => setTimeout(r, disk.ms)); disk.files.add(id); }, putAll: async () => {}, get: async () => undefined, del: async (id: string) => { disk.files.delete(id); }, delPrefix: async () => {}, clear: async () => {} },
}));
const D1 = '2026-10-02', D2 = '2026-10-03';
const at = (hm: string, d = D1) => vi.setSystemTime(new Date(`${d}T${hm}`));
const ev = (start: string, end: string, d = D1, extra: Partial<CalendarEvent> = {}): CalendarEvent => ({ id: 'b', title: 'Budget call', start: new Date(`${d}T${start}`).toISOString(), end: new Date(`${d}T${end}`).toISOString(), allDay: false, calendar: 'Work', attendees: [], ...extra });

let fetched: CalendarFetch;
const sync = async (...events: CalendarEvent[]) => { fetched = { ok: true, calendars: 1, events }; await syncCalendar(); };
const calNotes = () => state.notes.filter(n => n.id.startsWith('cal-'));
const record = async (n: Note) => { await startCapture(n, (await getMic()) as unknown as FakeStream); expect(rec).toMatchObject({ active: true, noteId: n.id, mode: 'real' }); };
/** Đang ghi, tới giờ hm, vừa có tiếng: để chỉ còn luật giờ kết thúc, không dính luật im lặng 15 phút */
const talkUntil = (hm: string) => { at(hm); media.lastVoice = Date.now(); };
/** Im lặng m phút: đồng hồ giả chạy thật từng giây, như rec.timer */
const quiet = (m: number) => vi.advanceTimersByTimeAsync(m * 60_000);
const stop = async () => { recStop('user', { silentReview: true }); await vi.advanceTimersByTimeAsync(20); };
const toasts = () => document.querySelector('#toast-root')?.textContent || document.body.textContent || '';

beforeEach(async () => {
  disk.ms = 0; disk.files.clear();
  freezeTime(); mem.clear(); mountApp(); history.replaceState(null, '', '#/home');
  replaceState(fresh()); Object.assign(state.settings, { onboarded: true, autoEnhance: false }); state.notes = [];
  state.settings.calendars = { google: false, outlook: false, macos: true };
  privCfg().persistAsked = true; recCfg().countdown = false;
  Object.assign(rec, { active: false, paused: false, noteId: null, seconds: 0, mode: null });
  Object.assign(media, { stream: null, display: null, recorder: null, chunks: [], ctx: null, analyser: null, raf: null });
  Object.assign(ui, { current: null, scroll: {} }); Object.assign(det, { card: null, seen: new Set() }); Object.assign(cal, { state: 'off', calendars: 0 });
  vi.stubGlobal('requestAnimationFrame', () => 0); vi.stubGlobal('cancelAnimationFrame', () => {});
  installMedia({ default: 0 }); await listMics();
  (window as any).tawny = { platform: 'darwin', calendar: { status: async () => ({ ok: true, status: 'granted', calendars: 1 }), fetch: async () => fetched } };
});
afterEach(async () => { if (rec.active) await stop(); delete (window as any).tawny; vi.clearAllTimers(); vi.useRealTimers(); });

describe('#359: tự dừng theo giờ kết thúc của lịch', () => {
  it('có chữ → dời giờ → ghi → im lặng: không tự dừng; quá giờ kết thúc mới thì dừng', async () => {
    await sync(ev('14:25', '15:25')); const n = calNotes()[0]; n.raw = 'Agenda: 1. budget 2. hiring';
    await sync(ev('15:50', '16:50'));
    at('15:55'); await record(n); await quiet(5);
    expect(rec.active).toBe(true); expect(toasts()).not.toContain('calendar end time');
    talkUntil('16:52'); await quiet(3.5); expect(rec.active).toBe(true);
    await quiet(0.55); expect(rec.active).toBe(false); expect(toasts()).toContain('calendar end time');
  });

  it('đang ghi, lịch dời giờ kết thúc ra sau: không tự dừng theo giờ cũ, ngày và giờ của ghi chú không đổi', async () => {
    await sync(ev('14:00', '14:30')); const n = calNotes()[0];
    at('14:01'); await record(n); await sync(ev('14:00', '15:30'));
    expect(calNotes()).toEqual([n]); expect(n).toMatchObject({ date: D1, start: '14:00', end: '14:30' });
    talkUntil('14:40'); await quiet(4); expect(rec.active).toBe(true);
    talkUntil('15:36'); await quiet(2.1); expect(rec.active).toBe(false); expect(toasts()).toContain('calendar end time');
  });

  it('đang ghi, lịch kéo giờ kết thúc về trước: vẫn theo giờ của ghi chú', async () => {
    await sync(ev('14:00', '15:00')); at('14:01'); await record(calNotes()[0]); await sync(ev('14:00', '14:15'));
    talkUntil('14:30'); await quiet(4); expect(rec.active).toBe(true);
  });

  it.each([['sự kiện đơn', {}], ['chuỗi lặp', { occurrence: new Date(`${D1}T14:00`).toISOString() }]])('%s: đang ghi, lịch dời sang ngày mai: không tự dừng theo giờ cũ, kể cả sau lần đồng bộ nữa', async (_n, extra) => {
    await sync(ev('14:00', '14:30', D1, extra)); const n = calNotes()[0];
    at('14:01'); await record(n);
    for (let i = 0; i < 2; i++) await sync(ev('14:00', '14:30', D2, extra));
    expect(n).toMatchObject({ date: D1, start: '14:00' }); expect(calNotes()).toHaveLength(2);
    talkUntil('14:40'); await quiet(4); expect(rec.active).toBe(true);
  });

  it('đang ghi cuộc họp từ hôm trước, sau 0 giờ lịch mới dời giờ kết thúc: không tự dừng theo giờ cũ', async () => {
    const night = (end: string): CalendarEvent => ({ ...ev('23:00', '23:59'), end: new Date(`${D2}T${end}`).toISOString() });
    at('22:59'); await sync(night('00:30')); const n = calNotes()[0]; talkUntil('23:01'); await record(n);
    vi.setSystemTime(new Date(`${D2}T00:20`)); media.lastVoice = Date.now(); rec.seconds = 79 * 60; await sync(night('02:00'));
    expect(calNotes()).toEqual([n]); expect(n).toMatchObject({ date: D1, end: '00:30' });
    vi.setSystemTime(new Date(`${D2}T00:40`)); media.lastVoice = Date.now(); rec.seconds = 99 * 60; await quiet(4); expect(rec.active).toBe(true);
  });

  it('lịch không đổi: vẫn tự dừng như trước', async () => {
    await sync(ev('14:00', '14:30')); at('14:01'); await record(calNotes()[0]); await sync(ev('14:00', '14:30'));
    talkUntil('14:36'); await quiet(2.1); expect(rec.active).toBe(false); expect(toasts()).toContain('calendar end time');
  });

  it('đã ghi một đoạn ở giờ cũ rồi lịch mới dời: giờ của ghi chú không đổi, ghi tiếp ở giờ mới không tự dừng', async () => {
    await sync(ev('14:25', '15:25')); const n = calNotes()[0];
    at('14:26'); await record(n); await quiet(0.2); await stop(); expect(n.audio).toBeTruthy();
    await sync(ev('15:50', '16:50')); expect(n).toMatchObject({ start: '14:25', end: '15:25' });
    at('15:55'); delete n.audio; /* đã đồng ý Ghi đè */ await record(n); await quiet(4); expect(rec.active).toBe(true);
  });

  it('đồng bộ ngay sau khi dừng, file chưa lưu xong: ghi chú không sang ngày khác', async () => {
    await sync(ev('14:00', '14:30')); const n = calNotes()[0]; n.raw = 'đã gõ';
    at('14:01'); await record(n); await quiet(0.2);
    recStop('user', { silentReview: true }); delete n.audio;
    await sync(ev('10:00', '10:30', D2)); expect(n).toMatchObject({ date: D1, start: '14:00' });
  });
});

it('đồng bộ trong lúc lưu bản ghi: tên của ghi chú không đổi theo lịch, như lúc đang ghi', async () => {
  await sync(ev('14:00', '14:30')); const n = calNotes()[0]; at('14:01'); await record(n); await quiet(0.2);
  disk.ms = 800; recStop('user', { silentReview: true }); await sync(ev('14:00', '14:30', D1, { title: 'Tên mới' })); expect(n.title).toBe('Budget call'); await vi.advanceTimersByTimeAsync(3000); expect(n.audio).toBeTruthy();
});

/* Đã dừng, file ghi âm đang lưu: ghi chú trống chưa có audio. Đồng bộ xoá nó thì saveStopped xoá luôn file ghi âm. Không đặt raw: có chữ thì
   hasContent che lỗi. */
describe('#359: đồng bộ trong lúc lưu file ghi âm, ghi chú không có chữ', () => {
  const series = { occurrence: new Date(`${D1}T14:00`).toISOString() };
  it.each<[string, Partial<CalendarEvent>, CalendarEvent[], boolean]>([
    ['sự kiện đơn sang ngày mai', {}, [ev('10:00', '10:30', D2)], false],
    ['một lần của chuỗi lặp sang ngày mai', series, [ev('10:00', '10:30', D2, series)], false],
    ['sự kiện bị huỷ', {}, [], false],
    ['sang ngày mai, đã đồng bộ một lần trong lúc ghi', {}, [ev('10:00', '10:30', D2)], true],
  ])('%s: ghi chú và file ghi âm còn nguyên', async (_n, extra, after, during) => {
    await sync(ev('14:00', '14:30', D1, extra)); const n = calNotes()[0];
    at('14:01'); await record(n); await quiet(0.2); if (during) await sync(...after);
    disk.ms = 800; recStop('user', { silentReview: true }); await vi.advanceTimersByTimeAsync(100);
    expect(n.audio).toBeUndefined(); expect(n.raw).toBe(''); expect(n.transcript).toEqual([]);
    await sync(...after); await vi.advanceTimersByTimeAsync(3000);
    expect(state.notes).toContain(n); expect(n).toMatchObject({ date: D1, start: '14:00' });
    expect(n.audio && [...disk.files]).toEqual([n.audio?.id]);
    await sync(...after); expect(state.notes).toContain(n);
  });
});
