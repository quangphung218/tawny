import { freezeTime, mem, mountApp } from './helpers/env';
import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { upsertEvents } from '../../src/calendar/sync';
import { rec, replaceState, state, ui } from '../../src/core/state';
import { meetingStatus, minutesPastEnd, recPastCalendarEnd } from '../../src/data/query';
import { fresh } from '../../src/data/store';
import type { Note } from '../../src/data/types';
import { ongoingCalNote } from '../../src/detect';
import type { CalendarEvent } from '../../src/platform/bridge';
import { render } from '../../src/router';

/* #304: cuộc họp kết thúc lúc 0 giờ, sau 0 giờ hay vài ngày sau. Giờ đặt bằng đồng hồ giả, theo giờ máy nên không phụ thuộc múi giờ. */
const at = (s: string) => vi.setSystemTime(new Date(s));
const D1 = '2026-10-02', D2 = '2026-10-03', D3 = '2026-10-04';
const ev = (start: string, end: string): CalendarEvent => ({ id: 'a', title: 'US client call', start: new Date(start).toISOString(), end: new Date(end).toISOString(), allDay: false, calendar: 'Work', attendees: [] });
/** Ghi chú như đồng bộ lịch tạo ra */
const synced = (start: string, end: string): Note => { const notes: Note[] = []; upsertEvents(notes, [ev(start, end)], [D1, D2, D3]); state.notes = notes; return notes[0]; };
/** Ghi chú của bản cũ: chỉ có HH:MM */
const old = (start: string, end: string, date = D1): Note => { const n = synced(`${date}T${start}`, `${date}T${start}`); n.end = end; delete n.endDate; return n; };

beforeEach(() => {
  freezeTime(); mem.clear(); mountApp(); replaceState(fresh()); state.settings.onboarded = true; state.notes = [];
  Object.assign(rec, { active: false, noteId: null, seconds: 0 });
  Object.assign(ui, { current: null, scroll: {} });
});
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); });

describe('cuộc họp kết thúc lúc 0 giờ', () => {
  for (const [name, make] of [['ghi chú mới', () => synced(`${D1}T22:23`, `${D2}T00:00`)], ['ghi chú cũ chỉ có HH:MM', () => old('22:23', '00:00')]] as const) {
    it(`${name}: đang diễn ra tới đúng 00:00`, () => {
      const n = make();
      at(`${D1}T22:33`);
      expect(meetingStatus(n)).toBe('ongoing');
      expect(ongoingCalNote()?.id).toBe(n.id);
      at(`${D1}T23:59:59`);
      expect(meetingStatus(n)).toBe('ongoing');
      at(`${D2}T00:00`);
      expect(minutesPastEnd(n)).toBe(0);
      expect(meetingStatus(n)).toBe('empty');
      expect(ongoingCalNote()?.id).toBe(n.id);
      at(`${D2}T00:11`);
      expect(ongoingCalNote()).toBeNull();
    });
  }

  it('Trang chủ hiện cuộc họp hiện tại với nút Ghi âm', () => {
    const n = synced(`${D1}T22:23`, `${D2}T00:00`);
    at(`${D1}T22:33`); history.replaceState(null, '', '#/home'); render();
    const strip = document.querySelector<HTMLElement>('.home-hero')!;
    expect(strip.dataset.status).toBe('ongoing');
    expect(strip.querySelector(`a[href="#/note/${n.id}?rec=1"]`)).not.toBeNull();
  });
});

