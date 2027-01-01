import { freezeTime, mem, modalTitle, mountApp, toasts } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ollamaStream, sumJSON } from './helpers/llm';
import { cal, syncCalendar, upsertEvents } from '../../src/calendar/sync';
import { aiCfg } from '../../src/config/ai';
import { recCfg } from '../../src/config/recording';
import { rec, replaceState, state, ui } from '../../src/core/state';
import { makeBackup, readBackup, restoreBackup, restoreMedia } from '../../src/data/backup';
import { createFolder, deleteFolder, folderCount } from '../../src/data/folders';
import { lastMatching } from '../../src/data/last-time';
import { AudioDB } from '../../src/data/audio-db';
import { MediaDB } from '../../src/data/media-db';
import { blankNote, openActionCount } from '../../src/data/query';
import { save } from '../../src/data/save';
import { clearStoreIssue, fresh, load, PREMIGRATE_KEY, STORE_KEY, storeIssue } from '../../src/data/store';
import { allTags } from '../../src/data/tags';
import { daysLeft, expired, putInTrash, trashed } from '../../src/data/trash';
import type { Note, TrashedNote } from '../../src/data/types';
import { onClick } from '../../src/events/click';
import { onContentClick } from '../../src/events/content';
import { onInput } from '../../src/events/forms';
import { onShortcutKey, onTranscriptKey } from '../../src/events/keys';
import { deleteNote, purgeTrash } from '../../src/events/trash';
import { setLocale } from '../../src/i18n';
import { closeModal } from '../../src/overlays/modal';
import { paletteItems } from '../../src/overlays/palette';
import { proc } from '../../src/processing';
import { purgeOldAudio } from '../../src/recording/files';
import { render } from '../../src/router';
import { keepSources } from '../../src/transcript/quotes';
import { attachTimes } from '../../src/transcript/times';
import { importAudio, importInboxAudio, importTranscriptFile } from '../../src/transcript/import';
import { queuedNotes } from '../../src/transcript/queue';

/* #316: hành vi của thùng rác. Phần ghi đĩa ở trash-files.test.ts; ghi âm ở rec-fixes.test.ts; lời nhắc ở reminders.test.ts. */
const db = vi.hoisted(() => new Map<string, any>());
vi.mock('../../src/data/audio-db', async () => ({ AudioDB: (await import('./helpers/audio-db')).fakeAudioDB(db) }));
vi.mock('electron', () => ({ ipcMain: { handle: vi.fn() }, app: { getAppPath: () => '/khong-co' } }));
(Element.prototype as any).scrollIntoView ||= function () {};
const { enhanceReal, enhancePair } = await import('../../src/ai/summary');
const { runDoc } = await import('../../src/docs/view');
const { whisperTranscribe, whisperRunning } = await import('../../src/transcript/whisper');

const DAY = 864e5; const TODAY = '2026-10-02';
const images = new Set<string>();
const $ = (sel: string) => document.querySelector<HTMLElement>(sel);
const $$ = (sel: string) => [...document.querySelectorAll<HTMLElement>(sel)];
const view = () => $('#view')!.textContent!;
const tick = async (ms = 1000) => { await vi.advanceTimersByTimeAsync(ms); };
function click(action: string, data: Record<string, string> = {}) {
  const found = $$(`#view [data-action="${action}"], #modal-root [data-action="${action}"]`).find(b => Object.entries(data).every(([k, v]) => b.dataset[k] === v));
  const b = found || Object.assign(document.createElement('button')); if (!found) { Object.assign(b.dataset, { action, ...data }); document.body.append(b); }
  onClick({ target: b, preventDefault() {}, stopPropagation() {} } as any); if (!found) b.remove();
}
const confirmOk = () => $('#modal-root [data-action="confirm-ok"]')!.click();
const undo = () => $('#toast-root [data-toast-undo]')!.click();
const open = (hash: string) => { history.replaceState(null, '', '#/' + hash); render(); };
const bin = (n: Note) => { deleteNote(n); expect(state.notes).not.toContain(n); expect(trashed()).toContain(n); };
const WORD = 'OKAPI';
/** Ghi chú có đủ mọi phần, mọi phần đều mang chữ OKAPI */
function full(title = `Họp ${WORD}`, extra: Partial<Note> = {}): Note {
  const n = blankNote(title) as any; const id = n.id;
  Object.assign(n, { date: '2026-08-20', start: '09:00', end: '10:00', raw: `ghi chú tay ${WORD}\n![ảnh](media:m-${id})`, tags: ['okapi'], attendees: ['me'],
    transcript: [['me', `lời thoại ${WORD}`, 5], ['me', 'câu hai', 9]], tsource: 'whisper-local',
    enhanced: { summary: `Tóm tắt ${WORD}`, points: [], decisions: [], actions: [{ text: `Việc ${WORD}`, owner: 'me', done: false }], questions: [] },
    versions: [{ id: 'v0', at: 1, by: 'x', data: { summary: 'bản cũ', points: [], decisions: [], actions: [], questions: [] } }, { id: 'v1', at: 2, by: 'x', data: null }], vActive: 'v1',
    audio: { id: `a-${id}`, mime: 'audio/webm', size: 10, duration: 60, createdAt: Date.now() }, shots: [{ id: `s-${id}`, t: 3 }] }, extra);
  db.set(`a-${id}`, new Blob(['x'])); images.add(`m-${id}`); images.add(`s-${id}`); state.notes.unshift(n); return n;
}
const files = (n: Note) => [db.has(`a-${n.id}`), images.has(`m-${n.id}`), images.has(`s-${n.id}`)];
const snap = (n: Note) => { const { deletedAt: _d, chunkCache: _c, ...x } = JSON.parse(JSON.stringify(n)); return x; };

