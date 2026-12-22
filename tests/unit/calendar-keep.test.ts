import { freezeTime, mem, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cal, startCalendarSync, syncCalendar, upsertEvents } from '../../src/calendar/sync';
import { rec, replaceState, state, ui } from '../../src/core/state';
import { flushSave } from '../../src/data/save';
import { fresh, load } from '../../src/data/store';
import type { Note } from '../../src/data/types';
import { calendarChanged, det, detectCheck, detectDismissed } from '../../src/detect';
import { onInput } from '../../src/events/forms';
import type { CalendarEvent, CalendarFetch } from '../../src/platform/bridge';
import { render } from '../../src/router';
import { parseEvents } from '../../electron/calendar';

/* Đồng bộ lịch không làm mất thứ người dùng đã làm (#306, #307, #309). Đồng hồ giả: 2026-10-02 13:45. */
vi.mock('electron', () => ({ ipcMain: { handle: vi.fn() }, app: { getAppPath: () => '/khong-co' } }));
const D1 = '2026-10-02', D2 = '2026-10-03', D3 = '2026-10-04';
const DAYS = [D1, D2];
const ev = (id: string, start: string, end: string, extra: Partial<CalendarEvent> = {}): CalendarEvent =>
  ({ id, title: 'Họp ' + id, start: new Date(start).toISOString(), end: new Date(end).toISOString(), allDay: false, calendar: 'Công việc', attendees: [], ...extra });
/** Một lần của chuỗi lặp như tawny-helper gửi: occurrence là giờ gốc */
const occ = (id: string, origin: string, start: string, end: string) => ev(id, start, end, { occurrence: new Date(origin).toISOString() });
const times = (notes: Note[]) => Object.fromEntries(notes.map(n => [n.id, `${n.date} ${n.start}`]));
const byStart = (notes: Note[], start: string, date = D1) => notes.find(n => n.start === start && n.date === date)!;

let fetched: CalendarFetch;
const sync = async (...events: CalendarEvent[]) => { fetched = { ok: true, calendars: 1, events }; await syncCalendar(); };
const calNotes = () => state.notes.filter(n => n.id.startsWith('cal-'));

beforeEach(() => {
  freezeTime(); mem.clear(); mountApp(); history.replaceState(null, '', '#/home');
  replaceState(fresh()); state.settings.onboarded = true; state.notes = [];
  state.settings.calendars = { google: false, outlook: false, macos: true };
  Object.assign(rec, { active: false, noteId: null });
  Object.assign(ui, { current: null, scroll: {} });
  Object.assign(det, { card: null, seen: new Set() });
  Object.assign(cal, { state: 'off', calendars: 0 });
  (window as any).tawny = { platform: 'darwin', calendar: { status: async () => ({ ok: true, status: 'granted', calendars: 1 }), fetch: async () => fetched } };
});
afterEach(() => { delete (window as any).tawny; vi.clearAllTimers(); vi.useRealTimers(); });