describe('cuộc họp kéo qua 0 giờ', () => {
  it('sau 0 giờ vẫn đang diễn ra, nằm trên đường chấm của ngày, không nằm trong Vừa họp xong; hết giờ thì vào Vừa họp xong', () => {
    const n = synced(`${D1}T23:00`, `${D2}T01:00`);
    expect(n).toMatchObject({ date: D1, start: '23:00', end: '01:00', endDate: D2 });
    at(`${D2}T00:30`); history.replaceState(null, '', '#/home'); render();
    expect(meetingStatus(n)).toBe('ongoing');
    expect(ongoingCalNote()?.id).toBe(n.id);
    expect(document.querySelector('#home-when')?.textContent).toBe('Started 90 min ago');
    expect(document.querySelectorAll('#day-list a')).toHaveLength(1);
    expect(document.querySelector('.result')).toBeNull();
    expect(document.querySelector('.nav-item[href="#/home"] .nav-count')?.textContent).toBe('1');
    at(`${D2}T01:00`); render();
    expect(document.querySelector<HTMLElement>('.home-hero')?.dataset.status).not.toBe('ongoing');
    // Không ghi, không chữ: chỉ ở đường chấm; đã gõ ghi chú thì vào Vừa họp xong (#352)
    expect(document.querySelectorAll('.result')).toHaveLength(0);
    n.raw = 'đã gõ'; render(); expect(document.querySelectorAll('.result')).toHaveLength(1);
  });

  it('cuộc họp từ hôm trước đứng trước cuộc họp chưa tới giờ của hôm nay trong vùng màu', () => {
    const a = synced(`${D1}T23:00`, `${D2}T01:00`);
    state.notes.push({ ...a, id: 'cal-sang', start: '09:00', end: '09:30', date: D2, endDate: undefined });
    at(`${D2}T00:30`); history.replaceState(null, '', '#/home'); render();
    expect(document.querySelector('.home-hero h1 a')?.getAttribute('href')).toBe(`#/note/${a.id}`);
  });

  it('dài hơn một ngày: chưa kết thúc cho tới đúng ngày kết thúc', () => {
    const n = synced(`${D1}T09:00`, `${D3}T10:00`);
    at(`${D1}T12:00`); expect(meetingStatus(n)).toBe('ongoing');
    at(`${D2}T11:00`); expect(meetingStatus(n)).toBe('ongoing');
    at(`${D3}T09:59`); expect(meetingStatus(n)).toBe('ongoing');
    at(`${D3}T10:00`); expect(meetingStatus(n)).toBe('empty');
  });

  it('ca trực nhiều ngày: không chiếm vùng màu của cuộc họp khác, ghi âm nhanh không ghi vào đó', () => {
    const shift = synced(`${D1}T09:00`, `${D3}T09:00`);
    at(`${D2}T13:45`); history.replaceState(null, '', '#/home'); render();
    // Chỉ còn ca trực: Ghi âm tạo ghi chú mới, ca trực mở được từ đường chấm của ngày
    expect(document.querySelector('.home-hero h1 a')).toBeNull(); expect(document.querySelector<HTMLElement>('#view .btn-primary')?.dataset.action).toBe('new-rec');
    expect(document.querySelector(`#day-list a[href="#/note/${shift.id}"]`)).not.toBeNull();
    expect(ongoingCalNote()).toBeNull();
    state.notes.push({ ...shift, id: 'cal-hop', start: '14:00', end: '14:30', date: D2, endDate: undefined }); render();
    expect(document.querySelector('.home-hero h1 a')?.getAttribute('href')).toBe('#/note/cal-hop');
    at(`${D2}T13:55`); expect(ongoingCalNote()?.id).toBe('cal-hop');
  });

  it('dài đúng 24 giờ: giờ kết thúc bằng giờ bắt đầu nhưng khác ngày', () => {
    const n = synced(`${D1}T09:00`, `${D2}T09:00`);
    at(`${D1}T20:00`); expect(meetingStatus(n)).toBe('ongoing');
  });

  it('ghi chú cũ đã có nội dung: đồng bộ ghi thêm ngày kết thúc, không sửa gì khác', () => {
    const n = old('23:00', '01:00'); n.raw = 'đã gõ';
    const before = { ...n };
    expect(upsertEvents(state.notes, [ev(`${D1}T23:00`, `${D3}T01:00`)], [D1, D2], () => true)).toBe(true);
    expect(state.notes[0]).toEqual({ ...before, endDate: D3 });
  });
});

describe('recPastCalendarEnd: quá giờ kết thúc hơn 5 phút', () => {
  it('qua 0 giờ: tính tiếp từ giờ kết thúc thật', () => {
    const n = synced(`${D1}T22:00`, `${D1}T23:58`);
    at(`${D2}T00:03`); expect(recPastCalendarEnd(n, 7200)).toBe(false);
    at(`${D2}T00:04`); expect(recPastCalendarEnd(n, 7200)).toBe(true);
  });
  it('ghi thêm vào ghi chú của hôm trước: không dùng giờ kết thúc', () => {
    const n = synced(`${D1}T23:00`, `${D2}T00:00`);
    at(`${D2}T10:00`); expect(recPastCalendarEnd(n, 600)).toBe(false);
  });
});

/* Mọi chỗ so giờ kết thúc đi qua minutesPastEnd: end là HH:MM, so thẳng thì sai khi cuộc họp qua 0 giờ */
it('src không so thẳng giờ kết thúc của ghi chú ngoài data/query.ts', () => {
  const bad = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter(f => f.endsWith('.ts') && f !== 'data/query.ts')
    .flatMap(f => readFileSync('src/' + f, 'utf8').split('\n').map((line, i) => ({ at: `${f}:${i + 1}`, line })))
    .filter(x => /minutesOf\([^)]*\.end\b/.test(x.line)).map(x => x.at);
  expect(bad).toEqual([]);
});
