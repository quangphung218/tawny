import { freezeTime, mem, mountApp, toasts } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toEnhanced } from '../../src/ai/summary';
import { addVersion, pushVersion, useVersion } from '../../src/ai/versions';
import { replaceState, state } from '../../src/core/state';
import { makeBackup, readBackup, restoreBackup } from '../../src/data/backup';
import { blankNote } from '../../src/data/query';
import { save } from '../../src/data/save';
import { fresh, storeIssue } from '../../src/data/store';
import { noteWritten } from '../../src/data/notes-store';
import type { ActionItem, Note } from '../../src/data/types';
import { onClick } from '../../src/events/click';
import { onChange, onFocusOut } from '../../src/events/forms';
import { setLocale } from '../../src/i18n';
import type { ReminderOp, ReminderResult } from '../../src/platform/bridge';
import { setActionText } from '../../src/reminders/link';
import { rem, startRemindersSync, syncReminders, toggleReminders } from '../../src/reminders/sync';
import { renderSettings } from '../../src/screens/settings';
import { renderTasks } from '../../src/screens/tasks';

vi.mock('../../src/data/notes-store', async orig => { const m = await orig<typeof import('../../src/data/notes-store')>(); return { ...m, noteWritten: vi.fn(m.noteWritten) }; });

/* Việc cần làm sang Lời nhắc (#156): src/reminders/. App Lời nhắc giả trong bộ nhớ, cùng luật với RemindersRules.swift. */

interface Fake { url: string; title: string; due: string; done: boolean; notes?: string; list?: string }
const FOREIGN: Fake = { url: '', title: 'Mua sữa', due: '2026-10-05', done: false };
const apple = { status: 'granted' as 'granted' | 'prompt' | 'denied', fail: '' as '' | 'missing' | 'denied' | 'error', items: [] as Fake[], lists: [{ id: 'L1', title: 'Nhắc việc' }] };
const mark = (i: Fake) => /^tawny:\/\/note\/([\w-]+)\?task=(r[0-9a-f]{32})$/.exec(i.url);
const ours = () => apple.items.filter(mark);
const find = (key: string) => apple.items.find(i => mark(i)?.[2] === key);
let onApply: (ops: ReminderOp[]) => void = () => {};
let afterApply: () => void = () => {};
/** Lỗi lúc ghi: cả lô, hay từng lệnh */
let wholeFail = false; let opFail: (o: ReminderOp) => boolean = () => false;
const api = {
  status: vi.fn(async () => (apple.fail === 'missing' ? { ok: false, kind: 'missing' } : { ok: true, status: apple.status })),
  ask: vi.fn(async () => { apple.status = 'granted'; return { ok: true, status: apple.status }; }),
  read: vi.fn(async () => (apple.fail ? { ok: false, kind: apple.fail } : { ok: true, lists: apple.lists, items: ours().map(i => ({ key: mark(i)![2], note: mark(i)![1], title: i.title, due: i.due, done: i.done })) })),
  apply: vi.fn(async (list: string, ops: ReminderOp[]) => {
    if (api.apply.mock.calls.length > 100) state.settings.reminders!.on = false; // đồng bộ lặp không dừng thì ngắt, để test đỏ chứ không chạy mãi
    onApply(ops); if (wholeFail) return { ok: false, kind: 'error' };
    const results = ops.map((o): ReminderResult => {
      if (opFail(o)) return { key: o.key, ok: false, kind: 'error' };
      const cur = find(o.key);
      if (o.op === 'add') {
        if (cur) return { key: o.key, ok: true, existed: true };
        if (list && !apple.lists.some(l => l.id === list)) return { key: o.key, ok: false, kind: 'list' };
        apple.items.push({ url: `tawny://note/${o.note}?task=${o.key}`, title: o.title, due: o.due, done: o.done, notes: o.notes, list }); return { key: o.key, ok: true };
      }
      if (!cur) return { key: o.key, ok: false, kind: 'missing' };
      if (o.op === 'remove') apple.items.splice(apple.items.indexOf(cur), 1); else { const { op: _o, key: _k, ...f } = o; Object.assign(cur, f); }
      return { key: o.key, ok: true };
    });
    afterApply();
    return { ok: true, results };
  }),
};

const task = (text: string, extra: Partial<ActionItem> = {}): ActionItem => ({ text, owner: 'me', done: false, ...extra });
const summary = (...actions: ActionItem[]) => ({ summary: 'Tóm tắt', points: [], decisions: [], actions, questions: [] });
const meta = { provider: 'ollama', model: 'm', seconds: 1, sample: false };
function addNote(actions: ActionItem[] | null = null): Note {
  const n = blankNote('Họp tuần') as Note; n.raw = 'Nội dung họp tuần này của nhóm'; n.enhanced = actions ? summary(...actions) as any : null;
  state.notes.unshift(n); return n;
}
const acts = (n: Note) => n.enhanced!.actions;
const el = (action: string, data: Record<string, string>) => { const b = document.createElement('button'); b.dataset.action = action; Object.assign(b.dataset, data); document.body.appendChild(b); return b; };
const click = (action: string, data: Record<string, string>) => { const b = el(action, data); onClick({ target: b, preventDefault() {}, stopPropagation() {} } as any); b.remove(); };
const dialog = () => document.querySelector<HTMLElement>('#modal-root');
const confirm = (alsoReminders: boolean) => { const box = dialog()!.querySelector<HTMLInputElement>('#remove-reminders')!; box.checked = alsoReminders; dialog()!.querySelector<HTMLElement>('[data-action="confirm-ok"]')!.click(); };
/** Chạy xong lần đồng bộ, kể cả lần nối tiếp */
const sync = async () => { save(); await syncReminders(); };
/** Bật, rồi một bản tóm tắt mới có các việc này */
async function sent(...actions: ActionItem[]) {
  toggleReminders(true); await syncReminders(); vi.advanceTimersByTime(1000);
  const n = addNote(); pushVersion(n, summary(...actions), meta); await sync(); return n;
}

beforeEach(() => {
  freezeTime(); mem.clear(); mountApp(); replaceState(fresh()); state.settings.onboarded = true; state.settings.uiLang = 'en'; state.notes = [];
  Object.assign(apple, { status: 'granted', fail: '', items: [{ ...FOREIGN }], lists: [{ id: 'L1', title: 'Nhắc việc' }] });
  Object.assign(rem, { state: 'off', lists: [], stale: [] }); onApply = () => {}; afterApply = () => {}; wholeFail = false; opFail = () => false; location.hash = '';
  for (const f of Object.values(api)) f.mockClear();
  (window as any).tawny = { platform: 'darwin', calendar: { status: async () => ({ ok: false, kind: 'missing' }) }, reminders: api };
});
afterEach(() => {
  // Không ca nào được đụng tới lời nhắc của người dùng
  expect(apple.items.find(i => !mark(i))).toEqual(FOREIGN);
  delete (window as any).tawny; vi.clearAllTimers(); vi.useRealTimers();
});

