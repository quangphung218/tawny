import { freezeTime, mem, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { todayISO } from '../../src/core/clock';
import { rec, replaceState, state, ui } from '../../src/core/state';
import { makeNotes } from '../../src/data/sample';
import { fresh } from '../../src/data/store';
import { setWindowShown } from '../../src/desktop/window-shown';
import { render } from '../../src/router';
import { type Box, type DayItem, dayRange, dayStats, drawDay, labels, layout, MIN_W, owlAt } from '../../src/screens/home-day';

const item = (from: number, to: number, long = false): DayItem => ({ id: String(from), from, to, long });
const apart = (b: Box[]) => b.every((x, i) => !i || x.x >= b[i - 1]!.x + b[i - 1]!.w);

describe('đường chấm: phép tính', () => {
  it('08:30 tới 18:00; cuộc họp ngoài giờ thì nới tới mốc 30 phút; ca trực từ 24 giờ không nới', () => {
    expect(dayRange([])).toEqual({ from: 510, to: 1080 });
    expect(dayRange([item(500, 530), item(1100, 1125)])).toEqual({ from: 480, to: 1140 });
    expect(dayRange([item(0, 1440, true)])).toEqual({ from: 510, to: 1080 });
    expect(dayRange([item(0, 60), item(1410, 1440)])).toEqual({ from: 0, to: 1440 });
  });
  it('mục nằm đúng giờ, rộng theo số phút, không hẹp hơn MIN_W', () => {
    const r = { from: 510, to: 1080 }; const [a, b] = layout([item(540, 555), item(630, 675)], r, 570);
    expect(a).toEqual({ x: 30, w: MIN_W }); expect(b).toEqual({ x: 120, w: 45 });
  });
  it('mục cùng giờ, mục ở mép phải, ngày rất đông: không đè nhau, không ra ngoài', () => {
    const r = { from: 510, to: 1080 };
    for (const [items, w] of [[[item(600, 660), item(600, 660), item(610, 640)], 328], [[item(1060, 1080), item(1070, 1080), item(1075, 1080)], 328], [Array.from({ length: 20 }, (_, i) => item(540 + i * 5, 600 + i * 5)), 328]] as [DayItem[], number][]) {
      const b = layout(items, r, w); expect(apart(b)).toBe(true); expect(b[0]!.x).toBeGreaterThanOrEqual(0); expect(b.at(-1)!.x + b.at(-1)!.w).toBeLessThanOrEqual(w + 0.01); expect(b.every(x => x.w > 0)).toBe(true);
    }
  });
  it('nhãn giờ không chồng nhau; cuộc họp kế tiếp luôn có nhãn', () => {
    const boxes = [0, 28, 56, 84].map(x => ({ x, w: 24 })); const l = labels(boxes, 300, 1);
    expect(l[1]).toBe(40); expect(l[0]).toBeNull(); expect(l[2]).toBeNull(); expect(l[3]).toBe(96);
    expect(labels([{ x: 0, w: 24 }], 300)[0]).toBe(20);
  });
  it('cú: ở giờ hiện tại; cạnh trái cuộc họp sắp tới; dời khỏi cuộc họp; hết chỗ thì đứng lên trên', () => {
    expect(owlAt([], 900, 100, 450)).toEqual({ x: 400, raised: false });
    expect(owlAt([{ x: 500, w: 60 }], 900, 100, 300, 0)).toEqual({ x: 398, raised: false });
    expect(owlAt([{ x: 430, w: 60 }], 900, 100, 450)).toEqual({ x: 330, raised: false });
    expect(owlAt(Array.from({ length: 30 }, (_, i) => ({ x: i * 30, w: 26 })), 900, 100, 450)).toEqual({ x: 400, raised: true });
    expect(owlAt([], 900, 100, 900)).toEqual({ x: 800, raised: false }); expect(owlAt([], 900, 100, 0)).toEqual({ x: 0, raised: false });
  });
});

const cal = (id: string, extra: Record<string, any> = {}) => ({ ...makeNotes()[0]!, id, title: 'Họp ' + id, calendar: true, date: todayISO(), start: '09:00', end: '09:30', transcript: [], enhanced: null, raw: '', ...extra });
const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s);
const home = (notes: any[]) => { state.notes = notes; history.replaceState(null, '', '#/home'); render(); };
const lines = [['me', 'xin chào mọi người', 0, 4], ['thu', 'chốt phương án hai cho bản demo', 600, 640]];
beforeEach(() => {
  freezeTime(); mem.clear(); mountApp(); replaceState(fresh()); state.settings.onboarded = true; state.settings.calendars = { google: true };
  Object.assign(rec, { active: false, paused: false, seconds: 0, noteId: null }); Object.assign(ui, { current: null, scroll: {} });
});
afterEach(() => { setWindowShown(true); vi.clearAllTimers(); vi.useRealTimers(); });