const realFetch = globalThis.fetch;
/** Trả lời của model chờ tới khi gọi reply(), để xoá ghi chú giữa lúc chạy */
function slowModel(text = sumJSON()) {
  const waiting: (() => void)[] = []; let asked = 0;
  (globalThis as any).fetch = vi.fn((url: string) => { asked++; return String(url).endsWith('/api/chat') ? new Promise(r => { waiting.push(() => r(ollamaStream(text))); }) : Promise.resolve(new Response('', { status: 404 })); });
  return { asked: () => asked, reply: () => waiting.splice(0).forEach(f => f()) };
}

beforeEach(() => {
  freezeTime(); mem.clear(); db.clear(); images.clear(); mountApp(); closeModal(true); history.replaceState(null, '', '#/notes');
  replaceState(fresh()); state.settings.onboarded = true; state.settings.uiLang = 'en'; setLocale('en'); state.notes = []; state.trash = [];
  Object.assign(ui, { notesFilter: 'all', notesFolder: 'all', notesTag: '', searchQuery: '', noteTab: 'mine', editorPane: 'notes', current: null, notesPage: null });
  Object.assign(rec, { active: false, paused: false, starting: false, noteId: null }); Object.assign(proc, { noteId: null, ctrl: null });
  aiCfg().llm.provider = 'ollama'; aiCfg().llm.model = 'qwen'; aiCfg().llm.endpoint = 'http://127.0.0.1:11434';
  vi.spyOn(MediaDB, 'del').mockImplementation(async (id: string) => { images.delete(id); });
  vi.spyOn(MediaDB, 'all').mockImplementation(async () => [...images].map(id => ({ id })) as any);
  vi.spyOn(MediaDB, 'get').mockImplementation(async () => undefined as any);
});
afterEach(async () => { closeModal(true); await tick(); delete (window as any).tawny; (globalThis as any).fetch = realFetch; vi.clearAllTimers(); vi.useRealTimers(); vi.restoreAllMocks(); });

describe('xoá, Hoàn tác, Khôi phục', () => {
  it('không hỏi, về màn Ghi chú, thông báo có Hoàn tác; Hoàn tác mở lại ghi chú đủ mọi phần, đúng vị trí cũ', async () => {
    full('Khác 1'); const n = full(); full('Khác 2'); attachTimes(n, n.enhanced); keepSources(n, n.enhanced!); const was = snap(n); const order = state.notes.map(x => x.id);
    open('note/' + n.id); click('delete-note', { note: n.id }); await tick();
    expect(modalTitle()).toBeNull(); expect(location.hash).toBe('#/notes'); expect(toasts().join()).toContain('Moved to trash');
    expect(trashed().map(x => x.id)).toEqual([n.id]); expect(files(n)).toEqual([true, true, true]);
    undo(); await tick();
    expect(location.hash).toBe('#/note/' + n.id); expect(state.notes.map(x => x.id)).toEqual(order);
    expect(snap(state.notes[1])).toEqual(was); expect(trashed()).toEqual([]); expect(files(n)).toEqual([true, true, true]);
  });

  it('mở lại app rồi Khôi phục: đủ mọi phần, file còn', async () => {
    const n = full(); const was = snap(n); bin(n); await tick();
    replaceState(load()); open('notes'); click('notes-filter', { value: 'trash' }); click('trash-restore', { note: n.id });
    expect(snap(state.notes[0])).toEqual(was); expect(trashed()).toEqual([]); expect(files(n)).toEqual([true, true, true]);
  });

  it('tóm tắt nhanh chưa dùng AI: thùng rác vẫn hiện các câu, chỉ để đọc, không có nút phát và nút chọn AI', () => {
    const n = full('Họp nhanh', { transcript: [['me', 'Chốt phát hành vào thứ Sáu.', 3, 6]] as any, enhanced: { summary: '', points: [], decisions: ['Chốt phát hành vào thứ Sáu.'], actions: [], questions: [], by: { provider: 'local', model: '' } } as any });
    bin(n); ui.noteTab = 'enhanced'; open('trash/' + n.id); const rows = $$('#view .decided.is-maybe > li'); expect(rows).toHaveLength(1); expect(rows[0]!.textContent).toContain('Chốt phát hành vào thứ Sáu.');
    expect(rows[0]!.querySelector('button, [contenteditable="true"]')).toBeNull(); expect($('#view [data-action="sum-ai"]')).toBeNull();
  });
  it('xoá ghi chú cuối cùng, mở lại app: vẫn có bộ lọc Thùng rác để khôi phục', async () => {
    const n = full(); bin(n); replaceState(load()); expect(state.notes).toEqual([]);
    open('notes'); expect(view()).toContain('No notes yet');
    click('notes-filter', { value: 'trash' }); click('trash-restore', { note: n.id });
    expect(state.notes.map(x => x.id)).toEqual([n.id]);
  });

  it('đang ở bộ lọc Thùng rác, mở ghi chú khác rồi xoá: về Tất cả, không về thùng rác', () => {
    const a = full('A'); const b = full('B'); bin(a); ui.notesFilter = 'trash'; open('note/' + b.id); bin(b); expect(ui.notesFilter).toBe('all'); expect(location.hash).toBe('#/notes');
  });
  it('id đã có ghi chú khác dùng (khôi phục từ bản sao lưu cũ): nhận id mới, không ghi đè ghi chú kia', () => {
    const n = full('A'); bin(n); const other = { ...blankNote('Kia'), id: n.id } as Note; state.notes = [other]; open('notes'); click('notes-filter', { value: 'trash' }); click('trash-restore', { note: n.id });
    expect(state.notes).toHaveLength(2); expect(new Set(state.notes.map(x => x.id)).size).toBe(2); expect(other.title).toBe('Kia'); expect(trashed()).toEqual([]);
  });
  it('thư mục đã xoá: khôi phục về không thư mục; thư mục còn thì giữ', () => {
    const f = createFolder('Tạm'); const g = createFolder('Giữ'); const n = full('A', { folder: f.id }); const m = full('B', { folder: g.id });
    bin(n); bin(m); deleteFolder(f.id); open('notes'); click('notes-filter', { value: 'trash' });
    click('trash-restore', { note: n.id }); click('trash-restore', { note: m.id });
    expect([n.folder, m.folder]).toEqual(['', g.id]);
  });

  it.each([
    ['Xoá ngay', (n: Note) => { click('trash-delete', { note: n.id }); confirmOk(); }],
    ['Dọn thùng rác', () => { click('trash-empty'); confirmOk(); }],
    ['Đặt lại', () => { click('reset-data'); confirmOk(); }],
    ['Xoá toàn bộ', () => { click('wipe-all'); confirmOk(); }],
    ['khôi phục bản sao lưu', () => { const b = readBackup(makeBackup()); (b as any).data.state.notes = []; (b as any).data.state.trash = []; restoreBackup((b as any).data); }],
  ])('%s khi thông báo Hoàn tác còn hiện, rồi bấm Hoàn tác: ghi chú không quay lại', async (_name, gone) => {
    const n = full(); bin(n); const btn = $('#toast-root [data-toast-undo]')!;
    gone(n); await tick(10); btn.click(); await tick(10);
    expect(state.notes.some(x => x.id === n.id)).toBe(false); expect(trashed().some(x => x.id === n.id)).toBe(false);
  });
});