describe('bật, tắt và quyền', () => {
  it('mặc định tắt: không gọi helper lần nào', async () => {
    addNote([task('A')]); await sync();
    expect(api.status).not.toHaveBeenCalled(); expect(rem.state).toBe('off');
    expect(renderSettings()).toContain('data-action="reminders-toggle" >');
  });
  it('chỉ hỏi quyền lúc người dùng bật; đồng bộ nền gặp quyền chưa hỏi thì không hỏi', async () => {
    apple.status = 'prompt'; toggleReminders(true); await syncReminders();
    expect(api.ask).toHaveBeenCalledTimes(1); expect(rem.state).toBe('ok');
    apple.status = 'prompt'; await syncReminders();
    expect(api.ask).toHaveBeenCalledTimes(1); expect(rem.state).toBe('prompt');
  });
  it('bật không gửi việc cũ; gửi được từng việc ở màn Việc cần làm', async () => {
    const n = addNote([task('Việc cũ (hạn: 05/10)'), task('Việc cũ hai')]);
    toggleReminders(true); await sync(); expect(ours()).toEqual([]);
    document.querySelector('#view')!.innerHTML = renderTasks();
    expect(document.querySelectorAll('[data-action="send-reminder"]')).toHaveLength(2);
    click('send-reminder', { note: n.id, index: '0' }); await sync();
    expect(ours()).toMatchObject([{ title: 'Việc cũ', due: '2026-10-05', done: false }]);
    expect(renderTasks().match(/data-action="send-reminder"/g)).toHaveLength(1);
  });
  it.each([['missing', 'can’t use Reminders'], ['denied', 'blocking Reminders access'], ['error', 'Couldn’t sync with Reminders']] as const)('%s: hiện trạng thái, việc giữ nguyên, không lỗi console', async (kind, text) => {
    const n = await sent(task('A')); const was = JSON.stringify(acts(n));
    const err = vi.spyOn(console, 'error'); apple.fail = kind; await sync();
    expect(rem.state).toBe(kind); expect(renderSettings()).toContain(text); expect(JSON.stringify(acts(n))).toBe(was); expect(err).not.toHaveBeenCalled(); err.mockRestore();
    apple.fail = ''; await sync(); expect(rem.state).toBe('ok'); expect(ours()).toHaveLength(1);
  });
  it('bridge lỗi (IPC reject): trạng thái error, không unhandled', async () => {
    toggleReminders(true); await syncReminders(); api.read.mockRejectedValueOnce(new Error('x')); await syncReminders(); expect(rem.state).toBe('error');
  });
  it('web, Linux, Windows: ẩn ở Cài đặt và Việc cần làm', () => {
    state.settings.reminders = { on: true, list: '', since: 0, del: [] }; addNote([task('A')]);
    delete (window as any).tawny.reminders;
    expect(renderSettings()).not.toContain('reminders-toggle'); expect(renderTasks()).not.toContain('send-reminder');
  });
  it('danh sách đã chọn không còn: báo chọn lại, không tạo ở danh sách khác', async () => {
    toggleReminders(true); state.settings.reminders!.list = 'GONE'; vi.advanceTimersByTime(10);
    const n = addNote(); pushVersion(n, summary(task('A')), meta); await sync();
    expect(rem.state).toBe('nolist'); expect(ours()).toEqual([]);
    state.settings.reminders!.list = 'L1'; await sync(); expect(ours()).toMatchObject([{ title: 'A', list: 'L1' }]); expect(rem.state).toBe('ok');
  });
});

describe('gửi việc mới', () => {
  it('chỉ việc của tôi, còn mở; tên bỏ phần hạn đã đọc được, kèm tên cuộc họp', async () => {
    const n = addNote(); n.whisper = { lang: 'vietnamese' }; n.attendees = ['me', 'Lena Novak']; state.settings.name = 'Quang Phung';
    toggleReminders(true); await syncReminders();
    const e = toEnhanced({ tong_quan: 'x', viec_can_lam: [
      { viec: 'Gửi báo cáo', nguoi: 'Quang', han: '2026-10-10' }, { viec: 'Đặt phòng', nguoi: '', han: 'cuối tháng' },
      { viec: 'Duyệt hợp đồng', nguoi: 'Lena', han: '' }, { viec: 'Gọi khách', nguoi: 'James', han: '' }] }, n);
    expect(e.actions.map((a: ActionItem) => [a.owner, a.due, a.otherOwner])).toEqual([['me', '2026-10-10', undefined], ['me', undefined, undefined], ['Lena Novak', undefined, undefined], ['me', undefined, 'James']]);
    expect(e.actions[0].text).toBe('Gửi báo cáo (hạn: 2026-10-10)');
    pushVersion(n, e, meta); await sync();
    expect(ours().map(i => [i.title, i.due])).toEqual([['Gửi báo cáo', '2026-10-10'], ['Đặt phòng (hạn: cuối tháng)', '']]);
    expect(ours()[0].notes).toContain('Họp tuần');
  });
  it.each(['James', 'Ann', 'Minh'])('tên hiển thị trống ("Me"): việc của %s không bị coi là của tôi', name => {
    state.settings.name = ''; const n = addNote();
    expect(toEnhanced({ viec_can_lam: [{ viec: 'A', nguoi: name }] }, n).actions[0].otherOwner).toBe(name);
  });
  it('việc thêm tay: gửi sau khi được đặt tên, không gửi chữ giữ chỗ', async () => {
    const n = await sent(); click('add-action', { note: n.id }); await sync(); expect(ours()).toEqual([]);
    setActionText(n, acts(n)[0], 'Gọi Lan (hạn: 10/10)'); await sync();
    expect(ours()).toMatchObject([{ title: 'Gọi Lan', due: '2026-10-10' }]);
  });
  it('ghi chú mẫu không bao giờ gửi', async () => {
    replaceState(fresh()); toggleReminders(true); await syncReminders();
    const n = state.notes.find(x => x.enhanced)!; pushVersion(n, summary(task('A')), meta); await sync(); expect(ours()).toEqual([]);
  });
});

