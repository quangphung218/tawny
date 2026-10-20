import { mem } from './helpers/env';
import { beforeEach, describe, expect, it } from 'vitest';
import { DATA_VERSION } from '../../src/data/migrate';
import { load, STORE_KEY } from '../../src/data/store';

/* Dữ liệu lưu bị hỏng (review 2026-10-20 #5): giữ bản cũ ở khoá dự phòng trước khi ghi dữ liệu mẫu đè lên. */

const backups = () => [...mem.keys()].filter(k => k.startsWith(`${STORE_KEY}-corrupt-`));

beforeEach(() => mem.clear());

describe('load với dữ liệu hỏng', () => {
  it('JSON bị cắt dở: chép chuỗi cũ sang khoá -corrupt-<ts> rồi mới dùng dữ liệu mẫu', () => {
    const raw = '{"notes":[{"id":"n1","title":"Họp thật"';
    mem.set(STORE_KEY, raw);
    const s = load();
    expect(s.notes.length).toBe(9);
    expect(backups()).toHaveLength(1);
    expect(mem.get(backups()[0])).toBe(raw);
  });

  it('thiếu notes hay templates: cũng giữ bản cũ', () => {
    const raw = JSON.stringify({ notes: [{ id: 'n1' }] });
    mem.set(STORE_KEY, raw);
    load();
    expect(backups().map(k => mem.get(k))).toEqual([raw]);
  });

  it('có notes, templates mà thiếu settings: không ném lỗi, giữ ghi chú thật, dùng cài đặt mặc định', () => {
    const fake = { notes: [{ id: 'n1', title: 'Họp thật', date: '2026-10-01', transcript: [], raw: '', attendees: ['me'], tags: [] }], templates: [{ id: 'general', name: 'Chung', sections: [] }] };
    mem.set(STORE_KEY, JSON.stringify(fake));
    const s = load();
    expect(s.notes.map(n => n.id)).toEqual(['n1']);
    expect(s.settings.theme).toBe('system');
    expect((s as any).schemaVersion).toBe(DATA_VERSION);
    expect(backups()).toHaveLength(0);
  });

  it('dữ liệu tốt hoặc chưa có thì không tạo khoá dự phòng', () => {
    load();
    load();
    expect(backups()).toHaveLength(0);
  });
});
