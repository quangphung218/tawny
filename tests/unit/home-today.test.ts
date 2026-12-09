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

/* Khối "Hôm nay" (#188): section đầu của cột chính, bỏ tiêu đề */
function todayBlock() {
  const sec = document.querySelector('.home-main > section[aria-labelledby="today-title"]')!;
  return Array.from(sec.children).slice(1);
}
const todayHTML = () => todayBlock().map(el => el.outerHTML).join('');
const rowOf = (id: string) => Array.from(document.querySelectorAll<HTMLAnchorElement>('.today-list .today-row')).filter(a => a.getAttribute('href') === `#/note/${id}`);
const strip = () => document.querySelector<HTMLElement>('#view .next-strip');
/** Số nút kiểu nút chính trong nội dung màn (không tính thanh bên, của #189) */
const primaries = () => document.querySelectorAll('#view .btn-primary').length;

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
    expect(rowOf('n-mine')).toHaveLength(1);
    // Không có cuộc họp lịch: không có số cuộc họp, không có dải Cuộc họp tiếp theo
    expect(document.querySelector('.home-count')).toBeNull();
    expect(strip()).toBeNull();
  });

  it('không có gì hôm nay thì vẫn báo lịch trống', () => {
    state.notes = [];
    open('#/home');
    const html = todayHTML();
    expect(html).toContain('Nothing on your calendar today');
    expect(document.querySelector('.today-list')).toBeNull();
  });

  it('có cả cuộc họp lịch và ghi chú tự tạo: dòng lịch trước, ghi chú tự ghi mới nhất trước, cùng một danh sách', () => {
    state.notes = [
      cal('n-cal', { start: '15:00', end: '15:30' }),
      own('n-old', { date: todayISO(), start: '08:00', title: 'Ghi sớm' }),
      own('n-new', { date: todayISO(), start: '10:00', title: 'Ghi muộn' }),
    ] as any;
    open('#/home');
    const block = todayBlock();
    expect(block.length).toBe(1);
    expect(block[0].classList.contains('today-list')).toBe(true);
    const titles = Array.from(block[0].querySelectorAll('.today-row strong')).map(s => s.textContent);
    expect(titles).toEqual(['Họp trong lịch', 'Ghi muộn', 'Ghi sớm']);
    expect(todayHTML()).not.toContain('Nothing on your calendar today');
    expect(document.querySelector('.home-count')?.textContent).toBe('1 meeting');
  });

  it('ghi chú tự ghi có lời thoại, chưa tóm tắt: dòng có giờ, nhãn Chưa tóm tắt, thời lượng; cả dòng mở ghi chú', () => {
    state.notes = [own('n-tr', { date: todayISO(), start: '10:15', duration: 12, raw: '', transcript: [['me', 'xin chào', 0]] })] as any;
    open('#/home');
    const rows = rowOf('n-tr');
    expect(rows.length).toBe(1);
    expect(rows[0].querySelector('.today-time')?.textContent).toBe('10:15');
    expect(rows[0].querySelector('.badge.badge-raw')?.textContent).toBe('Not summarized');
    expect(rows[0].querySelector('.today-meta')?.textContent).toBe('12 min');
    expect(document.querySelectorAll('.home-grid a[href="#/note/n-tr"]').length).toBe(1);
  });

  it('ghi chú tự ghi đã tóm tắt: nhãn Đã tóm tắt và số việc, không lặp ở Gần đây', () => {
    const done = makeNotes().find(n => n.enhanced)!;
    state.notes = [own('n-done', { date: todayISO(), duration: 0, enhanced: done.enhanced })] as any;
    open('#/home');
    const rows = rowOf('n-done');
    expect(rows.length).toBe(1);
    expect(rows[0].querySelector('.badge.badge-done')).not.toBeNull();
    expect(rows[0].querySelector('.today-meta')?.textContent).toBe(`${done.enhanced!.actions.length} tasks`);
    expect(document.querySelectorAll('.home-grid a[href="#/note/n-done"]').length).toBe(1);
  });

  it('ghi chú tự ghi trống thì nhãn Trống; đang ghi đúng ghi chú đó thì nhãn Đang ghi, không còn Trống', () => {
    state.notes = [
      own('n-empty', { date: todayISO(), start: '11:00', raw: '' }),
      own('n-live', { date: todayISO(), start: '11:30', raw: '' }),
    ] as any;
    Object.assign(rec, { active: true, noteId: 'n-live' });
    open('#/home');
    expect(rowOf('n-empty')[0].querySelector('.badge')?.textContent).toBe('Empty');
    const live = rowOf('n-live')[0];
    const badge = live.querySelector('.badge')!;
    expect(badge.classList.contains('badge-live')).toBe(true);
    expect(badge.textContent).toBe('Recording');
    expect(live.classList.contains('is-live')).toBe(true);
    expect(live.textContent).not.toContain('Empty');
  });

  it('ghi chú tự ghi chỉ có file ghi âm: nhãn Chưa tóm tắt', () => {
    state.notes = [own('n-audio', { date: todayISO(), start: '12:00', raw: '', audio: { id: 'a-1', mime: 'audio/webm', size: 2048, duration: 30, createdAt: Date.now() } })] as any;
    open('#/home');
    const badge = rowOf('n-audio')[0].querySelector('.badge')!;
    expect(badge.classList.contains('badge-raw')).toBe(true);
    expect(badge.textContent).toBe('Not summarized');
  });

  it('Gần đây có link "N chưa tóm tắt" thay cho nút Tóm tắt N cuộc họp còn dở ở đầu màn', () => {
    open('#/home');
    const raw = state.notes.filter(n => !n.enhanced && (n.raw.trim() || n.transcript.length)).length;
    expect(raw).toBeGreaterThan(0);
    const link = document.querySelector<HTMLElement>('section[aria-labelledby="recent-title"] [data-action="go-raw"]')!;
    expect(link.textContent).toBe(`${raw} not summarized`);
    expect(link.classList.contains('btn')).toBe(false);
    expect(document.querySelector('.home-head [data-action="go-raw"]')).toBeNull();
  });
});

