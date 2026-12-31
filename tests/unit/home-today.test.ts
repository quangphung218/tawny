import { freezeTime, mem, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dayOffsetISO, todayISO } from '../../src/core/clock';
import { rec, replaceState, state, ui } from '../../src/core/state';
import { makeNotes } from '../../src/data/sample';
import { fresh } from '../../src/data/store';
import { render } from '../../src/router';
import { meetingStatus } from '../../src/data/query';
import { finished, outcome } from '../../src/screens/home';
import { setLocale } from '../../src/i18n';

function open(hash: string) { history.replaceState(null, '', hash); render(); }
const own = (id: string, extra: Record<string, any> = {}) => ({ ...makeNotes()[0], id, title: 'Họp của tôi', transcript: [], enhanced: null, raw: 'vài dòng', calendar: false, ...extra });
const cal = (id: string, extra: Record<string, any> = {}) => ({ ...makeNotes()[0], id, title: 'Họp trong lịch', calendar: true, date: todayISO(), start: '09:00', end: '09:30', transcript: [], enhanced: null, ...extra });
const sum = (extra: Record<string, any> = {}) => ({ summary: '', points: [], decisions: [], actions: [], questions: [], ...extra }) as any;
const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s);
const texts = (s: string) => Array.from(document.querySelectorAll(s)).map(x => x.textContent!.trim());
const hero = () => $('.home-hero')!;
const dayItem = (id: string) => $(`#day-list a[href="#/note/${id}"]`)!;
/** Số kiểu nút chính trong nội dung màn (không tính thanh bên, của #189) */
const primaries = () => document.querySelectorAll('#view .btn-primary').length;

beforeEach(() => {
  freezeTime(); mem.clear(); mountApp();
  replaceState(fresh()); state.settings.onboarded = true;
  Object.assign(rec, { active: false, paused: false, seconds: 0, noteId: null, fromCard: false });
  Object.assign(ui, { current: null, scroll: {}, searchQuery: '', notesFilter: 'all', notesFolder: 'all', tasksStatus: 'open' });
});
afterEach(() => { setLocale('en'); vi.clearAllTimers(); vi.useRealTimers(); });

