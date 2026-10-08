import { freezeTime, mem, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { todayISO } from '../../src/core/clock';
import { rec, replaceState, state, ui } from '../../src/core/state';
import { makeNotes } from '../../src/data/sample';
import { fresh } from '../../src/data/store';
import { render } from '../../src/router';

function open(hash: string) { history.replaceState(null, '', hash); render(); }
const own = (id: string, extra: Record<string, any> = {}) => ({ ...makeNotes()[0], id, title: 'Họp của tôi', transcript: [], enhanced: null, raw: 'vài dòng', calendar: false, ...extra });
const cal = (id: string, extra: Record<string, any> = {}) => ({ ...makeNotes()[0], id, title: 'Họp trong lịch', calendar: true, date: todayISO(), start: '09:00', end: '09:30', ...extra });

/* Khối "Hôm nay": mọi phần tử nằm giữa tiêu đề Hôm nay và tiêu đề Gần đây */
function todayBlock() {
  const col = document.querySelector('.home-grid > div')!;
  const out: Element[] = [];
  for (const el of Array.from(col.children).slice(1)) {
    if (el.classList.contains('section-gap')) break;
    out.push(el);
  }
  return out;
}
const todayHTML = () => todayBlock().map(el => el.outerHTML).join('');

beforeEach(() => {
  freezeTime(); mem.clear(); mountApp();
  replaceState(fresh()); state.settings.onboarded = true;
  Object.assign(rec, { active: false, noteId: null, fromCard: false });
  Object.assign(ui, { current: null, scroll: {}, searchQuery: '', notesFilter: 'all', notesFolder: 'all', tasksStatus: 'open' });
});
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); });

describe('Trang chủ, mục Hôm nay', () => {
  it('ghi chú tự tạo hôm nay hiện trong khối Hôm nay, không có thẻ lịch trống', () => {
    state.notes = [own('n-mine', { date: todayISO(), title: 'Ghi âm vừa xong' })] as any;
    open('#/home');
    const html = todayHTML();
    expect(html).toContain('Ghi âm vừa xong');
    expect(html).toContain('href="#/note/n-mine"');
    expect(html).not.toContain('Hôm nay lịch trống');
    expect(document.querySelector('.home-grid .list.stagger .note-row')).not.toBeNull();
    expect(document.querySelector('.hero')?.textContent).toContain('Hôm nay có 0 cuộc họp trong lịch.');
  });

  it('không có gì hôm nay thì vẫn báo lịch trống', () => {
    state.notes = [];
    open('#/home');
    const html = todayHTML();
    expect(html).toContain('Hôm nay lịch trống');
    expect(todayBlock().some(el => el.classList.contains('list'))).toBe(false);
  });

  it('có cả cuộc họp lịch và ghi chú tự tạo: timeline trước, danh sách mới nhất trước ở dưới', () => {
    state.notes = [
      cal('n-cal'),
      own('n-old', { date: todayISO(), start: '08:00', title: 'Ghi sớm' }),
      own('n-new', { date: todayISO(), start: '10:00', title: 'Ghi muộn' }),
    ] as any;
    open('#/home');
    const block = todayBlock();
    expect(block[0].classList.contains('timeline')).toBe(true);
    expect(block[0].textContent).toContain('Họp trong lịch');
    expect(block[1].classList.contains('list')).toBe(true);
    const titles = Array.from(block[1].querySelectorAll('.note-row strong')).map(s => s.textContent);
    expect(titles).toEqual(['Ghi muộn', 'Ghi sớm']);
    expect(todayHTML()).not.toContain('Hôm nay lịch trống');
    expect(document.querySelector('.hero')?.textContent).toContain('Hôm nay có 1 cuộc họp trong lịch.');
  });
});
