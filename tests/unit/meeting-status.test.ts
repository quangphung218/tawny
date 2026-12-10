import { freezeTime } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dayOffsetISO, todayISO } from '../../src/core/clock';
import { rec } from '../../src/core/state';
import { meetingStatus } from '../../src/data/query';
import { makeNotes } from '../../src/data/sample';

/* meetingStatus (src/data/query.ts) cho nhãn trạng thái ở Trang chủ (Hôm nay, dải Cuộc họp tiếp theo), dòng ở màn Ghi chú
   và header ghi chú (statusBadge). Giờ đóng băng 2026-10-02 13:45. #215: đang ghi đúng ghi chú thì luôn 'live',
   kể cả ghi chú không gắn lịch hay của ngày khác; mọi nhánh khác giữ kết quả cũ. */
/* date là số ngày lệch so với hôm nay, đổi ra ISO trong từng ca (sau freezeTime); khai báo ở mức describe thì giờ chưa đóng băng */
const note = ({ day, ...extra }: Record<string, any>) => ({ ...makeNotes()[0], id: 'n-x', transcript: [], enhanced: null, raw: '', start: '09:00', end: '09:30', date: day ? dayOffsetISO(day) : todayISO(), ...extra });
const ENH = { summary: 's', actions: [] };

beforeEach(() => { freezeTime(); Object.assign(rec, { active: false, noteId: null }); });
afterEach(() => { Object.assign(rec, { active: false, noteId: null }); vi.useRealTimers(); });

describe('meetingStatus: đang ghi đúng ghi chú này', () => {
  const combos: [string, Record<string, any>][] = [
    ['có lịch, hôm nay', { calendar: true, day: 0 }],
    ['có lịch, ngày khác', { calendar: true, day: -1 }],
    ['không lịch, hôm nay', { calendar: false, day: 0 }],
    ['không lịch, ngày khác', { calendar: false, day: -1 }],
  ];
  for (const [name, base] of combos) for (const [content, extra] of [['trống', {}], ['có ghi chú', { raw: 'x' }], ['đã tóm tắt', { enhanced: ENH }]] as const) {
    it(`${name}, ${content}: 'live'`, () => {
      Object.assign(rec, { active: true, noteId: 'n-x' });
      expect(meetingStatus(note({ ...base, ...extra }))).toBe('live');
    });
  }
  it('có lịch hôm nay, đã qua giờ kết thúc: vẫn live', () => {
    Object.assign(rec, { active: true, noteId: 'n-x' });
    expect(meetingStatus(note({ calendar: true, day: 0, start: '08:00', end: '09:00', enhanced: ENH }))).toBe('live');
  });
});

describe('meetingStatus: không ghi, hoặc đang ghi ghi chú khác (kết quả như trước #215)', () => {
  const recStates: [string, Partial<typeof rec>][] = [['không ghi', { active: false, noteId: null }], ['ghi ghi chú khác', { active: true, noteId: 'n-other' }], ['rec.noteId còn nhưng đã dừng', { active: false, noteId: 'n-x' }]];
  const rows: [string, Record<string, any>, string][] = [
    ['không lịch, hôm nay, trống', { calendar: false, day: 0 }, 'empty'],
    ['không lịch, hôm nay, có lời thoại', { calendar: false, day: 0, transcript: [{ t: 0, text: 'a' }] }, 'raw'],
    ['không lịch, ngày khác, có ghi chú', { calendar: false, day: -3, raw: 'x' }, 'raw'],
    ['không lịch, ngày khác, đã tóm tắt', { calendar: false, day: -3, enhanced: ENH }, 'done'],
    ['có lịch, ngày khác, trống', { calendar: true, day: 1 }, 'empty'],
    ['có lịch, ngày khác, đã tóm tắt', { calendar: true, day: -1, enhanced: ENH }, 'done'],
    ['có lịch, hôm nay, đã kết thúc, chưa tóm tắt', { calendar: true, day: 0, start: '09:00', end: '09:30' }, 'raw'],
    ['có lịch, hôm nay, đã kết thúc, đã tóm tắt', { calendar: true, day: 0, start: '09:00', end: '09:30', enhanced: ENH }, 'done'],
    ['có lịch, hôm nay, đang trong giờ', { calendar: true, day: 0, start: '13:30', end: '14:30' }, 'ongoing'],
    ['có lịch, hôm nay, bắt đầu sau 20 phút', { calendar: true, day: 0, start: '14:05', end: '15:00' }, 'soon'],
    ['có lịch, hôm nay, bắt đầu sau 21 phút', { calendar: true, day: 0, start: '14:06', end: '15:00' }, 'later'],
  ];
  for (const [rname, r] of recStates) for (const [name, extra, want] of rows) {
    it(`${rname} · ${name}: '${want}'`, () => {
      Object.assign(rec, r);
      expect(meetingStatus(note(extra))).toBe(want);
    });
  }
});
