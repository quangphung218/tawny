import { mem, mountApp, toasts } from './helpers/env';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createNotesStore, fileId, NOTES_DIR, PREMIGRATE_FILE, type NotesStore } from '../../electron/notes-store';
import { replaceState, state } from '../../src/core/state';
import { notesDiskCleared, notesOnFiles, stopNoteFiles, takeBatch, useNoteFiles } from '../../src/data/notes-store';
import { announceStoreIssue, flushSave, save, SAVE_IDLE_MS, saved, saveResult, saveSoon } from '../../src/data/save';
import { blank, DRAFT_KEY, load, PREMIGRATE_KEY, STORE_KEY, storeIssue } from '../../src/data/store';
import { DATA_VERSION } from '../../src/data/migrate';
import type { Note } from '../../src/data/types';

/* #160: bản desktop giữ ghi chú thành file trong userData/notes/ (electron/notes-store.ts), localStorage `tawny-v1` chỉ còn cài đặt.
   Test chạy module của tiến trình chính thật trên thư mục tạm; cầu nối giả chỉ chuyển lời gọi như preload (qua structured clone). */

let ud = '';
let store: NotesStore;
let writes = 0;
let failWrites = false;
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));
function installBridge() {
  (window as any).tawny = {
    platform: 'darwin',
    notes: {
      load: () => clone(store.load()),
      write: async (b: unknown) => { writes++; if (failWrites) throw new Error('ENOSPC'); store.write(clone(b)); return true; },
      writeSync: (b: unknown) => { writes++; if (failWrites) return false; store.write(clone(b)); return true; },
      importAll: (list: unknown[], raw: string) => { try { store.importAll(clone(list), raw); return true; } catch { return false; } },
      premigrateIs: (raw: string) => store.premigrateIs(raw),
      dropPremigrate: () => { store.dropPremigrate(); return true; },
    },
  };
}
/** Kho đọc qua tiến trình chính, lời thoại (chữ JSON nguyên văn trong file, #290) đã parse */
const loaded = () => { const r = store.load(); return r.kind === 'ok' ? r.notes.map(n => ({ ...n, transcript: JSON.parse(n.transcript) as any[] })) : []; };
const note = (id: string, title: string, lines: [string, string, number][] = []): Note => ({ ...(blank() as any), id, title, date: '2026-12-01', start: '09:00', end: '10:00', calendar: false, attendees: ['me'], folder: '', tags: [], template: 'general', raw: '', transcript: lines, enhanced: null, duration: 60 } as Note);
const oldStore = (notes: Note[]) => JSON.stringify({ ...blank(), notes, schemaVersion: 9 });
const dir = () => path.join(ud, NOTES_DIR);
const files = () => existsSync(dir()) ? readdirSync(dir()).sort() : [];
const slimLS = () => JSON.parse(mem.get(STORE_KEY)!);

beforeEach(() => {
  ud = mkdtempSync(path.join(tmpdir(), 'tawny-notes-'));
  store = createNotesStore(ud);
  writes = 0; failWrites = false;
  mem.clear(); mountApp(); stopNoteFiles(); installBridge();
});
afterEach(() => { stopNoteFiles(); delete (window as any).tawny; rmSync(ud, { recursive: true, force: true }); vi.restoreAllMocks(); vi.useRealTimers(); });