describe('đường chấm: phần vẽ', () => {
  it('đã họp có mốc giờ là sóng, không có mốc giờ là khung có chấm, chưa họp là khung trống; sóng ẩn với trình đọc màn hình', () => {
    home([cal('a', { transcript: lines }), cal('b', { start: '10:00', end: '10:30', transcript: [['me', 'nhập từ txt']] }), cal('c', { start: '16:00', end: '16:30' })]);
    const cls = (id: string) => $(`#day-list a[href="#/note/${id}"]`)!.className;
    expect([cls('a'), cls('b'), cls('c')]).toEqual(['day-item is-wave', 'day-item is-flat', 'day-item is-open is-later']);
    expect($('#day-list svg')!.getAttribute('aria-hidden')).toBe('true'); expect($('#day-list path')!.getAttribute('d')!.match(/M/g)!.length).toBeGreaterThan(5);
    expect($('#day-owl')!.getAttribute('aria-hidden')).toBe('true');
  });
  it('vẽ lại không đọc lại lời thoại của cuộc họp đã xong; thêm dòng thì đọc lại', () => {
    const notes: any[] = [cal('a', { transcript: [...lines] })]; home(notes); const n = dayStats.reads; const node = $('#day-list a');
    render(); drawDay(); expect(dayStats.reads).toBe(n); expect($('#day-list a')).toBe(node);
    notes[0].transcript.push(['me', 'thêm', 700, 702]); drawDay(); expect(dayStats.reads).toBe(n + 1);
  });
  it('lời thoại bị sửa tại chỗ thì sóng tính lại: sửa câu, đổi giờ, đổi người nói, xoá dòng, đổi độ dài file', () => {
    const n: any = cal('a', { transcript: lines.map(l => [...l]), audio: { duration: 900 } }); home([n]);
    const d = () => $('#day-list path')!.getAttribute('d'); let was = d(); let reads = dayStats.reads;
    const step = (f: () => void, drawn = true) => { f(); drawDay(); expect(dayStats.reads).toBe(++reads); if (drawn) expect(d()).not.toBe(was); was = d(); };
    step(() => { n.transcript[1][1] = 'ừ'; }); step(() => { n.transcript[1][2] = 300; n.transcript[1][3] = 340; }); step(() => { n.transcript[0][0] = 'thu'; }, false); step(() => { n.audio.duration = 1800; }); step(() => { n.transcript.splice(1, 1); });
  });
  it('vẽ lại màn khi đang focus một mục của ngày: focus ở nguyên mục đó, kể cả khi trạng thái cuộc họp vừa đổi', () => {
    // Tên cuộc họp ở vùng màu và dòng kết quả có cùng href với mục của ngày
    home([cal('a', { enhanced: { summary: '', points: [], decisions: ['x'], actions: [], questions: [] } }), cal('s', { start: '14:06', end: '14:30' })]);
    for (const id of ['a', 's']) { const el = $(`#day-list a[href="#/note/${id}"]`)!; el.focus(); render(); expect(document.activeElement).toBe(el); }
    vi.advanceTimersByTime(60_100); expect($('.home-hero')!.dataset.status).toBe('soon'); expect(document.activeElement).toBe($('#day-list a[href="#/note/s"]')); expect(document.activeElement!.className).toContain('is-soon');
  });
  it('đang gõ ở ngoài màn (⌘K, hộp thoại) lúc cuộc họp đổi trạng thái: focus và chữ đứng yên', () => {
    home([cal('s', { start: '14:06', end: '14:30' })]); const input = document.createElement('input'); document.body.append(input); input.focus(); input.value = 'tuần này';
    vi.advanceTimersByTime(60_100); expect($('.home-hero')!.dataset.status).toBe('soon'); expect(document.activeElement).toBe(input); expect(input.value).toBe('tuần này'); input.remove();
  });
  it('vào ra Trang chủ nhiều lần, vẽ lại nhiều lần: chỉ một hẹn giờ; địa chỉ lạ cũng là Trang chủ', () => {
    home([cal('s', { start: '16:00', end: '16:30' })]); const count = vi.getTimerCount();
    for (const h of ['#/tasks', '#/home', '#/tasks', '#/khong-co', '#/tasks', '#/home']) { history.replaceState(null, '', h); render(); render(); if (h === '#/khong-co') expect($('#day-list a')).not.toBeNull(); }
    expect(vi.getTimerCount()).toBeLessThanOrEqual(count);
  });
  it('cú ngủ chỉ khi đã nối lịch và đã họp hết; ngày không có cuộc họp thì cú thức', () => {
    home([cal('a')]); expect($('#day-owl')!.dataset.mode).toBe('sleep');
    home([cal('t', { date: '2026-10-03' })]); expect($('#day-owl')!.dataset.mode).toBe('idle');
    state.settings.calendars = {}; render(); expect($('#day-owl')!.dataset.mode).toBe('idle');
  });
});