describe('thông báo Hoàn tác, lời báo, focus, thanh bên', () => {
  const said = async () => { await tick(60); return $('#sr-live')!.textContent; };
  const undos = () => $$('#toast-root [data-toast-undo]').length;
  beforeEach(() => { if (!$('#sr-live')) document.body.insertAdjacentHTML('beforeend', '<div id="sr-live"></div>'); });

  it.each([
    ['Xoá ngay', 1, (n: Note) => { click('trash-delete', { note: n.id }); confirmOk(); }],
    ['Khôi phục', 1, (n: Note) => click('trash-restore', { note: n.id })],
    ['Dọn thùng rác', 0, () => { click('trash-empty'); confirmOk(); }],
  ])('%s: gỡ thông báo Hoàn tác của ghi chú đó, giữ thông báo của ghi chú khác', (_name, left, act) => {
    const a = full('A'); const b = full('B'); full('C'); bin(a); bin(b); expect(undos()).toBe(2);
    act(a); expect(undos()).toBe(left);
    if (left) { undo(); expect(state.notes).toContain(b); }
  });

  it('trình đọc màn hình: báo tên đúng chữ, báo cả khi xoá hẳn', async () => {
    const a = full('R&D <1>'); const b = full('Q&A'); const c = full('C'); full('D'); bin(a); bin(b); bin(c); ui.notesFilter = 'trash'; open('notes');
    click('trash-restore', { note: a.id }); expect(await said()).toBe('Restored: R&D <1>');
    click('trash-delete', { note: b.id }); confirmOk(); expect(await said()).toBe('Deleted: Q&A');
    click('trash-empty'); confirmOk(); expect(await said()).toBe('Trash emptied');
  });

  it.each(['trash-empty', 'trash-delete', 'trash-restore'])('%s làm thùng rác trống: focus ở bộ lọc đang chọn, không sang chip nhãn', async action => {
    const n = full('A'); full('B', { tags: ['sales', 'demo'] }); bin(n); ui.notesFilter = 'trash'; open('notes');
    $(`#view [data-action="${action}"]`)!.focus(); click(action); if (action !== 'trash-restore') confirmOk(); await tick();
    expect($$('#view [data-action="notes-tag"]').length).toBeGreaterThan(0);
    const at = document.activeElement as HTMLElement; expect([at.dataset.action, at.dataset.value, at.getAttribute('aria-pressed')]).toEqual(['notes-filter', 'all', 'true']);
  });

  it('đang lọc theo thư mục rồi mở Thùng rác: thanh bên không tô thư mục đó; về Tất cả thì tô lại', () => {
    const f = createFolder('Sản phẩm'); bin(full('A')); full('B', { folder: f.id }); ui.notesFolder = f.id; open('notes');
    const lit = () => [...new Set($$('.folder-item[aria-current]').map(x => x.dataset.folder))]; expect(lit()).toEqual([f.id]);
    click('notes-filter', { value: 'trash' }); expect(lit()).toEqual([]);
    click('notes-filter', { value: 'all' }); expect(lit()).toEqual([f.id]);
  });
});

describe('Cài đặt: chỉ ghi chú trong thùng rác có file', () => {
  const button = (action: string) => $(`#view [data-action="${action}"]`)!;
  it('Xoá hết file ghi âm: nút bấm được, ghi chú trong thùng rác không còn trỏ tới file', async () => {
    const n = full(); bin(n); expect(state.notes).toEqual([]); open('settings'); expect(button('clear-audio-all').getAttribute('aria-disabled')).toBeNull();
    click('clear-audio-all'); confirmOk(); await tick();
    expect(n.audio).toBeFalsy(); expect(db.size).toBe(0); expect(button('clear-audio-all').getAttribute('aria-disabled')).toBe('true');
  });
  it('Xoá hết ảnh: ghi chú trong thùng rác không còn trỏ tới ảnh chụp', async () => {
    vi.spyOn(MediaDB, 'clear').mockImplementation(async () => { images.clear(); });
    const n = full(); expect(n.shots).toHaveLength(1); bin(n); open('settings');
    onContentClick({ target: button('media-clear') } as any); confirmOk(); await tick();
    expect(n.shots).toBeUndefined(); expect(images.size).toBe(0);
  });
});

