import { freezeTime, mem, mountApp, toasts } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { calNoteId, upsertEvents } from '../../src/calendar/sync';
import { replaceState, state } from '../../src/core/state';
import { makeBackupFull, readBackup, restoreBackup } from '../../src/data/backup';
import { createFolder, deleteFolder, moveNote, undeleteFolder } from '../../src/data/folders';
import { DATA_VERSION, migrate } from '../../src/data/migrate';
import { blankNote, templateOf } from '../../src/data/query';
import { fresh } from '../../src/data/store';
import type { Note } from '../../src/data/types';
import { isRecurring, parseKeywords, pickTemplate, rememberRecurring, titleHits, titleKey } from '../../src/docs/templates';
import { onClick } from '../../src/events/click';
import { closeModal } from '../../src/overlays/modal';
import { render } from '../../src/router';
import { templateButtonText } from '../../src/screens/editor';
import { validateTemplateForm } from '../../src/screens/templates';
import type { CalendarEvent } from '../../src/platform/bridge';

/* #159: chọn mẫu tự động theo từ khoá trong tiêu đề, thư mục của mẫu, mẫu đã nhớ cho cuộc họp lặp, rồi mẫu mặc định. */
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));
const TODAY = '2026-10-02', TOMORROW = '2026-10-03';
const ev = (id: string, title: string, day = TODAY, hm = '10:00'): CalendarEvent => {
  const start = new Date(`${day}T${hm}`);
  return { id, title, start: start.toISOString(), end: new Date(start.getTime() + 1800e3).toISOString(), allDay: false, calendar: 'Công việc', attendees: [] };
};
const tpl = (id: string) => templateOf(id)!;
// jsdom chưa có scrollIntoView (thẻ mẫu cuộn tới khi focus)
(Element.prototype as any).scrollIntoView ||= function () {};
function click(el: Element | null) { expect(el).not.toBeNull(); onClick({ target: el, preventDefault() {} }); }

beforeEach(() => {
  freezeTime(); mem.clear(); mountApp();
  replaceState(migrate(fresh())); state.settings.onboarded = true; state.settings.defaultTemplate = 'general';
});
afterEach(() => { closeModal(); vi.clearAllTimers(); vi.useRealTimers(); });

describe('pickTemplate', () => {
  it('sự kiện "1:1 Minh / Tuấn Anh" lấy Họp 1:1 khi mẫu đó có từ khoá "1:1"', () => {
    tpl('one-on-one').match = ['1:1'];
    expect(pickTemplate('1:1 Minh / Tuấn Anh')).toEqual({ id: 'one-on-one', by: 'title' });
  });

  it('"phong van" và "Phỏng vấn" (cả NFD) đều khớp luật "phỏng vấn"', () => {
    tpl('interview').match = ['phỏng vấn'];
    for (const title of ['phong van ứng viên', 'Phỏng vấn Backend', 'Phỏng vấn'.normalize('NFD') + ' FE', 'PHỎNG VẤN']) expect(pickTemplate(title).id).toBe('interview');
    // luật gõ không dấu cũng khớp tiêu đề có dấu
    tpl('interview').match = ['phong van'];
    expect(pickTemplate('Phỏng vấn').id).toBe('interview');
  });

  it('không luật nào khớp: mẫu đã nhớ cho cuộc họp lặp, rồi mẫu mặc định', () => {
    expect(pickTemplate('Weekly sync')).toEqual({ id: 'general', by: 'default' });
    state.settings.tplRecurring = { [titleKey('Weekly sync')]: 'brainstorm' };
    expect(pickTemplate('  WEEKLY   sync ')).toEqual({ id: 'brainstorm', by: 'recurring' });
  });

  it('luật theo tiêu đề đứng trước mẫu đã nhớ; mẫu đã nhớ bị xoá thì về mặc định', () => {
    state.settings.tplRecurring = { [titleKey('1:1 Minh')]: 'brainstorm' };
    tpl('one-on-one').match = ['1:1'];
    expect(pickTemplate('1:1 Minh').by).toBe('title');
    tpl('one-on-one').match = [];
    state.settings.tplRecurring = { [titleKey('1:1 Minh')]: 'khong-con' };
    expect(pickTemplate('1:1 Minh')).toEqual({ id: 'general', by: 'default' });
  });

  it('luật theo thư mục chỉ khớp khi biết thư mục; luật theo tiêu đề đứng trước', () => {
    const f = createFolder('Tuyển dụng')!;
    tpl('interview').folder = f.id;
    expect(pickTemplate('Gặp ứng viên').by).toBe('default');
    expect(pickTemplate('Gặp ứng viên', f.id)).toEqual({ id: 'interview', by: 'folder' });
    tpl('sales').match = ['ứng viên'];
    expect(pickTemplate('Gặp ứng viên', f.id)).toEqual({ id: 'sales', by: 'title' });
  });

  it('mẫu mặc định không còn thì "general"', () => {
    state.settings.defaultTemplate = 'khong-co';
    expect(pickTemplate('x')).toEqual({ id: 'general', by: 'default' });
  });

  it('từ khoá rỗng không khớp mọi tiêu đề', () => {
    tpl('sales').match = ['', '  '];
    expect(pickTemplate('Bất kỳ').by).toBe('default');
    expect(titleHits({ match: [','] }, 'a,b')).toBe(true);
  });
});

