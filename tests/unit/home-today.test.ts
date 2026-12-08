import { freezeTime, mem, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { todayISO } from '../../src/core/clock';
import { rec, replaceState, state, ui } from '../../src/core/state';
import { makeNotes } from '../../src/data/sample';
import { fresh } from '../../src/data/store';
import { render } from '../../src/router';
import { meetingStatus } from '../../src/data/query';
import { setLocale } from '../../src/i18n';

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
    expect(html).not.toContain('Nothing on your calendar today');
    expect(document.querySelector('.home-grid .timeline .meeting-card a[href="#/note/n-mine"]')).not.toBeNull();
    expect(document.querySelector('.hero')?.textContent).toContain('No meetings on your calendar today.');
  });

  it('không có gì hôm nay thì vẫn báo lịch trống', () => {
    state.notes = [];
    open('#/home');
    const html = todayHTML();
    expect(html).toContain('Nothing on your calendar today');
    expect(todayBlock().some(el => el.classList.contains('list'))).toBe(false);
  });

  it('có cả cuộc họp lịch và ghi chú tự tạo: thẻ lịch trước, ghi chú tự ghi mới nhất trước, cùng timeline', () => {
    state.notes = [
      cal('n-cal'),
      own('n-old', { date: todayISO(), start: '08:00', title: 'Ghi sớm' }),
      own('n-new', { date: todayISO(), start: '10:00', title: 'Ghi muộn' }),
    ] as any;
    open('#/home');
    const block = todayBlock();
    expect(block.length).toBe(1);
    expect(block[0].classList.contains('timeline')).toBe(true);
    const titles = Array.from(block[0].querySelectorAll('.meeting-card h3')).map(s => s.textContent);
    expect(titles).toEqual(['Họp trong lịch', 'Ghi muộn', 'Ghi sớm']);
    expect(todayHTML()).not.toContain('Nothing on your calendar today');
    expect(document.querySelector('.hero')?.textContent).toContain('1 meeting on your calendar today.');
  });

  const cardOf = (id: string) => Array.from(document.querySelectorAll('.timeline .meeting-card')).filter(c => c.querySelector(`a[href="#/note/${id}"]`));

  it('ghi chú tự ghi có lời thoại, chưa tóm tắt: nút Tóm tắt cuộc họp trỏ tới ghi chú', () => {
    state.notes = [own('n-tr', { date: todayISO(), start: '10:15', duration: 12, raw: '', transcript: [['me', 'xin chào', 0]] })] as any;
    open('#/home');
    const cards = cardOf('n-tr');
    expect(cards.length).toBe(1);
    const btn = cards[0].querySelector('a.btn.btn-sm.btn-accent')!;
    expect(btn.getAttribute('href')).toBe('#/note/n-tr');
    expect(btn.textContent).toContain('Summarize meeting');
    expect(cards[0].querySelector('.meeting-time strong')?.textContent).toBe('10:15');
    expect(cards[0].querySelector('.meeting-time span')?.textContent).toBe('12 min');
    expect(document.querySelectorAll('.home-grid a[href="#/note/n-tr"]').length).toBe(1);
  });

  it('ghi chú tự ghi đã tóm tắt: nút Xem ghi chú, không lặp ở Gần đây', () => {
    const done = makeNotes().find(n => n.enhanced)!;
    state.notes = [own('n-done', { date: todayISO(), duration: 0, enhanced: done.enhanced })] as any;
    open('#/home');
    const cards = cardOf('n-done');
    expect(cards.length).toBe(1);
    const btn = cards[0].querySelector('a.btn.btn-sm')!;
    expect(btn.textContent).toContain('View note');
    expect(btn.classList.contains('btn-accent')).toBe(false);
    expect(cards[0].textContent).not.toContain('Summarize meeting');
    expect(cards[0].querySelector('.meeting-time span')?.textContent).toBe('');
    expect(document.querySelectorAll('.home-grid a[href="#/note/n-done"]').length).toBe(1);
  });

  it('ghi chú tự ghi trống thì Mở ghi chú; đang ghi đúng ghi chú đó thì Quay lại ghi', () => {
    state.notes = [
      own('n-empty', { date: todayISO(), start: '11:00', raw: '' }),
      own('n-live', { date: todayISO(), start: '11:30', raw: '' }),
    ] as any;
    Object.assign(rec, { active: true, noteId: 'n-live' });
    open('#/home');
    expect(cardOf('n-empty')[0].textContent).toContain('Open note');
    expect(cardOf('n-live')[0].textContent).toContain('Back to recording');
  });

  it('ghi chú tự ghi đang ghi: nhãn Đang ghi khớp nút Quay lại ghi, không còn nhãn Trống', () => {
    state.notes = [own('n-live', { date: todayISO(), start: '11:30', raw: '' })] as any;
    Object.assign(rec, { active: true, noteId: 'n-live' });
    open('#/home');
    const card = cardOf('n-live')[0];
    expect(card.querySelector('a.btn.btn-primary')?.textContent).toContain('Back to recording');
    const badge = card.querySelector('.badge')!;
    expect(badge.classList.contains('badge-live')).toBe(true);
    expect(badge.textContent).toBe('Recording');
    expect(card.textContent).not.toContain('Empty');
  });

  it('ghi chú tự ghi chỉ có file ghi âm: nhãn Chưa tóm tắt khớp nút Tóm tắt cuộc họp', () => {
    state.notes = [own('n-audio', { date: todayISO(), start: '12:00', raw: '', audio: { id: 'a-1', mime: 'audio/webm', size: 2048, duration: 30, createdAt: Date.now() } })] as any;
    open('#/home');
    const card = cardOf('n-audio')[0];
    expect(card.querySelector('a.btn.btn-accent')?.textContent).toContain('Summarize meeting');
    const badge = card.querySelector('.badge')!;
    expect(badge.classList.contains('badge-raw')).toBe(true);
    expect(badge.textContent).toBe('Not summarized');
    expect(card.textContent).not.toContain('Empty');
  });
});