describe('#309: ghi chú giữ id khi sự kiện đổi giờ', () => {
  it('ghi chú đang mở vẫn mở và hiện giờ mới', async () => {
    await sync(ev('b', `${D1}T22:00`, `${D1}T23:00`));
    const { id } = calNotes()[0];
    history.replaceState(null, '', '#/note/' + id); render();
    expect(document.querySelector('.meta-when')?.textContent).toContain('22:00');
    await sync(ev('b', `${D1}T22:30`, `${D1}T23:30`)); render();
    expect(calNotes().map(n => [n.id, n.start, n.end])).toEqual([[id, '22:30', '23:30']]);
    expect(document.querySelector('.note-missing')).toBeNull();
    expect(document.querySelector('.meta-when')?.textContent).toContain('22:30');
  });

  it('dời nhiều lần, dời sang ngày mai rồi dời về: vẫn một ghi chú, một id', () => {
    const notes: Note[] = [];
    upsertEvents(notes, [ev('b', `${D1}T22:00`, `${D1}T23:00`)], DAYS);
    const { id } = notes[0];
    for (const [d, h] of [[D1, '20'], [D2, '09'], [D1, '16'], [D1, '22']]) {
      expect(upsertEvents(notes, [ev('b', `${d}T${h}:00`, `${d}T${h}:30`)], DAYS)).toBe(true);
      expect(times(notes)).toEqual({ [id]: `${d} ${h}:00` });
      expect(upsertEvents(notes, [ev('b', `${d}T${h}:00`, `${d}T${h}:30`)], DAYS)).toBe(false);
    }
  });

  it('giờ cũ có cuộc họp khác cùng sự kiện: ghi chú mới có id riêng', () => {
    const notes: Note[] = [];
    upsertEvents(notes, [ev('x', `${D1}T15:00`, `${D1}T15:15`)], DAYS);
    const { id } = notes[0];
    upsertEvents(notes, [ev('x', `${D1}T16:00`, `${D1}T16:15`)], DAYS);
    const both = [ev('x', `${D1}T15:00`, `${D1}T15:15`), ev('x', `${D1}T16:00`, `${D1}T16:15`)];
    expect(upsertEvents(notes, both, DAYS)).toBe(true);
    expect(notes).toHaveLength(2); expect(new Set(notes.map(n => n.id)).size).toBe(2);
    expect(byStart(notes, '16:00').id).toBe(id);
    expect(upsertEvents(notes, both, DAYS)).toBe(false);
  });

  it('chuỗi hai lần một ngày cùng dời: mỗi ghi chú theo đúng lần của nó', () => {
    const notes: Note[] = [];
    upsertEvents(notes, [ev('x', `${D1}T09:00`, `${D1}T09:15`), ev('x', `${D1}T15:00`, `${D1}T15:15`)], DAYS);
    const a = byStart(notes, '09:00').id, b = byStart(notes, '15:00').id;
    upsertEvents(notes, [ev('x', `${D1}T20:00`, `${D1}T20:15`), ev('x', `${D1}T14:00`, `${D1}T14:15`)], DAYS);
    expect(times(notes)).toEqual({ [a]: `${D1} 14:00`, [b]: `${D1} 20:00` });
  });

  it('có occurrence: lần 9 giờ dời vào giờ cũ của lần 15 giờ, lần 15 giờ dời đi: không đổi chỗ cho nhau', () => {
    const notes: Note[] = [];
    upsertEvents(notes, [occ('x', `${D1}T09:00`, `${D1}T09:00`, `${D1}T09:15`), occ('x', `${D1}T15:00`, `${D1}T15:00`, `${D1}T15:15`)], DAYS);
    const a = byStart(notes, '09:00').id, b = byStart(notes, '15:00').id;
    upsertEvents(notes, [occ('x', `${D1}T09:00`, `${D1}T15:00`, `${D1}T15:15`), occ('x', `${D1}T15:00`, `${D1}T17:00`, `${D1}T17:15`)], DAYS);
    expect(times(notes)).toEqual({ [a]: `${D1} 15:00`, [b]: `${D1} 17:00` });
  });

  it('chuỗi lặp: lần hôm nay dời sang ngày mai, cạnh lần của ngày mai: hai ghi chú, giữ id', () => {
    const notes: Note[] = [];
    const tomorrow = occ('x', `${D2}T15:00`, `${D2}T15:00`, `${D2}T15:15`);
    upsertEvents(notes, [occ('x', `${D1}T15:00`, `${D1}T15:00`, `${D1}T15:15`), tomorrow], DAYS);
    const a = byStart(notes, '15:00').id, b = byStart(notes, '15:00', D2).id;
    // Exchange: lần đã tách khỏi chuỗi có thêm /RID= ở id
    upsertEvents(notes, [occ('x/RID=812646000', `${D1}T15:00`, `${D2}T10:00`, `${D2}T10:15`), tomorrow], DAYS);
    expect(times(notes)).toEqual({ [a]: `${D2} 10:00`, [b]: `${D2} 15:00` });
  });

  it('chuỗi lặp: lần hôm nay bị huỷ đúng lúc lần mới vào khung: không nhập làm một', () => {
    const make = (first: CalendarEvent, next: CalendarEvent) => {
      const notes: Note[] = [];
      upsertEvents(notes, [first], [D1, D2]);
      const { id } = notes[0];
      upsertEvents(notes, [next], [D2, D3]);
      return { id, notes };
    };
    const r = make(occ('x', `${D2}T09:00`, `${D2}T09:00`, `${D2}T09:15`), occ('x', `${D3}T09:00`, `${D3}T09:00`, `${D3}T09:15`));
    expect(r.notes).toHaveLength(1); expect(r.notes[0].id).not.toBe(r.id);
  });

  it('helper không gửi occurrence: có ghi chú của ngày đã qua cùng sự kiện thì coi là chuỗi, không nhập hai ngày làm một', () => {
    const notes: Note[] = [];
    upsertEvents(notes, [ev('x', `${D1}T09:00`, `${D1}T09:15`), ev('x', `${D2}T09:00`, `${D2}T09:15`)], DAYS);
    const old = notes.map(n => n.id);
    upsertEvents(notes, [ev('x', `${D3}T09:00`, `${D3}T09:15`)], [D2, D3]);
    expect(old).not.toContain(byStart(notes, '09:00', D3).id);
  });

  it('ghi chú đã có nội dung không theo sự kiện sang ngày khác', () => {
    const notes: Note[] = [];
    upsertEvents(notes, [ev('b', `${D1}T10:00`, `${D1}T11:00`)], DAYS);
    notes[0].raw = 'đã họp'; const { id } = notes[0];
    const moved = [ev('b', `${D2}T10:00`, `${D2}T11:00`)];
    upsertEvents(notes, moved, DAYS);
    expect(notes).toHaveLength(2); expect(times(notes)[id]).toBe(`${D1} 10:00`);
    expect(upsertEvents(notes, moved, DAYS)).toBe(false);
  });

  it('cùng cuộc họp trong hai lịch: một ghi chú, đồng bộ lại không đổi gì', () => {
    const notes: Note[] = [];
    const two = [ev('b', `${D1}T10:00`, `${D1}T11:00`), ev('b', `${D1}T10:00`, `${D1}T11:00`, { title: 'Tên ở lịch kia', calendar: 'Nhà' })];
    upsertEvents(notes, two, DAYS);
    expect(notes).toHaveLength(1);
    expect(upsertEvents(notes, two, DAYS)).toBe(false);
  });

  it('thẻ Sắp họp: dời giờ thì bỏ thẻ cũ và nhắc lại ở giờ mới; đã Bỏ qua thì không nhắc lại', async () => {
    startCalendarSync(calendarChanged);
    await sync(ev('b', `${D1}T13:50`, `${D1}T14:30`)); detectCheck();
    const { id } = calNotes()[0];
    expect(det.card).toEqual({ kind: 'cal', noteId: id });
    await sync(ev('b', `${D1}T16:00`, `${D1}T16:30`));
    expect(det.card).toBeNull();
    vi.setSystemTime(new Date(`${D1}T15:55`)); detectCheck();
    expect(det.card).toEqual({ kind: 'cal', noteId: id });
    det.card = null; detectDismissed().ids.push(id);
    await sync(ev('b', `${D1}T16:05`, `${D1}T16:30`)); detectCheck();
    expect(det.card).toBeNull();
  });

  it('electron/calendar giữ occurrence khi helper gửi, bỏ khi sai dạng', () => {
    const raw = { id: 'a', title: 'A', start: 's', end: 'e' };
    expect(parseEvents([{ ...raw, occurrence: '2026-10-02T02:00:00Z' }])[0].occurrence).toBe('2026-10-02T02:00:00Z');
    expect(parseEvents([{ ...raw, occurrence: 5 }])[0]).not.toHaveProperty('occurrence');
  });
});