describe('electron/notes-store: file trên đĩa', () => {
  it('ghi rồi đọc lại: thứ tự, meta và lời thoại tách file; id chỉ khác hoa thường là hai file', () => {
    store.write({ put: [{ id: 'Ab', meta: { id: 'Ab', title: 'Hoa' }, transcript: [['me', 'một', 1]] }, { id: 'ab', meta: { id: 'ab', title: 'thường' }, transcript: [] }], del: [], order: ['ab', 'Ab'] });
    expect(files()).toEqual(['^ab.json', '^ab.t.json', 'ab.json', 'ab.t.json', 'index.json']);
    expect(store.load().kind).toBe('ok');
    expect(loaded().map((n: any) => [n.id, n.title, n.transcript.length])).toEqual([['ab', 'thường', 0], ['Ab', 'Hoa', 1]]);
    expect(fileId('Ab')).toBe('^ab');
  });

  it('chỉ đổi meta thì không ghi lại file lời thoại', () => {
    store.write({ put: [{ id: 'n1', meta: { id: 'n1', title: 'A' }, transcript: [['me', 'x', 0]] }], del: [], order: ['n1'] });
    const t = readFileSync(path.join(dir(), 'n1.t.json'), 'utf8');
    store.write({ put: [{ id: 'n1', meta: { id: 'n1', title: 'B' } }], del: [], order: ['n1'] });
    expect(readFileSync(path.join(dir(), 'n1.t.json'), 'utf8')).toBe(t);
    expect(JSON.parse(readFileSync(path.join(dir(), 'n1.json'), 'utf8')).title).toBe('B');
  });

  it('xoá: file biến mất khỏi đĩa, chữ của ghi chú không còn trong file nào', () => {
    store.write({ put: [{ id: 'n1', meta: { id: 'n1', title: 'GONE-OKAPI' }, transcript: [['me', 'GONEWORD', 0]] }, { id: 'n2', meta: { id: 'n2', title: 'KEEP' }, transcript: [] }], del: [], order: ['n1', 'n2'] });
    store.write({ put: [], del: ['n1'], order: ['n2'] });
    expect(files()).toEqual(['index.json', 'n2.json', 'n2.t.json']);
    for (const f of files()) expect(readFileSync(path.join(dir(), f), 'utf8')).not.toMatch(/GONE/);
  });

  it('app tắt giữa lô (journal còn): lần mở sau áp lại cả lô rồi xoá journal', () => {
    store.write({ put: [{ id: 'n1', meta: { id: 'n1', title: 'cũ' }, transcript: [] }], del: [], order: ['n1'] });
    writeFileSync(path.join(dir(), 'journal.json'), JSON.stringify({ put: [{ id: 'n2', meta: { id: 'n2', title: 'mới' }, transcript: [] }], del: ['n1'], order: ['n2'] }));
    const r = store.load();
    expect(r.kind === 'ok' && r.notes.map(n => n.title)).toEqual(['mới']);
    expect(files()).toEqual(['index.json', 'n2.json', 'n2.t.json']);
  });

  it('journal hỏng (JSON sai): bỏ journal, bản trước lô còn nguyên', () => {
    store.write({ put: [{ id: 'n1', meta: { id: 'n1', title: 'cũ' }, transcript: [] }], del: [], order: ['n1'] });
    writeFileSync(path.join(dir(), 'journal.json'), '{"put": [');
    const r = store.load();
    expect(r.kind === 'ok' && r.notes.map(n => n.title)).toEqual(['cũ']);
    expect(files()).not.toContain('journal.json');
  });

  it('file không có trong index (ghi chú đã xoá, app tắt trước khi xoá file) và file tmp bị xoá lúc mở', () => {
    store.write({ put: [{ id: 'n1', meta: { id: 'n1', title: 'A' }, transcript: [] }], del: [], order: ['n1'] });
    writeFileSync(path.join(dir(), 'gone.json'), JSON.stringify({ id: 'gone', title: 'GONE' }));
    writeFileSync(path.join(dir(), 'gone.t.json'), '[]');
    writeFileSync(path.join(dir(), 'n1.json.tmp'), 'dở');
    const r = store.load();
    expect(r.kind === 'ok' && r.dropped).toBe(2);
    expect(files()).toEqual(['index.json', 'n1.json', 'n1.t.json']);
  });

  it('thiếu file meta của id trong index: bỏ id đó; thiếu file lời thoại: lời thoại rỗng', () => {
    store.write({ put: [{ id: 'n1', meta: { id: 'n1', title: 'A' }, transcript: [['me', 'x', 0]] }, { id: 'n2', meta: { id: 'n2', title: 'B' }, transcript: [['me', 'y', 0]] }], del: [], order: ['n1', 'n2'] });
    rmSync(path.join(dir(), 'n1.json')); rmSync(path.join(dir(), 'n2.t.json'));
    expect(loaded().map(n => [n.id, n.transcript.length])).toEqual([['n2', 0]]);
  });

  it('lời thoại trả về nguyên văn chữ trong file, không parse ở tiến trình chính (#290)', () => {
    store.write({ put: [{ id: 'n1', meta: { id: 'n1', title: 'A' }, transcript: [['me', 'x', 0]] }], del: [], order: ['n1'] });
    const text = '[ ["me", "cách  viết khác", 1.50] ]\n';
    writeFileSync(path.join(dir(), 'n1.t.json'), text);
    const r = store.load();
    expect(r.kind === 'ok' && r.notes[0].transcript).toBe(text);
  });

  it('không có file cần dọn (kể cả khi notes/ có thư mục con): tiến trình chính không parse lời thoại nào, thư mục con còn nguyên', () => {
    store.write({ put: [{ id: 'n1', meta: { id: 'n1', title: 'A' }, transcript: [['me', 'x', 0]] }], del: [], order: ['n1'] });
    mkdirSync(path.join(dir(), 'thư mục con')); writeFileSync(path.join(dir(), 'thư mục con', 'a.json'), '1');
    const spy = vi.spyOn(JSON, 'parse');
    expect(store.load()).toMatchObject({ kind: 'ok', dropped: 0 });
    expect(spy.mock.calls.filter(([t]) => t === '[["me","x",0]]')).toEqual([]);
    expect(existsSync(path.join(dir(), 'thư mục con', 'a.json'))).toBe(true);
  });

  it('có file cần dọn mà một file lời thoại hỏng: báo lỗi, không xoá file nào', () => {
    store.write({ put: [{ id: 'n1', meta: { id: 'n1', title: 'A' }, transcript: [['me', 'x', 0]] }, { id: 'n2', meta: { id: 'n2', title: 'B' }, transcript: [['me', 'y', 0]] }], del: [], order: ['n1', 'n2'] });
    writeFileSync(path.join(dir(), 'n1.t.json'), '[["me", "dở');
    writeFileSync(path.join(dir(), 'n2.json'), '{"id":"khác"}');   // n2 bị bỏ khỏi danh sách: lời thoại của nó thành file cần dọn
    const before = files();
    expect(store.load().kind).toBe('error');
    expect(files()).toEqual(before);
  });

  it('"không có kho" khác "kho rỗng" khác "đọc lỗi"', () => {
    expect(store.load()).toEqual({ kind: 'none' });
    mkdirSync(dir());
    expect(store.load()).toEqual({ kind: 'none' });
    store.write({ put: [], del: [], order: [] });
    expect(store.load()).toMatchObject({ kind: 'ok', notes: [] });
    writeFileSync(path.join(dir(), 'index.json'), '{');
    expect(store.load().kind).toBe('error');
  });

  it('symlink đặt sẵn ở tên file tạm: không ghi qua link (file đích ngoài kho giữ nguyên)', () => {
    store.write({ put: [], del: [], order: [] });
    const outside = path.join(ud, 'outside.txt'); writeFileSync(outside, 'giữ nguyên');
    symlinkSync(outside, path.join(dir(), 'n1.json.tmp'));
    store.write({ put: [{ id: 'n1', meta: { id: 'n1', title: 'A' }, transcript: [] }], del: [], order: ['n1'] });
    expect(readFileSync(outside, 'utf8')).toBe('giữ nguyên');
    expect(JSON.parse(readFileSync(path.join(dir(), 'n1.json'), 'utf8')).title).toBe('A');
  });

  it('symlink trong kho trỏ ra ngoài: không đọc qua link', () => {
    store.write({ put: [{ id: 'n1', meta: { id: 'n1', title: 'A' }, transcript: [] }], del: [], order: ['n1'] });
    const outside = path.join(ud, 'secret.json'); writeFileSync(outside, JSON.stringify({ id: 'n1', title: 'BÍ MẬT' }));
    rmSync(path.join(dir(), 'n1.json')); symlinkSync(outside, path.join(dir(), 'n1.json'));
    const r = store.load();
    expect(r.kind === 'ok' && r.notes.length).toBe(0);
  });

  it('lô sai dạng (id có / hay .., meta khác id) bị từ chối, không ghi gì', () => {
    for (const b of [{ put: [{ id: '../x', meta: { id: '../x' } }], del: [], order: ['../x'] }, { put: [{ id: 'a', meta: { id: 'b' } }], del: [], order: ['a'] }, { put: [], del: [], order: ['a', 'a'] }, null]) {
      expect(() => store.write(b)).toThrow();
    }
    expect(existsSync(path.join(ud, 'x.json'))).toBe(false);
    expect(files()).toEqual([]);
  });

  it('chuyển: ghi vào thư mục tạm, đếm lại, đổi tên; giữ chuỗi cũ; không bao giờ chuyển đè kho đã có', () => {
    store.importAll([note('n1', 'A', [['me', 'x', 0]]), note('n2', 'B')], '{"old":1}');
    expect(readFileSync(path.join(ud, PREMIGRATE_FILE), 'utf8')).toBe('{"old":1}');
    expect(readdirSync(ud).filter(n => n.startsWith('notes.tmp-'))).toEqual([]);
    expect(() => store.importAll([note('n3', 'C')], 'x')).toThrow('Notes already moved');
    const r = store.load();
    expect(r.kind === 'ok' && r.notes.map(n => n.id)).toEqual(['n1', 'n2']);
  });

  it('chuyển dở (thư mục notes.tmp-* còn lại): lần mở sau bỏ thư mục tạm, coi như chưa chuyển', () => {
    mkdirSync(path.join(ud, 'notes.tmp-1'));
    writeFileSync(path.join(ud, 'notes.tmp-1', 'n1.json'), '{}');
    expect(store.load()).toEqual({ kind: 'none' });
    expect(readdirSync(ud).filter(n => n.startsWith('notes.tmp-'))).toEqual([]);
  });

  it('Xoá toàn bộ: xoá kho, thư mục tạm và bản cũ', () => {
    store.importAll([note('n1', 'A')], 'old');
    mkdirSync(path.join(ud, 'notes.tmp-9'));
    store.wipe();
    expect(readdirSync(ud)).toEqual([]);
  });
});

