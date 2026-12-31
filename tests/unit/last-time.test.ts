import { freezeTime, mem, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installMedia } from './helpers/media';
import { upsertEvents } from '../../src/calendar/sync';
import { privCfg } from '../../src/config/privacy';
import { recCfg } from '../../src/config/recording';
import { rec, replaceState, state, ui } from '../../src/core/state';
import { addFromLast, lastMatching, openFromLast, sameMeeting } from '../../src/data/last-time';
import { fresh } from '../../src/data/store';
import { localSummary, sentences } from '../../src/ai/local-summary';
import { noteMarkdown } from '../../src/export';
import type { ActionItem, Note } from '../../src/data/types';
import { onChange } from '../../src/events/forms';
import { proc } from '../../src/processing';
import { media, recStart, recStop, recTogglePause } from '../../src/recording/capture';
import { listMics } from '../../src/recording/devices';
import { render } from '../../src/router';
import type { CalendarEvent } from '../../src/platform/bridge';

/* #276: việc còn mở từ lần trước. Giờ cố định 2026-10-02 13:45 (helpers/env). */
const db = vi.hoisted(() => new Map<string, Blob>());
vi.mock('../../src/data/audio-db', () => ({
  AudioDB: {
    put: async (id: string, b: Blob) => { db.set(id, b); },
    get: async (id: string) => db.get(id),
    del: async (id: string) => { db.delete(id); },
    delPrefix: async (prefix: string) => { [...db.keys()].filter(k => k.startsWith(prefix)).forEach(k => db.delete(k)); },
    clear: async () => { db.clear(); },
  },
}));

const act = (text: string, done = false, owner = 'me'): ActionItem => ({ text, owner, done });
function note(id: string, extra: Partial<Note> = {}): Note {
  return { id, title: 'Weekly sync', date: '2026-09-25', start: '14:00', end: '14:30', calendar: true, attendees: ['me', 'An', 'Bình', 'Chi'], folder: '', tags: [], template: 'general',
    duration: 0, raw: '', transcript: [], enhanced: null, ...extra } as Note;
}
const summary = (actions: ActionItem[]) => ({ summary: 'x', points: [], decisions: [], questions: [], actions });
const next = () => note('next', { date: '2026-10-02', start: '14:00' });

beforeEach(() => {
  freezeTime(); mem.clear(); db.clear(); mountApp();
  replaceState(fresh()); state.settings.onboarded = true; state.notes = [];
});
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); });

describe('sameMeeting', () => {
  it('cùng chuỗi lịch thì khớp, kể cả khi tiêu đề và người dự đã đổi', () => {
    expect(sameMeeting(next(), note('a', { series: 'ev-1', title: 'Họp tuần', attendees: ['me', 'Dung'] }))).toBe(false);
    expect(sameMeeting(note('n', { series: 'ev-1' }), note('a', { series: 'ev-1', title: 'Họp tuần', attendees: ['me', 'Dung'] }))).toBe(true);
  });
  it('cùng tiêu đề (không phân biệt dấu, hoa thường) và hơn nửa người dự trùng thì khớp', () => {
    expect(sameMeeting(next(), note('a', { title: 'WEEKLY  sync', attendees: ['me', 'an', 'Bình'] }))).toBe(true);
  });
  it('buổi trước ghi cả hai nguồn: "Người bên kia" không làm lệch phần trùng (#391)', () => {
    expect(sameMeeting(note('n', { attendees: ['me', 'An'] }), note('a', { attendees: ['me', 'An', 'spk2'], speakers: { spk2: 'Người bên kia' } }))).toBe(true);
  });
  it('cùng tiêu đề nhưng khác người dự thì không khớp', () => {
    expect(sameMeeting(next(), note('a', { attendees: ['me', 'Dung', 'Em', 'Giang'] }))).toBe(false);
    // Đúng một nửa chưa phải phần lớn
    expect(sameMeeting(note('n', { attendees: ['me', 'An', 'Bình'] }), note('a', { attendees: ['me', 'An', 'Dung'] }))).toBe(false);
  });
  it('tiêu đề khác thì không khớp, dù người dự giống hệt', () => {
    expect(sameMeeting(next(), note('a', { title: 'Sprint review' }))).toBe(false);
  });
  it('cùng tiêu đề, cả hai không có ai dự ngoài mình: khớp', () => {
    expect(sameMeeting(note('n', { attendees: ['me'] }), note('a', { attendees: ['me'] }))).toBe(true);
    expect(sameMeeting(note('n', { attendees: ['me'] }), note('a', { attendees: ['me', 'An'] }))).toBe(false);
  });
  it('tiêu đề mặc định của ghi chú mới không khớp nhau', () => {
    expect(sameMeeting(note('n', { title: 'New note', attendees: ['me'] }), note('a', { title: 'New note', attendees: ['me'] }))).toBe(false);
    expect(sameMeeting(note('n', { title: 'Ghi chú mới', attendees: ['me'] }), note('a', { title: 'Ghi chú mới', attendees: ['me'] }))).toBe(false);
  });
});