/* Giờ đông cứng 13:45. Vùng màu theo trạng thái × đang ghi cuộc khác. Màn luôn có đúng một nút chính. */
describe('Trang chủ, vùng màu (#352)', () => {
  it('meetingStatus: đã qua giờ bắt đầu, chưa tới giờ kết thúc thì ongoing; đúng giờ bắt đầu cũng ongoing', () => {
    expect(meetingStatus(cal('a', { start: '13:33', end: '14:15' }))).toBe('ongoing');
    expect(meetingStatus(cal('b', { start: '13:45', end: '14:15' }))).toBe('ongoing');
    expect(meetingStatus(cal('c', { start: '13:55', end: '14:15' }))).toBe('soon');
    expect(meetingStatus(cal('d', { start: '13:00', end: '13:45', enhanced: null }))).toBe('raw');
    Object.assign(rec, { active: true, noteId: 'a' });
    expect(meetingStatus(cal('a', { start: '13:33', end: '14:15' }))).toBe('live');
  });

  type Case = { name: string; notes: () => any[]; rec?: string; linked?: boolean; status: string; ground: string; when: string | null; title: string; main: [text: string, href: string | null]; links: string[] };
  const soon = () => cal('n-soon', { start: '13:53', end: '14:30' }); const later = () => cal('n-later', { start: '16:45', end: '17:30' }); const on = () => cal('n-on', { start: '13:33', end: '14:15' }); const mine = () => own('n-x', { date: todayISO(), title: 'Ngoài lịch' });
  const CASES: Case[] = [
    { name: 'còn 8 phút', notes: () => [soon(), later()], status: 'soon', ground: 'sun', when: 'In 8 min', title: 'Họp trong lịch', main: ['Record', '#/note/n-soon?rec=1'], links: ['Record another meeting'] },
    { name: 'đang diễn ra (#168)', notes: () => [on()], status: 'ongoing', ground: 'sun', when: 'Started 12 min ago', title: 'Họp trong lịch', main: ['Record', '#/note/n-on?rec=1'], links: ['Record another meeting'] },
    { name: 'còn 3 giờ', notes: () => [later()], status: 'later', ground: 'calm', when: 'At 16:45', title: 'Họp trong lịch', main: ['Record', '#/note/n-later?rec=1'], links: ['Record another meeting', 'Prepare the note'] },
    { name: 'đang ghi cuộc trong lịch', notes: () => [on(), later()], rec: 'n-on', status: 'live', ground: 'blue', when: 'Recording 00:00', title: 'Họp trong lịch', main: ['Back to the meeting', '#/note/n-on'], links: [] },
    { name: 'đang ghi ngoài lịch, còn cuộc họp buổi chiều', notes: () => [later(), mine()], rec: 'n-x', status: 'live', ground: 'blue', when: 'Recording 00:00', title: 'Ngoài lịch', main: ['Back to the meeting', '#/note/n-x'], links: [] },
    { name: 'đang ghi ngoài lịch, có cuộc họp sắp tới', notes: () => [soon(), mine()], rec: 'n-x', status: 'live', ground: 'blue', when: 'Recording 00:00', title: 'Ngoài lịch', main: ['Back to the meeting', '#/note/n-x'], links: ['Record another meeting (locked)'] },
    { name: 'hết lịch hôm nay', notes: () => [cal('n-past')], status: 'over', ground: 'calm', when: 'No more meetings today', title: 'See you next time', main: ['Record', null], links: [] },
    { name: 'hết lịch hôm nay, ngày mai có họp', notes: () => [cal('n-past'), cal('n-tmr', { date: dayOffsetISO(1) })], status: 'over', ground: 'calm', when: 'No more meetings today', title: 'See you tomorrow', main: ['Record', null], links: [] },
    { name: 'hết lịch hôm nay, cuộc họp kế là ba ngày nữa', notes: () => [cal('n-past'), cal('n-mon', { date: dayOffsetISO(3) })], status: 'over', ground: 'calm', when: 'No more meetings today', title: 'See you next time', main: ['Record', null], links: [] },
    { name: 'ngày mai chỉ có ca trực 24 giờ và ghi chú ngoài lịch', notes: () => [cal('n-past'), cal('n-shift', { date: dayOffsetISO(1), start: '08:00', end: '08:00', endDate: dayOffsetISO(2) }), own('n-own', { date: dayOffsetISO(1) })], status: 'over', ground: 'calm', when: 'No more meetings today', title: 'See you next time', main: ['Record', null], links: [] },
    { name: 'lịch trống, chỉ có ghi chú tự tạo và cuộc họp ngày mai', notes: () => [mine(), cal('n-tmr', { date: dayOffsetISO(1) })], status: 'free', ground: 'calm', when: 'Nothing on your calendar today', title: 'Record the next meeting', main: ['Record', null], links: [] },
    { name: 'chỉ có ca trực từ 24 giờ đang diễn ra', notes: () => [cal('n-shift', { date: dayOffsetISO(-1), start: '08:00', end: '08:00', endDate: dayOffsetISO(1) })], status: 'free', ground: 'calm', when: 'Nothing on your calendar today', title: 'Record the next meeting', main: ['Record', null], links: [] },
    { name: 'có ca trực và một cuộc họp đã xong', notes: () => [cal('n-shift', { date: dayOffsetISO(-1), start: '08:00', end: '08:00', endDate: dayOffsetISO(1) }), cal('n-past')], status: 'over', ground: 'calm', when: 'No more meetings today', title: 'See you next time', main: ['Record', null], links: [] },
    { name: 'chưa nối lịch', notes: () => [mine()], linked: false, status: 'none', ground: 'calm', when: null, title: 'Record the next meeting', main: ['Record', null], links: ['Connect calendar'] },
  ];
  for (const c of CASES) {
    it(`${c.name}: màu nền, chữ thời gian, tên, các nút`, () => {
      state.settings.calendars = { google: c.linked !== false }; state.notes = c.notes() as any;
      if (c.rec) Object.assign(rec, { active: true, noteId: c.rec });
      open('#/home');
      expect(hero().dataset.status).toBe(c.status); expect(hero().classList.contains('is-' + c.ground)).toBe(true);
      expect($('#home-when')?.textContent ?? null).toBe(c.when); expect($('#home-title')!.textContent).toBe(c.title);
      expect(primaries()).toBe(1); const main = $('#view .btn-primary')!;
      expect([main.textContent, main.getAttribute('href')]).toEqual(c.main); if (!c.main[1]) expect(main.dataset.action).toBe('new-rec');
      expect(Array.from(document.querySelectorAll('.hero-acts .hero-link')).map(x => x.textContent + (x.getAttribute('aria-disabled') === 'true' ? ' (locked)' : ''))).toEqual(c.links);
      const locked = $('.hero-acts [aria-disabled="true"]'); if (locked) expect(locked.title).toBe('Another meeting is being recorded');
    });
  }

  it('đang tạm dừng: chữ Paused, đồng hồ giữ số', () => {
    state.notes = [cal('n-on', { start: '13:33', end: '14:15' })] as any; Object.assign(rec, { active: true, noteId: 'n-on', paused: true, seconds: 766 });
    open('#/home'); expect($('#home-when')!.textContent).toBe('Paused 12:46');
  });
  it('lời chào có ngày; tiếng Việt', () => {
    setLocale('vi'); state.settings.name = 'Tuấn Anh'; state.notes = [cal('n-on', { start: '13:45', end: '14:15' })] as any; open('#/home');
    expect($('#home-hello')!.textContent).toBe('Chào buổi trưa, Tuấn Anh! Thứ Sáu, 2/10'); expect($('#home-when')!.textContent).toBe('Vừa bắt đầu');
  });
  it('hết lịch: dòng cuộc họp sớm nhất của ngày sau', () => {
    state.settings.calendars = { google: true };
    state.notes = [cal('n-2', { date: dayOffsetISO(1), start: '14:00' }), cal('n-1', { date: dayOffsetISO(1), start: '09:00', title: 'Họp tuần' }), cal('n-0')] as any; open('#/home');
    expect($('.hero-meta')!.textContent).toBe('Coming up: Saturday, Oct 3, 09:00, Họp tuần'); expect($('.hero-meta a')!.getAttribute('href')).toBe('#/note/n-1');
    // Cuộc họp của ngày mai chưa họp: không nằm trong kết quả
    expect(texts('.result strong')).toEqual(['Họp trong lịch']);
  });
  it('người dự: người đã họp chung là link tới trang của họ, người mới là chữ; từ người thứ năm gộp lại', () => {
    const who = ['me', 'Lê Hà', 'Trần Dũng', 'Người Mới', 'Vân', 'Minh', 'Linh'];
    state.notes = [cal('n-soon', { start: '13:53', end: '14:30', attendees: who, enhanced: null }), own('n-old', { date: '2026-09-01', attendees: ['me', 'Lê Hà', 'Trần Dũng'] })] as any; open('#/home');
    expect(Array.from(document.querySelectorAll('.hero-meta a[href^="#/person/"]')).map(a => a.textContent)).toEqual(['Lê Hà', 'Trần Dũng']);
    const meta = $('.hero-meta')!; expect(meta.textContent).toContain('Người Mới'); expect(meta.textContent).not.toContain('Minh');
    expect(texts('.who-wide').pop()).toBe('and 2 more'); expect(texts('.who-narrow')).toEqual(['and 5 more']);
    open($('.hero-meta a')!.getAttribute('href')!); expect($('#person-title')!.textContent).toContain('Lê Hà');
  });
  it('tên cuộc họp và tên người có HTML: hiện nguyên chữ', () => {
    const bad = '<img src=x onerror=alert(1)>'; state.settings.name = bad;
    state.notes = [cal('n-soon', { start: '13:53', end: '14:30', title: bad, attendees: ['me', bad], enhanced: null }), own('n-d', { date: todayISO(), title: bad, enhanced: sum({ decisions: [bad], actions: [{ text: bad, owner: 'me', otherOwner: bad, due: '', done: false }] }) })] as any;
    open('#/home'); expect(document.querySelector('#view img')).toBeNull(); expect($('#home-title')!.textContent).toBe(bad); expect($('.result-text')!.title).toBe(bad);
  });
  it('tên dài dùng cỡ chữ nhỏ hơn', () => {
    const size = (title: string) => { state.notes = [cal('n-soon', { start: '13:53', end: '14:30', title })] as any; open('#/home'); return $('#home-title')!.dataset.size; };
    expect([size('Sprint review'), size('Demo cho khách hàng An Phát'), size('x'.repeat(60))]).toEqual(['l', 'm', 's']);
  });
  it('ghi cuộc họp khác khi đang ở cuộc họp trong lịch: nút new-rec còn đó và không khoá', () => {
    state.notes = [cal('n-on', { start: '13:33', end: '14:15' })] as any; open('#/home');
    const b = $('.hero-acts [data-action="new-rec"]')!; expect(b.tagName).toBe('BUTTON'); expect(b.hasAttribute('aria-disabled')).toBe(false);
  });
});