describe('trạng thái xong hai chiều', () => {
  const both = async (a: boolean, b: boolean, base: boolean) => {
    const n = await sent(task('A')); acts(n)[0].done = base; await sync(); expect(ours()[0].done).toBe(base);
    acts(n)[0].done = a; ours()[0].done = b; await sync();
    expect(ours()[0].done).toBe(acts(n)[0].done); return acts(n)[0].done;
  };
  // Mốc lần trước, Tawny, Lời nhắc → kết quả: bên nào khác mốc thì theo bên đó
  it.each([[false, false, false, false], [false, true, false, true], [false, false, true, true], [false, true, true, true], [true, true, true, true], [true, false, true, false], [true, true, false, false], [true, false, false, false]])('mốc %s, Tawny %s, Lời nhắc %s → %s', async (base, a, b, want) => {
    expect(await both(a, b, base)).toBe(want);
  });
  it('chưa có mốc mà hai bên khác nhau: đã xong thắng', async () => {
    const n = await sent(task('A')); delete acts(n)[0].reminderSync; ours()[0].done = true; await sync(); expect(acts(n)[0].done).toBe(true);
    delete acts(n)[0].reminderSync; ours()[0].done = false; await sync(); expect(ours()[0].done).toBe(true);
  });
  it('người dùng tick trong lúc đang ghi sang Lời nhắc: không mất lần tick', async () => {
    const n = await sent(task('A'), task('B')); acts(n)[0].done = true;
    onApply = () => { acts(n)[1].done = true; onApply = () => {}; }; await sync(); await sync();
    expect(ours().map(i => i.done)).toEqual([true, true]); expect(acts(n).map(a => a.done)).toEqual([true, true]);
  });
});

describe('sửa', () => {
  it('sửa chữ, sửa hạn, bỏ hạn: lời nhắc đổi theo, chỉ ghi trường đã đổi', async () => {
    const n = await sent(task('Gửi báo cáo (hạn: 10/10)', { due: '2026-10-10' })); const a = acts(n)[0];
    ours()[0].due = '2026-10-12'; // người dùng dời hạn trong Lời nhắc
    const box = document.createElement('span'); Object.assign(box.dataset, { enh: 'actions', index: '0', note: n.id }); box.setAttribute('contenteditable', 'true');
    box.textContent = 'Gửi báo cáo quý (hạn: 10/10)'; onFocusOut({ target: box }); await sync();
    expect(ours()).toMatchObject([{ title: 'Gửi báo cáo quý', due: '2026-10-12' }]);
    setActionText(n, a, 'Gửi báo cáo quý (hạn: 15/10)'); await sync(); expect(ours()).toMatchObject([{ title: 'Gửi báo cáo quý', due: '2026-10-15' }]);
    setActionText(n, a, 'Gửi báo cáo quý'); await sync(); expect(a.due).toBeUndefined(); expect(ours()).toMatchObject([{ due: '' }]);
    ours()[0].title = 'Tên sửa trên iPhone'; await sync(); expect(ours()[0].title).toBe('Tên sửa trên iPhone');
  });
  it('tick qua toggle-action tự đẩy sang sau khi lưu', async () => {
    const n = await sent(task('A')); startRemindersSync(() => {});
    const c = document.createElement('input'); c.type = 'checkbox'; c.checked = true; Object.assign(c.dataset, { action: 'toggle-action', note: n.id, index: '0' });
    const li = document.createElement('li'); li.className = 'task-row'; li.appendChild(c); document.body.appendChild(li);
    onChange({ target: c }); await vi.advanceTimersByTimeAsync(900); expect(ours()[0].done).toBe(true);
  });
});