describe('mỗi phút', () => {
  const next = () => vi.advanceTimersByTime(60_100); // hẹn giờ chạy ngay sau đầu phút
  it('trạng thái không đổi: chữ và cú đổi, mọi node khác giữ nguyên, focus đứng yên, không vẽ lại màn', () => {
    home([cal('a', { transcript: lines }), cal('c', { start: '16:00', end: '16:30' }), cal('s', { start: '14:05', end: '14:30' })]);
    const hero = $('.home-hero')!; const link = $('#day-list a')!; const owl = $('#day-owl')!.firstElementChild; const view = $('#view')!.firstElementChild; const btn = $('#view .btn-primary')!; btn.focus();
    const seen: string[] = []; const mo = new MutationObserver(m => m.forEach(x => seen.push(x.type + ':' + ((x.target as Element).id || x.target.parentElement?.id)))); mo.observe($('#view')!, { childList: true, characterData: true, subtree: true });
    expect($('#home-when')!.textContent).toBe('In 20 min'); next();
    expect($('#home-when')!.textContent).toBe('In 19 min');
    seen.push(...mo.takeRecords().map(x => x.type + ':' + ((x.target as Element).id || x.target.parentElement?.id))); mo.disconnect();
    expect([...new Set(seen)]).toEqual(['characterData:home-when-text']);
    expect([$('.home-hero'), $('#day-list a'), $('#day-owl')!.firstElementChild, $('#view')!.firstElementChild, document.activeElement]).toEqual([hero, link, owl, view, btn]);
  });
  it('không có cuộc họp gần: cú tới chỗ mới mỗi phút', () => {
    home([cal('c', { start: '17:00', end: '17:30' })]); const at = () => parseFloat($('#day-owl')!.style.left); const x = at(); next(); expect(at()).toBeGreaterThan(x); expect($('#day-owl')!.classList.contains('is-walking')).toBe(true);
  });
  it('sang 20 phút trước giờ họp: nền đổi sang vàng; tới giờ thì đang diễn ra; hết giờ thì vào Vừa họp xong', () => {
    home([cal('s', { start: '14:06', end: '14:08', raw: 'đã gõ' })]); const st = () => $('.home-hero')!.dataset.status;
    expect(st()).toBe('later'); next(); expect(st()).toBe('soon'); vi.advanceTimersByTime(20 * 60_000); expect(st()).toBe('ongoing'); expect($('.result')).toBeNull();
    vi.advanceTimersByTime(2 * 60_000); expect(st()).toBe('over'); expect($('.result')!.getAttribute('href')).toBe('#/note/s');
  });
  it('việc vừa tích còn nguyên trên màn khi sang phút', () => {
    home([cal('s', { start: '14:00', end: '14:30' }), cal('d', { enhanced: { summary: '', points: [], decisions: [], questions: [], actions: [{ text: 'Gửi báo giá', owner: 'me', due: '', done: false }] } })]);
    state.notes[1]!.enhanced!.actions[0]!.done = true; next(); expect($('.home-side')!.textContent).toContain('Gửi báo giá');
  });
  it('rời Trang chủ thì hết hẹn giờ; cửa sổ ẩn thì không đổi gì, hiện lại thì cập nhật ngay', () => {
    home([cal('s', { start: '14:05', end: '14:30' })]);
    setWindowShown(false); next(); expect($('#home-when')!.textContent).toBe('In 20 min'); setWindowShown(true); expect($('#home-when')!.textContent).toBe('In 19 min');
    const other = vi.getTimerCount(); history.replaceState(null, '', '#/tasks'); render(); expect(vi.getTimerCount()).toBeLessThan(other);
  });
});
