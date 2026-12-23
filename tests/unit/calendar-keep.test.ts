import { freezeTime, mem, mountApp } from './helpers/env';
import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cal, rememberDeleted, startCalendarSync, syncCalendar, upsertEvents } from '../../src/calendar/sync';
import { rec, replaceState, state, ui } from '../../src/core/state';
import { makeBackup, readBackup, restoreBackup } from '../../src/data/backup';
import { flushSave } from '../../src/data/save';
import { fresh, load } from '../../src/data/store';
import type { Note } from '../../src/data/types';
import { calendarChanged, det, detectCheck, detectDismissed } from '../../src/detect';
import { onClick, wipeAll } from '../../src/events/click';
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

  it('ghi chú trống đang mở, sự kiện dời ra ngoài khung: ở lại tới khi rời ghi chú', async () => {
    await sync(ev('b', `${D1}T16:00`, `${D1}T16:30`), ev('k', `${D1}T18:00`, `${D1}T18:30`));
    const { id } = byStart(calNotes(), '16:00');
    history.replaceState(null, '', '#/note/' + id); render();
    await sync(); render();
    expect(calNotes().map(n => n.id)).toEqual([id]);
    expect(document.querySelector('.note-missing')).toBeNull();
    history.replaceState(null, '', '#/home'); await sync();
    expect(calNotes()).toEqual([]);
  });

  it('chuỗi lặp, ghi chú có nội dung, lần hôm nay dời sang ngày mai: ghi chú cũ giữ nguyên, ngày mai có ghi chú mới', () => {
    const notes: Note[] = [];
    const first = occ('x', `${D1}T15:00`, `${D1}T15:00`, `${D1}T15:15`), next = occ('x', `${D2}T15:00`, `${D2}T15:00`, `${D2}T15:15`);
    upsertEvents(notes, [first, next], DAYS);
    const a = byStart(notes, '15:00'), b = byStart(notes, '15:00', D2); a.raw = 'đã viết'; b.title = 'Tên của lần ngày mai';
    // Lần của ngày mai bị huỷ, lần hôm nay dời vào đúng giờ đó: không nhận ghi chú của lần kia
    const moved = [occ('x', `${D1}T15:00`, `${D2}T15:00`, `${D2}T15:15`)];
    upsertEvents(notes, moved, DAYS);
    expect(notes.map(n => n.title).sort()).toEqual(['Họp x', 'Họp x', 'Tên của lần ngày mai']);
    expect(times(notes)[a.id]).toBe(`${D1} 15:00`);
    expect(upsertEvents(notes, moved, DAYS)).toBe(false);
  });

  it('lần ngày mai đã xoá rồi bị huỷ, lần hôm nay dời vào đúng giờ đó: vẫn hiện', async () => {
    await sync(occ('x', `${D1}T15:00`, `${D1}T15:00`, `${D1}T15:15`), occ('x', `${D2}T15:00`, `${D2}T15:00`, `${D2}T15:15`));
    byStart(calNotes(), '15:00').raw = 'đã viết';
    const b = byStart(calNotes(), '15:00', D2); state.notes = state.notes.filter(n => n !== b); rememberDeleted([b]);
    for (const h of ['15', '17']) {
      await sync(occ('x', `${D1}T15:00`, `${D2}T${h}:00`, `${D2}T${h}:15`));
      expect(calNotes().map(n => `${n.date} ${n.start}`).sort()).toEqual([`${D1} 15:00`, `${D2} ${h}:00`]);
    }
  });

  it('cả chuỗi đổi giờ (giờ gốc cũng đổi): ghi chú giữ id', () => {
    const notes: Note[] = [];
    upsertEvents(notes, [occ('x', `${D1}T15:00`, `${D1}T15:00`, `${D1}T15:15`), occ('x', `${D2}T15:00`, `${D2}T15:00`, `${D2}T15:15`)], DAYS);
    const a = byStart(notes, '15:00').id, b = byStart(notes, '15:00', D2).id;
    upsertEvents(notes, [occ('x', `${D1}T16:00`, `${D1}T16:00`, `${D1}T16:15`), occ('x', `${D2}T16:00`, `${D2}T16:00`, `${D2}T16:15`)], DAYS);
    expect(times(notes)).toEqual({ [a]: `${D1} 16:00`, [b]: `${D2} 16:00` });
  });

  it('cả chuỗi đổi giờ, cùng lúc lần hôm nay (đã có nội dung) dời sang ngày mai: ghi chú của lần ngày mai vẫn giữ id', () => {
    const notes: Note[] = [];
    upsertEvents(notes, [occ('x', `${D1}T15:00`, `${D1}T15:00`, `${D1}T15:15`), occ('x', `${D2}T15:00`, `${D2}T15:00`, `${D2}T15:15`)], DAYS);
    byStart(notes, '15:00').raw = 'đã viết'; const b = byStart(notes, '15:00', D2).id;
    upsertEvents(notes, [occ('x', `${D1}T16:00`, `${D2}T18:00`, `${D2}T18:15`), occ('x', `${D2}T16:00`, `${D2}T16:00`, `${D2}T16:15`)], DAYS);
    expect(times(notes)[b]).toBe(`${D2} 16:00`);
    expect(notes).toHaveLength(3);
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

  it.each([['sự kiện đơn', false], ['chuỗi lặp', true]])('%s: tên đã đổi đi theo ghi chú khi dời trong ngày, sang ngày mai, bị huỷ', async (_n, series) => {
    const w = (d: string, h: string) => ev('w', `${d}T${h}:00`, `${d}T${h}:30`, series ? { occurrence: new Date(`${D1}T16:00`).toISOString() } : {});
    await sync(w(D1, '16')); const { id } = calNotes()[0]; type(id, 'Của tôi'); history.replaceState(null, '', '#/home');
    for (const [d, h] of [[D1, '18'], [D2, '09']]) {
      await sync(w(d, h));
      expect(calNotes().map(n => [n.id, n.title, n.date, n.start])).toEqual([[id, 'Của tôi', d, `${h}:00`]]);
    }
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

describe('#307: ghi chú lịch đã xoá không quay lại', () => {
  /** Xoá qua menu của ghi chú: vào thùng rác, không hỏi (#316) */
  const remove = (n: Note) => {
    history.replaceState(null, '', '#/note/' + n.id); render();
    const b = document.createElement('button'); b.dataset.action = 'delete-note'; b.dataset.note = n.id; document.body.append(b);
    onClick({ target: b, preventDefault() {} }); b.remove();
    expect(document.querySelector('#modal-root')!.children).toHaveLength(0);
  };
  const e = (h = '21', extra: Partial<CalendarEvent> = {}) => ev('d', `${D1}T${h}:00`, `${D1}T${h}:30`, extra);

  it('đồng bộ lại nhiều lần, đổi tên, đổi giờ, mở lại app: vẫn không có', async () => {
    await sync(e()); remove(calNotes()[0]);
    expect(calNotes()).toEqual([]);
    await sync(e()); await sync(e('21', { title: 'Tên khác' }));
    expect(calNotes()).toEqual([]);
    replaceState(load());
    await sync(e()); await sync(e('19')); await sync(e('21'));
    expect(calNotes()).toEqual([]);
  });

  it('chỉ lần đã xoá: các lần khác của chuỗi vẫn hiện, kể cả ngày hôm sau', async () => {
    const day = (d: string) => occ('s', `${d}T21:00`, `${d}T21:00`, `${d}T21:30`);
    await sync(day(D1), day(D2)); remove(byStart(calNotes(), '21:00'));
    await sync(day(D1), day(D2));
    expect(calNotes().map(n => n.date)).toEqual([D2]);
    vi.setSystemTime(new Date(`${D2}T08:00`));
    await sync(day(D2), day(D3));
    expect(calNotes().map(n => n.date).sort()).toEqual([D2, D3]);
    // Ngày đã xoá ra khỏi khung đồng bộ: dọn
    expect(state.settings.calDeleted).toBeUndefined();
  });

  it('cùng cuộc họp trong hai lịch: xoá một lần, không bản nào quay lại', async () => {
    const two = [e(), e('21', { calendar: 'Nhà' })];
    await sync(...two); remove(calNotes()[0]); await sync(...two); await sync(...two);
    expect(calNotes()).toEqual([]);
  });

  it('lần đã xoá dời sang ngày mai: hôm sau vẫn không quay lại', async () => {
    await sync(e()); remove(calNotes()[0]);
    const moved = ev('d', `${D2}T10:00`, `${D2}T10:30`);
    await sync(moved); expect(calNotes()).toEqual([]);
    vi.setSystemTime(new Date(`${D2}T08:00`)); await sync(moved);
    expect(calNotes()).toEqual([]);
  });

  it('không nhớ ghi chú của ngày đã qua hay ghi chú không từ lịch thật', async () => {
    await sync(e()); const n = calNotes()[0];
    rememberDeleted([{ ...n, date: '2026-10-01' }, { ...n, calendar: false }, { ...n, id: 'n-mau' }]);
    expect(state.settings.calDeleted).toBeUndefined();
  });

  it('hai lần trong một ngày: xoá lần 9 giờ, lần 15 giờ dời giờ vẫn còn', async () => {
    const list = [ev('s', `${D1}T16:00`, `${D1}T16:15`), ev('s', `${D1}T20:00`, `${D1}T20:15`)];
    await sync(...list); remove(byStart(calNotes(), '16:00'));
    await sync(list[0], ev('s', `${D1}T21:00`, `${D1}T21:15`));
    expect(calNotes().map(n => n.start)).toEqual(['21:00']);
  });

  it('ghi chú cũ chưa có series: xoá rồi vẫn nhận ra', async () => {
    await sync(e()); const n = calNotes()[0]; delete n.series; delete n.calTitle;
    remove(n); await sync(e());
    expect(calNotes()).toEqual([]);
  });

  it('danh sách không giữ nội dung ghi chú', async () => {
    await sync(e()); const n = calNotes()[0]; n.raw = 'bí mật'; n.title = 'Tên riêng'; remove(n);
    const kept = JSON.stringify(state.settings.calDeleted);
    expect(kept).toContain(n.id); expect(kept).not.toMatch(/bí mật|Tên riêng/);
  });

  it('Xoá toàn bộ dữ liệu bỏ danh sách: bật lại lịch thì cuộc họp hiện lại', async () => {
    await sync(e()); remove(calNotes()[0]);
    await wipeAll();
    expect(state.settings.calDeleted).toBeUndefined();
    state.settings.calendars.macos = true; await sync(e());
    expect(calNotes()).toHaveLength(1);
  });

  it('khôi phục bản sao lưu có ghi chú đó: ghi chú ở lại sau khi đồng bộ, kể cả khi danh sách vẫn có lần họp này', async () => {
    await sync(e()); const { id } = calNotes()[0];
    const file = readBackup(makeBackup()); remove(calNotes()[0]);
    const gone = state.settings.calDeleted;
    expect(file.ok && restoreBackup(file.data)).toBe('saved');
    await sync(e()); expect(calNotes().map(n => n.id)).toEqual([id]);
    state.settings.calDeleted = gone;
    await sync(e()); await sync(e('19'));
    expect(calNotes().map(n => [n.id, n.start])).toEqual([[id, '19:00']]);
  });

  it('danh sách sai dạng trong file sao lưu: đồng bộ vẫn chạy', async () => {
    (state.settings as any).calDeleted = [null, 5, { id: 1 }, {}]; await sync(e());
    expect(calNotes()).toHaveLength(1);
    (state.settings as any).calDeleted = 'x'; await sync(e());
    expect(cal.state).toBe('ok');
  });

  /* Đường xoá mới (xoá hàng loạt…) phải gọi rememberDeleted. Ngoại lệ là chỗ không bao giờ bỏ ghi chú lịch thật. */
  it('mọi chỗ bỏ ghi chú khỏi state.notes đều ghi nhớ lần họp đã xoá', () => {
    const OK: Record<string, string> = {
      'recording/draft.ts': 'nháp của Ghi âm ngay, không từ lịch',
      'screens/first-run.ts': 'ghi chú mẫu và hoàn tác xoá mẫu',
      'data/trash.ts': 'putInTrash chỉ được gọi ở events/trash.ts, kèm rememberDeleted (kiểm dưới đây)',
    };
    const bad = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter(f => f.endsWith('.ts') && !OK[f])
      .flatMap(f => readFileSync('src/' + f, 'utf8').split('\n').map((line, i) => ({ at: `${f}:${i + 1}`, line })))
      .filter(x => /state\.notes\s*=(?!=)|state\.notes\.(splice|pop|shift)\(|state\.notes\.length\s*=(?!=)/.test(x.line) && !x.line.includes('rememberDeleted(')).map(x => x.at);
    expect(bad).toEqual([]);
    const callers = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter(f => f.endsWith('.ts') && f !== 'data/trash.ts' && /putInTrash\(/.test(readFileSync('src/' + f, 'utf8')));
    expect(callers).toEqual(['events/trash.ts']);
    expect(readFileSync('src/events/trash.ts', 'utf8')).toMatch(/putInTrash\(n\)[\s\S]{0,200}rememberDeleted\(\[n\]\)/);
  });
});

describe('sự kiện đơn dời sang ngày khác lần thứ hai, còn ghi chú của ngày đã qua', () => {
  /** Ghi chú D1 có chữ người dùng gõ nên ở lại; ghi chú D2 là của lần dời thứ nhất. Hôm nay là D2 */
  const postponed = async () => {
    await sync(ev('b', `${D1}T16:00`, `${D1}T17:00`)); calNotes()[0].raw = 'chuẩn bị';
    await sync(ev('b', `${D2}T16:00`, `${D2}T17:00`));
    vi.setSystemTime(new Date(`${D2}T08:00`)); await sync(ev('b', `${D2}T16:00`, `${D2}T17:00`));
    return calNotes().find(n => n.date === D2)!;
  };
  const again = () => sync(ev('b', `${D3}T16:00`, `${D3}T17:00`));

  it('giữ tên người dùng gõ và id (#306)', async () => {
    const n = await postponed(); n.title = 'Của tôi'; const { id } = n;
    await again();
    expect(calNotes().filter(x => x.date !== D1).map(x => [x.id, x.title, x.date])).toEqual([[id, 'Của tôi', D3]]);
  });

  it('đã xoá thì không hiện lại (#307)', async () => {
    const n = await postponed(); state.notes = state.notes.filter(x => x !== n); rememberDeleted([n]);
    await again();
    expect(calNotes().map(x => x.date)).toEqual([D1]);
  });

  it('ghi chú đang mở theo giờ mới (#309)', async () => {
    const { id } = await postponed(); history.replaceState(null, '', '#/note/' + id);
    await again();
    expect(calNotes().filter(x => x.date !== D1).map(x => [x.id, x.date])).toEqual([[id, D3]]);
  });
});
