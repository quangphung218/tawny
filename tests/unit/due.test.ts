// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { dueTail, parseDue, withoutDueTail } from '../../src/ai/due';

/* Hạn model trả thành ngày (#156). Ngày họp của bảng: thứ Ba 2026-12-08. Múi giờ của test: package.json không đặt, nên ca ISO có giờ tính theo máy. */
const TUE = '2026-12-08';
const FRI = '2026-12-11';

describe('parseDue: ra đúng một ngày', () => {
  it.each([
    ['2026-12-10', 'vi', '2026-12-10'], ['2026-12-10', 'en', '2026-12-10'], ['2026/12/10', 'vi', '2026-12-10'], ['2026-12-10 17:00', 'vi', '2026-12-10'], ['2026-12-10T17:00:00', 'en', '2026-12-10'],
    // Ngày dạng số theo ngôn ngữ cuộc họp
    ['10/12', 'vi', '2026-12-10'], ['10/12', 'en', ''], ['12/10', 'en', '2026-12-10'], ['10/12/2026', 'vi', '2026-12-10'], ['12/10/2026', 'en', '2026-12-10'], ['10-12-2026', 'vi', '2026-12-10'], ['10.12.26', 'vi', '2026-12-10'],
    ['25/12', 'en', '2026-12-25'], ['12/25', 'vi', '2026-12-25'],
    // Sang năm: chỉ khi gần
    ['5/1', 'vi', '2027-01-05'], ['1/5', 'en', '2027-01-05'],
    ['ngày 10/12', 'vi', '2026-12-10'], ['trước ngày 10/12', 'vi', '2026-12-10'], ['10 tháng 12', 'vi', '2026-12-10'], ['ngày 10 tháng 12 năm 2026', 'vi', '2026-12-10'],
    ['Dec 10', 'en', '2026-12-10'], ['December 10th, 2026', 'en', '2026-12-10'], ['10 December', 'en', '2026-12-10'], ['by Dec. 10', 'en', '2026-12-10'],
    ['ngày 20', 'vi', '2026-12-20'], ['mùng 5', 'vi', '2027-01-05'], ['the 20th', 'en', '2026-12-20'],
    // Thứ
    ['thứ Sáu', 'vi', FRI], ['Thứ 6', 'vi', FRI], ['T6', 'vi', FRI], ['trước thứ Sáu', 'vi', FRI], ['17h thứ Sáu', 'vi', FRI], ['sáng thứ Sáu', 'vi', FRI], ['cuối ngày thứ Sáu', 'vi', FRI], ['thứ Sáu này', 'vi', FRI], ['thứ Sáu tới', 'vi', FRI],
    ['Friday', 'en', FRI], ['by Friday EOD', 'en', FRI], ['this Friday', 'en', FRI], ['Friday 5pm', 'en', FRI], ['coming Friday', 'en', FRI],
    ['thứ Hai', 'vi', '2026-12-14'], ['Chủ nhật', 'vi', '2026-12-13'], ['CN', 'vi', '2026-12-13'], ['thứ Năm', 'vi', '2026-12-10'], ['Thursday', 'en', '2026-12-10'], ['thứ Tư', 'vi', '2026-12-09'],
    ['thứ Sáu tuần sau', 'vi', '2026-12-18'], ['thứ Ba tuần tới', 'vi', '2026-12-15'], ['Friday next week', 'en', '2026-12-18'],
    ['thứ Ba tới', 'vi', '2026-12-15'],
    ['thứ Sáu 11/12', 'vi', FRI], ['thứ Sáu (11/12)', 'vi', FRI], ['thứ Sáu, ngày 18/12', 'vi', '2026-12-18'], ['Friday, Dec 18', 'en', '2026-12-18'],
    // Tương đối
    ['hôm nay', 'vi', TUE], ['chiều nay', 'vi', TUE], ['today', 'en', TUE], ['mai', 'vi', '2026-12-09'], ['sáng mai', 'vi', '2026-12-09'], ['ngày mai', 'vi', '2026-12-09'], ['tomorrow morning', 'en', '2026-12-09'], ['ngày kia', 'vi', '2026-12-10'], ['day after tomorrow', 'en', '2026-12-10'],
    ['3 ngày nữa', 'vi', FRI], ['trong 3 ngày', 'vi', FRI], ['in 3 days', 'en', FRI], ['2 tuần nữa', 'vi', '2026-12-22'], ['within two weeks', 'en', '2026-12-22'],
    ['hết tháng', 'vi', '2026-12-31'], ['ngày cuối tháng', 'vi', '2026-12-31'], ['last day of the month', 'en', '2026-12-31'],
  ] as const)('%s (%s) → %s', (raw, lang, want) => { expect(parseDue(raw, TUE, lang)).toBe(want); });
});