describe('Trang chủ, cuộc họp đã ghi mà lịch chưa hết giờ', () => {
  const audio = { id: 'a', mime: 'audio/webm', size: 1, duration: 600, createdAt: 0 };
  it.each([['biên bản', { enhanced: sum({ decisions: ['Chốt'] }) }, 'Chốt'], ['lời thoại', { transcript: [['me', 'xin chào', 0, 2]] }, 'No minutes yet'], ['file ghi âm', { audio }, 'No minutes yet']])('dừng sớm, đã có %s: vùng màu sang cuộc sau, cuộc này vào Vừa họp xong và là đã họp trên đường chấm', (_n, extra, text) => {
    state.notes = [cal('n-cut', { start: '13:00', end: '14:30', title: 'Dừng sớm', ...extra }), cal('n-soon', { start: '13:55', end: '14:30' })] as any; open('#/home');
    expect($('#view .btn-primary')!.getAttribute('href')).toBe('#/note/n-soon?rec=1'); expect(texts('.result strong')).toEqual(['Dừng sớm']); expect(texts('.result-text')).toEqual([text]);
    expect(dayItem('n-cut').className).not.toContain('is-open');
  });
  it('dừng sớm và không còn cuộc nào: hết lịch, Ghi âm tạo ghi chú mới', () => {
    state.settings.calendars = { google: true }; state.notes = [cal('n-cut', { start: '13:00', end: '14:30', audio })] as any; open('#/home');
    expect(hero().dataset.status).toBe('over'); expect($('#view .btn-primary')!.dataset.action).toBe('new-rec');
  });
  it('ghi trước giờ một cuộc họp của buổi chiều: cũng là đã họp', () => {
    state.notes = [cal('n-pre', { start: '16:00', end: '16:30', transcript: [['me', 'xin chào', 0, 2]] }), cal('n-late', { start: '17:00', end: '17:30' })] as any; open('#/home');
    expect($('#home-title a')!.getAttribute('href')).toBe('#/note/n-late'); expect($('.result')!.getAttribute('href')).toBe('#/note/n-pre');
  });
  it('chỉ có ghi chú tay chuẩn bị trước: vẫn là cuộc họp kế tiếp', () => {
    state.notes = [cal('n-prep', { start: '13:55', end: '14:30', raw: 'câu hỏi cần hỏi' })] as any; open('#/home'); expect(hero().dataset.status).toBe('soon'); expect($('.result')).toBeNull();
  });
  it('đang ghi tiếp cuộc đã có lời thoại: vùng màu xanh của chính nó', () => {
    state.notes = [cal('n-cut', { start: '13:00', end: '14:30', transcript: [['me', 'xin chào', 0, 2]] })] as any; Object.assign(rec, { active: true, noteId: 'n-cut' }); open('#/home'); expect(hero().dataset.status).toBe('live'); expect($('.result')).toBeNull();
  });
});

