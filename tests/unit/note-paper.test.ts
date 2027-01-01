// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { NOTE_PAPERS, notePaper } from '../../src/config/defaults';

/* #211: giấy ghi chú. Bản cài mới và kho của 0.3.0 không có trường notePaper: phải về Dòng chấm (C) mà không cần migration. */
describe('notePaper()', () => {
  it('thiếu trường (bản cài mới, nâng cấp từ 0.3.0) là dotted', () => {
    expect(notePaper(undefined)).toBe('dotted');
    expect(notePaper(null)).toBe('dotted');
    expect(notePaper('')).toBe('dotted');
  });
  it('giá trị lạ (kho bị sửa tay, bản sau thêm kiểu mới rồi quay về bản này) là dotted', () => {
    expect(notePaper('sepia')).toBe('dotted');
    expect(notePaper('Ruled')).toBe('dotted');
    expect(notePaper('toString')).toBe('dotted');
  });
  it('giữ đúng bốn kiểu đã chọn, mặc định đứng đầu danh sách', () => {
    for (const p of ['dotted', 'ruled', 'grid', 'plain']) expect(notePaper(p)).toBe(p);
    expect(NOTE_PAPERS).toEqual(['dotted', 'ruled', 'grid', 'plain']);
  });
});