describe('không tạo trùng', () => {
  it('tóm tắt lại: đúng chữ, đổi vài chữ, đổi thứ tự', async () => {
    const n = await sent(task('Gửi báo cáo tuần cho Lan'), task('Đặt phòng họp lớn')); const keys = acts(n).map(a => a.reminderId);
    pushVersion(n, summary(task('Đặt phòng họp lớn'), task('Gửi báo cáo tuần này cho chị Lan')), meta); await sync();
    expect(acts(n).map(a => a.reminderId)).toEqual([keys[1], keys[0]]);
    expect(ours().map(i => i.title).sort()).toEqual(['Gửi báo cáo tuần này cho chị Lan', 'Đặt phòng họp lớn'].sort());
  });
  it('việc khác hẳn không nhận nhầm khoá; việc đã xong không lây sang việc gần giống', async () => {
    const n = await sent(task('Gửi báo cáo cho Lan')); acts(n)[0].done = true; await sync(); const key = acts(n)[0].reminderId;
    pushVersion(n, summary(task('Gửi báo cáo cho Minh')), meta);
    expect(acts(n)[0].done).toBe(false); expect(acts(n)[0].reminderId).not.toBe(key);
  });
  it('hai việc trùng chữ: mỗi việc một khoá', async () => {
    const n = await sent(task('A'), task('A')); pushVersion(n, summary(task('A'), task('A')), meta); await sync();
    expect(new Set(acts(n).map(a => a.reminderId)).size).toBe(2); expect(ours()).toHaveLength(2);
  });
  it('đổi qua lại giữa các phiên bản', async () => {
    const n = await sent(task('Gửi báo cáo')); const v1 = n.vActive!; const v2 = addVersion(n, summary(task('Gửi báo cáo')), meta);
    for (const v of [v2, v1, v2]) { useVersion(n, v); await sync(); }
    expect(ours()).toHaveLength(1);
  });
  it('tóm tắt lại giữ đủ việc cũ và có thêm việc: việc thêm được gửi', async () => {
    const n = await sent(task('Đặt phòng họp')); pushVersion(n, summary(task('Đặt phòng họp'), task('Ký hợp đồng')), meta); await sync(); expect(ours()).toHaveLength(2);
  });
  it('chạy hai model: bản chưa dùng không gửi, chọn bản nào thì gửi bản đó', async () => {
    const n = await sent(); const [a] = [summary(task('Đặt phòng')), summary(task('Ký hợp đồng'))].map(e => addVersion(n, e, meta)); await sync(); expect(ours()).toEqual([]);
    useVersion(n, a); await sync(); expect(ours().map(i => i.title)).toEqual(['Đặt phòng']);
  });
  it('phiên bản có từ trước lúc bật: dùng lại thì không tự gửi', async () => {
    const n = addNote([task('Việc cũ')]); pushVersion(n, summary(task('Khác hẳn')), meta); const old = n.versions![0].id; n.versions![0].at = Date.now();
    vi.advanceTimersByTime(1000); toggleReminders(true); await syncReminders(); useVersion(n, old); await sync(); expect(ours()).toEqual([]);
  });
  it('model viết lại bằng câu khác hẳn: không tự gửi thêm; báo lời nhắc của bản cũ, người dùng bấm mới xoá', async () => {
    const n = await sent(task('Đặt phòng họp')); pushVersion(n, summary(task('Ký hợp đồng')), meta); await sync();
    expect(ours().map(i => i.title)).toEqual(['Đặt phòng họp']); click('send-reminder', { note: n.id, index: '0' }); await sync();
    expect(ours()).toHaveLength(2); expect(renderTasks()).toContain('1 reminder belongs to an earlier summary');
    click('reminders-stale', {}); dialog()!.querySelector<HTMLElement>('[data-action="confirm-ok"]')!.click(); await sync();
    expect(ours().map(i => i.title)).toEqual(['Ký hợp đồng']);
  });
  it('chưa có quyền, tóm tắt lại rồi đổi phiên bản: có quyền thì chỉ tạo việc của bản đang dùng', async () => {
    toggleReminders(true); await syncReminders(); vi.advanceTimersByTime(1000); apple.fail = 'denied'; const n = addNote(); pushVersion(n, summary(task('Đặt phòng họp')), meta); await sync(); const v1 = n.vActive!;
    pushVersion(n, summary(task('Ký hợp đồng')), meta); await sync(); apple.fail = ''; await sync(); expect(ours().map(i => i.title)).toEqual(['Ký hợp đồng']);
    useVersion(n, v1); await sync(); expect(ours()).toHaveLength(1);
  });
  it('hai lần đồng bộ chồng nhau', async () => {
    toggleReminders(true); await syncReminders(); const n = addNote(); pushVersion(n, summary(task('A')), meta);
    await Promise.all([syncReminders(), syncReminders(), syncReminders()]); expect(ours()).toHaveLength(1);
  });
  it('app thoát sau khi tạo lời nhắc, trước khi nhận kết quả: lần sau nối lại', async () => {
    toggleReminders(true); await syncReminders(); const n = addNote(); pushVersion(n, summary(task('A')), meta);
    let disk = ''; onApply = ops => { if (ops.some(o => o.op === 'add')) disk = mem.get('tawny-v1')!; }; // đĩa đúng lúc tạo
    await sync(); onApply = () => {};
    expect(JSON.parse(disk).notes[0].enhanced.actions[0].reminderId).toMatch(/^r[0-9a-f]{32}$/);
    replaceState(JSON.parse(disk)); await sync(); await sync();
    expect(ours()).toHaveLength(1); expect(state.notes[0].enhanced!.actions[0].reminderSync).toEqual({ title: 'A', due: '', done: false });
  });
  it('không lưu được khoá thì không tạo lời nhắc', async () => {
    toggleReminders(true); await syncReminders(); const n = addNote(); pushVersion(n, summary(task('A')), meta);
    const set = localStorage.setItem; (localStorage as any).setItem = () => { throw new Error('full'); };
    await syncReminders(); (localStorage as any).setItem = set; expect(ours()).toEqual([]);
    await sync(); expect(ours()).toHaveLength(1);
  });
  it('khôi phục bản sao lưu: trước lúc gửi (gửi lại thì nối vào lời nhắc cũ) và sau lúc gửi', async () => {
    toggleReminders(true); await syncReminders(); const n = addNote([task('A')]); const before = makeBackup();
    click('send-reminder', { note: n.id, index: '0' }); await sync(); const after = makeBackup(); expect(ours()).toHaveLength(1);
    const restore = (s: string) => { const r = readBackup(s); expect(r.ok).toBe(true); restoreBackup((r as any).data); };
    restore(after); await sync(); expect(ours()).toHaveLength(1);
    restore(before); await sync(); expect(ours()).toHaveLength(1);
    click('send-reminder', { note: n.id, index: '0' }); await sync(); expect(ours()).toHaveLength(1);
  });
  it('khôi phục không bật Lời nhắc và không nhận hàng chờ xoá của máy khác', async () => {
    toggleReminders(true); await syncReminders(); state.settings.reminders!.del = ['r' + 'a'.repeat(32)]; const s = makeBackup();
    delete state.settings.reminders; restoreBackup((readBackup(s) as any).data); expect(state.settings.reminders).toBeUndefined();
    await sync(); expect(api.ask).not.toHaveBeenCalled();
  });
  it('bản sao lưu của máy khác: tóm tắt ghi giờ tương lai và khoá còn chờ gửi đều không tự gửi', async () => {
    toggleReminders(true); await syncReminders(); const n = addNote([task('A', { reminderId: 'r' + 'c'.repeat(32) })]);
    (n as any).vActive = 'v2'; n.versions = [{ id: 'v1', at: Date.now() - 1, data: summary(task('B')) }, { id: 'v2', at: Date.now(), data: null }]; const s = makeBackup();
    vi.advanceTimersByTime(5000); restoreBackup((readBackup(s) as any).data); await sync(); useVersion(state.notes[0], 'v1'); await sync(); expect(ours()).toEqual([]);
  });
  it('nhân đôi ghi chú: bản sao không chung lời nhắc', async () => {
    const n = await sent(task('A')); addVersion(n, summary(task('A')), meta); click('duplicate-note', { note: n.id }); await sync();
    const copy = state.notes.find(x => x !== n)!; expect(JSON.stringify(copy)).not.toContain('reminderId'); expect(ours()).toHaveLength(1);
  });
});

describe('chỉ đụng tới lời nhắc của Tawny', () => {
  it('khoá lạ, khoá trùng trong dữ liệu nhập: bỏ khoá, không gửi lệnh nào', async () => {
    const n = await sent(task('A')); const key = acts(n)[0].reminderId!;
    const m = addNote([task('X', { reminderId: 'x-apple-reminder://B5F1' }), task('Y', { reminderId: '../..' }), task('Z', { reminderId: 5 as any })]); state.notes.push(state.notes.shift()!);
    acts(m).push(task('Trùng', { reminderId: key, reminderSync: { title: 'A', due: '', done: false } })); api.apply.mockClear();
    await sync(); await sync(); expect(api.apply).not.toHaveBeenCalled();
    expect(acts(m).every(a => a.reminderId === undefined)).toBe(true); expect(ours()).toMatchObject([{ title: 'A' }]);
  });
  it('một việc hỏng không làm việc khác ngừng đồng bộ', async () => {
    const n = await sent(task('A'), task('B'), task('C'), task('D \ud83d')); Object.assign(acts(n)[0], { text: '' }); Object.assign(acts(n)[1], { due: '2026-02-30' }); acts(n)[2].done = true; acts(n).push(null as any, task('x', { text: 7 as any, reminderId: 'r' + 'd'.repeat(32) }));
    await sync(); expect(rem.state).toBe('ok'); expect(ours().map(i => [i.title, i.due, i.done])).toEqual([['A', '', false], ['B', '', false], ['C', '', true], ['D', '', false]]);
    acts(n).splice(4);
  });
  it('khoá đúng dạng nhưng không có ở máy này: việc giữ nguyên, không tạo, không xoá', async () => {
    toggleReminders(true); await syncReminders(); const n = addNote([task('X', { reminderId: 'r' + '0'.repeat(32), reminderSync: { title: 'X', due: '', done: false } })]);
    await sync(); expect(ours()).toEqual([]); expect(acts(n)[0]).toMatchObject({ text: 'X', done: false, reminderGone: true });
  });
});