/* #188 + #168: giờ đông cứng 13:45. Dải "Cuộc họp tiếp theo" theo trạng thái × đang ghi cuộc khác. Màn luôn có đúng một nút chính. */
describe('Trang chủ, dải Cuộc họp tiếp theo', () => {
  afterEach(() => setLocale('en'));

  it('meetingStatus: đã qua giờ bắt đầu, chưa tới giờ kết thúc thì ongoing; đúng giờ bắt đầu cũng ongoing', () => {
    expect(meetingStatus(cal('a', { start: '13:33', end: '14:15' }))).toBe('ongoing');
    expect(meetingStatus(cal('b', { start: '13:45', end: '14:15' }))).toBe('ongoing');
    expect(meetingStatus(cal('c', { start: '13:55', end: '14:15' }))).toBe('soon');
    expect(meetingStatus(cal('d', { start: '13:00', end: '13:45', enhanced: null }))).toBe('raw');
    Object.assign(rec, { active: true, noteId: 'a' });
    expect(meetingStatus(cal('a', { start: '13:33', end: '14:15' }))).toBe('live');
  });

  const CASES: { name: string; notes: () => any[]; rec?: string; when: string | null; cta: string | null; href?: string; disabled?: boolean }[] = [
    { name: 'không còn cuộc họp nào (đã qua hết)', notes: () => [cal('n-past', { start: '09:00', end: '09:30', enhanced: null })], when: null, cta: null },
    { name: 'later', notes: () => [cal('n-later', { start: '16:00', end: '16:30' })], when: 'Next meeting · 16:00', cta: 'Prepare notes', href: '#/note/n-later' },
    { name: 'soon', notes: () => [cal('n-soon', { start: '13:55', end: '14:30', enhanced: null })], when: 'Next meeting · 13:55 · in 10 min', cta: 'Record', href: '#/note/n-soon?rec=1' },
    { name: 'ongoing (#168)', notes: () => [cal('n-on', { start: '13:33', end: '14:15', enhanced: null })], when: 'Started 12 min ago · 13:33', cta: 'Record', href: '#/note/n-on?rec=1' },
    { name: 'live', notes: () => [cal('n-live', { start: '13:33', end: '14:15', enhanced: null }), cal('n-later', { start: '16:00', end: '16:30' })], rec: 'n-live', when: 'Recording · 13:33', cta: 'Back to recording', href: '#/note/n-live' },
    { name: 'later, đang ghi cuộc khác', notes: () => [cal('n-later', { start: '16:00', end: '16:30' }), own('n-x', { date: todayISO() })], rec: 'n-x', when: 'Next meeting · 16:00', cta: 'Prepare notes', href: '#/note/n-later', disabled: false },
    { name: 'soon, đang ghi cuộc khác', notes: () => [cal('n-soon', { start: '13:55', end: '14:30', enhanced: null }), own('n-x', { date: todayISO() })], rec: 'n-x', when: 'Next meeting · 13:55 · in 10 min', cta: 'Record', href: '#/note/n-soon?rec=1', disabled: true },
    { name: 'ongoing, đang ghi cuộc khác', notes: () => [cal('n-on', { start: '13:33', end: '14:15', enhanced: null }), own('n-x', { date: todayISO() })], rec: 'n-x', when: 'Started 12 min ago · 13:33', cta: 'Record', href: '#/note/n-on?rec=1', disabled: true },
  ];
  for (const c of CASES) {
    it(`${c.name}: chữ thời gian, nút phụ đúng, đúng một nút chính trên màn`, () => {
      state.notes = c.notes() as any;
      if (c.rec) Object.assign(rec, { active: true, noteId: c.rec });
      open('#/home');
      expect(primaries()).toBe(1);
      const recNow = document.querySelector('.home-head [data-action="new-rec"]')!;
      expect(recNow.classList.contains('btn-primary')).toBe(true);
      expect(recNow.getAttribute('aria-disabled')).toBe(c.rec ? 'true' : null);
      if (!c.when) { expect(strip()).toBeNull(); return; }
      const s = strip()!;
      expect(s.querySelector('.next-when')?.textContent).toBe(c.when);
      expect(s.textContent).not.toMatch(/-\d/);
      const btn = s.querySelector<HTMLAnchorElement>('a.btn')!;
      expect(btn.textContent).toContain(c.cta);
      expect(btn.getAttribute('href')).toBe(c.href);
      expect(btn.classList.contains('btn-primary')).toBe(false);
      if (c.disabled !== undefined) expect(btn.getAttribute('aria-disabled')).toBe(c.disabled ? 'true' : null);
    });
  }

  it('dòng của cuộc họp tiếp theo được tô; cuộc chưa tới giờ khác ghi "Not started"', () => {
    state.notes = [cal('n-a', { start: '16:00', end: '16:30' }), cal('n-b', { start: '17:00', end: '17:30' })] as any;
    open('#/home');
    expect(rowOf('n-a')[0].classList.contains('is-next')).toBe(true);
    expect(rowOf('n-a')[0].querySelector('.badge')?.textContent).toBe('In 135 min');
    expect(rowOf('n-b')[0].classList.contains('is-next')).toBe(false);
    expect(rowOf('n-b')[0].querySelector('.badge')?.textContent).toBe('Not started');
  });

  it('tiếng Việt: "Bắt đầu 12 phút trước" và nhãn Đang diễn ra; đúng giờ bắt đầu thì "Vừa bắt đầu"', () => {
    setLocale('vi');
    state.notes = [cal('n-on', { start: '13:33', end: '14:15', enhanced: null })] as any;
    open('#/home');
    expect(strip()!.querySelector('.next-when')?.textContent).toBe('Bắt đầu 12 phút trước · 13:33');
    expect(rowOf('n-on')[0].querySelector('.badge')?.textContent).toBe('Đang diễn ra');
    state.notes = [cal('n-now', { start: '13:45', end: '14:30', enhanced: null })] as any;
    open('#/home');
    expect(strip()!.querySelector('.next-when')?.textContent).toBe('Vừa bắt đầu · 13:45');
    expect(strip()!.querySelector('a.btn')?.textContent).toContain('Ghi âm');
  });

  it('sắp bắt đầu: dòng đếm ngược số dương, nhãn Starting soon', () => {
    state.notes = [cal('n-soon', { start: '13:55', end: '14:30', enhanced: null })] as any;
    open('#/home');
    expect(rowOf('n-soon')[0].querySelector('.today-meta')?.textContent).toBe('in 10 min');
    expect(rowOf('n-soon')[0].querySelector('.badge')?.textContent).toBe('Starting soon');
  });
});

describe('Trang chủ: đã bỏ thẻ số liệu, Mẹo nhanh, khung Hỏi (#188)', () => {
  it('không còn .stats, .tip-card, #ask-box, hero mascot; có dòng gợi ý hỏi qua ⌘K', () => {
    open('#/home');
    for (const sel of ['.stats', '.stat-card', '.tip-card', '#ask-box', '.hero', '.hero .mascot']) expect(document.querySelector('#view ' + sel), sel).toBeNull();
    expect(document.querySelector('.home-ask-hint')?.textContent).toContain('Ask about your meetings: press');
    expect(primaries()).toBe(1);
  });
});
