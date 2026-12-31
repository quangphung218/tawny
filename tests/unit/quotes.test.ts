import { describe, expect, it } from 'vitest';
import { exactSaid } from '../../src/transcript/quotes';

/* #394: tìm câu gốc trong lời thoại (transcript/quotes.ts) */
const n = (...lines: any[]): any => ({ transcript: lines });

describe('câu chép nguyên của tóm tắt nhanh', () => {
  it('nối từ nhiều dòng của một người: từ đầu dòng đầu tới hết dòng cuối', () => {
    const note = n(['spk2', 'Chào.', 1, 2], ['me', 'Vâng ạ. Mình chốt', 3, 5], ['me', 'gửi hợp đồng', 5, 7], ['me', 'vào thứ Sáu. Hết.', 7, 10], ['spk2', 'Ok', 11, 12]);
    expect(exactSaid(note, 'Mình chốt gửi hợp đồng vào thứ Sáu.')).toEqual({ i: 1, j: 3, who: 'me', at: 3, end: 10 });
  });
  it('câu lặp lại: lấy chỗ gần giờ của câu; không có giờ thì chỗ đầu', () => {
    const note = n(['me', 'Chốt nhé.', 10, 11], ['spk2', 'Khoan.', 12, 13], ['me', 'Chốt nhé.', 90, 91]);
    expect(exactSaid(note, 'Chốt nhé.', 88)!.i).toBe(2); expect(exactSaid(note, 'Chốt nhé.')!.i).toBe(0);
  });
  it('không nối câu của hai người; câu từ ghi chú tay không có trong lời thoại', () => {
    const note = n(['me', 'Mình chốt', 1, 2], ['spk2', 'thứ Sáu', 3, 4]); expect(exactSaid(note, 'Mình chốt thứ Sáu')).toBeNull(); expect(exactSaid(note, '  ')).toBeNull();
  });
  it('lời thoại cũ không có mốc kết thúc: tới dòng sau, lâu nhất 30 giây', () => {
    const note = n(['me', 'Một.', 10], ['spk2', 'Hai.', 14], ['me', 'Ba.', 100]); expect([exactSaid(note, 'Một.')!.end, exactSaid(note, 'Hai.')!.end, exactSaid(note, 'Ba.')!.end]).toEqual([14, 44, 130]);
  });
});
