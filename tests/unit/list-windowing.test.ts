import { freezeTime, mem, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rec, replaceState, state, ui } from '../../src/core/state';
import { makeNotes } from '../../src/data/sample';
import { fresh } from '../../src/data/store';
import { onClick } from '../../src/events/click';
import { onTranscriptKey } from '../../src/events/keys';
import { appendLine } from '../../src/recording/live';
import { enterReading } from '../../src/recording/live-stage';
import { render } from '../../src/router';
import { focusTLine, jumpPane } from '../../src/screens/editor';
import { NOTES_PAGE } from '../../src/screens/notes';
import { ensureLine, fitWindow, T_WIN } from '../../src/transcript/window';
import type { Note, TranscriptLine } from '../../src/data/types';

/* #72: danh sách Ghi chú theo trang, lời thoại dài chỉ render một cửa sổ dòng. jsdom không có layout nên ở đây chỉ kiểm
   cửa sổ, chỉ số, focus và thuộc tính a11y; đo long task và cuộn nằm ở tests/e2e/list-windowing.spec.ts. */
const $ = (s: string) => document.querySelector<HTMLElement>(s);
const $$ = (s: string) => Array.from(document.querySelectorAll<HTMLElement>(s));
const tLines = () => $$('#transcript-list .t-line[data-i]');
const idx = (el: Element | null) => (el ? Number((el as HTMLElement).dataset.i) : -1);
function click(el: Element | null) { expect(el).not.toBeNull(); onClick({ target: el, preventDefault() {} }); }
function key(k: string) { const t = document.activeElement as HTMLElement; onTranscriptKey({ key: k, target: t, preventDefault() {} }); }
function open(hash: string) { history.replaceState(null, '', hash); render(); }

const LONG = 'n-long';
function longNote(lines: number): Note {
  return { id: LONG, title: 'Họp dài', date: '2026-10-02', start: '09:00', end: '11:00', calendar: false, attendees: ['me', 'minh'], folder: '', tags: [], template: 'general', duration: 120, raw: '',
    transcript: Array.from({ length: lines }, (_, i): TranscriptLine => [i % 2 ? 'minh' : 'me', `Đoạn số ${i + 1}`, i * 4]), enhanced: null };
}
function manyNotes(k: number) {
  return Array.from({ length: k }, (_, i) => ({ id: 'n-bulk-' + i, title: 'Họp số ' + i, date: '2026-09-' + String(1 + (i % 28)).padStart(2, '0'), start: '10:00', end: '', calendar: false, attendees: ['me'], folder: '', tags: [], template: 'general', duration: 0, raw: 'x', transcript: [], enhanced: null }));
}

// Các ca vẽ lời thoại 1.800 đoạn và 259 ghi chú nhiều lần trên jsdom: 1–3 giây khi máy rảnh, quá 5 giây (mặc định) khi máy tải cao
vi.setConfig({ testTimeout: 20_000 });
// jsdom chưa có scrollIntoView
if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = function () {};

beforeEach(() => {
  freezeTime(); mem.clear(); mountApp();
  replaceState(fresh()); state.settings.onboarded = true; state.notes = makeNotes();
  Object.assign(rec, { active: false, noteId: null, fromCard: false });
  Object.assign(ui, { current: null, scroll: {}, searchQuery: '', notesFilter: 'all', notesFolder: 'all', notesTag: '', notesPage: null, tasksStatus: 'open', chatOpen: false, editorPane: 'side', noteTab: 'mine' });
});
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); });

describe('fitWindow', () => {
  it('kẹp cửa sổ trong [0, len), tối đa T_WIN dòng', () => {
    expect(fitWindow(1800, 1700)).toEqual({ start: 1600, end: 1800, kept: true });
    expect(fitWindow(1800, -50)).toEqual({ start: 0, end: 200, kept: true });
    expect(fitWindow(150, 1600)).toEqual({ start: 0, end: 150, kept: true });
  });
  it('dòng đang focus luôn còn trong cửa sổ nếu nới không quá 2 × T_WIN; xa hơn thì báo kept = false', () => {
    expect(fitWindow(1800, 1000, 950)).toEqual({ start: 950, end: 1200, kept: true });
    expect(fitWindow(1800, 1000, 1300)).toEqual({ start: 1000, end: 1301, kept: true });
    expect(fitWindow(1800, 1000, 0)).toEqual({ start: 1000, end: 1200, kept: false });
  });
});