describe('renderer: lưu theo từng ghi chú', () => {
  function onFiles(notes: Note[]) {
    store.importAll(clone(notes), '');
    replaceState({ ...blank(), notes }); useNoteFiles(notes);
  }
  it('đổi tiêu đề một ghi chú: lô chỉ có meta của ghi chú đó, không lời thoại, không ghi chú khác', () => {
    const notes = [note('n1', 'A', [['me', 'x', 0]]), note('n2', 'B', [['me', 'y', 0]])];
    useNoteFiles(clone(notes));
    notes[0].title = 'A2';
    const b = takeBatch(notes)!;
    expect(b.put).toEqual([{ id: 'n1', meta: expect.objectContaining({ id: 'n1', title: 'A2' }) }]);
    expect(b.del).toEqual([]);
    expect(takeBatch(notes)).toBeNull();
  });
  it('sửa chữ một dòng lời thoại tại chỗ (mảng dòng giữ nguyên tham chiếu): vẫn gửi lời thoại', () => {
    const notes = [note('n1', 'A', [['me', 'x', 0]])];
    useNoteFiles(clone(notes));
    takeBatch(notes);
    (notes[0].transcript[0] as any)[1] = 'đã sửa';
    expect(takeBatch(notes)!.put).toEqual([{ id: 'n1', transcript: [['me', 'đã sửa', 0]] }]);
    notes[0].transcript.push(['me', 'thêm', 2]);
    expect(takeBatch(notes)!.put[0].transcript).toHaveLength(2);
  });
  it('xoá và đổi thứ tự', () => {
    const notes = [note('n1', 'A'), note('n2', 'B'), note('n3', 'C')];
    useNoteFiles(clone(notes));
    const next = [notes[2], notes[0]];
    expect(takeBatch(next)).toEqual({ put: [], del: ['n2'], order: ['n3', 'n1'] });
  });
  it('lưu gộp khi gõ: chỉ so ghi chú đang gõ, vẫn ghi xuống đĩa và bỏ nháp sau khi ghi xong', async () => {
    vi.useFakeTimers();
    onFiles([note('n1', 'A'), note('n2', 'B')]);
    state.notes[0].raw = 'đang gõ';
    saveSoon({ id: 'n1', field: 'raw', value: 'đang gõ' });
    expect(mem.has(DRAFT_KEY)).toBe(true);
    // đổi ghi chú khác không qua saveSoon: lần lưu gộp do timer không so tới (đó là phần tiết kiệm), lần lưu trực tiếp sau sẽ ghi
    state.notes[1].title = 'B2';
    vi.advanceTimersByTime(SAVE_IDLE_MS);
    await saved();
    expect(JSON.parse(readFileSync(path.join(dir(), 'n1.json'), 'utf8')).raw).toBe('đang gõ');
    expect(JSON.parse(readFileSync(path.join(dir(), 'n2.json'), 'utf8')).title).toBe('B');
    expect(mem.has(DRAFT_KEY)).toBe(false);
    // tawny-v1 chỉ còn phần nhỏ
    expect(slimLS().notes).toBeUndefined();
    expect(slimLS().notesStore).toBe('files');
  });
  it('ghi xuống đĩa hỏng: giữ nháp, báo lỗi, saved() false; lần lưu sau ghi lại đủ ghi chú', async () => {
    onFiles([note('n1', 'A', [['me', 'x', 0]])]);
    failWrites = true;
    state.notes[0].raw = 'chữ mới';
    saveSoon({ id: 'n1', field: 'raw', value: 'chữ mới' });
    flushSave();
    expect(await saved()).toBe(false);
    expect(mem.has(DRAFT_KEY)).toBe(true);
    expect(toasts().join(' ')).toContain('couldn’t be written to disk');
    failWrites = false;
    save();
    expect(await saved()).toBe(true);
    expect(JSON.parse(readFileSync(path.join(dir(), 'n1.json'), 'utf8')).raw).toBe('chữ mới');
    expect(JSON.parse(readFileSync(path.join(dir(), 'n1.t.json'), 'utf8'))).toEqual([['me', 'x', 0]]);
    expect(mem.has(DRAFT_KEY)).toBe(false);
  });
  // Reviewer 🔴1: đang gõ ghi chú A (saveSoon hẹn lưu gộp, dirtyIds = {A}) thì kết quả họp của ghi chú B phải tới đĩa.
  const transcriptOf = (id: string) => loaded().find(n => n.id === id)!.transcript;
  const metaOf = (id: string) => JSON.parse(readFileSync(path.join(dir(), `${id}.json`), 'utf8'));
  function typing(text: string) { state.notes[0].raw = text; saveSoon({ id: 'n1', field: 'raw', value: text }); }
  it('whisper xong ghi chú B trong lúc gõ ghi chú A: saveResult() ghi lời thoại B, saved() true', async () => {
    onFiles([note('n1', 'A'), note('n2', 'B')]);
    typing('đang gõ');
    state.notes[1].transcript = [['me', 'lời thoại whisper', 0]];   // whisper.ts runWhisper
    expect(saveResult()).toBe(true);
    expect(await saved()).toBe(true);
    expect(transcriptOf('n2')).toEqual([['me', 'lời thoại whisper', 0]]);
    expect(metaOf('n1').raw).toBe('đang gõ');
  });
  it('tóm tắt xong ghi chú B trong lúc gõ ghi chú A: save()/saveResult() ghi bản tóm tắt B', async () => {
    onFiles([note('n1', 'A'), note('n2', 'B')]);
    typing('đang gõ');
    state.notes[1].enhanced = { html: '<p>tóm tắt</p>' } as any;   // summary.ts pushVersion rồi saveResult()
    expect(saveResult()).toBe(true);
    expect(await saved()).toBe(true);
    expect(metaOf('n2').enhanced).toEqual({ html: '<p>tóm tắt</p>' });
    // save() gọi trực tiếp (tóm tắt lỗi, đổi mẫu…) cũng so cả kho
    typing('gõ tiếp');
    state.notes[1].title = 'B đã đổi';
    expect(save()).toBe(true);
    expect(await saved()).toBe(true);
    expect(metaOf('n2').title).toBe('B đã đổi');
  });
  it('đóng trang (pagehide) trong lúc gõ ghi chú A: flushSave(true) ghi cả thay đổi chưa lưu của ghi chú B', () => {
    onFiles([note('n1', 'A'), note('n2', 'B')]);
    typing('đang gõ');
    state.notes[1].transcript = [['me', 'lời thoại chưa lưu', 0]];
    flushSave(true);
    expect(transcriptOf('n2')).toEqual([['me', 'lời thoại chưa lưu', 0]]);
    expect(metaOf('n1').raw).toBe('đang gõ');
  });
  it('đóng trang (pagehide): lô ghi đồng bộ, xong mới trả', () => {
    onFiles([note('n1', 'A')]);
    state.notes[0].title = 'gõ rồi đóng ngay';
    saveSoon({ id: 'n1', field: 'title', value: 'gõ rồi đóng ngay' });
    flushSave(true);
    expect(JSON.parse(readFileSync(path.join(dir(), 'n1.json'), 'utf8')).title).toBe('gõ rồi đóng ngay');
    expect(mem.has(DRAFT_KEY)).toBe(false);
  });
  it('sau Xoá toàn bộ (thư mục notes/ bị xoá): lần lưu sau ghi lại index dù không ghi chú nào đổi', () => {
    onFiles([]);
    save();
    store.wipe();
    notesDiskCleared(); save();
    expect(store.load()).toMatchObject({ kind: 'ok', notes: [] });
  });
});