describe('parseDue: không chắc thì rỗng', () => {
  it.each([
    'cuối tháng', 'đầu tháng sau', 'giữa tháng', 'cuối tuần', 'tuần sau', 'trong tuần', 'tháng 12', 'quý 1', 'sớm', 'càng sớm càng tốt', 'ASAP', 'chưa rõ', 'không có', 'N/A', '', '   ', '-',
    'end of month', 'next week', 'next Friday', 'soon', 'TBD', 'Q1', 'December',
    'sau thứ Sáu', 'sau khi ký hợp đồng', 'after Friday', 'thứ Sáu hoặc thứ Hai', 'thứ Năm hoặc thứ Sáu', '10/12 hoặc 12/12', 'từ 10/12 đến 15/12', '10-12/12', '10-12', 'ngày 10-12',
    'thứ Sáu 12/12', 'Monday, Dec 18', 'thứ Ba', 'thứ Ba này', 'thứ Hai này', '17h', '5pm', 'chiều', 'cuối ngày', '30 phút nữa',
    '30/2', '2026-02-30', '31/11/2026', '2026-13-40', '2024-12-10', '7/12', 'ngày 8 hoặc 9', '1/7',
    'Họp với An thứ Sáu', 'thứ Sáu nếu kịp',
  ])('%s', raw => { expect(parseDue(raw, TUE, 'vi')).toBe(''); });
  it.each([null, undefined, 10, {}, ['thứ Sáu'], true])('không phải chuỗi: %s', raw => { expect(parseDue(raw, TUE, 'vi')).toBe(''); });
  it('ngày họp hỏng', () => { expect(parseDue('thứ Sáu', '', 'vi')).toBe(''); expect(parseDue('thứ Sáu', '2026-02-31', 'vi')).toBe(''); });
});

it('qua tháng, qua năm và năm nhuận', () => {
  expect(parseDue('mai', '2026-12-31', 'vi')).toBe('2027-01-01');
  expect(parseDue('thứ Sáu', '2026-12-29', 'vi')).toBe('2027-01-01');
  expect(parseDue('ngày 31', '2026-11-10', 'vi')).toBe('');
  expect(parseDue('29/2', '2028-02-10', 'vi')).toBe('2028-02-29');
  expect(parseDue('29/2', '2027-02-10', 'vi')).toBe('');
});

it('mốc ISO có múi giờ: lấy ngày theo múi giờ của máy', () => {
  const at = '2026-12-10T20:30:00Z'; const d = new Date(at);
  expect(parseDue(at, TUE, 'vi')).toBe(`2026-12-${String(d.getDate()).padStart(2, '0')}`);
});

it('phần hạn ở cuối chữ của việc', () => {
  expect(dueTail('Gửi báo cáo (hạn: thứ Sáu)')).toBe('thứ Sáu');
  expect(dueTail('Send report (due: Friday (EOD))')).toBe('Friday (EOD)');
  expect(dueTail('Gửi báo cáo (bản nháp)')).toBe(null);
  expect(withoutDueTail('Gửi báo cáo (hạn: thứ Sáu)')).toBe('Gửi báo cáo');
});