describe('chạy nền', () => {
  it('không có gì đổi thì lần lưu không gọi helper; lần đồng bộ không tự gọi lại', async () => {
    const n = await sent(task('A')); startRemindersSync(() => {}); await vi.advanceTimersByTimeAsync(10); api.read.mockClear(); save(); await vi.advanceTimersByTimeAsync(5000); expect(api.read).not.toHaveBeenCalled();
    acts(n)[0].done = true; save(); await vi.advanceTimersByTimeAsync(5000); expect(api.read).toHaveBeenCalledTimes(1);
  });
  it('đang sửa chữ ở bản tóm tắt thì chờ rời ô mới vẽ lại', async () => {
    await sent(task('A'), task('B')); const draw = vi.fn(); startRemindersSync(draw); await vi.advanceTimersByTimeAsync(10); draw.mockClear();
    const box = document.createElement('span'); box.dataset.enh = 'actions'; box.setAttribute('contenteditable', 'true'); box.tabIndex = 0; document.body.appendChild(box); box.focus();
    ours()[0].done = true; await syncReminders(); ours()[0].done = false; await syncReminders(); expect(draw).not.toHaveBeenCalled();
    box.blur(); await vi.advanceTimersByTimeAsync(1); expect(draw).toHaveBeenCalledTimes(1);
  });
});

/** Bật và chạy nền, chưa có việc nào */
async function background() { toggleReminders(true); await syncReminders(); startRemindersSync(() => {}); await vi.advanceTimersByTimeAsync(1000); api.read.mockClear(); api.apply.mockClear(); }
const many = (count: number) => Array.from({ length: count }, (_, i) => task(`Việc ${i}`));
const minute = () => vi.advanceTimersByTimeAsync(60_000);
const tasksView = () => { location.hash = '#/tasks'; const v = document.querySelector<HTMLElement>('#view')!; v.innerHTML = renderTasks(); return v; };

describe('lệnh ghi lỗi', () => {
  it.each([
    ['danh sách đã chọn không còn', 1, () => { state.settings.reminders!.list = 'GONE'; }, 'nolist'], ['từng lệnh lỗi', 1, () => { opFail = () => true; }, 'error'], ['cả lô lỗi', 1, () => { wholeFail = true; }, 'error'],
    ['501 việc, từng lệnh lỗi', 501, () => { opFail = () => true; }, 'error'], ['501 việc, cả lô lỗi', 501, () => { wholeFail = true; }, 'error'],
  ] as const)('%s: không tự thử lại trong 60 giây; focus thì thử lại', async (_name, count, broken, kind) => {
    await background(); broken();
    const n = addNote(); pushVersion(n, summary(...many(count)), meta); save(); await minute();
    expect(api.read).toHaveBeenCalledTimes(1); expect(api.apply.mock.calls.length).toBeLessThanOrEqual(1); expect(rem.state).toBe(kind); expect(ours()).toEqual([]);
    // Lần lưu không liên quan (gõ ghi chú) không phải là lý do thử lại
    n.raw += ' thêm'; save(); await minute(); expect(api.read).toHaveBeenCalledTimes(1);
    state.settings.reminders!.list = ''; wholeFail = false; opFail = () => false; window.dispatchEvent(new Event('focus')); await vi.advanceTimersByTimeAsync(10);
    expect(ours()).toHaveLength(count); expect(rem.state).toBe('ok');
  });
  it.each(['denied', 'missing', 'error'] as const)('%s mà có việc chờ gửi: lần lưu không liên quan không gọi helper', async kind => {
    await background(); apple.fail = kind; const n = addNote(); pushVersion(n, summary(task('A')), meta); save(); await minute(); expect(rem.state).toBe(kind);
    api.status.mockClear(); n.raw += ' thêm'; save(); await minute(); expect(api.status).not.toHaveBeenCalled();
  });
  it('lệnh lỗi đúng lúc nhận tick từ iPhone: lần lưu của chính lần đồng bộ không hẹn lần sau', async () => {
    await background(); const n = addNote(); pushVersion(n, summary(task('A')), meta); save(); await minute(); api.read.mockClear();
    opFail = () => true; ours()[0].done = true; setActionText(n, acts(n)[0], 'A đổi'); save(); await minute(); expect(acts(n)[0].done).toBe(true); expect(api.read).toHaveBeenCalledTimes(1);
  });
  it('đang lỗi mà người dùng đổi việc thì thử lại, mỗi thay đổi một lần', async () => {
    await background(); opFail = () => true; const n = addNote(); pushVersion(n, summary(task('A'), task('B')), meta); save(); await minute(); api.read.mockClear();
    setActionText(n, acts(n)[0], 'A đổi'); save(); await minute(); expect(api.read).toHaveBeenCalledTimes(1);
    acts(n)[1].done = true; save(); await minute(); acts(n)[1].done = false; save(); await minute(); expect(api.read).toHaveBeenCalledTimes(2);
  });
  it.each(['read', 'apply'] as const)('người dùng sửa việc trong lúc %s đang chạy: thay đổi vẫn sang Lời nhắc, không cần focus', async at => {
    await background(); const n = addNote(); pushVersion(n, summary(task('A'), task('B')), meta); save(); await minute();
    const edit = () => { acts(n)[1].done = true; setActionText(n, acts(n)[0], 'A mới'); save(); };
    if (at === 'read') api.read.mockImplementationOnce(async () => { const r = await api.read(); edit(); return r; }); else onApply = () => { onApply = () => {}; edit(); };
    setActionText(n, acts(n)[0], 'A đổi'); save(); await minute();
    expect(ours().map(i => [i.title, i.done])).toEqual([['A mới', false], ['B', true]]);
  });
  it('hơn 500 việc: gửi hết trong một lần đồng bộ', async () => {
    await background(); const n = addNote(); pushVersion(n, summary(...many(1001)), meta); save(); await minute(); expect(ours()).toHaveLength(1001); expect(api.apply).toHaveBeenCalledTimes(3);
  });
  it('500 việc luôn lỗi không chặn việc thứ 501: lần sau việc đó được gửi', async () => {
    await background(); opFail = o => o.op === 'add' && o.title !== 'Việc 500'; const n = addNote(); pushVersion(n, summary(...many(501)), meta); save(); await minute(); expect(ours()).toEqual([]);
    await syncReminders(); expect(ours().map(i => i.title)).toEqual(['Việc 500']);
  });
  it('danh sách đã chọn vừa bị xoá: báo ngay khi đọc, vẫn ghi vào lời nhắc đã có', async () => {
    const n = await sent(task('A')); state.settings.reminders!.list = 'GONE'; acts(n)[0].done = true; await sync(); expect(rem.state).toBe('nolist'); expect(ours()[0].done).toBe(true);
  });
  it('khoá chưa ghi được xuống đĩa: không tạo lời nhắc, báo lỗi, không lặp', async () => {
    await background(); vi.mocked(noteWritten).mockResolvedValueOnce(false); const n = addNote(); pushVersion(n, summary(task('A')), meta); save(); await minute();
    expect(noteWritten).toHaveBeenCalled(); expect(api.apply).not.toHaveBeenCalled(); expect(rem.state).toBe('error'); expect(api.read).toHaveBeenCalledTimes(1); await syncReminders(); expect(ours()).toHaveLength(1);
  });
  it('kho dữ liệu hỏng chưa sao lưu được: không gọi helper', async () => {
    await sent(task('A')); api.status.mockClear(); storeIssue.kind = 'blocked';
    try { await syncReminders(); expect(api.status).not.toHaveBeenCalled(); } finally { storeIssue.kind = ''; }
  });
  it('lời nhắc tải về giữa lúc đọc và lúc tạo (existed): không coi là đã thống nhất, lần sau so từng trường', async () => {
    toggleReminders(true); await syncReminders(); vi.advanceTimersByTime(1000); const n = addNote(); pushVersion(n, summary(task('A')), meta); const key = acts(n)[0].reminderId;
    onApply = () => { onApply = () => {}; apple.items.push({ url: `tawny://note/${n.id}?task=${key}`, title: 'A', due: '', done: true }); };
    await sync(); expect(acts(n)[0].reminderSync).toBeUndefined(); await sync(); expect(acts(n)[0].done).toBe(true); expect(ours()).toMatchObject([{ done: true }]);
  });
  it('tóm tắt lại trong lúc đang tạo: việc giữ khoá ở bản mới nhận mốc', async () => {
    toggleReminders(true); await syncReminders(); vi.advanceTimersByTime(1000); const n = addNote(); pushVersion(n, summary(task('A')), meta);
    onApply = () => { onApply = () => {}; pushVersion(n, summary(task('A')), meta); }; await sync(); expect(acts(n)[0].reminderSync).toEqual({ title: 'A', due: '', done: false }); expect(ours()).toHaveLength(1);
  });
});