describe('ghi chú trong thùng rác không có ở nơi khác', () => {
  let n: Note;
  beforeEach(() => { createFolder('F'); n = full(undefined, { folder: state.folders.at(-1)!.id }); full('Còn lại', { tags: [], enhanced: null, raw: 'x', transcript: [] }); });
  /** Đối chứng: trước khi xoá thì có */
  const gone = (has: () => boolean) => { expect(has()).toBe(true); bin(n); expect(has()).toBe(false); };
  it('Trang chủ', () => gone(() => { open('home'); return view().includes(WORD); }));
  it('Ghi chú', () => gone(() => { open('notes'); return $('#view .list')!.textContent!.includes(WORD); }));
  it('tìm ở màn Ghi chú', () => gone(() => { ui.searchQuery = WORD; open('notes'); return $$('#view .note-row').length > 0; }));
  it('⌘K', () => gone(() => paletteItems(WORD).some((i: any) => !i.ask && `${i.title}${i.sub}`.includes(WORD))));
  it('Việc cần làm, số việc ở thanh bên', () => { gone(() => { open('tasks'); return view().includes(WORD); }); expect(openActionCount()).toBe(0); });
  it('Hỏi Tawny: không gửi cho model', async () => {
    const seen: string[] = []; (globalThis as any).fetch = vi.fn(async (_u: string, init: any) => { seen.push(String(init?.body)); return ollamaStream('ok'); });
    const ask = async () => { seen.length = 0; const { queueAsk } = await import('../../src/screens/ask'); queueAsk(`${WORD} nói gì?`); open('ask'); await tick(); return seen.some(b => b.includes(`lời thoại ${WORD}`)); };
    expect(await ask()).toBe(true); bin(n); expect(await ask()).toBe(false); expect(seen.length).toBeGreaterThan(0);
  });
  it('Từ lần trước', () => { const next = full('Họp OKAPI', { date: TODAY, enhanced: null }); gone(() => lastMatching(next) === n); });
  it('số ghi chú theo nhãn', () => gone(() => allTags().some(t => t.name === 'okapi')));
  it('số ghi chú theo thư mục', () => gone(() => folderCount(n.folder!) > 0));
  it('hàng chờ chép lời', () => { (n as any).whisperQueue = { at: 1 }; gone(() => queuedNotes().includes(n)); });
  it('địa chỉ #/note/<id> cũ mở trang chỉ đọc, không mở trình soạn', () => { bin(n); open('note/' + n.id); expect(location.hash).toBe('#/trash/' + n.id); });
});

describe('bộ lọc và danh sách Thùng rác', () => {
  const chip = () => $('#view [data-action="notes-filter"][data-value="trash"]');
  it('trống thì không có; có thì đứng cuối hàng kèm số; hết ghi chú thì về Tất cả', () => {
    const n = full(); full('B'); open('notes'); expect(chip()).toBeNull();
    bin(n); open('notes'); expect($$('#view .filters .chip').at(-1)).toBe(chip()); expect(chip()!.querySelector('.chip-count')!.textContent).toBe('1');
    click('notes-filter', { value: 'trash' }); expect(chip()!.getAttribute('aria-pressed')).toBe('true');
    click('trash-restore', { note: n.id }); expect(ui.notesFilter).toBe('all'); expect(chip()).toBeNull();
  });
  it('vừa xoá đứng trước; mỗi dòng có tên, ngày, số ngày còn lại (vàng khi còn ≤ 3), nút có tên ghi chú; ẩn nhãn, thư mục, khung hỏi', () => {
    const a = full('Cũ'); const b = full('Mới', { folder: createFolder('Khác').id }); ui.notesFolder = state.folders[0]?.id || 'all';
    putInTrash(a, Date.now() - 27.5 * DAY); putInTrash(b, Date.now()); ui.notesFilter = 'trash'; open('notes');
    const rows = $$('#view .trash-row'); expect(rows.map(r => r.querySelector('a')!.textContent)).toEqual(['Mới', 'Cũ']);
    expect(rows.map(r => r.querySelector('.trash-left')!.textContent)).toEqual(['30 days left', '3 days left']);
    expect(rows.map(r => !!r.querySelector('.badge-soon'))).toEqual([false, true]);
    expect(rows[0].textContent).toContain('09:00'); expect(rows[0].querySelector('[data-action="trash-restore"]')!.getAttribute('aria-label')).toBe('Restore: Mới');
    expect(rows[0].querySelector('[data-action="trash-delete"]')!.getAttribute('aria-label')).toBe('Delete now: Mới');
    expect($$('#view .tag-rail, #view .folder-chip, #view .group-label, #view .ask-box')).toEqual([]);
  });
  it('ô tìm chỉ tìm trong thùng rác khi đang chọn bộ lọc', async () => {
    const a = full('Alpha'); full('Alpha chính'); const b = full('Beta', { raw: '', transcript: [], enhanced: null, tags: [] }); bin(a); bin(b);
    ui.notesFilter = 'trash'; open('notes'); const box = $('#notes-search') as HTMLInputElement; expect(box.placeholder).toBe('Search the trash…');
    box.value = 'alpha'; onInput({ target: box } as any); await tick();
    expect($$('#view .trash-row a, #view .note-row').map(x => x.textContent)).toEqual(['Alpha']);
    box.value = 'không có'; onInput({ target: box } as any); await tick(); expect($$('#view .trash-row')).toEqual([]); expect($('#view .empty')).not.toBeNull();
  });
  it('Còn N ngày làm tròn lên, thấp nhất 1, cao nhất 30', () => {
    const n = { ...full(), deletedAt: 1e12 } as TrashedNote; n.date = '2001-01-01';
    expect([0, 1, DAY, 29 * DAY, 29.5 * DAY, 40 * DAY, -5 * DAY].map(d => daysLeft(n, 1e12 + d))).toEqual([30, 30, 29, 1, 1, 1, 30]);
  });
});