describe('lastMatching, openFromLast', () => {
  it('nhiều buổi cũ: lấy buổi gần nhất trước buổi này, không lấy chính nó hay buổi sau', () => {
    const n = next();
    const old = note('old', { date: '2026-09-18', enhanced: summary([act('Cũ')]) });
    const last = note('last', { date: '2026-09-25', enhanced: summary([act('Gửi báo giá'), act('Đã xong', true), act('Đặt phòng')]) });
    const later = note('later', { date: '2026-10-09', enhanced: summary([act('Sau')]) });
    const self = { ...n, enhanced: summary([act('Chính nó')]) } as Note;
    state.notes = [old, later, self, last];
    expect(lastMatching(self)?.id).toBe('last');
    expect(openFromLast(self)?.items.map(x => [x.action.text, x.index])).toEqual([['Gửi báo giá', 0], ['Đặt phòng', 2]]);
  });
  it('buổi gần nhất không còn việc mở thì không có gì, không lùi về buổi cũ hơn', () => {
    state.notes = [note('old', { date: '2026-09-18', enhanced: summary([act('Cũ')]) }), note('last', { enhanced: summary([act('Xong', true)]) })];
    expect(openFromLast(next())).toBeNull();
  });
  it('bỏ qua ghi chú chưa tóm tắt (lịch tạo sẵn mà không ghi)', () => {
    state.notes = [note('old', { date: '2026-09-18', enhanced: summary([act('Gửi báo giá')]) }), note('empty', { date: '2026-09-25' })];
    expect(lastMatching(next())?.id).toBe('old');
  });
  it('không có buổi khớp thì null', () => {
    state.notes = [note('a', { title: 'Khác', enhanced: summary([act('X')]) })];
    expect(openFromLast(next())).toBeNull();
  });
  it('cùng ngày, giờ sớm hơn vẫn là buổi trước', () => {
    state.notes = [note('am', { date: '2026-10-02', start: '09:00', enhanced: summary([act('Sáng')]) })];
    expect(lastMatching(next())?.id).toBe('am');
  });
});