describe('giao diện nói đúng trạng thái', () => {
  it.each([['denied', 'blocking Reminders access'], ['missing', 'can’t use Reminders'], ['prompt', 'needs access to Reminders'], ['error', 'Couldn’t sync with Reminders'], ['nolist', 'no longer available']] as const)('%s: việc chưa tạo ghi "đang chờ gửi", có dòng lý do và link Cài đặt, xoá việc không hỏi lời nhắc', async (kind, text) => {
    const n = await sent(task('A')); n.enhanced!.actions.push(task('B')); save();
    if (kind === 'nolist') state.settings.reminders!.list = 'GONE'; else if (kind === 'prompt') apple.status = 'prompt'; else apple.fail = kind;
    await sync(); expect(rem.state).toBe(kind); expect(tasksView().querySelector('#reminders-stuck')).toBeNull(); // chưa có việc chờ gửi
    click('send-reminder', { note: n.id, index: '1' }); await sync(); const v = tasksView();
    expect([...v.querySelectorAll('.task-reminder')].map(x => x.textContent)).toEqual(['In Reminders', 'Waiting to be sent']);
    expect(v.querySelector('#reminders-stuck')!.textContent).toContain(text); expect(v.querySelector('#reminders-stuck a')!.getAttribute('href')).toBe('#/settings#detect');
    click('remove-action', { note: n.id, index: '1' }); expect(acts(n)).toHaveLength(1); // xoá ngay, không hỏi
    click('delete-note', { note: n.id }); expect(dialog()!.textContent).toContain('Also delete its reminder'); // chỉ tính việc A
  });
  it('một lệnh tạo lỗi: trạng thái là lỗi, không phải Đã kết nối', async () => {
    toggleReminders(true); await syncReminders(); vi.advanceTimersByTime(1000); opFail = o => o.op === 'add' && o.title === 'B'; const n = addNote(); pushVersion(n, summary(task('A'), task('B')), meta); await sync();
    expect(rem.state).toBe('error'); expect(renderSettings()).not.toContain('Connected'); expect([...tasksView().querySelectorAll('.task-reminder')].map(x => x.textContent)).toEqual(['In Reminders', 'Waiting to be sent']);
    click('remove-action', { note: n.id, index: '1' }); expect(acts(n)).toHaveLength(1);
  });
  it('lệnh tạo đã gửi mà không biết kết quả: xoá việc thì hỏi, chọn xoá thì lời nhắc bị xoá', async () => {
    toggleReminders(true); await syncReminders(); vi.advanceTimersByTime(1000); const n = addNote(); pushVersion(n, summary(task('A')), meta);
    api.apply.mockImplementationOnce(async (_l, ops) => { const o = ops[0] as any; apple.items.push({ url: `tawny://note/${o.note}?task=${o.key}`, title: o.title, due: o.due, done: false }); return { ok: false, kind: 'error' } as any; });
    await sync(); expect(ours()).toHaveLength(1); expect(tasksView().textContent).toContain('Waiting to be sent');
    click('remove-action', { note: n.id, index: '0' }); confirm(true); await sync(); expect(ours()).toEqual([]);
  });
  it('gửi bằng bàn phím: focus sang nút gửi kế tiếp, hết thì ô tick của dòng vừa gửi; không rơi vào nút xoá', async () => {
    const n = addNote([task('A'), task('B'), task('B')]); toggleReminders(true); await syncReminders(); const v = tasksView();
    const press = () => { const b = document.activeElement as HTMLElement; onClick({ target: b, preventDefault() {}, stopPropagation() {} } as any); return document.activeElement as HTMLElement; };
    expect(new Set([...v.querySelectorAll('[id]')].map(x => x.id)).size).toBe(v.querySelectorAll('[id]').length);
    v.querySelector<HTMLElement>('[data-action="send-reminder"]')!.focus(); let at = press(); expect([at.dataset.action, at.dataset.index]).toEqual(['send-reminder', '1']);
    at = press(); expect([at.dataset.action, at.dataset.index]).toEqual(['send-reminder', '2']); at = press(); expect([at.dataset.action, at.dataset.index]).toEqual(['toggle-action', '2']);
    await sync(); expect(ours()).toHaveLength(3); expect(acts(n)).toHaveLength(3);
  });
  it('xoá việc bằng bàn phím: focus sang nút xoá của việc kế tiếp', () => {
    addNote([task('A'), task('B')]); const b = tasksView().querySelector<HTMLElement>('[data-action="remove-action"]')!; b.focus(); onClick({ target: b, preventDefault() {}, stopPropagation() {} } as any);
    const at = document.activeElement as HTMLElement; expect([at.dataset.action, at.getAttribute('aria-label')]).toEqual(['remove-action', expect.stringContaining('B')]);
  });
  it('tiếng Việt: hộp xoá một việc nói "lời nhắc của việc này", hộp xoá ghi chú nói số lượng', async () => {
    const n = await sent(task('A')); state.settings.uiLang = 'vi'; setLocale('vi');
    try {
      click('remove-action', { note: n.id, index: '0' }); expect(dialog()!.textContent).toContain('Xoá cả lời nhắc của việc này');
      click('delete-note', { note: n.id }); expect(dialog()!.textContent).toContain('Xoá cả 1 lời nhắc trong app Lời nhắc');
    } finally { state.settings.uiLang = 'en'; setLocale('en'); }
  });
  it('hộp xoá lời nhắc cũ nêu tối đa 5 tên', async () => {
    const n = await sent(...many(7)); pushVersion(n, summary(task('Khác hẳn')), meta); await sync(); click('reminders-stale', {});
    const names = [...dialog()!.querySelectorAll('.stale-list li')].map(x => x.textContent); expect(names).toHaveLength(6); expect(names[0]).toBe('Việc 0'); expect(names[5]).toBe('and 2 more reminders');
  });
});