/* #168: giờ đông cứng 13:45. Cuộc họp đã bắt đầu, chưa kết thúc, chưa ghi thì "Đang diễn ra", không đếm ngược số âm. */
describe('Trang chủ, cuộc họp đang diễn ra (#168)', () => {
  const cardOf = (id: string) => Array.from(document.querySelectorAll('.timeline .meeting-card')).find(c => c.querySelector(`a[href^="#/note/${id}"]`))!;
  afterEach(() => setLocale('en'));

  it('meetingStatus: đã qua giờ bắt đầu, chưa tới giờ kết thúc thì ongoing; đúng giờ bắt đầu cũng ongoing', () => {
    expect(meetingStatus(cal('a', { start: '13:33', end: '14:15' }))).toBe('ongoing');
    expect(meetingStatus(cal('b', { start: '13:45', end: '14:15' }))).toBe('ongoing');
    expect(meetingStatus(cal('c', { start: '13:55', end: '14:15' }))).toBe('soon');
    expect(meetingStatus(cal('d', { start: '13:00', end: '13:45', enhanced: null }))).toBe('raw');
    Object.assign(rec, { active: true, noteId: 'a' });
    expect(meetingStatus(cal('a', { start: '13:33', end: '14:15' }))).toBe('live');
  });

  it('thẻ đang diễn ra: "started 12 min ago", nhãn In progress, vẫn có nút Record; không còn số âm', () => {
    state.notes = [cal('n-on', { start: '13:33', end: '14:15', enhanced: null })] as any;
    open('#/home');
    const card = cardOf('n-on');
    expect(card.querySelector('.meeting-time span')?.textContent).toBe('started 12 min ago');
    const badge = card.querySelector('.badge')!;
    expect(badge.textContent).toBe('In progress');
    expect(badge.classList.contains('badge-soon')).toBe(false);
    expect(card.querySelector('a.btn-primary')?.getAttribute('href')).toBe('#/note/n-on?rec=1');
    expect(card.textContent).not.toMatch(/-\d/);
    expect(card.textContent).not.toContain('Starting soon');
  });

  it('tiếng Việt: "bắt đầu 12 phút trước" và nhãn Đang diễn ra; đúng giờ bắt đầu thì "vừa bắt đầu"', () => {
    setLocale('vi');
    state.notes = [cal('n-on', { start: '13:33', end: '14:15', enhanced: null }), cal('n-now', { start: '13:45', end: '14:30', enhanced: null })] as any;
    open('#/home');
    expect(cardOf('n-on').querySelector('.meeting-time span')?.textContent).toBe('bắt đầu 12 phút trước');
    expect(cardOf('n-on').querySelector('.badge')?.textContent).toBe('Đang diễn ra');
    expect(cardOf('n-now').querySelector('.meeting-time span')?.textContent).toBe('vừa bắt đầu');
    expect(document.querySelector('.timeline')?.textContent).not.toContain('còn -');
  });

  it('sắp bắt đầu vẫn đếm ngược số dương', () => {
    state.notes = [cal('n-soon', { start: '13:55', end: '14:30', enhanced: null })] as any;
    open('#/home');
    expect(cardOf('n-soon').querySelector('.meeting-time span')?.textContent).toBe('in 10 min');
    expect(cardOf('n-soon').querySelector('.badge')?.textContent).toBe('Starting soon');
  });
});