describe('Lời thoại dài render theo cửa sổ', () => {
  beforeEach(() => { state.notes.unshift(longNote(1800)); open('#/note/' + LONG); });

  it('mở ghi chú 1.800 đoạn: chỉ render T_WIN dòng cuối, có posinset/setsize, padding thay phần chưa render', () => {
    const list = $('#transcript-list')!;
    expect(tLines()).toHaveLength(T_WIN);
    expect(idx(tLines()[0])).toBe(1600);
    expect(tLines()[0].getAttribute('aria-posinset')).toBe('1601');
    expect(tLines()[0].getAttribute('aria-setsize')).toBe('1800');
    expect(list.getAttribute('role')).toBe('list');
    expect(list.hasAttribute('data-win')).toBe(true);
    expect(list.style.paddingTop).not.toBe('');
    expect(list.style.paddingBottom).toBe('');
    // Dòng đang đứng mặc định là đoạn 1 (ngoài cửa sổ) nên dòng đầu cửa sổ nhận Tab
    expect($$('#transcript-list .t-line[tabindex="0"]').map(idx)).toEqual([1600]);
  });

  it('vẽ lại cùng ghi chú giữ cửa sổ đang xem; Ctrl+J vào đoạn 1 như trước và báo đúng vị trí', () => {
    jumpPane();
    vi.advanceTimersByTime(50);
    expect($('#sr-live')!.textContent).toBe('Transcript, segment 1 of 1800');
    expect(idx(document.activeElement)).toBe(0);
    expect(idx(tLines()[0])).toBe(0);
    render();
    expect(idx(tLines()[0])).toBe(0);
    expect(idx(document.activeElement)).toBe(0);
  });

  it('↑/↓/Home/End đi hết lời thoại qua mép cửa sổ, số node không tăng theo số đoạn', () => {
    jumpPane();
    for (let i = 0; i < 260; i++) key('ArrowDown');
    expect(idx(document.activeElement)).toBe(260);
    expect(tLines().length).toBeLessThanOrEqual(T_WIN * 2);
    key('End'); expect(idx(document.activeElement)).toBe(1799);
    expect(tLines().length).toBeLessThanOrEqual(T_WIN * 2);
    key('ArrowDown'); expect(idx(document.activeElement)).toBe(1799);
    key('Home'); expect(idx(document.activeElement)).toBe(0);
    key('ArrowUp'); expect(idx(document.activeElement)).toBe(0);
    expect($('#transcript-list')!.dataset.cur).toBe('0');
  });

  it('bấm mốc thời gian tới dòng ngoài cửa sổ: dòng đó được render và nhận focus', () => {
    const b = document.createElement('button'); b.dataset.action = 'seek-line'; b.dataset.t = String(40 * 4); b.dataset.note = LONG; document.body.append(b);
    click(b);
    expect(idx(document.activeElement)).toBe(40);
    expect(document.activeElement!.classList.contains('t-line')).toBe(true);
  });

  it('lời thoại bị thay bằng bản ngắn hơn (tạo lại bằng whisper): cửa sổ kẹp lại, render đủ, dòng đang đứng hợp lệ', () => {
    jumpPane(); key('End');
    const n = state.notes.find(x => x.id === LONG)!;
    n.transcript = n.transcript.slice(0, 150); render();
    expect(tLines()).toHaveLength(150);
    expect(idx(tLines()[0])).toBe(0);
    expect($('#transcript-list')!.hasAttribute('data-win')).toBe(false);
    expect(Number($('#transcript-list')!.dataset.cur)).toBeLessThan(150);
    expect($('#transcript-list')!.getAttribute('style')).toBeNull();
  });
});