describe('parseKeywords', () => {
  it('tách dấu phẩy, bỏ rỗng, bỏ trùng (so không dấu), chuẩn NFC', () => {
    expect(parseKeywords(' 1:1, phỏng vấn,, Phong Van ,  ' + 'Phỏng vấn'.normalize('NFD'))).toEqual(['1:1', 'phỏng vấn']);
    expect(parseKeywords('')).toEqual([]);
  });
});

describe('nơi tạo ghi chú', () => {
  it('đồng bộ lịch: ghi chú mới theo luật, ghi lại lý do; các test lịch cũ (mặc định) không đổi', () => {
    tpl('one-on-one').match = ['1:1'];
    const notes: Note[] = [];
    upsertEvents(notes, [ev('a', '1:1 Minh / Tuấn Anh'), ev('b', 'Họp kế hoạch')], [TODAY, TOMORROW]);
    const a = notes.find(n => n.id === calNoteId('a', TODAY, '10:00'))!; const b = notes.find(n => n.id === calNoteId('b', TODAY, '10:00'))!;
    expect(a).toMatchObject({ template: 'one-on-one', tplBy: 'title' });
    expect(b).toMatchObject({ template: 'general', tplBy: 'default' });
  });

  it('blankNote (ghi âm, nhập file, phát hiện cuộc họp) đi qua cùng bộ chọn', () => {
    tpl('interview').match = ['phỏng vấn'];
    expect(blankNote('phong van FE')).toMatchObject({ template: 'interview', tplBy: 'title' });
  });

  it('chuyển ghi chú còn trống, mẫu mặc định, vào thư mục có mẫu: đổi mẫu; ghi chú đã có chữ hay mẫu tự chọn thì giữ', () => {
    const f = createFolder('Bán hàng')!; tpl('sales').folder = f.id;
    const n = blankNote('Gọi khách A') as Note; state.notes.unshift(n);
    moveNote(n, f.id);
    expect(n).toMatchObject({ template: 'sales', tplBy: 'folder' });
    const typed = { ...(blankNote('Gọi khách B') as Note), raw: 'đã gõ' }; moveNote(typed, f.id);
    expect(typed.template).toBe('general');
    const chosen = blankNote('Gọi khách C') as Note; delete chosen.tplBy; chosen.template = 'brainstorm'; moveNote(chosen, f.id);
    expect(chosen.template).toBe('brainstorm');
  });

  it('xoá thư mục bỏ luật thư mục của mẫu; hoàn tác trả lại', () => {
    const f = createFolder('Bán hàng')!; tpl('sales').folder = f.id;
    const r = deleteFolder(f.id)!;
    expect(tpl('sales').folder).toBeUndefined();
    undeleteFolder(r);
    expect(tpl('sales').folder).toBe(f.id);
  });
});