describe('mở app: tawny-v1 × kho trên đĩa', () => {
  const OLD = [note('o1', 'Ghi chú cũ', [['me', 'lời cũ', 0]])];
  const DISK = [note('d1', 'Ghi chú trên đĩa', [['me', 'lời trên đĩa', 0]])];
  type LS = 'old' | 'slim' | 'missing';
  type Disk = 'none' | 'complete' | 'tmp';
  function arrange(ls: LS, disk: Disk) {
    if (disk === 'complete') store.importAll(clone(DISK), '');
    if (disk === 'tmp') { mkdirSync(path.join(ud, 'notes.tmp-5')); writeFileSync(path.join(ud, 'notes.tmp-5', 'x.json'), '{}'); }
    if (ls === 'old') mem.set(STORE_KEY, oldStore(OLD));
    if (ls === 'slim') mem.set(STORE_KEY, JSON.stringify({ ...blank(), notes: undefined, notesStore: 'files', schemaVersion: 9 }));
  }
  const cases: [LS, Disk, string][] = [
    ['old', 'none', 'chuyển: ghi chú cũ vào đĩa'],
    ['old', 'tmp', 'chuyển lại từ đầu'],
    ['old', 'complete', 'dùng đĩa, chép tawny-v1 cũ sang khoá legacy'],
    ['slim', 'none', 'chặn: không ghi gì'],
    ['slim', 'tmp', 'chặn: không ghi gì'],
    ['slim', 'complete', 'dùng đĩa'],
    ['missing', 'none', 'cài mới: dữ liệu mẫu vào đĩa'],
    ['missing', 'tmp', 'cài mới: dữ liệu mẫu vào đĩa'],
    ['missing', 'complete', 'dùng đĩa, cài đặt mặc định, ghi tawny-v1 rút gọn'],
  ];
  for (const [ls, disk, want] of cases) {
    it(`tawny-v1 ${ls} × notes/ ${disk}: ${want}`, () => {
      arrange(ls, disk);
      const s = load();
      expect(readdirSync(ud).filter(n => n.startsWith('notes.tmp-'))).toEqual([]);
      const r = store.load();
      if (disk === 'complete') {
        expect(s.notes.map(n => n.title)).toEqual(['Ghi chú trên đĩa']);
        expect(notesOnFiles()).toBe(true);
        expect(slimLS().notesStore).toBe('files');
        expect(r.kind === 'ok' && r.notes.map(n => n.id)).toEqual(['d1']);
        if (ls === 'old') {
          expect(storeIssue.kind).toBe('legacy');
          expect(JSON.parse(mem.get(storeIssue.key)!).notes[0].title).toBe('Ghi chú cũ');
        } else expect(storeIssue.kind).toBe('');
      } else if (ls === 'slim') {
        expect(storeIssue).toEqual({ kind: 'blocked', key: 'files' });
        expect(s.notes).toEqual([]);
        expect(r).toEqual({ kind: 'none' });
        replaceState(s);
        expect(save()).toBe(false);
        expect(store.load()).toEqual({ kind: 'none' });
      } else {
        // chuyển (cũ) hay cài mới (mẫu)
        expect(notesOnFiles()).toBe(true);
        expect(slimLS().notes).toBeUndefined();
        expect(r.kind === 'ok' && r.notes.map(n => n.id)).toEqual(s.notes.map(n => n.id));
        if (ls === 'old') {
          expect(s.notes.map(n => n.title)).toEqual(['Ghi chú cũ']);
          expect(mem.get(PREMIGRATE_KEY)).toBe(oldStore(OLD));
          expect(readFileSync(path.join(ud, PREMIGRATE_FILE), 'utf8')).toBe(oldStore(OLD));
        } else {
          expect(s.notes.length).toBeGreaterThan(0);
          expect(mem.has(PREMIGRATE_KEY)).toBe(false);
        }
      }
    });
  }

  it('lần mở sau lần chuyển: bỏ bản cũ (khoá localStorage và file), hẹn viết lại Local Storage', async () => {
    mem.set(STORE_KEY, oldStore(OLD));
    load();
    expect(mem.has(PREMIGRATE_KEY)).toBe(true);
    stopNoteFiles();
    const s = load();
    expect(s.notes.map(n => n.title)).toEqual(['Ghi chú cũ']);
    expect(mem.has(PREMIGRATE_KEY)).toBe(false);
    expect(existsSync(path.join(ud, PREMIGRATE_FILE))).toBe(false);
    const { hadRescue } = await import('../../src/data/store');
    expect(hadRescue()).toBe(true);
  });

  it('app tắt sau khi chuyển, trước khi ghi tawny-v1 rút gọn: lần mở sau dùng đĩa, không tạo khoá legacy, không báo', () => {
    mem.set(STORE_KEY, oldStore(OLD));
    const raw = mem.get(STORE_KEY)!;
    store.importAll(clone(OLD), raw);
    const s = load();
    expect(s.notes.map(n => n.title)).toEqual(['Ghi chú cũ']);
    expect(storeIssue.kind).toBe('');
    expect([...mem.keys()].some(k => k.includes('legacy'))).toBe(false);
    expect(slimLS().notesStore).toBe('files');
  });

  it('đã chuyển, rồi mở bản Tawny cũ và ghi thêm (tawny-v1 dạng cũ khác bản đã giữ): giữ chuỗi đó ở khoá legacy, báo', () => {
    mem.set(STORE_KEY, oldStore(OLD));
    store.importAll(clone(OLD), mem.get(STORE_KEY)!);
    mem.set(STORE_KEY, oldStore([...OLD, note('o2', 'Ghi ở bản cũ')]));
    const s = load();
    expect(s.notes.map(n => n.title)).toEqual(['Ghi chú cũ']);
    expect(storeIssue.kind).toBe('legacy');
    expect(JSON.parse(mem.get(storeIssue.key)!).notes.map((n: any) => n.title)).toEqual(['Ghi chú cũ', 'Ghi ở bản cũ']);
  });

  it('localStorage đầy lúc chuyển: vẫn chuyển, bản cũ giữ ở notes-premigrate.json', () => {
    mem.set(STORE_KEY, oldStore(OLD));
    const ls = localStorage as any; const orig = ls.setItem;
    vi.spyOn(ls, 'setItem').mockImplementation(((k: string, v: string) => { if (k === PREMIGRATE_KEY) throw new DOMException('full', 'QuotaExceededError'); return orig(k, v); }) as any);
    const s = load();
    expect(s.notes.map(n => n.title)).toEqual(['Ghi chú cũ']);
    expect(slimLS().notesStore).toBe('files');
    expect(mem.has(PREMIGRATE_KEY)).toBe(false);
    expect(readFileSync(path.join(ud, PREMIGRATE_FILE), 'utf8')).toBe(oldStore(OLD));
  });

  it('chuyển hỏng (tiến trình chính từ chối): chạy tiếp với localStorage như cũ, lần mở sau thử lại', () => {
    mem.set(STORE_KEY, oldStore(OLD));
    (window as any).tawny.notes.importAll = () => false;
    const s = load();
    expect(notesOnFiles()).toBe(false);
    expect(JSON.parse(mem.get(STORE_KEY)!).notes[0].title).toBe(s.notes[0].title);
    expect(store.load()).toEqual({ kind: 'none' });
  });

  it('nháp gõ phím còn lại từ lần crash: áp vào ghi chú đọc từ đĩa, lần lưu đầu ghi xuống đĩa', async () => {
    store.importAll(clone(DISK), '');
    mem.set(STORE_KEY, JSON.stringify({ ...blank(), notes: undefined, notesStore: 'files', schemaVersion: 9 }));
    mem.set(DRAFT_KEY, JSON.stringify({ edits: [{ id: 'd1', field: 'raw', value: 'chữ trước crash' }] }));
    const s = load();
    expect(s.notes[0].raw).toBe('chữ trước crash');
    replaceState(s); save(); await saved();
    expect(JSON.parse(readFileSync(path.join(dir(), 'd1.json'), 'utf8')).raw).toBe('chữ trước crash');
    expect(mem.has(DRAFT_KEY)).toBe(false);
  });

  it('kho đọc lỗi: báo một dòng, không ghi đè', () => {
    store.importAll(clone(DISK), '');
    writeFileSync(path.join(dir(), 'index.json'), 'hỏng');
    mem.set(STORE_KEY, JSON.stringify({ ...blank(), notes: undefined, notesStore: 'files', schemaVersion: 9 }));
    const s = load(); replaceState(s);
    announceStoreIssue();
    expect(toasts().join(' ')).toContain('couldn’t read your notes on disk');
    expect(save()).toBe(false);
    expect(readFileSync(path.join(dir(), 'index.json'), 'utf8')).toBe('hỏng');
  });

  describe('bản đã gửi lấy từ ghi chú vừa đọc (#289) và lời thoại parse một lần (#290)', () => {
    const TWO = [note('d1', 'Một', [['me', 'dòng một', 0], ['minh', 'dòng hai', 4]]), note('d2', 'Hai', [['me', 'giữ nguyên', 0]])];
    const bytes = () => Object.fromEntries(files().map(f => [f, readFileSync(path.join(dir(), f), 'utf8')]));
    function open() {
      store.importAll(clone(TWO), '');
      mem.set(STORE_KEY, JSON.stringify({ ...blank(), notes: undefined, notesStore: 'files', schemaVersion: DATA_VERSION }));
      const s = load(); replaceState(s); return s;
    }
    it('mở xong không sửa gì: không gửi lô nào, file không đổi một byte', () => {
      store.importAll(clone(TWO), ''); const before = bytes(); store.wipe();
      const s = open();
      expect(s.notes.map(n => n.transcript)).toEqual(TWO.map(n => n.transcript));
      expect(takeBatch(s.notes)).toBeNull();
      expect(writes).toBe(0);
      expect(bytes()).toEqual(before);
    });
    it('sửa tại chỗ tiêu đề và một dòng lời thoại sau khi mở: lô có đúng ghi chú đó', () => {
      const s = open();
      s.notes[0].title = 'Một đã đổi';
      (s.notes[0].transcript[1] as any)[1] = 'dòng hai đã sửa';
      const b = takeBatch(s.notes)!;
      expect(b.put).toEqual([{ id: 'd1', meta: expect.objectContaining({ id: 'd1', title: 'Một đã đổi' }), transcript: [['me', 'dòng một', 0], ['minh', 'dòng hai đã sửa', 4]] }]);
      expect(b.del).toEqual([]);
    });
    it('sửa sâu trong meta, thêm và bớt dòng lời thoại sau khi mở: đều được gửi', () => {
      const s = open();
      s.notes[0].attendees.push('lan');
      s.notes[1].transcript.push(['me', 'thêm', 9]);
      expect(takeBatch(s.notes)!.put.map(p => [p.id, 'meta' in p, 'transcript' in p])).toEqual([['d1', true, false], ['d2', false, true]]);
      s.notes[0].transcript.pop();
      expect(takeBatch(s.notes)!.put).toEqual([{ id: 'd1', transcript: [['me', 'dòng một', 0]] }]);
    });
    it('mở app không stringify lại lời thoại', () => {
      const spy = vi.spyOn(JSON, 'stringify');
      store.importAll(clone(TWO), '');
      mem.set(STORE_KEY, JSON.stringify({ ...blank(), notes: undefined, notesStore: 'files', schemaVersion: DATA_VERSION }));
      const res = store.load(); (window as any).tawny.notes.load = () => res;
      spy.mockClear();
      load();
      expect(spy.mock.calls.filter(([v]) => Array.isArray((v as any)?.transcript))).toEqual([]);
    });
    for (const [name, text] of [['cắt dở', '[["me", "dở'], ['rỗng', '']]) {
      it(`file lời thoại ${name}: kho bị khoá ghi, không file nào đổi`, () => {
        store.importAll(clone(TWO), '');
        writeFileSync(path.join(dir(), 'd1.t.json'), text);
        const before = bytes();
        mem.set(STORE_KEY, JSON.stringify({ ...blank(), notes: undefined, notesStore: 'files', schemaVersion: DATA_VERSION }));
        const s = load(); replaceState(s);
        expect(storeIssue).toEqual({ kind: 'blocked', key: 'files' });
        expect(s.notes).toEqual([]);
        expect(notesOnFiles()).toBe(false);
        expect(save()).toBe(false);
        expect(bytes()).toEqual(before);
      });
    }
    for (const text of ['{"a":1}', 'null', '"chữ"', '7']) {
      it(`file lời thoại là JSON không phải mảng (${text}): lời thoại rỗng, không ghi đè file lúc mở`, () => {
        store.importAll(clone(TWO), '');
        writeFileSync(path.join(dir(), 'd1.t.json'), text);
        mem.set(STORE_KEY, JSON.stringify({ ...blank(), notes: undefined, notesStore: 'files', schemaVersion: DATA_VERSION }));
        const s = load();
        expect(storeIssue.kind).toBe('');
        expect(s.notes.map(n => n.transcript)).toEqual([[], TWO[1].transcript]);
        expect(takeBatch(s.notes)).toBeNull();
        expect(readFileSync(path.join(dir(), 'd1.t.json'), 'utf8')).toBe(text);
      });
    }
  });
});