describe('#306: tên người dùng gõ', () => {
  const type = (id: string, value: string) => {
    history.replaceState(null, '', '#/note/' + id); render();
    const el = document.querySelector<HTMLTextAreaElement>('#note-title-input')!;
    el.value = value; onInput({ target: el });
  };
  const e = (h = '16', title = 'Weekly sync') => ev('w', `${D1}T${h}:00`, `${D1}T${h}:30`, { title });

  it('đồng bộ giữ tên, vẫn cập nhật giờ', async () => {
    await sync(e()); const n = calNotes()[0];
    type(n.id, 'Weekly sync - agree sprint 12 scope');
    await sync(e());
    expect(calNotes()[0].title).toBe('Weekly sync - agree sprint 12 scope');
    await sync(e('17', 'Weekly sync (moved)'));
    expect(calNotes()[0]).toMatchObject({ id: n.id, title: 'Weekly sync - agree sprint 12 scope', start: '17:00', end: '17:30' });
    await sync(e('17', 'Weekly sync (moved)'));
    expect(calNotes()[0].title).toBe('Weekly sync - agree sprint 12 scope');
  });

  it('còn đúng sau khi mở lại app', async () => {
    await sync(e()); type(calNotes()[0].id, 'Tên của tôi'); flushSave();
    replaceState(load());
    await sync(e('17'));
    expect(calNotes()[0]).toMatchObject({ title: 'Tên của tôi', start: '17:00' });
  });

  it('chưa đổi tên thì theo lịch; đổi về đúng tên lịch thì lại theo lịch', async () => {
    await sync(e()); await sync(e('16', 'Tên mới'));
    expect(calNotes()[0].title).toBe('Tên mới');
    const { id } = calNotes()[0];
    type(id, 'Của tôi'); type(id, 'Tên mới');
    await sync(e('16', 'Tên mới hơn'));
    expect(calNotes()[0].title).toBe('Tên mới hơn');
  });

  it('ghi chú cũ không có tên gốc: vẫn theo lịch, từ lần đồng bộ sau thì giữ tên người dùng gõ', async () => {
    await sync(e()); delete calNotes()[0].calTitle;
    await sync(e('16', 'Lịch đổi tên'));
    expect(calNotes()[0].title).toBe('Lịch đổi tên');
    type(calNotes()[0].id, 'Của tôi');
    await sync(e('16', 'Lịch đổi tên'));
    expect(calNotes()[0].title).toBe('Của tôi');
  });

  it('sự kiện bị huỷ: ghi chú đã đổi tên ở lại, ghi chú chưa đổi gì bị bỏ', async () => {
    const other = ev('k', `${D1}T18:00`, `${D1}T18:30`);
    await sync(e(), other); type(calNotes().find(n => n.start === '16:00')!.id, 'Của tôi');
    await sync();
    expect(calNotes().map(n => n.title)).toEqual(['Của tôi']);
  });

  it('có nội dung rồi xoá hết chữ: tên người dùng gõ vẫn giữ', async () => {
    await sync(e()); const n = calNotes()[0]; delete n.calTitle;
    n.raw = 'chuẩn bị'; n.title = 'Của tôi';
    await sync(e()); n.raw = '';
    await sync(e('17'));
    expect(calNotes()[0]).toMatchObject({ title: 'Của tôi', start: '17:00' });
  });
});