describe('cuộc họp lặp', () => {
  it('ghi chú lịch, hay có ghi chú khác cùng tiêu đề, là cuộc họp lặp; tiêu đề "Ghi chú mới" thì không', () => {
    const a = blankNote('Weekly 1:1') as Note; const b = blankNote('weekly  1:1') as Note;
    state.notes.unshift(a);
    expect(isRecurring(a)).toBe(false);
    state.notes.unshift(b);
    expect(isRecurring(a)).toBe(true);
    expect(isRecurring({ id: 'x', title: 'Họp lẻ', calendar: true })).toBe(true);
    const n1 = blankNote('New note') as Note, n2 = blankNote('Ghi chú mới') as Note; state.notes.unshift(n1, n2, blankNote('New note') as Note);
    expect(isRecurring(n1)).toBe(false);
  });

  it('nhớ mẫu: lần sau dùng lại, ghi chú lịch cùng tiêu đề còn trống đổi theo, ghi chú đã có chữ giữ nguyên', () => {
    const notes: Note[] = [];
    upsertEvents(notes, [ev('w', 'Weekly 1:1', TODAY), ev('w', 'Weekly 1:1', TOMORROW)], [TODAY, TOMORROW]);
    state.notes.unshift(...notes);
    const [today, tomorrow] = [notes.find(n => n.date === TODAY)!, notes.find(n => n.date === TOMORROW)!];
    const typed = { ...(blankNote('Weekly 1:1') as Note), raw: 'ghi dở' }; state.notes.push(typed);
    expect(rememberRecurring(today, 'one-on-one')).toBe(1);
    expect(tomorrow).toMatchObject({ template: 'one-on-one', tplBy: 'recurring' });
    expect(typed.template).toBe('general');
    expect(pickTemplate('weekly 1:1')).toEqual({ id: 'one-on-one', by: 'recurring' });
  });

  it('đổi mẫu ở cuộc họp lặp: hỏi, đồng ý thì nhớ; ghi chú không lặp thì không hỏi', () => {
    const n = blankNote('Weekly 1:1') as Note; n.calendar = true; state.notes.unshift(n);
    history.replaceState(null, '', '#/note/' + n.id); render();
    const b = document.createElement('button'); b.dataset.action = 'tpl-insert'; b.dataset.note = n.id; b.dataset.id = 'one-on-one'; document.body.appendChild(b);
    click(b);
    expect(document.querySelector('#modal-title')?.textContent).toBe('Use this template next time?');
    expect(document.querySelector('#modal-root p')?.textContent).toContain('“Weekly 1:1”');
    (document.querySelector('[data-action="confirm-ok"]') as HTMLElement).click();
    expect(state.settings.tplRecurring).toEqual({ [titleKey('Weekly 1:1')]: 'one-on-one' });

    const lone = blankNote('Họp riêng một lần') as Note; state.notes.unshift(lone); closeModal();
    b.dataset.note = lone.id; b.dataset.id = 'brainstorm';
    history.replaceState(null, '', '#/note/' + lone.id); render();
    click(b);
    expect(document.querySelector('#modal-title')?.textContent).not.toBe('Use this template next time?');
    expect(toasts().join(' ')).toContain('Inserted template');
  });

  it('xoá mẫu bỏ các mục nhớ trỏ tới nó; Hoàn tác trả lại', () => {
    state.templates.push({ id: 'tpl-x', name: 'Riêng', desc: '', sections: ['A'], builtin: false });
    state.settings.tplRecurring = { 'weekly': 'tpl-x', 'khac': 'general' };
    history.replaceState(null, '', '#/templates'); render();
    click(document.querySelector('[data-action="tpl-delete"][data-id="tpl-x"]'));
    expect(state.settings.tplRecurring).toEqual({ khac: 'general' });
    const undo = document.querySelector<HTMLElement>('#toast-root [data-toast-undo]');
    expect(undo).not.toBeNull(); undo!.click();
    expect(state.settings.tplRecurring).toEqual({ khac: 'general', weekly: 'tpl-x' });
  });
});