describe('xoá hẳn', () => {
  it('bản desktop: chạy bước viết lại Local Storage sau khi xoá hẳn (#136): bản cũ trước khi chuyển sang file cũng bị bỏ', async () => {
    (window as any).tawny = { platform: 'darwin', compactStorage: async () => true, compactDone: async () => true, flushStorage: () => {} };
    const n = full(); mem.set(PREMIGRATE_KEY, WORD); bin(n); await tick(); expect(mem.get(PREMIGRATE_KEY)).toBe(WORD);
    click('trash-delete', { note: n.id }); confirmOk(); await tick(); expect(mem.has(PREMIGRATE_KEY)).toBe(false);
  });
  it('Xoá ngay: hỏi, focus Huỷ; đồng ý thì ghi chú, file ghi âm và ảnh mất; ghi chú khác còn nguyên', async () => {
    const n = full(); n.title += ' DUYNHAT'; const m = full('B'); const other = full('C'); bin(n); bin(m); ui.notesFilter = 'trash'; open('notes');
    click('trash-delete', { note: n.id }); expect(modalTitle()).toBe('Delete now?'); expect($('#modal-root')!.textContent).toContain(`“${n.title}”`);
    expect(document.activeElement?.textContent).toContain('Cancel'); click('close-modal'); expect(trashed()).toContain(n);
    click('trash-delete', { note: n.id }); confirmOk(); await tick();
    expect(trashed()).toEqual([m]); expect(files(n)).toEqual([false, false, false]); expect(files(m)).toEqual([true, true, true]); expect(files(other)).toEqual([true, true, true]);
    expect(mem.get(STORE_KEY)).not.toContain('DUYNHAT');
  });
  it('Dọn thùng rác: hỏi kèm số ghi chú, xoá hết, về Tất cả', async () => {
    const a = full('A'); const b = full('B'); const c = full('C'); bin(a); bin(b); ui.notesFilter = 'trash'; open('notes');
    click('trash-empty'); expect(modalTitle()).toBe('Empty trash?'); expect($('#modal-root')!.textContent).toContain('2 notes'); confirmOk(); await tick();
    expect(trashed()).toEqual([]); expect(ui.notesFilter).toBe('all'); expect([files(a), files(b)].flat()).not.toContain(true); expect(files(c)).toEqual([true, true, true]);
  });
  it('bản nhân đôi dùng chung ảnh: xoá hẳn một bản không làm mất ảnh của bản kia', async () => {
    const n = full(); click('duplicate-note', { note: n.id }); bin(n); click('trash-delete', { note: n.id }); confirmOk(); await tick();
    expect(images.has(`m-${n.id}`)).toBe(true);
  });
  it('Xoá toàn bộ xoá cả thùng rác; hộp hỏi đếm cả thùng rác', async () => {
    const n = full(); full('B'); bin(n); click('wipe-all'); expect($('#modal-root')!.textContent).toMatch(/2 notes/); confirmOk(); await tick();
    expect([state.notes, trashed()]).toEqual([[], []]); expect(mem.get(STORE_KEY)).not.toContain(WORD); expect(db.size).toBe(0);
  });
});