describe('addFromLast', () => {
  it('nối mục "Từ lần trước" sau chữ đã gõ, một lần cho mỗi ghi chú', () => {
    state.notes = [note('last', { enhanced: summary([act('Gửi báo giá', false, 'An'), act('Xong', true), act('Đặt phòng')]) })];
    const n = next(); n.raw = 'Chương trình';
    const add = addFromLast(n);
    expect(n.raw).toBe('Chương trình\n\nFrom last time\n- Gửi báo giá (An)\n- Đặt phòng\n');
    expect(add).toBe(n.raw.slice('Chương trình'.length));
    expect(n.fromLast).toBe('last');
    expect(addFromLast(n)).toBe('');
    expect(n.raw.match(/From last time/g)).toHaveLength(1);
  });
  it('bản xuất đầy đủ: khối nằm trong mục My notes, không thành H2 riêng (#294)', () => {
    state.notes = [note('last', { enhanced: summary([act('Gửi báo giá'), act('Đặt phòng')]) })];
    const n = next(); n.raw = 'Chương trình'; addFromLast(n);
    const md = noteMarkdown(n);
    expect(md.match(/^## .*/gm)).toEqual(['## My notes']);
    expect(md).toContain('From last time\n- Gửi báo giá\n- Đặt phòng\n');
  });
  it('tóm tắt nhanh đọc khối: việc là chữ của việc, không kèm "[ ]" (#294)', () => {
    state.notes = [note('last', { enhanced: summary([act('Bình sẽ gửi báo giá cho khách trước thứ Sáu')]) })];
    const n = next(); addFromLast(n);
    expect(sentences(n.raw)).toEqual(['From last time', 'Bình sẽ gửi báo giá cho khách trước thứ Sáu']);
    expect(localSummary(n).actions.map(a => a.text)).toEqual(['Bình sẽ gửi báo giá cho khách trước thứ Sáu']);
  });
  it('ghi chú cũ đã có khối Markdown: giữ nguyên, không thêm lần nữa (#294)', () => {
    state.notes = [note('last', { enhanced: summary([act('A')]) })];
    const old = '## From last time\n- [ ] A\n';
    const n = { ...next(), raw: old, fromLast: 'last' } as Note;
    expect(addFromLast(n)).toBe(''); expect(n.raw).toBe(old);
  });
  it('ghi chú đã tóm tắt hoặc không có việc mở: không thêm', () => {
    state.notes = [note('last', { enhanced: summary([act('A')]) })];
    const done = { ...next(), enhanced: summary([]) } as Note;
    expect(addFromLast(done)).toBe('');
    state.notes = [note('last', { enhanced: summary([act('A', true)]) })];
    const n = next();
    expect(addFromLast(n)).toBe(''); expect(n.raw).toBe(''); expect(n.fromLast).toBeUndefined();
  });
});

describe('calendar/sync: Note.series', () => {
  const ev = (day: string): CalendarEvent => ({ id: 'ev-weekly', title: 'Weekly sync', start: new Date(`${day}T14:00`).toISOString(), end: new Date(`${day}T14:30`).toISOString(), allDay: false, calendar: 'Work', attendees: ['An'] });
  it('ghi chú tạo từ sự kiện mang id sự kiện; ghi chú cũ chưa có thì được ghi thêm', () => {
    const notes: Note[] = [];
    upsertEvents(notes, [ev('2026-10-02')], ['2026-10-02']);
    expect(notes[0].series).toBe('ev-weekly');
    delete notes[0].series; notes[0].raw = 'đã gõ';
    expect(upsertEvents(notes, [ev('2026-10-02')], ['2026-10-02'])).toBe(true);
    expect(notes[0]).toMatchObject({ series: 'ev-weekly', raw: 'đã gõ' });
  });
});

describe('Trang chủ: "Còn mở từ lần trước"', () => {
  const items = Array.from({ length: 7 }, (_, i) => act(`Việc ${i + 1}`, i === 1));
  beforeEach(() => {
    history.replaceState(null, '', '#/home');
    state.notes = [note('last', { enhanced: summary(structuredClone(items)) }), note('next', { date: '2026-10-02', start: '15:00', end: '15:30' })];
  });
  const box = () => document.querySelector('.home-hero .last-open');
  it('hiện tối đa 3 việc còn mở, người làm, link tới ghi chú cũ', () => {
    render();
    expect(box()?.querySelector('h2')?.textContent).toBe('Still open from last time');
    expect([...box()!.querySelectorAll('.check-text-main')].map(x => x.textContent)).toEqual(['Việc 1', 'Việc 3', 'Việc 4']);
    expect(box()!.querySelector('h2 a')?.getAttribute('href')).toBe('#/note/last');
    expect(box()!.querySelector('.hero-link')?.textContent).toBe('+ 3 more tasks');
    expect(box()!.querySelector('small')?.textContent).toBe('You');
  });
  it('tích ở Trang chủ: việc trong ghi chú cũ xong, ô cùng việc ở Việc còn mở cũng được tích', () => {
    render();
    const cb = box()!.querySelector<HTMLInputElement>('input[data-index="0"]')!;
    cb.checked = true; onChange({ target: cb });
    expect(state.notes[0].enhanced!.actions[0].done).toBe(true);
    expect(box()?.querySelector('h2')?.textContent).toBe('Still open from last time');
    const twin = document.querySelector<HTMLInputElement>('.home-side input[data-note="last"][data-index="0"]')!;
    expect(twin.checked).toBe(true);
    expect(twin.closest('.check')?.classList.contains('is-done')).toBe(true);
  });
  it('việc vừa tích còn trong cả hai danh sách khi màn vẽ lại, focus ở nguyên ô đó; rời Trang chủ rồi về thì hết', () => {
    render(); const cb = box()!.querySelector<HTMLInputElement>('input[data-index="0"]')!; cb.focus(); cb.checked = true; onChange({ target: cb });
    render(); expect(document.activeElement).toBe(cb); expect(cb.checked).toBe(true); expect(box()!.contains(cb)).toBe(true);
    expect(document.querySelector<HTMLInputElement>('.home-side input[data-note="last"][data-index="0"]')?.checked).toBe(true);
    history.replaceState(null, '', '#/tasks'); render(); history.replaceState(null, '', '#/home'); render();
    expect(document.querySelector('#view input[data-note="last"][data-index="0"]')).toBeNull();
  });
  it('hai việc trùng chữ trong một ghi chú: tích việc này, việc kia đã xong từ trước không hiện lại', () => {
    state.notes[0].enhanced = summary([act('Gửi báo giá'), act('Gửi báo giá', true), act('Việc khác')]); render();
    const shown = () => [...document.querySelectorAll<HTMLInputElement>('.home-side input')].map(x => [x.dataset.index, x.checked]); expect(shown()).toEqual([['0', false], ['2', false]]);
    const cb = document.querySelector<HTMLInputElement>('.home-side input[data-index="0"]')!; cb.checked = true; onChange({ target: cb }); render(); expect(shown()).toEqual([['0', true], ['2', false]]);
  });
  it('không có buổi trước khớp: không có khối', () => {
    state.notes[0].title = 'Khác'; render();
    expect(document.querySelector('.home-hero')).not.toBeNull();
    expect(box()).toBeNull();
  });
  it('buổi trước không còn việc mở: không có khối', () => {
    state.notes[0].enhanced!.actions.forEach(a => { a.done = true; }); render();
    expect(box()).toBeNull();
  });
});

describe('Bắt đầu ghi: thêm "Từ lần trước" vào ghi chú mới', () => {
  beforeEach(async () => {
    privCfg().persistAsked = true; recCfg().countdown = false; state.settings.autoEnhance = false;
    Object.assign(rec, { active: false, paused: false, noteId: null, seconds: 0, mode: null, fromCard: false });
    Object.assign(media, { stream: null, display: null, recorder: null, chunks: [], ctx: null, analyser: null });
    Object.assign(proc, { noteId: null, stage: '', detail: '' });
    ui.noteTab = 'mine';
    installMedia({ 'default': 0.05 }); await listMics();
    state.notes = [note('last', { enhanced: summary([act('Gửi báo giá'), act('Đặt phòng')]) }), note('next', { date: '2026-10-02', start: '13:40', end: '14:30' })];
  });
  const heads = (s: string) => (s.match(/From last time/g) || []).length;
  it('một lần: tạm dừng, tiếp tục, dừng rồi ghi lại không thêm lần nữa; ô ghi chú đang mở có đúng chữ', async () => {
    history.replaceState(null, '', '#/note/next'); render();
    const area = document.querySelector<HTMLTextAreaElement>('#notes-area')!;
    area.value = 'Chương trình'; state.notes[1].raw = 'Chương trình';
    await recStart('next', { sample: true, confirmed: true });
    const n = state.notes[1];
    expect(rec.active).toBe(true);
    expect(n.raw).toBe('Chương trình\n\nFrom last time\n- Gửi báo giá\n- Đặt phòng\n');
    expect(document.querySelector<HTMLTextAreaElement>('#notes-area')!.value).toBe(n.raw);
    recTogglePause(); recTogglePause();
    await vi.advanceTimersByTimeAsync(3000);
    recStop('user', { silentReview: true }); await vi.advanceTimersByTimeAsync(10);
    await recStart('next', { sample: true, confirmed: true });
    expect(heads(n.raw)).toBe(1);
    expect(n.fromLast).toBe('last');
  });
  it('ô ghi chú đang có focus (đang gõ): chữ trong ô và trong ghi chú giống nhau sau khi vẽ lại', async () => {
    history.replaceState(null, '', '#/note/next'); render();
    const area = document.querySelector<HTMLTextAreaElement>('#notes-area')!;
    area.focus(); area.value = 'Đang gõ'; state.notes[1].raw = 'Đang gõ'; area.setSelectionRange(3, 3);
    await recStart('next', { sample: true, confirmed: true });
    const now = document.querySelector<HTMLTextAreaElement>('#notes-area')!;
    expect(now.value).toBe(state.notes[1].raw);
    expect(heads(now.value)).toBe(1);
    expect(now.selectionStart).toBe(3);
  });
});
