// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dayOffsetISO, now, nowHM, nowMinutes, todayISO } from '../../src/core/clock';
import { makeNotes } from '../../src/data/sample';

// Ngày của ghi chú mẫu trong prototype, khi hôm nay là 2026-10-02.
const PROTO_DATES: Record<string, string> = {
  'n-standup-0210': '2026-10-02', 'n-1on1-minh': '2026-10-02', 'n-interview-lananh': '2026-10-02', 'n-sales-binhminh': '2026-10-02',
  'n-retro': '2026-09-29', 'n-kickoff': '2026-09-26', 'n-vinatech': '2026-09-24', 'n-brainstorm': '2026-09-22', 'n-canhan': '2026-09-27',
};

describe('core/clock', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-10-02T13:45:00')); });
  afterEach(() => { vi.useRealTimers(); });

  it('now() là giờ thật của máy', () => {
    expect(now().getTime()).toBe(new Date('2026-10-02T13:45:00').getTime());
    vi.setSystemTime(new Date('2026-10-02T13:46:30'));
    expect(nowHM()).toBe('13:46');
  });

  it('todayISO, nowHM, nowMinutes theo giờ địa phương', () => {
    expect(todayISO()).toBe('2026-10-02');
    expect(nowHM()).toBe('13:45');
    expect(nowMinutes()).toBe(13 * 60 + 45);
    vi.setSystemTime(new Date('2026-10-02T00:05:00'));
    expect(todayISO()).toBe('2026-10-02');
    expect(nowHM()).toBe('00:05');
  });

  it('dayOffsetISO qua ranh giới tháng và năm', () => {
    expect(dayOffsetISO(0)).toBe('2026-10-02');
    expect(dayOffsetISO(-1)).toBe('2026-10-01');
    expect(dayOffsetISO(-3)).toBe('2026-09-29');
    expect(dayOffsetISO(30)).toBe('2026-11-01');
    vi.setSystemTime(new Date('2027-01-01T09:00:00'));
    expect(dayOffsetISO(-1)).toBe('2026-12-31');
    vi.setSystemTime(new Date('2028-03-01T09:00:00'));
    expect(dayOffsetISO(-1)).toBe('2028-02-29');
  });

  it('makeNotes ra đúng ngày của prototype khi hôm nay là 2026-10-02', () => {
    const dates = Object.fromEntries(makeNotes().map(n => [n.id, n.date]));
    expect(dates).toEqual(PROTO_DATES);
  });

  it('makeNotes giữ khoảng cách ngày và giờ họp khi hôm nay khác', () => {
    vi.setSystemTime(new Date('2027-03-05T08:00:00'));
    const notes = makeNotes();
    const day = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 864e5;
    for (const n of notes) expect(day(n.date) - day('2027-03-05'), n.id).toBe(day(PROTO_DATES[n.id]) - day('2026-10-02'));
    expect(notes.filter(n => n.date === '2027-03-05').map(n => n.start)).toEqual(['09:00', '10:30', '14:00', '16:00']);
  });
});