describe('xoá', () => {
  it('thêm lại việc cùng tên khi lời nhắc cũ đang chờ xoá: lời nhắc cũ bị xoá, việc mới có lời nhắc mới', async () => {
    const n = await sent(task('Gọi Lan')); const old = acts(n)[0].reminderId; opFail = o => o.op === 'remove'; click('remove-action', { note: n.id, index: '0' }); confirm(true); await sync();
    acts(n).push(task('Gọi Lan')); click('send-reminder', { note: n.id, index: '0' }); opFail = () => false; await sync(); await sync();
    expect(ours()).toHaveLength(1); expect(acts(n)[0].reminderId).not.toBe(old); expect(state.settings.reminders!.del).toEqual([]);
  });
  it('xoá việc đúng lúc chờ ghi khoá ra đĩa: không tạo lời nhắc', async () => {
    toggleReminders(true); await syncReminders(); vi.advanceTimersByTime(1000); const n = addNote(); pushVersion(n, summary(task('A')), meta);
    vi.mocked(noteWritten).mockImplementationOnce(async () => { click('remove-action', { note: n.id, index: '0' }); confirm(true); return true; });
    await sync(); expect(acts(n)).toEqual([]); expect(ours()).toEqual([]); await sync(); expect(state.settings.reminders!.del).toEqual([]);
  });
  it('hoàn tác xoá đúng lúc chờ ghi khoá của việc khác: lời nhắc không bị xoá', async () => {
    const n = await sent(task('A')); click('remove-action', { note: n.id, index: '0' }); confirm(true); const created = ours()[0]; acts(n).push(task('B')); click('send-reminder', { note: n.id, index: '0' });
    vi.mocked(noteWritten).mockImplementationOnce(async () => { document.querySelector<HTMLElement>('[data-toast-undo]')!.click(); return true; });
    await sync(); expect(ours()).toContain(created); await sync(); expect(ours()).toHaveLength(2);
  });
  it('phiên bản cũ có null trong danh sách việc: vẫn đồng bộ', async () => {
    const n = await sent(task('A')); n.versions!.push({ id: 'vx', at: 1, data: { ...summary(), actions: [null, task('Z')] } } as any); acts(n)[0].done = true; await sync();
    expect(rem.state).toBe('ok'); expect(ours()[0].done).toBe(true); click('delete-note', { note: n.id }); expect(dialog()!.querySelector('#remove-reminders')).not.toBeNull();
  });
  it('xoá toàn bộ, không tick ô: vẫn xoá nốt lời nhắc đã chọn xoá trước đó mà chưa xoá được, giữ lời nhắc khác', async () => {
    const n = await sent(task('A'), task('B')); apple.fail = 'error'; click('remove-action', { note: n.id, index: '0' }); confirm(true); await sync(); expect(ours()).toHaveLength(2);
    apple.fail = ''; click('wipe-all', {}); confirm(false); await vi.advanceTimersByTimeAsync(10); expect(ours().map(i => i.title)).toEqual(['B']);
  });
  it('khôi phục bản sao lưu trong lúc chờ ghi đĩa: không tạo lời nhắc của dữ liệu cũ', async () => {
    toggleReminders(true); await syncReminders(); vi.advanceTimersByTime(1000); const s = makeBackup(); const n = addNote(); pushVersion(n, summary(task('A')), meta); save();
    // Đọc xong lời nhắc thì tiến trình còn chờ ghi khoá ra đĩa: khôi phục chen vào đúng lúc đó
    const flush = vi.fn(() => { (window as any).tawny.flushStorage = undefined; restoreBackup((readBackup(s) as any).data); }); (window as any).tawny.flushStorage = flush;
    await syncReminders(); expect(flush).toHaveBeenCalled(); expect(ours()).toEqual([]);
  });
  it('xoá trong Lời nhắc: việc giữ nguyên, không tạo lại; lời nhắc tải về muộn thì nối lại', async () => {
    const n = await sent(task('A')); const kept = ours()[0]; apple.items = apple.items.filter(i => !mark(i));
    await sync(); acts(n)[0].text = 'A đổi'; await sync(); expect(ours()).toEqual([]); expect(acts(n)[0]).toMatchObject({ done: false, reminderGone: true });
    expect(renderTasks()).toContain('data-action="send-reminder"');
    pushVersion(n, summary(task('A đổi')), meta); await sync(); expect(ours()).toEqual([]);
    apple.items.push({ ...kept, done: true }); await sync(); expect(acts(n)[0].done).toBe(true); expect(acts(n)[0].reminderGone).toBeUndefined(); expect(ours()).toHaveLength(1);
  });
  it('xoá trong Lời nhắc rồi bấm gửi lại: tạo một lời nhắc', async () => {
    const n = await sent(task('A')); apple.items = apple.items.filter(i => !mark(i)); await sync();
    click('send-reminder', { note: n.id, index: '0' }); await sync(); expect(ours()).toHaveLength(1);
  });
  it('xoá việc: hỏi; không chọn thì lời nhắc còn, hoàn tác thì nối lại', async () => {
    const n = await sent(task('A')); click('remove-action', { note: n.id, index: '0' }); expect(acts(n)).toHaveLength(1);
    confirm(false); await sync(); expect(acts(n)).toHaveLength(0); expect(ours()).toHaveLength(1);
    document.querySelector<HTMLElement>('[data-toast-undo]')!.click(); await sync(); expect(acts(n)).toHaveLength(1); expect(ours()).toHaveLength(1);
  });
  it.each(['trước khi xoá xong', 'sau khi xoá xong'])('xoá việc kèm lời nhắc rồi hoàn tác %s: còn đúng một lời nhắc', async when => {
    const n = await sent(task('A')); click('remove-action', { note: n.id, index: '0' }); confirm(true);
    if (when === 'sau khi xoá xong') { await sync(); expect(ours()).toEqual([]); }
    document.querySelector<HTMLElement>('[data-toast-undo]')!.click(); await sync(); await sync(); expect(ours()).toHaveLength(1); expect(state.settings.reminders!.del).toEqual([]);
  });
  it('việc chưa sang Lời nhắc: xoá ngay như trước, không hỏi', async () => {
    const n = addNote([task('A')]); click('remove-action', { note: n.id, index: '0' }); expect(acts(n)).toHaveLength(0);
  });
  it.each([true, false])('xoá ghi chú: hỏi có xoá lời nhắc không (%s)', async also => {
    const n = await sent(task('A'), task('B')); click('delete-note', { note: n.id }); expect(dialog()!.textContent).toContain('Also delete 2 reminders');
    confirm(also); await sync(); expect(state.notes).toEqual([]); expect(ours()).toHaveLength(also ? 0 : 2);
  });
  // #316: ghi chú vào thùng rác
  it.each(['trước khi xoá xong', 'sau khi xoá xong'])('xoá ghi chú kèm lời nhắc rồi hoàn tác %s: còn đúng một lời nhắc mỗi việc', async when => {
    const n = await sent(task('A'), task('B')); click('delete-note', { note: n.id }); confirm(true);
    if (when === 'sau khi xoá xong') { await sync(); expect(ours()).toEqual([]); }
    document.querySelector<HTMLElement>('[data-toast-undo]')!.click(); await sync(); await sync();
    expect(ours().map(i => i.title).sort()).toEqual(['A', 'B']); expect(state.settings.reminders!.del).toEqual([]); expect('unreminded' in n).toBe(false);
  });
  it('xoá ghi chú, giữ lời nhắc, rồi khôi phục: vẫn đúng một lời nhắc, còn nối với việc', async () => {
    const n = await sent(task('A')); click('delete-note', { note: n.id }); confirm(false); await sync(); expect(ours()).toHaveLength(1);
    click('trash-restore', { note: n.id }); await sync(); expect(ours()).toHaveLength(1); acts(n)[0].done = true; await sync(); expect(ours()[0].done).toBe(true);
  });
  it('ghi chú không còn khi hộp hỏi vẫn mở: đồng ý không xoá lời nhắc nào, thùng rác trống', async () => {
    const n = await sent(task('A')); click('delete-note', { note: n.id }); state.notes = []; confirm(true); await vi.advanceTimersByTimeAsync(10);
    expect(state.trash || []).toEqual([]); expect(state.settings.reminders!.del).toEqual([]); expect(ours()).toHaveLength(1);
  });
  it('xoá toàn bộ: tính cả lời nhắc của ghi chú trong thùng rác, trừ ghi chú đã xoá lời nhắc', async () => {
    const a = await sent(task('A')); const b = addNote(); pushVersion(b, summary(task('B')), meta); await sync(); expect(ours()).toHaveLength(2);
    click('delete-note', { note: a.id }); confirm(true); click('delete-note', { note: b.id }); confirm(false); await sync(); expect(ours().map(i => i.title)).toEqual(['B']);
    click('wipe-all', {}); expect(dialog()!.textContent).toContain('Also delete its reminder'); confirm(true); await vi.advanceTimersByTimeAsync(10); expect(ours()).toEqual([]);
  });
  it('mất quyền lúc xoá: giữ hàng chờ, có quyền lại thì xoá', async () => {
    const n = await sent(task('A')); apple.fail = 'denied'; click('delete-note', { note: n.id }); confirm(true); await sync(); expect(ours()).toHaveLength(1);
    apple.fail = ''; await sync(); expect(ours()).toEqual([]);
  });
  it('xoá toàn bộ dữ liệu: hỏi, chọn thì xoá lời nhắc; lỗi thì báo', async () => {
    await sent(task('A')); click('wipe-all', {}); confirm(true); await vi.advanceTimersByTimeAsync(10); expect(ours()).toEqual([]);
    const n = await sent(task('B')); expect(n).toBeTruthy(); api.apply.mockResolvedValueOnce({ ok: false, kind: 'error' } as any); click('wipe-all', {}); confirm(true); await vi.advanceTimersByTimeAsync(10);
    expect(toasts().join()).toContain('Couldn’t delete the reminders');
  });
  it('tắt rồi thì không hỏi và không đụng tới lời nhắc', async () => {
    const n = await sent(task('A')); toggleReminders(false); await syncReminders(); api.apply.mockClear();
    click('delete-note', { note: n.id }); expect(document.querySelector('#remove-reminders')).toBeNull(); expect(state.notes).toEqual([]); await sync(); expect(api.apply).not.toHaveBeenCalled(); expect(ours()).toHaveLength(1);
    state.settings.reminders!.del = ['r' + 'e'.repeat(32)]; click('wipe-all', {}); dialog()!.querySelector<HTMLElement>('[data-action="confirm-ok"]')!.click(); await vi.advanceTimersByTimeAsync(10); expect(api.apply).not.toHaveBeenCalled();
  });
});