describe('Trang chủ, danh sách của ngày', () => {
  it('cuộc họp trong lịch và ghi chú tự tạo của hôm nay cùng một danh sách theo giờ; ngày khác thì không', () => {
    state.notes = [cal('n-cal', { start: '15:00', end: '15:30' }), own('n-old', { date: todayISO(), start: '08:00', title: 'Ghi sớm' }), own('n-new', { date: todayISO(), start: '10:00', title: 'Ghi muộn' }), own('n-y', { date: dayOffsetISO(-1), start: '10:00' })] as any;
    open('#/home');
    expect(Array.from(document.querySelectorAll('#day-list ol > li > a')).map(a => a.getAttribute('aria-label'))).toEqual(['08:00, Ghi sớm, no minutes yet', '10:00, Ghi muộn, no minutes yet', '15:00, Họp trong lịch, not started']);
    expect(dayItem('n-new').title).toBe('10:00 Ghi muộn');
  });
  it('trạng thái đọc bằng chữ: đã họp xong, đang ghi, đang diễn ra, sắp bắt đầu, trống, chỉ có file ghi âm', () => {
    setLocale('vi');
    state.notes = [cal('n-done', { title: 'Standup nhóm sản phẩm', enhanced: sum() }), cal('n-on', { start: '13:33', end: '14:15' }), cal('n-soon', { start: '13:53', end: '14:15' }), own('n-e', { date: todayISO(), start: '11:00', raw: '' }), own('n-a', { date: todayISO(), start: '12:00', raw: '', audio: { id: 'a', mime: 'audio/webm', size: 1, duration: 30, createdAt: 0 } }), own('n-l', { date: todayISO(), start: '13:40', raw: '' })] as any;
    Object.assign(rec, { active: true, noteId: 'n-l' }); open('#/home');
    expect(dayItem('n-done').getAttribute('aria-label')).toBe('09:00, Standup nhóm sản phẩm, đã họp xong');
    const said = (id: string) => dayItem(id).getAttribute('aria-label')!.split(', ').pop();
    expect(['n-on', 'n-soon', 'n-e', 'n-a', 'n-l'].map(said)).toEqual(['đang diễn ra', 'sắp bắt đầu', 'ghi chú trống', 'chưa có biên bản', 'đang ghi']);
  });
});