describe('editor và form mẫu', () => {
  it('nút Mẫu hiện tên mẫu và lý do khi mẫu tự chọn; ghi chú cũ giữ chữ "Template"', () => {
    const n = blankNote('x') as Note;
    expect(templateButtonText({ ...n, template: 'one-on-one', tplBy: 'title' })).toBe('Template: 1:1 meeting · from title');
    expect(templateButtonText({ ...n, template: 'one-on-one', tplBy: 'recurring' })).toContain('used last time');
    expect(templateButtonText({ ...n, tplBy: 'default' })).toBe('Template');
    expect(templateButtonText({ ...n, tplBy: undefined })).toBe('Template');
  });

  it('form mẫu đọc từ khoá và thư mục', () => {
    const f = createFolder('Bán hàng')!;
    history.replaceState(null, '', '#/templates'); render();
    click(document.querySelector('[data-action="tpl-edit"][data-id="sales"]'));
    const form = document.querySelector<HTMLFormElement>('[data-form="template"]')!;
    // Trình duyệt: form.name là ô tên (named property đè thuộc tính name của form); jsdom trả chuỗi thuộc tính, gán lại như trình duyệt
    for (const k of ['name', 'desc', 'sections']) Object.defineProperty(form, k, { value: form.elements.namedItem(k) });
    (form.elements.namedItem('match') as HTMLInputElement).value = 'khách hàng, demo';
    (form.elements.namedItem('folder') as HTMLSelectElement).value = f.id;
    expect(validateTemplateForm(form)).toMatchObject({ match: ['khách hàng', 'demo'], folder: f.id });
    click(document.querySelector('[data-action="tpl-save"]'));
    expect(tpl('sales')).toMatchObject({ match: ['khách hàng', 'demo'], folder: f.id });
    expect(document.querySelector('[data-tpl-card][data-id="sales"] .tpl-auto')?.textContent).toContain('“khách hàng”');
  });
});

describe('migration v11 và sao lưu', () => {
  it('dữ liệu v10: luật hỏng bỏ, mẫu không luật giữ nguyên, nhớ trỏ tới mẫu không còn thì bỏ', () => {
    const s: any = migrate(clone(fresh())); s.schemaVersion = 10;
    s.templates[0].match = 'không phải mảng'; s.templates[1].folder = 'thu-muc-da-xoa'; s.templates[2].match = ['ok', 3, ''];
    s.settings.tplRecurring = { a: 'general', b: 'khong-co', c: 5 };
    const m: any = migrate(s);
    expect(m.schemaVersion).toBe(DATA_VERSION);
    expect(m.templates[0]).not.toHaveProperty('match');
    expect(m.templates[3]).not.toHaveProperty('match');
    expect(m.templates[1]).not.toHaveProperty('folder');
    expect(m.templates[2].match).toEqual(['ok']);
    expect(m.settings.tplRecurring).toEqual({ a: 'general' });
  });

  it('luật mẫu và mẫu đã nhớ còn nguyên sau sao lưu rồi khôi phục', async () => {
    const f = createFolder('Tuyển dụng')!;
    tpl('interview').match = ['phỏng vấn']; tpl('interview').folder = f.id;
    state.settings.tplRecurring = { [titleKey('Weekly 1:1')]: 'one-on-one' };
    const text = await makeBackupFull();
    replaceState(migrate(fresh()));
    expect(tpl('interview').match).toBeUndefined();
    const read = readBackup(text);
    expect(read.ok).toBe(true);
    expect(restoreBackup((read as any).data)).toBe('saved');
    expect(tpl('interview')).toMatchObject({ match: ['phỏng vấn'], folder: f.id });
    expect(state.settings.tplRecurring).toEqual({ [titleKey('Weekly 1:1')]: 'one-on-one' });
  });
});
