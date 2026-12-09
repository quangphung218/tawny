import { freezeTime, mem, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rec, replaceState, state, ui } from '../../src/core/state';
import { noteById, noteSearchText } from '../../src/data/query';
import { makeNotes } from '../../src/data/sample';
import { fresh } from '../../src/data/store';
import { pal, paletteItems, paletteListHtml } from '../../src/overlays/palette';
import { renderNotes } from '../../src/screens/notes';

function notesHtml(q: string) { ui.searchQuery = q; const box = document.createElement('div'); box.innerHTML = renderNotes(); return box; }
const titles = (box: HTMLElement) => [...box.querySelectorAll('.list')].map(l => l.textContent ?? '').join('\n');

beforeEach(() => {
  freezeTime(); mem.clear(); mountApp();
  replaceState(fresh()); state.settings.onboarded = true; state.notes = makeNotes();
  Object.assign(rec, { active: false, noteId: null, fromCard: false });
  Object.assign(ui, { current: null, scroll: {}, searchQuery: '', notesFilter: 'all', notesFolder: 'all', tasksStatus: 'open' });
});
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); });

describe('noteSearchText', () => {
  it('gộp lời thoại, tóm tắt, việc cần làm và viết thường', () => {
    const minh = noteSearchText(noteById('n-1on1-minh'));
    expect(minh).toContain('two hours a day');
    expect(minh).toContain('1:1 with ben');
    const withSummary = state.notes.find(n => n.enhanced && n.enhanced.actions.length && n.enhanced.decisions.length)!;
    const text = noteSearchText(withSummary);
    expect(text).toContain(withSummary.enhanced.actions[0].text.toLowerCase());
    expect(text).toContain(withSummary.enhanced.decisions[0].toLowerCase());
    expect(text).toContain(withSummary.enhanced.points[0].toLowerCase());
  });
});

describe('Ô tìm ở màn Ghi chú', () => {
  it('tìm được câu trong lời thoại', () => {
    const box = notesHtml('Two hours a day');
    expect(titles(box)).toContain('1:1 with Ben');
    expect(box.querySelector('.empty')).toBeNull();
  });

  it('từ khoá không có thì báo Không tìm thấy', () => {
    const box = notesHtml('xyz không tồn tại 123');
    expect(box.querySelector('.list')).toBeNull();
    expect(box.querySelector('.empty h2')?.textContent).toBe('No notes found');
  });
});

describe('Bảng lệnh ⌘K', () => {
  it('tìm được ghi chú theo lời thoại', () => {
    const items = paletteItems('two hours').filter(i => i.group === 'Notes');
    expect(items.map(i => i.title)).toContain('1:1 with Ben');
  });

  it('giữ số kết quả tối đa', () => {
    expect(paletteItems('').filter(i => i.group === 'Notes').length).toBeLessThanOrEqual(4);
    expect(paletteItems('a').filter(i => i.group === 'Notes').length).toBeLessThanOrEqual(6);
  });

  it('từ khoá không có thì không ra ghi chú, việc hay lệnh nào: chỉ còn hàng Hỏi Tawny (#188) và câu Không có kết quả', () => {
    Object.assign(pal, { q: 'xyz không tồn tại 123', idx: 0, items: paletteItems('xyz không tồn tại 123') });
    expect(pal.items.map(i => i.title)).toEqual(['Ask Tawny: xyz không tồn tại 123']);
    const html = paletteListHtml();
    expect(html).toContain('No results for');
    expect(html.indexOf('Ask Tawny')).toBeLessThan(html.indexOf('No results for'));
  });
});