describe('Trang chủ, Vừa họp xong', () => {
  it('mới nhất trước; quyết định đầu, không có thì câu đầu của tóm tắt, không có biên bản thì "No minutes yet"', () => {
    state.notes = [
      cal('n-a', { start: '09:00', end: '09:30', title: 'A', enhanced: sum({ decisions: ['', '[12:40] Chốt phương án hai'], summary: 'Bỏ qua.' }) }),
      cal('n-b', { start: '10:00', end: '10:30', title: 'B', enhanced: sum({ summary: 'Nhóm rà soát tiến độ. Câu hai.' }) }),
      own('n-c', { date: todayISO(), start: '11:00', title: 'C' }),
      cal('n-d', { start: '16:00', end: '16:30', title: 'Chưa họp' }), cal('n-e', { start: '13:33', end: '14:15', title: 'Đang họp' }),
      own('n-y', { date: dayOffsetISO(-1), title: 'Y' }), own('n-z', { date: '2026-09-20', title: 'Z' }), own('n-0', { date: '2026-09-01', title: 'Thứ sáu trong danh sách' }),
    ] as any;
    open('#/home');
    expect(texts('.result strong')).toEqual(['C', 'B', 'A', 'Y', 'Z']);
    expect(texts('.result-text')).toEqual(['No minutes yet', 'Nhóm rà soát tiến độ.', 'Chốt phương án hai', 'No minutes yet', 'No minutes yet']);
    expect(texts('.result-at')).toEqual(['11:00', '10:00', '09:00', 'Yesterday', 'Sun, Sep 20']);
    expect($('.result')!.getAttribute('href')).toBe('#/note/n-c'); expect($('.home-results .home-h a')!.getAttribute('href')).toBe('#/notes');
  });
  it('ghi chú tự tạo còn trống không chiếm chỗ kết quả, vẫn có trên đường chấm; chỉ có file ghi âm, lời thoại hay chữ gõ thì có', () => {
    const audio = { id: 'a', mime: 'audio/webm', size: 1, duration: 60, createdAt: 0 }; const mk = (id: string, start: string, o = {}) => own(id, { date: todayISO(), start, title: id, raw: '', ...o });
    state.notes = [mk('trống', '13:40'), mk('chỉ dấu cách', '13:30', { raw: ' \n' }), mk('trống hôm qua', '10:00', { date: dayOffsetISO(-1) }), mk('kết quả', '09:00', { enhanced: sum({ decisions: ['Chốt'] }) }), mk('file', '08:50', { audio }), mk('lời', '08:45', { transcript: [['me', 'xin chào', 0, 2]] }), mk('chữ', '08:40', { raw: 'a' })] as any; open('#/home');
    expect(texts('.result strong')).toEqual(['kết quả', 'file', 'lời', 'chữ']); expect(dayItem('trống').getAttribute('aria-label')).toBe('13:40, trống, empty note');
  });
  it('cuộc họp trong lịch không ghi, không chữ: chỉ có trên đường chấm; có ghi âm hay lời thoại mà chưa có biên bản thì vẫn hiện', () => {
    const blank = { raw: '' }; const audio = { id: 'a', mime: 'audio/webm', size: 1, duration: 60, createdAt: 0 };
    state.notes = [cal('bỏ lỡ', { ...blank, start: '11:00', end: '11:30' }), cal('hôm qua', { ...blank, date: dayOffsetISO(-1) }), cal('ghi âm', { ...blank, title: 'ghi âm', audio, start: '10:00', end: '10:30' }), cal('lời thoại', { ...blank, title: 'lời thoại', transcript: [['me', 'xin chào', 0, 2]] })] as any; open('#/home');
    expect(texts('.result strong')).toEqual(['ghi âm', 'lời thoại']); expect(texts('.result-text')).toEqual(['No minutes yet', 'No minutes yet']); expect(dayItem('bỏ lỡ')).not.toBeNull();
    state.notes = state.notes.slice(0, 2); render(); expect($('.result')).toBeNull(); expect($('.home-results')!.textContent).toContain('No results yet');
  });
  it('quyết định dài: chữ đủ trong tooltip, không thêm dấu ba chấm', () => {
    const long = 'An Phát ký hợp đồng một năm và thanh toán theo quý '.repeat(6).trim();
    state.notes = [own('n-l', { date: todayISO(), enhanced: sum({ decisions: [long] }) })] as any; open('#/home');
    expect($('.result-text')!.title).toBe(long); expect($('.result-text')!.textContent).toBe(long);
  });
  it('biên bản chỉ có điểm chính, hay rỗng hết', () => {
    expect(outcome(own('x', { enhanced: sum({ points: ['[01:02:03] Điểm một'] }) }) as any)).toBe('Điểm một');
    expect(outcome(own('x', { enhanced: sum({ actions: [{ text: 'Gửi báo giá', owner: 'me', done: false }] }) }) as any)).toBe('Gửi báo giá');
    expect(outcome(own('x', { enhanced: sum() }) as any)).toBe('');
  });
  it('cuộc họp đang ghi không nằm trong kết quả; chưa có cuộc nào xong thì có câu giải thích', () => {
    state.notes = [own('n-l', { date: todayISO(), start: '13:40' })] as any; Object.assign(rec, { active: true, noteId: 'n-l' }); open('#/home');
    expect($('.result')).toBeNull(); expect($('.home-results')!.textContent).toContain('No results yet'); expect($('.home-results a')).toBeNull();
  });
});