describe('sau 30 ngày', () => {
  it('dữ liệu chưa đọc được (kho bị chặn lưu): chưa xoá gì', async () => {
    const n = full(); putInTrash(n, Date.now() - 31 * DAY); storeIssue.kind = 'blocked'; purgeTrash(); await tick(10); clearStoreIssue();
    expect(trashed()).toEqual([n]); expect(files(n)).toEqual([true, true, true]);
  });
  it('đủ 30 ngày: ghi chú, ghi âm, ảnh mất; ngày 29 thì còn', async () => {
    const n = full(); bin(n);
    vi.setSystemTime(Date.now() + 30 * DAY - 1000); purgeTrash(); await tick(10); expect(trashed()).toEqual([n]); expect(files(n)).toEqual([true, true, true]);
    vi.setSystemTime(Date.now() + 2000); purgeTrash(); await tick(10); expect(trashed()).toEqual([]); expect(files(n)).toEqual([false, false, false]);
    expect(mem.get(STORE_KEY)).not.toContain(WORD);
  });
  it('dùng ngày xoá đã lưu: mở lại app không đếm lại từ đầu', () => {
    const n = full(); bin(n); const at = trashed()[0].deletedAt; vi.setSystemTime(Date.now() + 10 * DAY);
    replaceState(load()); purgeTrash(); expect(trashed()[0].deletedAt).toBe(at); expect(daysLeft(trashed()[0])).toBe(20);
  });
  it('đồng hồ lùi: không xoá sớm, ngày xoá không đổi', () => {
    const n = full(); bin(n); const at = trashed()[0].deletedAt;
    for (const d of [-1, -40, -400]) { vi.setSystemTime(at + d * DAY); purgeTrash(); expect(trashed()).toEqual([n]); expect(trashed()[0].deletedAt).toBe(at); }
    vi.setSystemTime(at + 29 * DAY); purgeTrash(); expect(trashed()).toEqual([n]);
  });
  it('xoá lúc đồng hồ máy sai: chạy chậm nhiều năm thì đếm lại từ lần thấy đồng hồ đúng; chạy nhanh thì không xoá sớm', () => {
    const now = Date.now(); const a = full('A'); const b = full('B');
    putInTrash(a, new Date('2020-01-01').getTime()); putInTrash(b, now + 90 * DAY);
    vi.setSystemTime(new Date('2020-03-01')); purgeTrash(); expect(trashed()).toHaveLength(2); expect((a as TrashedNote).deletedAt).toBe(new Date('2020-01-01').getTime());
    vi.setSystemTime(now); purgeTrash(); expect(trashed()).toHaveLength(2); expect((a as TrashedNote).deletedAt).toBe(now);
    expect(expired(a as TrashedNote, now + 30 * DAY)).toBe(true);
  });
  it('không có gì hết hạn: không lưu, không vẽ lại', () => {
    const n = full(); bin(n); open('notes'); const before = mem.get(STORE_KEY); mem.set(STORE_KEY, 'đánh dấu'); const el = $('#view')!.firstElementChild!; el.setAttribute('data-mark', '1');
    purgeTrash(); expect(mem.get(STORE_KEY)).toBe('đánh dấu'); expect($('#view')!.firstElementChild!.getAttribute('data-mark')).toBe('1'); mem.set(STORE_KEY, before!);
  });
  it('đang gõ ô tìm và đang mở hộp thoại lúc dọn: chữ và hộp còn nguyên', async () => {
    const old = full('Hết hạn'); const n = full('Còn'); putInTrash(old, Date.now() - 31 * DAY); bin(n); ui.notesFilter = 'trash'; open('notes');
    const box = $('#notes-search') as HTMLInputElement; box.value = 'cò'; onInput({ target: box } as any); click('trash-delete', { note: n.id });
    purgeTrash(); await tick(10);
    expect(($('#notes-search') as HTMLInputElement).value).toBe('cò'); expect(modalTitle()).toBe('Delete now?'); expect(trashed()).toEqual([n]);
  });
  it('đang đọc đúng ghi chú vừa hết hạn: về danh sách', async () => {
    const n = full(); full('B'); putInTrash(n, Date.now() - 30 * DAY + 500); open('trash/' + n.id); expect(view()).toContain(WORD);
    vi.setSystemTime(Date.now() + 1000); purgeTrash(); await tick(10); expect(location.hash).toBe('#/notes');
  });
  it('Tự xoá file ghi âm sau N ngày áp cả ghi chú trong thùng rác', async () => {
    recCfg().keepDays = 7; const n = full(); n.audio!.createdAt = Date.now() - 8 * DAY; bin(n); purgeOldAudio(); await tick(10);
    expect(n.audio).toBeUndefined(); expect(db.size).toBe(0); expect(trashed()).toEqual([n]);
  });
});

