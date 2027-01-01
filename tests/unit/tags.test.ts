// @vitest-environment node
import { addTag, allTags, matchTags, normalizeTag, removeTag, restoreTag, TAG_MAX, tagError } from '../../src/data/tags';
import { beforeEach, describe, expect, it } from 'vitest';
import { replaceState, state } from '../../src/core/state';
import { DATA_VERSION, migrate } from '../../src/data/migrate';
import { blank, fresh } from '../../src/data/store';

/* Nhãn của ghi chú (P9): chuẩn hoá, lỗi khi thêm, danh sách nhãn chung, migration v4 → v5. */
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));
const note = (id: string, tags: any) => ({ ...clone(fresh().notes[0]), id, folder: '', tags }) as any;

beforeEach(() => { replaceState(migrate(blank())); });

describe('normalizeTag', () => {
  it('bỏ khoảng trắng hai đầu, gộp khoảng trắng giữa, viết thường kể cả chữ có dấu', () => {
    expect(normalizeTag('  Phỏng   VẤN \t ')).toBe('phỏng vấn');
    expect(normalizeTag('ĐÀ NẴNG')).toBe('đà nẵng');
    expect(normalizeTag('   ')).toBe('');
  });
  it(`cắt còn ${TAG_MAX} ký tự, không để khoảng trắng ở cuối sau khi cắt`, () => {
    expect(normalizeTag('a'.repeat(30))).toBe('a'.repeat(TAG_MAX));
    expect(normalizeTag('a'.repeat(19) + ' bcd')).toBe('a'.repeat(19));
  });
});

describe('tagError, addTag, removeTag', () => {
  it('rỗng hoặc ghi chú đã có nhãn (sau chuẩn hoá) bị từ chối', () => {
    const n = note('a', ['sales']);
    expect(tagError(n, '')).toBe('Enter a tag name.');
    expect(tagError(n, '   ')).toBe('Enter a tag name.');
    expect(tagError(n, ' SALES ')).toBe('This note already has the tag “sales”.');
    expect(tagError(n, 'demo')).toBe('');
  });
  it('addTag thêm nhãn đã chuẩn hoá, lỗi thì không đổi gì; removeTag trả vị trí để Hoàn tác', () => {
    const n = note('a', ['sales', 'demo']);
    expect(addTag(n, ' Kick  Off ')).toBe('kick off');
    expect(addTag(n, 'Sales')).toBe('');
    expect(n.tags).toEqual(['sales', 'demo', 'kick off']);
    const i = removeTag(n, 'demo');
    expect(i).toBe(1); expect(n.tags).toEqual(['sales', 'kick off']);
    n.tags.splice(i, 0, 'demo'); expect(n.tags).toEqual(['sales', 'demo', 'kick off']);
    expect(removeTag(n, 'khong-co')).toBe(-1);
  });
  it('restoreTag chèn lại đúng vị trí (giới hạn trong độ dài mảng), không tạo trùng khi đã thêm lại', () => {
    const n = note('a', ['sales', 'demo', 'kick off']);
    const i = removeTag(n, 'demo');
    expect(restoreTag(n, 'demo', i)).toBe(true); expect(n.tags).toEqual(['sales', 'demo', 'kick off']);
    const j = removeTag(n, 'kick off'); removeTag(n, 'demo');
    expect(restoreTag(n, 'kick off', j)).toBe(true); expect(n.tags).toEqual(['sales', 'kick off']);
    removeTag(n, 'sales'); addTag(n, 'Sales');
    expect(restoreTag(n, 'sales', 0)).toBe(false); expect(n.tags).toEqual(['kick off', 'sales']);
  });
});

describe('allTags, matchTags', () => {
  beforeEach(() => { state.notes = [note('a', ['sales', 'demo']), note('b', ['sales', 'ý tưởng']), note('c', ['ánh sáng', 'demo', 'sales'])]; });

  it('đếm số ghi chú mỗi nhãn, sắp theo số đếm giảm rồi theo tên tiếng Việt', () => {
    expect(allTags()).toEqual([{ name: 'sales', count: 3 }, { name: 'demo', count: 2 }, { name: 'ánh sáng', count: 1 }, { name: 'ý tưởng', count: 1 }]);
    state.notes = [];
    expect(allTags()).toEqual([]);
  });
  it('gợi ý nhãn chứa chữ đang gõ, bắt đầu bằng chữ đó xếp trước, bỏ nhãn ghi chú đã có', () => {
    expect(matchTags('')).toEqual(['sales', 'demo', 'ánh sáng', 'ý tưởng']);
    expect(matchTags('S')).toEqual(['sales', 'ánh sáng']);
    expect(matchTags('s', ['sales'])).toEqual(['ánh sáng']);
    expect(matchTags('khong')).toEqual([]);
  });
});

describe('migration v4 → v5: nhãn và gợi ý thư mục', () => {
  function v4(notes: any[], folders: any[] = []) { const s: any = clone(blank()); s.notes = notes; s.folders = folders; s.schemaVersion = 4; return s; }

  it('chuẩn hoá nhãn: không phải mảng thành [], viết thường, bỏ trùng, bỏ rỗng và giá trị không phải chuỗi', () => {
    const s = migrate(v4([note('a', [' Sales', 'sales', 'DEMO', '', '  ', 7, null, 'a'.repeat(25)]), note('b', 'sales'), note('c', undefined)]));
    expect(s.schemaVersion).toBe(DATA_VERSION);
    expect(s.notes.map(n => n.tags)).toEqual([['sales', 'demo', 'a'.repeat(TAG_MAX)], [], []]);
  });

  it('bỏ gợi ý trỏ tới thư mục đã xoá, giữ gợi ý thư mục còn đó và gợi ý tên thư mục mới', () => {
    const f = { id: 'f-1', name: 'Dự án', color: '#DCCBEE' };
    const s = migrate(v4([
      note('a', []), note('b', []), note('c', []), note('d', []),
    ].map((n, i) => ({ ...n, folderSuggest: [{ folderId: 'f-1', name: 'Dự án', at: 1 }, { folderId: 'f-da-xoa', name: 'Cũ', at: 1 }, { name: 'Mới', at: 1 }, null][i] })), [f]));
    expect(s.notes.map(n => n.folderSuggest)).toEqual([{ folderId: 'f-1', name: 'Dự án', at: 1 }, undefined, { name: 'Mới', at: 1 }, null]);
  });

  it('chạy lại không đổi', () => {
    const up = migrate(v4([note('a', ['X', 'x'])]));
    expect(migrate(clone(up))).toEqual(up);
  });
});