describe('Trang chủ, chỗ dễ hiểu nhầm (#378)', () => {
  it('lịch trống: cuộc họp ngày sau ghi rõ là sắp tới, vì nút Ghi âm tạo ghi chú mới', () => {
    state.settings.calendars = { google: true }; state.notes = [own('n-x'), cal('n-tmr', { date: dayOffsetISO(1) })] as any; open('#/home');
    expect($('.home-hero')!.dataset.status).toBe('free'); expect($('.hero-meta')!.textContent).toMatch(/^Coming up: /);
  });
  it('chưa đặt tên: không hiện câu gợi ý của ô nhập', () => {
    state.settings.calendars = { google: true }; state.notes = [cal('n-soon', { title: '', start: '13:53', end: '14:30' }), own('n-x', { title: '' })] as any; open('#/home');
    expect($('#home-title')!.textContent).toBe('Untitled meeting'); expect($('.home-results .result strong')!.textContent).toBe('Untitled note'); expect(document.body.innerHTML).not.toContain('Give this note a title');
  });
  it('ghi chú chỉ có ảnh chụp vẫn vào Vừa họp xong', () => {
    state.notes = [own('n-shot', { title: 'Chỉ có ảnh', raw: '', transcript: [], enhanced: null, shots: [{ id: 's1', t: 0 }] })] as any; open('#/home'); expect($('.home-results .result strong')!.textContent).toBe('Chỉ có ảnh');
  });
});

