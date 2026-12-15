import { mem, mountApp } from './helpers/env';
import { beforeEach, describe, expect, it } from 'vitest';
import { toEnhanced } from '../../src/ai/summary';
import { replaceState, state } from '../../src/core/state';
import { blankNote } from '../../src/data/query';
import { fresh } from '../../src/data/store';

/* Người làm của một việc: so tên trong câu trả lời của model với người dự theo từ trọn vẹn */
beforeEach(() => { mem.clear(); mountApp(); replaceState(fresh()); });
const ownerOf = (name: string, people: string[], me: string) => {
  state.settings.name = me; const n: any = blankNote('Họp'); n.attendees = ['me', ...people];
  return toEnhanced({ viec_can_lam: [{ viec: 'A', nguoi: name }] }, n).actions[0].owner;
};

describe('người làm của việc', () => {
  it.each([
    // en
    ['James', '', ['James Reed'], 'James Reed'], ['Carmen', '', ['Carmen'], 'Carmen'], ['Anna', 'Quang', ['Ann', 'Anna'], 'Anna'],
    ['Ben', 'Quang', ['Ben Carter'], 'Ben Carter'], ['Mr. Carter', 'Quang', ['Ben Carter'], 'Ben Carter'], ['Me', '', ['James'], 'me'], ['I', 'Quang', ['Minh'], 'me'],
    // vi
    ['Minh', 'Quang', ['Trần Minh'], 'Trần Minh'], ['anh Minh', 'Quang', ['Trần Minh'], 'Trần Minh'], ['anh Minh', 'Tuấn Anh', ['Trần Minh'], 'Trần Minh'], ['anh Minh', 'Quang', ['Lan Anh', 'Trần Minh'], 'Trần Minh'], ['TRẦN MINH', 'Quang', ['Trần Minh'], 'Trần Minh'],
    ['Hoàng', 'Hoà', ['Lê Hoàng'], 'Lê Hoàng'], ['Thanh An', 'An', ['Thanh An'], 'Thanh An'], ['Trần Minh', 'Quang Minh', ['Trần Minh'], 'Trần Minh'],
    ['Trần Minh'.normalize('NFD'), 'Quang', ['Trần Minh'], 'Trần Minh'],
    // Không khớp ai: về người dùng như trước
    ['Lan', 'Quang', ['Phương Lanh'], 'me'], ['Tom', 'Quang', ['Ben Carter'], 'me'], ['?', 'Quang', ['Ben Carter'], 'me'], ['', 'Quang', ['Ben Carter'], 'me'],
  ])('"%s", người dùng "%s", người dự %j: %s', (name, me, people, want) => { expect(ownerOf(name, people, me)).toBe(want); });
  it('không có tên: về người dùng dù người khác đứng đầu danh sách', () => {
    const n: any = blankNote('Họp'); n.attendees = ['Ben Carter', 'me'];
    expect(toEnhanced({ viec_can_lam: [{ viec: 'A', nguoi: '' }, { viec: 'B', nguoi: '?' }] }, n).actions.map((a: any) => a.owner)).toEqual(['me', 'me']);
  });
});
