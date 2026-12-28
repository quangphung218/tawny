import { freezeTime, mem, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cal, syncCalendar } from '../../src/calendar/sync';
import { rec, replaceState, state } from '../../src/core/state';
import * as q from '../../src/data/query';
import { fresh } from '../../src/data/store';
import { onClick } from '../../src/events/click';
import type { CalendarEvent } from '../../src/platform/bridge';
import { render } from '../../src/router';

/* #365: mỗi việc người dùng làm với ghi chú lịch trước giờ họp × mỗi cách sự kiện dời giờ. Sau khi đồng bộ:
   một sự kiện một ghi chú, giữ id; ngày giờ theo lịch; phần của người dùng ở lại; giữa cuộc họp là đang họp; ghi chú đã xoá không về lại.
   Thêm một trường được tính là nội dung trong hasContent(): thêm một dòng ở USER. */

const D1 = '2026-10-02'; const D2 = '2026-10-03';
let events: CalendarEvent[] = [];
const ev = (s: string, e: string): CalendarEvent => ({ id: 'b', title: 'Budget call', start: new Date(s).toISOString(), end: new Date(e).toISOString(), allDay: false, calendar: 'c', attendees: ['Lan'] });
const BEFORE = ev(`${D1}T14:25`, `${D1}T15:25`);
const sync = async (...e: CalendarEvent[]) => { events = e; await syncCalendar(); };
const notes = () => state.notes.filter(n => n.id.startsWith('cal-'));
const place = (n: any) => `${n.id} ${n.date} ${n.start}-${n.end}`;
const open = (id: string) => history.replaceState(null, '', '#/note/' + id);

beforeEach(() => {
  freezeTime(); mem.clear(); mountApp(); history.replaceState(null, '', '#/home'); replaceState(fresh()); state.settings.onboarded = true; state.notes = [];
  state.settings.calendars = { macos: true } as any; Object.assign(rec, { active: false, noteId: null }); Object.assign(cal, { state: 'off', calendars: 0 });
  (window as any).tawny = { platform: 'darwin', calendar: { status: async () => ({ ok: true, status: 'granted', calendars: 1 }), fetch: async () => ({ ok: true, calendars: 1, events }) } };
});
afterEach(() => { delete (window as any).tawny; vi.clearAllTimers(); vi.useRealTimers(); });

const USER: Record<string, (n: any) => void> = {
  'không làm gì': () => {}, 'đổi tên': n => { n.title = 'Mine'; }, 'gõ ghi chú': n => { n.raw = 'Agenda'; }, 'xếp thư mục': n => { n.folder = 'f1'; }, 'gắn thẻ': n => { n.tags = ['x']; },
  'tài liệu': n => { n.doc = { tpl: 'd', name: 'D', at: 0, sections: [] }; }, 'hỏi Tawny': n => { n.chat = [{ role: 'user', text: 'Hỏi' }]; }, 'đánh dấu': n => { n.marks = [{ t: 1 }]; },
};
const MOVES: Record<string, [start: string, end: string]> = {
  'muộn hơn trong ngày': [`${D1}T15:50`, `${D1}T16:50`], 'sang ngày mai': [`${D2}T09:00`, `${D2}T10:00`], 'qua nửa đêm': [`${D1}T23:00`, `${D2}T00:00`],
};
const midway = (start: string) => vi.setSystemTime(new Date(new Date(start).getTime() + 30 * 60_000));

describe('một sự kiện, một ghi chú, giờ của lịch', () => {
  for (const [u, change] of Object.entries(USER)) for (const [m, [s, e]] of Object.entries(MOVES)) it(`${u} / ${m}`, async () => {
    await sync(BEFORE); const n = notes()[0]!; const { id } = n; change(n); const { title, raw, folder, tags, doc, chat, marks } = n; const mine = structuredClone({ title, raw, folder, tags, ...(doc && { doc }), ...(chat && { chat }), ...(marks && { marks }) });
    open(id); await sync(ev(s, e));
    expect(notes().map(place)).toEqual([`${id} ${s.slice(0, 10)} ${s.slice(11)}-${e.slice(11)}`]); expect(notes()[0]).toMatchObject(mine);
    midway(s); expect(q.meetingStatus(notes()[0]!)).toBe('ongoing'); expect(q.recPastCalendarEnd(notes()[0]!, 0)).toBe(false);
  });
  // Ảnh chụp tính là cuộc họp đã diễn ra (held() ở calendar/sync.ts): ghi chú giữ giờ cũ. Dời trong ngày thì vẫn là lần họp đó, không có ghi chú
  // thứ hai; dời sang ngày khác thì ngày đó có ghi chú riêng.
  for (const [m, [s, e]] of Object.entries(MOVES)) it(`chỉ có ảnh chụp / ${m}: giữ giờ cũ`, async () => {
    await sync(BEFORE); const n = notes()[0]!; n.shots = [{ id: 'm', t: 1 }]; const was = place(n); open(n.id); await sync(ev(s, e));
    expect(place(n)).toBe(was); expect(n.shots).toHaveLength(1);
    const others = notes().filter(x => x !== n); expect(others.map(x => `${x.date} ${x.start}-${x.end}`)).toEqual(s.startsWith(D1) ? [] : [`${s.slice(0, 10)} ${s.slice(11)}-${e.slice(11)}`]);
  });
  for (const [m, [s, e]] of Object.entries(MOVES)) it(`xoá / ${m}: không về lại`, async () => {
    await sync(BEFORE); const { id } = notes()[0]!; open(id); render();
    const b = document.createElement('button'); b.dataset.action = 'delete-note'; b.dataset.note = id; b.dataset.id = id; document.body.append(b);
    onClick({ target: b, preventDefault() {}, stopPropagation() {} } as any); expect(notes(), 'chưa xoá').toHaveLength(0);
    await sync(ev(s, e)); expect(notes()).toHaveLength(0);
  });
});