describe('Trang chủ, Việc còn mở', () => {
  const act = (text: string, o: Record<string, any> = {}) => ({ text, owner: 'me', due: '', done: false, ...o });
  it('người làm: Bạn, người dự, người không dự họp, chưa giao; kèm tên cuộc họp', () => {
    state.notes = [own('n-t', { date: '2026-09-20', title: 'Kickoff', attendees: ['me', 'Lê Hà'], enhanced: sum({ actions: [act('a'), act('b', { owner: 'Lê Hà' }), act('c', { otherOwner: 'Chị Vân' }), act('d', { noOwner: true }), act('e', { done: true })] }) })] as any;
    open('#/home');
    expect(texts('.home-side small')).toEqual(['You · Kickoff', 'Lê Hà · Kickoff', 'Chị Vân · Kickoff', 'Not assigned · Kickoff']);
  });
  it('tối đa 5 việc, còn lại là link tới màn Việc cần làm', () => {
    state.notes = [own('n-t', { date: '2026-09-20', enhanced: sum({ actions: Array.from({ length: 7 }, (_, i) => act('v' + i)) }) })] as any; open('#/home');
    expect(document.querySelectorAll('.home-side input')).toHaveLength(5); expect($('.home-side .action-more')!.textContent).toBe('+ 2 more tasks'); expect($('.home-side .action-more')!.getAttribute('href')).toBe('#/tasks');
  });
});

/* #392: cuộc họp mẫu có sẵn lời thoại và biên bản nên từng nằm ở "Vừa họp xong" trước giờ họp */
describe('"Vừa họp xong" và cuộc họp mẫu chưa tới giờ (#392)', () => {
  const sample = () => makeNotes().find(n => n.calendar && n.start === '10:30' && n.date === todayISO() && n.transcript.length)!;
  const ids = () => finished().map(n => n.id);
  it('09:34 chưa có, 10:40 đang họp chưa có, qua giờ kết thúc thì có', () => {
    const n = sample(); expect(n).toBeTruthy(); state.notes = [n]; const at = (h: string) => { vi.setSystemTime(new Date(`${todayISO()}T${h}:00`)); return ids(); };
    expect(at('09:34')).toEqual([]); open('#/home'); expect($('.home-results')!.textContent).not.toContain(n.title);
    expect(at('10:40')).toEqual([]); expect(at('13:45')).toEqual([n.id]);
  });
  it('08:30: cuộc họp mẫu 09:00 đã có biên bản sẵn cũng chưa có', () => {
    vi.setSystemTime(new Date(`${todayISO()}T08:30:00`)); state.notes = makeNotes(); const todays = state.notes.filter(n => n.calendar && n.date === todayISO());
    expect(todays.some(n => n.start === '09:00' && n.enhanced)).toBe(true); expect(ids().filter(id => todays.some(n => n.id === id))).toEqual([]);
  });
  it('Trang chủ đang mở: tới giờ kết thúc thì cuộc họp mẫu tự vào danh sách', () => {
    const n = sample(); vi.setSystemTime(new Date(new Date(`${todayISO()}T${n.end}:00`).getTime() - 30_000)); state.notes = [n]; open('#/home');
    const list = () => $('.home-results')!.textContent; expect(list()).not.toContain(n.title); vi.advanceTimersByTime(61_000); expect(list()).toContain(n.title);
  });
  it('người dùng ghi hay nhập file vào cuộc họp mẫu trước giờ: có', () => {
    vi.setSystemTime(new Date(`${todayISO()}T09:34:00`)); const n: any = sample(); state.notes = [n];
    n.audio = { id: 'a', duration: 5 }; expect(ids()).toEqual([n.id]); delete n.audio; n.tsource = 'file'; expect(ids()).toEqual([n.id]);
  });
  it('cuộc họp thật ghi xong trước giờ: vẫn có', () => {
    vi.setSystemTime(new Date(`${todayISO()}T09:34:00`)); state.notes = [cal('n-early', { start: '10:30', end: '11:00', transcript: [['me', 'Chào', 0]] })]; expect(ids()).toEqual(['n-early']);
  });
});