describe('việc đang chạy khi ghi chú vào thùng rác', () => {
  /** Ghi chú không đổi, app không đổi màn, không báo xong */
  async function dropped(n: Note, was: any) {
    await tick(); expect(snap(n)).toEqual(was); expect(state.notes).not.toContain(n); expect(location.hash).toBe('#/notes');
    expect(modalTitle()).toBeNull(); expect(toasts().filter(x => !x.includes('Moved to trash'))).toEqual([]); expect(proc.noteId).toBeNull();
  }
  const text = 'Chữ đủ dài để tóm tắt được cuộc họp này. '.repeat(5);
  it('tóm tắt chạy nền: bỏ kết quả; Hoàn tác thì ghi chú như lúc xoá', async () => {
    const m = slowModel(); const n = full('A', { enhanced: null, versions: [], raw: text }); const p = enhanceReal(n, null, { bg: true }); await tick(10); expect(m.asked()).toBe(1);
    const was = snap(n); bin(n); m.reply(); await p; await dropped(n, was); undo(); expect(snap(n)).toEqual(was);
  });
  it('tóm tắt không dừng được giữa chừng (model trả lời ngay lúc xoá): vẫn bỏ kết quả', async () => {
    const m = slowModel(); const n = full('A', { enhanced: null, versions: [], raw: text }); const p = enhanceReal(n, null, { bg: true }); await tick(10);
    const was = snap(n); putInTrash(n); history.replaceState(null, '', '#/notes'); m.reply(); await p; await tick();
    expect(snap(n)).toEqual(was); expect(location.hash).toBe('#/notes'); expect(toasts()).toEqual([]);
  });
  it('tóm tắt bằng hai model: bỏ cả hai', async () => {
    const m = slowModel(); const n = full('A', { enhanced: null, versions: [], raw: text }); const use = { ...aiCfg().llm }; const p = enhancePair(n, [use, { ...use, model: 'b' }]); await tick(10); expect(m.asked()).toBe(2);
    const was = snap(n); putInTrash(n); m.reply(); await p; await tick(); expect(snap(n)).toEqual(was); expect(location.hash).toBe('#/notes'); expect(modalTitle()).toBeNull();
  });
  it('viết tài liệu: bỏ kết quả', async () => {
    const m = slowModel('Nội dung mục'); const n = full('A', { raw: text }); const { builtinDocTemplates } = await import('../../src/docs/templates'); const p = runDoc(n.id, builtinDocTemplates()[0].id);
    await tick(10); expect(m.asked()).toBeGreaterThan(0); const was = snap(n); putInTrash(n); const h = setInterval(() => m.reply(), 5); await tick(500); clearInterval(h); await p;
    expect(snap(n)).toEqual(was); expect(modalTitle()).toBeNull();
  });
  it('hỏi đáp trong ghi chú: không ghi câu trả lời', async () => {
    const m = slowModel('trả lời'); const n = full('A', { chat: [{ role: 'me', text: 'hỏi' }] } as any); const { chatReal } = await import('../../src/ai/chat'); const p = chatReal(n, 'hỏi', document.createElement('div'));
    await tick(10); expect(m.asked()).toBe(1); const was = snap(n); bin(n); m.reply(); await p; expect(snap(n)).toEqual(was);
  });
  it('tạo lời thoại: dừng, không ghi lời thoại, giữ file ghi âm; hàng chờ không chạy tiếp ghi chú này', async () => {
    aiCfg().stt.provider = 'local-stt'; aiCfg().stt.endpoint = 'http://127.0.0.1:17821';
    (window as any).AudioContext = class { sampleRate = 16000; async decodeAudioData() { const d = new Float32Array(16000).map((_, i) => Math.sin(i / 5) * 0.5); return { numberOfChannels: 1, sampleRate: 16000, length: d.length, duration: 1, getChannelData: () => d }; } async close() {} };
    let reply!: () => void; let asked = 0;
    (globalThis as any).fetch = vi.fn((_u: string, init: any = {}) => { asked++; return new Promise((r, no) => { init.signal?.addEventListener('abort', () => no(new DOMException('x', 'AbortError'))); reply = () => r(new Response(JSON.stringify({ language: 'en', segments: [{ start: 0, end: 1, text: 'Hello' }] }))); }); });
    const n = full('A', { transcript: [], tsource: 'whisper-pending' } as any); const p = whisperTranscribe(n.id, { confirmed: true, bg: true, then: 'enhance' }); await vi.waitFor(() => expect(asked).toBeGreaterThan(0));
    const was = snap(n); bin(n); reply(); await p; await dropped(n, was); expect(whisperRunning(n.id)).toBe(false); expect(files(n)[0]).toBe(true);
    delete (window as any).AudioContext;
  });
  it('nhập file ghi âm vào ghi chú, ghi chú vào thùng rác lúc file đang lưu: ghi chú không đổi, không để lại file', async () => {
    const n = full('A', { audio: undefined, transcript: [] } as any); db.clear(); const put = AudioDB.put; let go!: () => void; const wait = new Promise<void>(r => { go = r; });
    const spy = vi.spyOn(AudioDB, 'put').mockImplementation(async (id: string, b: Blob) => { await wait; return put.call(AudioDB, id, b); });
    vi.stubGlobal('Audio', class { duration = 30; onloadedmetadata: any = null; set src(_v: string) { queueMicrotask(() => this.onloadedmetadata?.()); } }); // file đọc được (#403)
    const p = importAudio(new File(['x'], 'a.mp3', { type: 'audio/mpeg' }), { target: n.id }); await tick(10); expect(spy).toHaveBeenCalled();
    const was = snap(n); bin(n); go(); expect(await p).toBeNull(); await tick(); expect(snap(n)).toEqual(was); expect(db.size).toBe(0); expect(state.notes).toEqual([]); spy.mockRestore();
  });
  it('nhập lời thoại, ghi chú vào thùng rác lúc hộp hỏi ghi đè còn mở: đồng ý cũng không ghi vào ghi chú', async () => {
    const n = full('A'); await importTranscriptFile(new File(['WEBVTT\n\n00:00.000 --> 00:01.000\nMới\n'], 'a.vtt', { type: 'text/vtt' }), { target: n.id }); expect(modalTitle()).not.toBeNull();
    putInTrash(n); const was = snap(n); confirmOk(); await tick(); expect(snap(n)).toEqual(was); expect(state.notes).toEqual([]);
  });
  it('thư mục nhập tự động đưa lại đúng file của ghi chú trong thùng rác: không tạo ghi chú mới', async () => {
    const n = full('A', { inbox: 'h1' } as any); bin(n); const read = vi.fn();
    expect(await importInboxAudio({ id: 'f', name: 'a.m4a', hash: 'h1' } as any, read as any, () => true)).toEqual({ note: n.id });
    expect(state.notes).toEqual([]); expect(read).not.toHaveBeenCalled();
  });
});

describe('lịch', () => {
  const ev = (h = '16') => ({ id: 'b', title: 'Họp lịch', start: new Date(`${TODAY}T${h}:00`).toISOString(), end: new Date(`${TODAY}T${h}:30`).toISOString(), allDay: false, calendar: 'Công việc', attendees: [] });
  const sync = async (h?: string) => { (window as any).tawny.calendar.fetch = async () => ({ ok: true, calendars: 1, events: [ev(h)] }); await syncCalendar(); };
  const calIds = () => state.notes.filter(n => n.id.startsWith('cal-')).map(n => n.id);
  beforeEach(async () => { state.settings.calendars = { google: false, outlook: false, macos: true }; Object.assign(cal, { state: 'off', calendars: 0 }); (window as any).tawny = { platform: 'darwin', calendar: { status: async () => ({ ok: true, status: 'granted', calendars: 1 }) } }; await sync(); });

  it('trong thùng rác, và cả sau khi xoá hẳn: đồng bộ hai lần vẫn không quay lại', async () => {
    const n = state.notes[0]; bin(n); await sync(); await sync('17'); expect(calIds()).toEqual([]);
    click('trash-delete', { note: n.id }); confirmOk(); await sync(); await sync('18'); expect(calIds()).toEqual([]);
  });
  it('khôi phục: bỏ khỏi danh sách đã xoá, đồng bộ không tạo thêm bản nữa', async () => {
    const n = state.notes[0]; bin(n); await sync(); expect(state.settings.calDeleted).toHaveLength(1); undo(); expect(state.settings.calDeleted).toBeUndefined();
    await sync('17'); await sync('17'); expect(state.notes.map(x => [x.id, x.start])).toEqual([[n.id, '17:00']]);
  });
  it('danh sách đã xoá bị mất (app bị tắt ngang, bản sao lưu không có): ghi chú trong thùng rác vẫn không được tạo lại', async () => {
    const n = state.notes[0]; bin(n); state.settings.calDeleted = undefined; await sync(); await sync('17'); expect(calIds()).toEqual([]); expect(state.settings.calDeleted).toHaveLength(1);
  });
  it('ghi chú mới không dùng lại id của ghi chú trong thùng rác', () => {
    const id = state.notes[0].id; const notes: Note[] = []; upsertEvents(notes, [ev()], [TODAY], undefined, { taken: [id] }); expect(notes).toHaveLength(1); expect(notes[0].id).not.toBe(id);
  });
});

