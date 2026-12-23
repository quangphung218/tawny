import { freezeTime, mem, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { $, $$ } from '../../src/core/dom';
import { replaceState, state, ui } from '../../src/core/state';
import { allPeople, personKey, personPage, personPath } from '../../src/data/people';
import { pushVersion, useVersion } from '../../src/ai/versions';
import { fresh } from '../../src/data/store';
import type { ActionItem, Note } from '../../src/data/types';
import { onChange } from '../../src/events/forms';
import { onClick } from '../../src/events/click';
import { closeModal } from '../../src/overlays/modal';
import { paletteItems } from '../../src/overlays/palette';
import { speakersModal, speakersSave } from '../../src/recording/review';
import { setLocale } from '../../src/i18n';
import { render } from '../../src/router';
import { PERSON_PAGE } from '../../src/screens/person';
import { setSpeaker } from '../../src/transcript/edit';

/* #313: trang của một người. Giờ cố định 2026-10-02 13:45 (helpers/env). */
const act = (text: string, owner = 'me', over: Partial<ActionItem> = {}): ActionItem => ({ text, owner, done: false, ...over });
const sum = (actions: ActionItem[] = [], decisions: string[] = []) => ({ summary: 'x', points: [], questions: [], decisions, actions });
const mk = (id: string, over: Partial<Note> = {}) => ({ id, title: 'Họp ' + id, date: '2026-09-25', start: '09:00', end: '10:00', calendar: false, attendees: ['me'], folder: '', tags: [], template: 'general',
  duration: 0, raw: '', transcript: [], enhanced: null, ...over }) as Note;
const line = (who: string, text = 'chữ', at = 0) => [who, text, at, at + 1] as any;
const page = (name: string) => personPage(personKey(name));
const open = (name: string) => { location.hash = '#/' + personPath(personKey(name)); render(); return $('#view'); };
const click = (sel: string) => { const b = $(sel); onClick({ target: b, preventDefault() {}, stopPropagation() {} } as any); return b; };

beforeEach(() => {
  freezeTime(); mem.clear(); mountApp(); replaceState(fresh());
  Object.assign(state.settings, { onboarded: true, uiLang: 'vi', name: 'Quang Phùng' }); state.notes = []; ui.personPage = null; setLocale('vi');
});
afterEach(() => { closeModal(true); setLocale('en'); vi.clearAllTimers(); vi.useRealTimers(); });

describe('nhận ra một người', () => {
  it('viết không dấu, hoa thường, khoảng trắng là một người; tên chỉ gần giống là người khác', () => {
    state.notes = [mk('a', { attendees: ['me', 'Phạm Lan'] }), mk('b', { attendees: ['me', 'pham  lan'] }), mk('c', { transcript: [line('spk2')], speakers: { spk2: 'Phạm Lan' } }),
      mk('d', { attendees: ['me', 'Lan'] }), mk('e', { attendees: ['me', 'Phạm Lan Anh'] })];
    expect(page('PHAM LAN')!.meetings.map(n => n.id)).toEqual(['a', 'b', 'c']);
    expect(page('PHAM LAN')!.name).toBe('Phạm Lan');
    expect(page('Lan')!.meetings.map(n => n.id)).toEqual(['d']);
    expect(allPeople().map(p => [p.name, p.meetings])).toEqual([['Phạm Lan', 3], ['Lan', 1], ['Phạm Lan Anh', 1]]);
  });
  it('tên khác dấu là hai người; tên không dấu khớp cả hai thì không đoán; kiểu đặt dấu "Thuý" và "Thúy" là một', () => {
    state.notes = [mk('a', { attendees: ['me', 'Nguyễn Thúy', 'Nguyễn Thùy'] }), mk('b', { attendees: ['me', 'Nguyen Thuy'] }), mk('c', { attendees: ['me', 'Nguyễn Thuý'] })];
    expect(page('Nguyễn Thúy')!.meetings.map(n => n.id)).toEqual(['a', 'c']); expect(page('Nguyễn Thùy')!.meetings.map(n => n.id)).toEqual(['a']); expect(page('Nguyen Thuy')!.meetings.map(n => n.id)).toEqual(['b']);
    expect(allPeople()).toHaveLength(3);
  });
  it('nhãn chung, id thô và tên của người dùng không có trang', () => {
    state.notes = [mk('a', { attendees: ['me', 'Quang Phung', 'spk4'], transcript: ['spk2', 'spk3', 'spk4', 'imp1', 'imp2'].map(x => line(x)),
      speakers: { spk2: 'Người nói 1', spk3: 'Other side 2', imp1: 'Người khác', imp2: 'Người bên kia' } })];
    expect(allPeople()).toEqual([]);
    for (const x of ['Người nói 1', 'Other side 2', 'Người khác', 'Quang Phùng', 'spk4', '']) expect(page(x), x).toBeNull();
  });
  it('một người có hai người nói trong cùng ghi chú: tính một cuộc họp, quyết định không lặp', () => {
    state.notes = [mk('a', { attendees: ['me', 'Lan'], transcript: [line('spk2'), line('spk3')], speakers: { spk2: 'Lan', spk3: 'lan' }, enhanced: sum([], ['Chốt giá']) })];
    expect(allPeople()).toMatchObject([{ key: 'lan', meetings: 1 }]);
    expect(page('Lan')!.decisions).toHaveLength(1);
  });
  it('cuộc họp trong lịch chưa tới giờ thì chưa tính; đang họp thì tính', () => {
    state.notes = [mk('mai', { calendar: true, date: '2026-10-03', attendees: ['me', 'Lan'] })];
    expect(page('Lan')).toBeNull(); expect(allPeople()).toEqual([]);
    state.notes.push(mk('nay', { calendar: true, date: '2026-10-02', start: '13:30', end: '14:30', attendees: ['me', 'Lan'] }));
    expect(page('Lan')!.meetings.map(n => n.id)).toEqual(['nay']);
  });
});

describe('nội dung trang', () => {
  it('việc còn mở của đúng người, mới nhất trước, kể cả việc model giao cho người không có trong danh sách người dự', () => {
    state.notes = [
      mk('cu', { date: '2026-09-01', attendees: ['me', 'Lan'], enhanced: sum([act('Việc cũ', 'Lan'), act('Đã xong', 'Lan', { done: true }), act('Việc của tôi')], ['Quyết định cũ']) }),
      mk('moi', { date: '2026-09-30', transcript: [line('spk2')], speakers: { spk2: 'Lan' }, enhanced: sum([act('Việc của tôi'), act('Việc mới', 'me', { otherOwner: 'Lan' })], ['Quyết định mới']) }),
      mk('khac', { attendees: ['me', 'Bình'], enhanced: sum([act('Việc của Bình', 'Bình')], ['Không có Lan']) })];
    const p = page('Lan')!;
    expect(p.tasks.map(x => [x.note.id, x.action.text, x.index])).toEqual([['moi', 'Việc mới', 1], ['cu', 'Việc cũ', 0]]);
    expect(p.decisions.map(x => x.text)).toEqual(['Quyết định mới', 'Quyết định cũ']);
    const v = open('Lan');
    expect($('#person-title', v).textContent).toBe('Lan'); expect(document.title).toContain('Lan');
    // Mỗi dòng có link tới cuộc họp của nó
    expect($$('.person-from, .person-decision, .note-row', v).map(a => a.getAttribute('href'))).toEqual(['#/note/moi', '#/note/cu', '#/note/moi', '#/note/cu', '#/note/moi', '#/note/cu']);
  });
  it('không có việc, không có quyết định: chữ ngắn thay cho danh sách', () => {
    state.notes = [mk('a', { attendees: ['me', 'Lan'] })];
    const v = open('Lan');
    expect($$('.person-part > p', v).map(x => x.textContent)).toEqual(['Không có việc nào đang mở.', 'Chưa có quyết định nào.']);
    expect($$('.note-row', v)).toHaveLength(1);
  });
  it('quyết định để trống không thành dòng', () => {
    state.notes = [mk('a', { attendees: ['me', 'Lan'], enhanced: sum([], ['Giữ giá', '  ', '']) })]; expect(page('Lan')!.decisions.map(d => d.text)).toEqual(['Giữ giá']);
  });
  it('khoá không còn ai, khoá hỏng: màn Không tìm thấy', () => {
    for (const h of ['#/person/khong-co', '#/person/%E0%A4%A', '#/person/']) { location.hash = h; render(); expect($('#view h3').textContent).toBe('Không tìm thấy người này'); }
  });
  it('tên có ký tự đặc biệt: địa chỉ mở đúng người, chữ được escape', () => {
    const name = 'A/B #1? <img src=x>'; state.notes = [mk('a', { attendees: ['me', name] })];
    const v = open(name); expect($('#person-title', v).textContent).toBe(name); expect(v.querySelector('img')).toBeNull();
  });
  it('tick trên trang thì ghi chú gốc đổi, dòng rời trang', async () => {
    state.notes = [mk('a', { attendees: ['me', 'Lan'], enhanced: sum([act('Của tôi'), act('Gửi báo giá', 'Lan')]) })];
    open('Lan'); await vi.advanceTimersByTimeAsync(100); // hashchange của jsdom tới sau: vẽ xong hết rồi mới tick
    const box = $('#view .task-row input') as HTMLInputElement; box.checked = true; onChange({ target: box });
    expect(state.notes[0].enhanced!.actions.map(a => a.done)).toEqual([false, true]);
    expect($$('#view .task-row')).toHaveLength(1); await vi.advanceTimersByTimeAsync(1000);
    expect($$('#view .task-row:not(.is-row-leaving)')).toHaveLength(0); expect($('#view .person-part > p').textContent).toBe('Không có việc nào đang mở.');
  });
  it('ghi chú vào thùng rác thì không còn trên trang', () => {
    state.notes = [mk('a', { attendees: ['me', 'Lan'] })]; state.trash = [{ ...mk('b', { attendees: ['me', 'Lan', 'Bình'] }), deletedAt: Date.now() }];
    expect(page('Lan')!.meetings.map(n => n.id)).toEqual(['a']); expect(page('Bình')).toBeNull();
  });
  it('Xem thêm: hiện thêm từng trang, hết thì focus sang dòng đầu vừa thêm', () => {
    state.notes = Array.from({ length: PERSON_PAGE + 5 }, (_, i) => mk('n' + i, { attendees: ['me', 'Lan'] }));
    open('Lan'); expect($$('#view .note-row')).toHaveLength(PERSON_PAGE);
    click('[data-action="person-more"][data-value="meetings"]');
    const rows = $$('#view .note-row'); expect(rows).toHaveLength(PERSON_PAGE + 5); expect($('[data-action="person-more"]')).toBeNull();
    expect(document.activeElement).toBe(rows[PERSON_PAGE]);
  });
});

describe('đổi tên và gộp người nói', () => {
  const rename = (n: Note, names: Record<string, string>) => { speakersModal(n); for (const [id, v] of Object.entries(names)) ($(`[data-spk="${id}"]`) as HTMLInputElement).value = v; speakersSave(n); };
  const two = () => { const n = mk('a', { transcript: [line('spk2'), line('spk3', 'chữ', 2)], speakers: { spk2: 'Lan', spk3: 'Bình' },
    enhanced: sum([act('Việc A', 'me', { otherOwner: 'Lan' }), act('Việc B', 'me', { otherOwner: 'Bình' })], ['Chốt']) }); state.notes = [n]; return n; };
  const tasks = (name: string) => page(name)?.tasks.map(x => x.action.text);

  /** Hộp hỏi chuyển việc khi người cũ vừa hết dòng */
  const askBox = () => $('#modal-root [data-action="confirm-ok"]') as HTMLElement | null;
  const undoLines = () => ($('#toast-root button') as HTMLElement).click();

  it('sửa dòng nhận nhầm: app hỏi, không tự chuyển việc; chuyển dòng về lại thì mọi thứ như cũ', () => {
    const n = mk('a', { calendar: true, attendees: ['me', 'Lan', 'Bình'], transcript: [line('spk2'), line('spk3', 'nhầm', 2)], speakers: { spk2: 'Lan', spk3: 'Bình' }, enhanced: sum([act('Gửi báo giá', 'Bình')]) });
    state.notes = [n]; location.hash = '#/note/a'; render();
    setSpeaker('a', 1, 'spk2'); expect($('#modal-root .modal').textContent).toContain('Bình không còn dòng nào trong lời thoại này, nhưng còn 1 việc');
    closeModal(true); expect(n.enhanced!.actions[0].owner).toBe('Bình'); expect(tasks('Bình')).toEqual(['Gửi báo giá']); expect(tasks('Lan')).toEqual([]);
    setSpeaker('a', 1, 'spk3'); expect(askBox()).toBeNull(); expect(tasks('Bình')).toEqual(['Gửi báo giá']);
  });
  it('dòng chia cho hai người: việc không tự sang người nhận dòng cuối', () => {
    const n = two(); n.transcript.push(line('spk4', 'x', 4), line('spk3', 'y', 6)); n.speakers!.spk4 = 'Hoa'; render();
    setSpeaker('a', 1, 'spk2'); expect(askBox()).toBeNull(); setSpeaker('a', 3, 'spk4'); closeModal(true);
    expect(tasks('Bình')).toEqual(['Việc B']); expect(tasks('Hoa')).toEqual([]);
  });
  it('người cũ không có việc nào thì không hỏi', () => { const n = two(); n.enhanced!.actions.pop(); setSpeaker('a', 1, 'spk2'); expect(askBox()).toBeNull(); });
  it('Hoàn tác khi hộp còn mở thì nút chuyển không làm gì', () => {
    const m = two(); setSpeaker('a', 1, 'spk2'); const ok = askBox()!; undoLines(); ok.click(); expect(m.enhanced!.actions.map(a => a.otherOwner)).toEqual(['Lan', 'Bình']);
  });
  it('lịch có "Dung", người nói là "Dũng": đổi tên Dũng thì việc của Dung giữ nguyên', () => {
    const n = mk('a', { attendees: ['me', 'Dung'], transcript: [line('spk2')], speakers: { spk2: 'Dũng' }, enhanced: sum([act('Việc của Dung', 'Dung')]) }); state.notes = [n];
    rename(n, { spk2: 'Mai' }); expect(n.enhanced!.actions[0].owner).toBe('Dung'); expect(tasks('Dung')).toEqual(['Việc của Dung']); expect(tasks('Mai')).toEqual([]);
  });
  it('đổi tên: trang theo tên mới có đủ việc, tên cũ không còn trang', () => {
    const n = two(); n.versions = [{ id: 'v1', data: sum([act('Bản cũ', 'me', { otherOwner: 'Lan' })]) }, { id: 'v2', data: null }]; n.vActive = 'v2' as any;
    rename(n, { spk2: 'Mai' });
    expect(tasks('Mai')).toEqual(['Việc A']); expect(page('Lan')).toBeNull(); expect(tasks('Bình')).toEqual(['Việc B']);
    expect(n.versions[0].data.actions[0].otherOwner).toBe('Mai'); // dùng lại bản tóm tắt cũ thì vẫn đúng người
  });
  it('đổi chéo tên hai người: việc đi theo người nói', () => {
    rename(two(), { spk2: 'Bình', spk3: 'Lan' });
    expect(tasks('Bình')).toEqual(['Việc A']); expect(tasks('Lan')).toEqual(['Việc B']);
  });
  it('đặt cùng một tên cho hai người nói: một trang có việc của cả hai', () => {
    rename(two(), { spk3: 'lan' });
    expect(tasks('Lan')).toEqual(['Việc A', 'Việc B']); expect(page('Lan')!.meetings).toHaveLength(1); expect(page('Bình')).toBeNull();
  });
  it('đặt tên lần đầu sau khi đã tóm tắt: việc của "Người bên kia" sang tên thật; hai người cùng một nhãn thì không đoán', () => {
    const n = two(); n.speakers = { spk2: 'Người bên kia 1', spk3: 'Người bên kia 2' };
    n.enhanced!.actions.forEach((a, i) => { a.otherOwner = 'Người bên kia ' + (i + 1); });
    rename(n, { spk2: 'Lan' }); expect(tasks('Lan')).toEqual(['Việc A']); expect(n.enhanced!.actions[1].otherOwner).toBe('Người bên kia 2');
    const m = two(); m.speakers = { spk2: 'Người bên kia', spk3: 'Người bên kia' }; m.enhanced!.actions = [act('Việc A', 'me', { otherOwner: 'Người bên kia' })];
    rename(m, { spk2: 'Lan' }); expect(tasks('Lan')).toEqual([]); expect(m.enhanced!.actions[0].otherOwner).toBe('Người bên kia');
  });
  it('hai người nói cùng tên, chỉ đổi một người: việc giữ nguyên tên cũ', () => {
    const n = two(); n.speakers!.spk3 = 'Lan'; rename(n, { spk3: 'Mai' });
    expect(tasks('Lan')).toEqual(['Việc A']); expect(tasks('Mai')).toEqual([]);
  });
  /** Ghi chú từ lịch: người dự là tên, việc ghi theo owner là tên đó, và theo otherOwner */
  const cal = () => { const n = mk('a', { calendar: true, attendees: ['me', 'Lena', 'Zoe'], transcript: [line('spk2'), line('spk3', 'chữ', 2)], speakers: { spk2: 'Lena', spk3: 'Zoe' },
    enhanced: sum([act('Theo lịch', 'Lena'), act('Theo chữ', 'me', { otherOwner: 'Lena' }), act('Của Zoe', 'Zoe')]) }); state.notes = [n]; return n; };
  it('ghi chú từ lịch, đổi tên: cả hai kiểu việc sang tên mới; người trong lịch vẫn là người dự', () => {
    rename(cal(), { spk2: 'Mai' });
    expect(tasks('Mai')).toEqual(['Theo lịch', 'Theo chữ']); expect(tasks('Lena')).toEqual([]); expect(page('Lena')!.meetings).toHaveLength(1); expect(tasks('Zoe')).toEqual(['Của Zoe']);
  });
  it('ghi chú từ lịch, đổi chéo tên: việc đi theo người nói', () => {
    rename(cal(), { spk2: 'Zoe', spk3: 'Lena' });
    expect(tasks('Zoe')).toEqual(['Theo lịch', 'Theo chữ']); expect(tasks('Lena')).toEqual(['Của Zoe']);
  });
  it('ghi chú từ lịch, gộp: cả hai kiểu việc chuyển, Hoàn tác trả lại cả hai', () => {
    const n = cal(); location.hash = '#/note/a'; render(); const was = JSON.stringify(n.enhanced!.actions);
    setSpeaker('a', 0, 'spk3'); askBox()!.click(); expect(tasks('Zoe')).toEqual(['Theo lịch', 'Theo chữ', 'Của Zoe']); expect(tasks('Lena')).toEqual([]);
    undoLines(); expect(JSON.stringify(n.enhanced!.actions)).toBe(was);
  });
  it('"Tôi" đặt tên khác ở một ghi chú (người khác nói vào micro): có trang, có việc của người đó; gộp thì chuyển', () => {
    const n = mk('a', { transcript: [line('me'), line('spk2', 'chữ', 2)], speakers: { spk2: 'Lan' }, enhanced: sum([act('Việc ở micro'), act('Của Lan', 'me', { otherOwner: 'Lan' })]) });
    state.notes = [n, mk('b', { transcript: [line('me')], enhanced: sum([act('Việc của tôi')]) })];
    expect(tasks('Chị Hoa')).toBeUndefined(); rename(n, { me: 'Chị Hoa' });
    expect(tasks('Chị Hoa')).toEqual(['Việc ở micro']); expect(page('Chị Hoa')!.meetings.map(x => x.id)).toEqual(['a']); expect(allPeople().map(p => p.name)).toEqual(['Chị Hoa', 'Lan']);
    setSpeaker('a', 0, 'spk2'); askBox()!.click(); expect(page('Chị Hoa')).toBeNull(); expect(tasks('Lan')).toEqual(['Việc ở micro', 'Của Lan']);
  });
  it('người ở micro đổi tên lần nữa: việc ghi bằng chữ theo tên cũ cũng sang tên mới', () => {
    const n = mk('a', { transcript: [line('me')], speakers: { me: 'Chị Hoa' }, enhanced: sum([act('Theo id'), act('Theo chữ', 'me', { otherOwner: 'Chị Hoa' })]) }); state.notes = [n];
    rename(n, { me: 'Chị Hồng' }); expect(tasks('Chị Hồng')).toEqual(['Theo id', 'Theo chữ']); expect(page('Chị Hoa')).toBeNull();
  });
  it('đổi chéo tên khi việc ghi theo id người nói: mỗi việc vẫn thuộc đúng người nói', () => {
    const n = two(); n.enhanced!.actions = [act('Của spk2', 'spk2'), act('Của spk3', 'spk3')]; rename(n, { spk2: 'Bình', spk3: 'Lan' });
    expect(tasks('Bình')).toEqual(['Của spk2']); expect(tasks('Lan')).toEqual(['Của spk3']);
  });
  it('dòng duy nhất của Tôi sang người khác: việc của người dùng ở lại với người dùng', () => {
    const n = mk('a', { transcript: [line('me'), line('spk2', 'chữ', 2)], speakers: { spk2: 'Lan' }, enhanced: sum([act('Việc của tôi')]) }); state.notes = [n];
    setSpeaker('a', 0, 'spk2'); expect(tasks('Lan')).toEqual([]); expect(n.enhanced!.actions[0].owner).toBe('me');
  });
  it('dùng lại bản tóm tắt cũ sau khi đổi tên: việc trong bản đó đã theo tên mới', () => {
    const n = two(); pushVersion(n, sum([act('Bản mới')]), {}); const old = n.versions![0].id;
    rename(n, { spk2: 'Mai' }); expect(tasks('Mai')).toEqual([]);
    useVersion(n, old); expect(tasks('Mai')).toEqual(['Việc A']);
  });
  it('chuyển hết dòng sang người khác và đồng ý chuyển việc: người cũ không còn trang, việc sang người mới; Hoàn tác trả lại', () => {
    const n = two(); n.enhanced!.actions.push(act('Việc C', 'spk3')); n.attendees.push('spk3'); render();
    setSpeaker('a', 1, 'spk2'); const lines = $('#toast-root button') as HTMLElement; askBox()!.click();
    expect(page('Bình')).toBeNull(); expect(tasks('Lan')).toEqual(['Việc A', 'Việc B', 'Việc C']);
    lines.click(); // Hoàn tác của thông báo chuyển dòng: trả cả dòng lẫn việc
    expect(tasks('Lan')).toEqual(['Việc A']); expect(tasks('Bình')).toEqual(['Việc B', 'Việc C']);
    expect(n.enhanced!.actions[2].owner).toBe('spk3');
  });
  it('chuyển một phần dòng: người cũ còn nói nên việc giữ nguyên', () => {
    const n = two(); n.transcript.push(line('spk3', 'nữa', 4)); setSpeaker('a', 1, 'spk2');
    expect(tasks('Bình')).toEqual(['Việc B']); expect(tasks('Lan')).toEqual(['Việc A']);
  });
  it('gộp vào Tôi: việc thành của người dùng, không ở trang nào', () => {
    const n = two(); setSpeaker('a', 1, 'me'); askBox()!.click();
    expect(n.enhanced!.actions[1]).not.toHaveProperty('otherOwner'); expect(page('Bình')).toBeNull();
    undoLines(); expect(tasks('Bình')).toEqual(['Việc B']);
  });
});

describe('đường vào trang', () => {
  it('menu tên người nói: mục đầu mở trang; Tôi và nhãn chung không có mục này', () => {
    state.notes = [mk('a', { transcript: [line('spk2'), line('me'), line('spk3')], speakers: { spk2: 'Phạm Lan', spk3: 'Người bên kia' } })];
    location.hash = '#/note/a'; render();
    const menu = (i: number) => { click(`.t-line[data-i="${i}"] [data-action="t-speaker"]`); return $$('.menu:not(.is-leaving) [role^="menuitem"]'); };
    const first = menu(0)[0]; expect(first.textContent).toBe('Mở trang của Phạm Lan'); expect($$('.menu [data-action="t-spk-set"]').length).toBeGreaterThan(1);
    onClick({ target: first, preventDefault() {}, stopPropagation() {} } as any); expect(location.hash).toBe('#/' + personPath(personKey('Phạm Lan')));
    location.hash = '#/note/a'; render();
    for (const i of [1, 2]) expect(menu(i).some(b => b.dataset.action === 'open-person')).toBe(false);
  });
  it('⌘K: tìm không dấu, đứng sau ghi chú; ô trống thì không liệt kê người', () => {
    state.notes = [mk('a', { title: 'Lan hỏi', attendees: ['me', 'Phạm Lan'] })];
    const items = paletteItems('lan'); const i = items.findIndex(x => x.group === 'Người');
    expect(items[0].title).toBe('Lan hỏi'); expect(items[i]).toMatchObject({ title: 'Phạm Lan', sub: '1 cuộc họp chung' });
    items[i].run(); expect(location.hash).toBe('#/' + personPath(personKey('Phạm Lan')));
    expect(paletteItems('').some(x => x.group === 'Người')).toBe(false);
  });
});

it('2.000 ghi chú, lời thoại dài: tính trang và danh sách người đủ nhanh', () => {
  const long = Array.from({ length: 400 }, (_, i) => line(i % 2 ? 'me' : 'spk2', 'x', i));
  state.notes = Array.from({ length: 2000 }, (_, i) => mk('n' + i, { attendees: ['me', 'Phạm Lan', 'Người dự ' + (i % 300)], transcript: long, speakers: { spk2: 'Bình ' + (i % 50), spk3: 'Đã gộp' }, enhanced: sum([act('Việc ' + i, 'Phạm Lan')], ['Q1', 'Q2']) }));
  const t0 = performance.now(); const p = page('Phạm Lan')!; const t1 = performance.now(); const all = allPeople(); const t2 = performance.now();
  expect(p.meetings).toHaveLength(2000); expect(p.tasks).toHaveLength(2000); expect(all).toHaveLength(351);
  console.log(`2000 notes: personPage ${(t1 - t0).toFixed(0)} ms, allPeople ${(t2 - t1).toFixed(0)} ms`);
  expect(t1 - t0).toBeLessThan(500); expect(t2 - t1).toBeLessThan(500);
});