describe('sao lưu → xoá toàn bộ → khôi phục với kho lớn (200 cuộc họp một giờ)', () => {
  it('định dạng file sao lưu giữ nguyên (state.notes đủ lời thoại); khôi phục ghi lại đủ ghi chú xuống đĩa', async () => {
    const { makeBackup, readBackup, restoreBackup } = await import('../../src/data/backup');
    const LINE = 'Phần này mình đã thống nhất với nhóm thiết kế rồi, tuần sau sẽ chạy thử với khách hàng và gửi báo cáo cho cả nhóm';
    const notes = Array.from({ length: 200 }, (_, i) => note(`n-big-${i}`, `Họp dài ${i + 1}`, Array.from({ length: 900 }, (_, j) => ['me', `${LINE} (${i}-${j})`, j * 4] as [string, string, number])));
    store.importAll(clone(notes), '');
    mem.set(STORE_KEY, JSON.stringify({ ...blank(), notes: undefined, notesStore: 'files', schemaVersion: 9 }));
    replaceState(load());
    expect(state.notes).toHaveLength(200);
    const text = makeBackup();
    expect(text.length).toBeGreaterThan(18_000_000);
    const r = readBackup(text);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // Xoá toàn bộ: kho file và localStorage
    store.wipe(); mem.clear(); notesDiskCleared(); replaceState({ ...blank(), notes: [] }); save();
    expect(store.load()).toMatchObject({ kind: 'ok', notes: [] });
    expect(restoreBackup(r.data)).toBe('saved');
    expect(await saved()).toBe(true);
    const back = loaded();
    expect(back).toHaveLength(200);
    expect(back[199].transcript).toHaveLength(900);
    expect(back[5].transcript[17][1]).toBe(`${LINE} (5-17)`);
    // Mở lại app từ đĩa: giống hệt
    stopNoteFiles();
    const s = load();
    expect(s.notes.map(n => n.id)).toEqual(notes.map(n => n.id));
  }, 60_000);
});