describe('sao lưu', () => {
  it('ảnh trong file sao lưu của ghi chú trong thùng rác được ghi lại', async () => {
    const n = full(); bin(n); images.clear(); const id = `m-${n.id}`; const put = vi.spyOn(MediaDB, 'put').mockImplementation(async (r: any) => { images.add(r.id); });
    const m = (id: string) => ({ id, noteId: n.id, mime: 'image/png', size: 1, createdAt: 1, caption: '', data: 'eA==' });
    expect(await restoreMedia({ media: [m(id), m('khong-ai-dung')] }, 'saved')).toBe(0); expect([...images]).toEqual([id]); put.mockRestore();
  });
  it('bản sao lưu có thùng rác kèm ngày xoá; khôi phục giữ nguyên', () => {
    const n = full(); full('B'); bin(n); const at = trashed()[0].deletedAt; const text = makeBackup(); state.trash = []; const r = readBackup(text); expect(r.ok).toBe(true);
    expect(restoreBackup((r as any).data)).toBe('saved'); expect(trashed().map(x => [x.id, x.deletedAt, x.transcript.length])).toEqual([[n.id, at, 2]]); expect(state.notes.map(x => x.title)).toEqual(['B']);
  });
  it('file của bản trước (không có thùng rác) vẫn đọc được; thùng rác sai dạng hay trùng id thì từ chối', () => {
    const n = full(); const f = JSON.parse(makeBackup()); delete f.state.trash; expect(readBackup(JSON.stringify(f)).ok).toBe(true);
    for (const bad of [{}, [1], [{ ...n, id: 'x"y', deletedAt: 1 }], [{ ...n, id: 'khac' }], [{ ...n, deletedAt: 1 }]]) { f.state.trash = bad; expect(readBackup(JSON.stringify(f)).ok).toBe(false); }
  });
});

describe('trang đọc ghi chú trong thùng rác', () => {
  /** Mọi data-action được phép có trên trang */
  const OK = new Set(['trash-back', 'trash-restore', 'trash-delete', 'note-tab', 'editor-pane', 'seek', 'seek-line', 'copy-transcript']);
  let n: Note;
  beforeEach(() => { n = full(`Họp ${WORD}`, { tags: ['sales'] }); full('B'); bin(n); open('trash/' + n.id); });

  it.each(['mine', 'enhanced', 'analysis', 'doc'])('tab %s: không có chỗ sửa nào, không nút nào ngoài danh sách đọc', tab => {
    (n as any).doc = { tpl: 't', name: 'Tài liệu', at: 1, by: 'x', sections: [{ title: 'Mục', body: `nội dung ${WORD}` }] }; ui.noteTab = tab; ui.chatOpen = true; render();
    expect($$('#view [data-action]').map(b => b.dataset.action!).filter(a => !OK.has(a))).toEqual([]);
    expect($$('#view textarea, #view select, #view [contenteditable], #view [role="textbox"], #view input:not([disabled])')).toEqual([]);
    expect($('#view .pane-notes')!.textContent).toContain(tab === 'analysis' ? '' : WORD); expect(document.title).toContain(WORD);
  });
  it('đủ nội dung: tên, nhãn, số ngày, ghi chú tay, lời thoại, trình phát; quay lại là Thùng rác', async () => {
    await tick(10); const text = view(); for (const s of [`Họp ${WORD}`, 'sales', '30 days left', `ghi chú tay ${WORD}`, `lời thoại ${WORD}`]) expect(text).toContain(s);
    expect($('#note-audio')).not.toBeNull(); const back = $('#view .note-back')!; expect(back.textContent).toContain('Trash'); click('trash-back'); open('notes'); expect($$('#view .trash-row')).toHaveLength(1);
  });
  it('chép lời thoại được', async () => {
    const write = vi.fn(async () => {}); Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: write } }); click('copy-transcript', { note: n.id }); await tick(10);
    expect(write).toHaveBeenCalledWith(expect.stringContaining(`lời thoại ${WORD}`));
  });
  it('phím trên dòng lời thoại (Enter, F2, S) và phím R không sửa, không ghi âm', () => {
    const was = snap(n); const line = $('#transcript-list [data-i="0"]')!; line.tabIndex = 0; line.focus();
    for (const key of ['Enter', 'F2', 's', 'r']) { const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }); Object.defineProperty(e, 'target', { value: line }); onTranscriptKey(e); if (!e.defaultPrevented) onShortcutKey(e); }
    expect(snap(n)).toEqual(was); expect($$('#view textarea, #view [contenteditable]')).toEqual([]); expect(modalTitle()).toBeNull(); expect(rec.active || rec.starting).toBeFalsy();
  });
  it('Khôi phục ở trang này: mở ghi chú; Xoá ngay: về Thùng rác', async () => {
    click('trash-restore', { note: n.id }); expect(location.hash).toBe('#/note/' + n.id);
    const m = full('C'); const k = full('D'); bin(m); bin(k); open('trash/' + m.id); click('trash-delete', { note: m.id }); confirmOk(); await tick();
    expect(location.hash).toBe('#/notes'); render(); expect($$('#view .trash-row')).toHaveLength(1);
  });
  it('id không có trong thùng rác: về màn Ghi chú', () => { open('trash/khong-co'); expect(location.hash).toBe('#/notes'); });
});