describe('Ghi âm thêm dòng vào lời thoại dài', () => {
  beforeEach(() => { state.notes.unshift(longNote(320)); Object.assign(rec, { active: true, noteId: LONG, paused: false }); open('#/note/' + LONG); });

  it('cửa sổ ở cuối thì bám cuối, số dòng render giữ T_WIN; dòng đang focus ở đầu cửa sổ không bị gỡ', () => {
    const first = tLines()[0]; expect(idx(first)).toBe(120);
    first.focus();
    const n = state.notes.find(x => x.id === LONG)!;
    appendLine(n, ['me', 'Dòng mới', 2000]);
    expect(document.activeElement).toBe(first);
    expect(first.isConnected).toBe(true);
    expect(idx(tLines().at(-1)!)).toBe(320);
    expect(tLines().at(-1)!.getAttribute('aria-setsize')).toBe('321');
    (document.activeElement as HTMLElement).blur();
    appendLine(n, ['me', 'Dòng mới nữa', 2004]);
    expect(tLines()).toHaveLength(T_WIN);
    expect(idx(tLines().at(-1)!)).toBe(321);
  });

  it('cửa sổ ở cuối, lời thoại thêm dòng rồi vẽ lại cả màn (dừng ghi, whisper thêm đoạn): dòng mới có trong cửa sổ', () => {
    const n = state.notes.find(x => x.id === LONG)!;
    n.transcript.push(['me', 'Đoạn thêm sau', 2000], ['minh', 'Đoạn thêm nữa', 2004]); render();
    expect(idx(tLines().at(-1)!)).toBe(321);
    expect(tLines()).toHaveLength(T_WIN);
  });

  it('đang đọc ở đầu lời thoại thì dòng mới không kéo cửa sổ đi, chỉ thêm khoảng trống dưới', () => {
    enterReading(0); focusTLine(ensureLine(state.notes.find(x => x.id === LONG)!, 0).line, false); expect(idx(tLines()[0])).toBe(0);
    const before = $('#transcript-list')!.style.paddingBottom;
    appendLine(state.notes.find(x => x.id === LONG)!, ['me', 'Dòng mới', 2000]);
    expect(idx(tLines()[0])).toBe(0);
    expect(idx(tLines().at(-1)!)).toBe(T_WIN - 1);
    expect($('#transcript-list')!.style.paddingBottom).not.toBe(before);
    expect(idx(document.activeElement)).toBe(0);
  });
});

describe('Màn Ghi chú theo trang', () => {
  const rows = () => $$('#view .note-row:not(.is-row-leaving)');
  const more = () => $('[data-action="notes-more"]');
  beforeEach(() => { state.notes = [...makeNotes(), ...manyNotes(250)]; open('#/notes'); });

  it('chỉ vẽ trang đầu, nút Xem thêm ghi số còn lại; bấm thì thêm một trang', () => {
    const total = state.notes.length;
    expect(rows()).toHaveLength(NOTES_PAGE);
    expect(more()!.textContent).toBe(`Show ${NOTES_PAGE} more notes`);
    expect($('#notes-shown')!.textContent).toBe(`Showing ${NOTES_PAGE} of ${total} notes`);
    more()!.focus(); click(more());
    expect(rows()).toHaveLength(NOTES_PAGE * 2);
    expect(document.activeElement).toBe(more());
  });

  it('trang cuối: nút mất, focus sang dòng đầu vừa thêm', () => {
    click(more()); click(more());
    expect(more()).toBeNull();
    expect(rows()).toHaveLength(state.notes.length);
    expect(document.activeElement).toBe(rows()[NOTES_PAGE * 2]);
  });

  it('đổi bộ lọc hay từ khoá thì về trang đầu; vào ghi chú rồi quay lại thì giữ số trang', () => {
    click(more()); expect(rows()).toHaveLength(NOTES_PAGE * 2);
    open('#/note/n-bulk-0'); open('#/notes');
    expect(rows()).toHaveLength(NOTES_PAGE * 2);
    click($('[data-action="notes-filter"][data-value="raw"]'));
    expect(rows()).toHaveLength(NOTES_PAGE);
    // Cụm chính xác cần ngoặc kép: không có ngoặc thì tìm từng từ (#235), "1" khớp cả ngày tháng của ghi chú khác
    ui.searchQuery = '"họp số 1"'; render();
    expect(rows().length).toBeLessThanOrEqual(NOTES_PAGE);
    expect(rows().every(r => /Họp số 1/.test(r.textContent!))).toBe(true);
  });

  it('dữ liệu mẫu (ít hơn một trang) không có nút Xem thêm', () => {
    state.notes = makeNotes(); render();
    expect(more()).toBeNull();
    expect(rows()).toHaveLength(state.notes.length);
  });
});
