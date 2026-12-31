import { mem, mountApp } from './helpers/env';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createNotesStore, NOTES_DIR, TRASH_DIR, type NotesStore } from '../../electron/notes-store';
import { replaceState, state } from '../../src/core/state';
import { stopNoteFiles, takeBatch, useNoteFiles } from '../../src/data/notes-store';
import { blankNote } from '../../src/data/query';
import { save, saved } from '../../src/data/save';
import { blank, load, STORE_KEY, trashNotRead } from '../../src/data/store';
import { dropFromTrash, putInTrash, takeFromTrash, trashed } from '../../src/data/trash';
import type { Note, TrashedNote } from '../../src/data/types';
import { gcMedia, removeShots } from '../../src/media/store';
import { MediaDB } from '../../src/data/media-db';

/* #316: thùng rác trên đĩa (electron/notes-store.ts, src/data/notes-store.ts). Module của tiến trình chính chạy thật trên thư mục tạm. */

/* App tắt giữa chừng: lời gọi ghi thứ `left` và mọi lời gọi sau đó đều ném, như tiến trình đã dừng. Máy không mất điện nên bỏ fsync,
   vì nó chiếm gần hết thời gian của file test này. */
const crash = vi.hoisted(() => ({ left: Infinity, calls: 0 }));
vi.mock('node:fs', async orig => {
  const fs = await orig<typeof import('node:fs')>();
  const guard = <F extends (...a: any[]) => any>(f: F): F => ((...a: any[]) => { crash.calls++; if (crash.left-- <= 0) throw new Error('app đã dừng'); return f(...a); }) as F;
  const over = { openSync: guard(fs.openSync), writeSync: guard(fs.writeSync), writeFileSync: guard(fs.writeFileSync), renameSync: guard(fs.renameSync), rmSync: guard(fs.rmSync), mkdirSync: guard(fs.mkdirSync), fsyncSync: () => {} };
  return { ...fs, ...over, default: { ...fs, ...over } };
});
const alive = () => { crash.left = Infinity; };

let ud = ''; let store: NotesStore; let failWrites = 0;
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));
const dir = () => path.join(ud, NOTES_DIR);
const bin = () => path.join(dir(), TRASH_DIR);
const names = (d: string) => existsSync(d) ? readdirSync(d).sort() : [];
/** Mọi chữ dưới userData */
const scan = (word: string) => {
  const hits: string[] = [];
  const walk = (d: string) => { for (const f of readdirSync(d)) { const p = path.join(d, f); if (statSync(p).isDirectory()) walk(p); else if (readFileSync(p).includes(word)) hits.push(path.relative(ud, p)); } };
  walk(ud); return hits;
};
function make(title: string, extra: Partial<Note> = {}): Note {
  const n = blankNote(title) as Note; n.date = '2026-12-01'; n.raw = `ghi chú tay ${title}`; n.transcript = [['me', `lời ${title}`, 1]] as any; return Object.assign(n, extra);
}
type Loaded = { main: Note[]; bin: TrashedNote[]; bad: number };
function open(): Loaded {
  alive(); const r = store.load(); if (r.kind !== 'ok') throw new Error(`load: ${JSON.stringify(r)}`);
  const parse = (n: any) => ({ ...n, transcript: JSON.parse(n.transcript) });
  return { main: r.notes.map(parse), bin: r.trash.map(parse), bad: r.trashBad };
}
/** Kho trên đĩa có các ghi chú này, renderer đang dùng kho đó */
function onFiles(notes: Note[], trash: TrashedNote[] = []) {
  store.importAll(clone(notes), '', clone(trash)); replaceState({ ...blank(), notes, trash }); useNoteFiles(state.notes, trashed());
}
const AT = new Date('2026-12-02T10:00:00').getTime();
const binned = (n: Note, at = AT) => Object.assign(n, { deletedAt: at }) as TrashedNote;

beforeEach(() => {
  alive(); ud = mkdtempSync(path.join(tmpdir(), 'tawny-trash-')); store = createNotesStore(ud); failWrites = 0;
  mem.clear(); mountApp(); stopNoteFiles();
  (window as any).tawny = { platform: 'darwin', notes: {
    load: () => clone(store.load()),
    write: async (b: unknown) => { if (failWrites-- > 0) throw new Error('ENOSPC'); store.write(clone(b)); return true; },
    writeSync: (b: unknown) => { store.write(clone(b)); return true; },
    importAll: (list: unknown[], raw: string, trash: unknown[]) => { store.importAll(clone(list), raw, clone(trash)); return true; },
    premigrateIs: () => false, dropPremigrate: () => true,
  } };
});
afterEach(() => { alive(); stopNoteFiles(); delete (window as any).tawny; rmSync(ud, { recursive: true, force: true }); vi.restoreAllMocks(); });

describe('app tắt ở từng bước ghi', () => {
  /** Chạy op, cho app dừng ở lời gọi ghi thứ 0, 1, 2… tới khi op chạy trọn. Sau mỗi lần dừng: mở lại rồi gọi check */
  function everyStep(arrange: () => void, op: () => void, check: (o: Loaded, finished: boolean) => void) {
    let steps = 0;
    for (let k = 0; ; k++) {
      alive(); rmSync(dir(), { recursive: true, force: true }); stopNoteFiles(); arrange();
      crash.left = k; let finished = true;
      try { op(); } catch (e) { if (!/app đã dừng/.test((e as Error).message)) throw e; finished = false; }
      check(open(), finished);
      check(open(), finished); // mở lần nữa: kết quả không đổi
      steps++; if (finished) return steps;
    }
  }
  const ids = (o: Loaded) => ({ main: o.main.map(n => n.id), bin: o.bin.map(n => n.id) });
  const send = () => store.write(clone(takeBatch(state.notes, undefined, trashed())));
  let a: Note; let b: Note;

  it('chuyển vào thùng rác: ghi chú ở đúng một nơi, đủ ghi chú tay và lời thoại', () => {
    const steps = everyStep(() => { a = make('A', { id: 'Aa' }); b = make('B', { id: 'b' }); onFiles([a, b]); }, () => { putInTrash(a, AT); send(); }, (o, finished) => {
      const where = ids(o); expect([...where.main, ...where.bin].sort()).toEqual(['Aa', 'b']); expect(where.main).toContain('b');
      const n = [...o.main, ...o.bin].find(x => x.id === 'Aa')!;
      expect([n.raw, n.transcript]).toEqual(['ghi chú tay A', [['me', 'lời A', 1]]]);
      expect('deletedAt' in n).toBe(where.bin.includes('Aa'));
      expect(names(bin()).filter(f => /\.new\.|\.tmp$/.test(f))).toEqual([]);
      if (finished) expect(where.bin).toEqual(['Aa']);
    });
    expect(steps).toBeGreaterThan(15);
  });

  it('khôi phục: ghi chú ở đúng một nơi, đủ ghi chú tay và lời thoại', () => {
    const steps = everyStep(() => { a = binned(make('A', { id: 'Aa' })); b = make('B', { id: 'b' }); onFiles([b], [a as TrashedNote]); }, () => { takeFromTrash(a as TrashedNote); send(); }, (o, finished) => {
      const where = ids(o); expect([...where.main, ...where.bin].sort()).toEqual(['Aa', 'b']);
      const n = [...o.main, ...o.bin].find(x => x.id === 'Aa')!;
      expect([n.raw, n.transcript]).toEqual(['ghi chú tay A', [['me', 'lời A', 1]]]);
      if (finished) expect(where.main).toEqual(['Aa', 'b']);
    });
    expect(steps).toBeGreaterThan(10);
  });

  it('xoá hẳn: không bao giờ quay lại danh sách chính; đã rời thùng rác thì không còn chữ nào trên đĩa', () => {
    everyStep(() => { a = binned(make('GONE-OKAPI')); b = make('B', { id: 'b' }); onFiles([b], [a as TrashedNote]); }, () => { dropFromTrash([a as TrashedNote]); send(); }, (o, finished) => {
      expect(ids(o).main).toEqual(['b']);
      if (finished) expect(ids(o).bin).toEqual([]);
      if (!o.bin.length) expect(scan('GONE-OKAPI')).toEqual([]);
    });
  });
});

describe('lô hỏng, nhiều lô nối nhau', () => {
  it('lô chuyển vào thùng rác hỏng, lô khác ghi được, rồi app tắt: ghi chú ở đúng một nơi', async () => {
    const a = make('A'); const b = make('B'); onFiles([a, b]);
    failWrites = 1; putInTrash(a, AT); save();
    b.raw = 'sửa B'; save(); await saved();
    const o = open();
    expect([...o.main, ...o.bin].map(n => n.id).sort()).toEqual([a.id, b.id].sort());
    expect(o.main.find(n => n.id === b.id)!.raw).toBe('sửa B');
    // Lần lưu sau gửi lại phần hỏng
    save(); expect(await saved()).toBe(true);
    const after = open(); expect([after.main.map(n => n.id), after.bin.map(n => n.id)]).toEqual([[b.id], [a.id]]);
  });

  it('lần sửa hỏng rồi xoá: báo đã lưu thì bản trong thùng rác có phần sửa mới nhất', async () => {
    const a = make('A', { id: 'a' }); onFiles([a, make('B', { id: 'b' })]);
    a.raw = 'sửa mới nhất'; failWrites = 1; save(); expect(await saved()).toBe(false);
    putInTrash(a, AT); save(); expect(await saved()).toBe(true);
    const o = open(); expect([o.main.map(n => n.id), o.bin.map(n => [n.id, n.raw])]).toEqual([['b'], [['a', 'sửa mới nhất']]]);
  });

  /* Mọi chuỗi ba thao tác trên ghi chú A, một lô hỏng ở bất kỳ thao tác nào: hỏng trước khi ghi gì (0) hay sau k lời gọi ghi.
     Sau lần lưu cuối ghi được, đĩa phải đúng như trong bộ nhớ, và ghi chú đã xoá hẳn không còn chữ nào. */
  type Place = 'main' | 'bin' | '';
  const STEPS: Record<string, { from: Place[]; to?: Place }> = { sửa: { from: ['main', 'bin'] }, xoá: { from: ['main'], to: 'bin' }, 'khôi phục': { from: ['bin'], to: 'main' }, 'xoá hẳn': { from: ['bin'], to: '' } };
  const chains = (at: Place, len: number): string[][] => !len || !at ? [[]]
    : Object.keys(STEPS).filter(s => STEPS[s].from.includes(at)).flatMap(s => chains(STEPS[s].to ?? at, len - 1).map(r => [s, ...r]));
  const CASES = (['main', 'bin'] as const).flatMap(from => chains(from, 3).map(steps => ({ from, steps, name: `${from === 'main' ? 'danh sách chính' : 'thùng rác'}: ${steps.join(' → ')}` })));
  it.each(CASES)('một lô hỏng, $name', async ({ from, steps }) => {
    const root = ud; const notes = (window as any).tawny.notes; const real = notes.write;
    try {
      for (let bad = 0; bad < steps.length; bad++) for (const k of [0, 4, 9]) for (const wait of [true, false]) {
        const at = `hỏng ở bước ${bad + 1}, sau ${k} lời gọi, ${wait ? 'chờ từng bước' : 'gọi liền nhau'}`;
        alive(); stopNoteFiles(); ud = mkdtempSync(path.join(root, 'lượt-')); store = createNotesStore(ud);
        const a = make('A GONE-OKAPI', { id: 'a' }); const b = make('B', { id: 'b' });
        if (from === 'main') onFiles([a, b]); else onFiles([b], [binned(a)]);
        let turn = 0;
        notes.write = async (batch: unknown) => { if (turn++ !== bad) return real(batch); crash.left = k; try { store.write(clone(batch)); return true; } finally { alive(); } };
        for (const [i, s] of steps.entries()) {
          if (s === 'sửa') { a.raw = `GONE-OKAPI sửa ${i}`; a.transcript = [['me', `GONE-OKAPI lời ${i}`, 1]] as any; }
          else if (s === 'xoá') putInTrash(a, AT); else if (s === 'khôi phục') takeFromTrash(a as TrashedNote); else dropFromTrash([a as TrashedNote]);
          save(); if (wait) await saved();
        }
        await saved(); save(); expect(await saved(), at).toBe(true);
        const o = open(); const see = (l: Note[]) => l.map(n => [n.id, n.raw, n.transcript]);
        expect([see(o.main), see(o.bin)], at).toEqual([see(state.notes), see(trashed())]);
        if (steps.at(-1) === 'xoá hẳn') expect(scan('GONE-OKAPI'), at).toEqual([]);
      }
    } finally { ud = root; notes.write = real; }
  });

  it('lô chuyển hỏng, tiến trình chính chỉ nhận lô sau thiếu lệnh xoá: giữ file của ghi chú', () => {
    const a = make('A'); const b = make('B'); onFiles([a, b]);
    store.write({ put: [], del: [], order: [b.id] });
    expect(open().main.map(n => n.id).sort()).toEqual([a.id, b.id].sort());
  });

  it('chuyển vào, Hoàn tác, chuyển vào lại, lưu liền nhau: cuối cùng ở thùng rác, một bản', async () => {
    const a = make('A'); onFiles([a]);
    putInTrash(a, AT); save(); takeFromTrash(a as TrashedNote); save(); putInTrash(a, AT + 1); save();
    expect(await saved()).toBe(true);
    const o = open(); expect([o.main.length, o.bin.map(n => [n.id, n.deletedAt])]).toEqual([0, [[a.id, AT + 1]]]);
  });

  it('một id ở cả hai nơi trong một lô: tiến trình chính từ chối, không ghi gì', () => {
    const a = make('A', { id: 'a' }); onFiles([a]); const before = names(dir());
    expect(() => store.write({ put: [], del: [], order: ['a'], trash: { put: [{ id: 'a', meta: { id: 'a' }, transcript: [] }], del: [] } })).toThrow('Bad batch');
    expect(names(dir())).toEqual(before);
  });
});

describe('file bị đổi từ ngoài', () => {
  const two = () => { const a = binned(make('A', { id: 'a' })); const b = binned(make('B', { id: 'b' })); onFiles([make('M', { id: 'm' })], [a, b]); return { a, b }; };

  it('id chỉ khác hoa thường là hai ghi chú, không đè nhau', () => {
    onFiles([make('chính', { id: 'ab' })], [binned(make('hoa', { id: 'AB' })), binned(make('lẫn', { id: 'Ab' }))]);
    const o = open(); expect(o.main.map(n => n.title)).toEqual(['chính']); expect(o.bin.map(n => n.title).sort()).toEqual(['hoa', 'lẫn']);
  });

  it('trash/ là symlink đặt sẵn: không ghi, không đọc, không xoá qua link', () => {
    const a = make('A', { id: 'a' }); onFiles([a]);
    const outside = path.join(ud, 'ngoài'); mkdirSync(outside); writeFileSync(path.join(outside, 'x.json'), JSON.stringify(binned(make('LẠ', { id: 'x' })))); writeFileSync(path.join(outside, 'y.json.tmp'), 'giữ');
    symlinkSync(outside, bin());
    expect(open().bin).toEqual([]);
    putInTrash(a, AT); store.write(clone(takeBatch(state.notes, undefined, trashed())));
    expect(names(outside)).toEqual(['x.json', 'y.json.tmp']);
    expect(open().bin.map(n => n.id)).toEqual(['a']);
  });

  it('một file trong trash/ là symlink: không đọc qua link', () => {
    two(); const out = path.join(ud, 'secret.json'); writeFileSync(out, JSON.stringify({ ...make('BÍ MẬT', { id: 'a' }), deletedAt: AT }));
    rmSync(path.join(bin(), 'a.json')); symlinkSync(out, path.join(bin(), 'a.json'));
    expect(open().bin.map(n => n.title)).toEqual(['B']); expect(existsSync(out)).toBe(true);
  });

  it('không có trash/, trash/ rỗng: không báo gì. Một file hỏng: bỏ qua đúng file đó, đếm lại, file giữ nguyên', () => {
    onFiles([make('M')]); expect(open()).toMatchObject({ bin: [], bad: 0 });
    mkdirSync(bin()); expect(open()).toMatchObject({ bin: [], bad: 0 });
    rmSync(dir(), { recursive: true }); stopNoteFiles(); two();
    writeFileSync(path.join(bin(), 'a.json'), '{"id":"a", dở');
    const o = open(); expect([o.main.length, o.bin.map(n => n.id), o.bad]).toEqual([1, ['b'], 1]);
    expect(names(bin())).toContain('a.json');
  });

  it('có file không đọc được: phiên đó không dọn ảnh nào, vì không biết ghi chú đó dùng ảnh nào', async () => {
    two(); mem.set(STORE_KEY, JSON.stringify({ ...blank(), notes: undefined, notesStore: 'files' }));
    const del = vi.spyOn(MediaDB, 'del').mockResolvedValue(undefined as any); vi.spyOn(MediaDB, 'all').mockResolvedValue([{ id: 'm-la' }] as any);
    writeFileSync(path.join(bin(), 'a.t.json'), '[["me", "dở');
    stopNoteFiles(); replaceState(load());
    expect([trashNotRead(), trashed().map(n => n.id)]).toEqual([true, ['b']]);
    expect(await gcMedia()).toBe(0); expect(del).not.toHaveBeenCalled();
    rmSync(path.join(bin(), 'a.t.json')); stopNoteFiles(); replaceState(load());
    expect(trashNotRead()).toBe(false); expect(await gcMedia()).toBe(1);
  });

  it('xoá ảnh chụp của một ghi chú: có file trong thùng rác không đọc được thì giữ file ảnh, đọc được hết thì xoá', async () => {
    two(); mem.set(STORE_KEY, JSON.stringify({ ...blank(), notes: undefined, notesStore: 'files' }));
    const del = vi.spyOn(MediaDB, 'del').mockResolvedValue(undefined as any); const file = path.join(bin(), 'a.t.json'); const good = readFileSync(file, 'utf8');
    const drop = async () => {
      stopNoteFiles(); replaceState(load()); const m = state.notes[0]; m.shots = [{ id: 's-1', t: 1 }] as any;
      expect(removeShots(m, () => true)).toBe(1); await saved(); await new Promise(r => setTimeout(r, 5));
    };
    writeFileSync(file, '[["me", "dở'); await drop(); expect(del).not.toHaveBeenCalled();
    writeFileSync(file, good); await drop(); expect(del).toHaveBeenCalledWith('s-1');
  });

  it('tên file không khớp id bên trong: bỏ qua file đó, đếm lại, file giữ nguyên', () => {
    two(); writeFileSync(path.join(bin(), 'a.json'), JSON.stringify({ ...make('Lạ', { id: 'm' }), deletedAt: AT }));
    const o = open(); expect([o.main.map(n => n.id), o.bin.map(n => n.id), o.bad]).toEqual([['m'], ['b'], 1]); expect(names(bin())).toContain('a.json');
  });

  it('bản .new còn lại từ lô chuyển hỏng, ghi chú ở danh sách chính đã sửa tiếp: bỏ bản .new, không thành ghi chú thứ hai', () => {
    const a = make('A', { id: 'a' }); onFiles([a]); mkdirSync(bin()); const { transcript, ...meta } = binned(make('A cũ', { id: 'a' }));
    writeFileSync(path.join(bin(), 'a.new.json'), JSON.stringify(meta)); writeFileSync(path.join(bin(), 'a.new.t.json'), JSON.stringify(transcript));
    const o = open(); expect([o.main.map(n => n.title), o.bin, names(bin())]).toEqual([['A'], [], []]);
  });

  it('chỉ có lời thoại .new, không có ghi chú nào của nó: xoá, không để lại chữ trên đĩa', () => {
    onFiles([make('M', { id: 'm' })]); mkdirSync(bin()); writeFileSync(path.join(bin(), 'a.new.t.json'), '[["me","GONE-OKAPI",1]]');
    expect(open()).toMatchObject({ bin: [], bad: 0 }); expect(scan('GONE-OKAPI')).toEqual([]);
  });

  it('lần chuyển đầu từ tawny-v1: lời thoại trong thùng rác ghi thiếu thì dừng, không nhận kho mới', () => {
    const lines: any = [['me', 'x', 1]]; lines.toJSON = () => []; // trên đĩa thiếu một dòng
    expect(() => store.importAll([], 'cũ', [{ ...binned(make('A', { id: 'a' })), transcript: lines }])).toThrow('Count mismatch');
    expect(existsSync(dir())).toBe(false);
  });

  it('file của ghi chú bị xoá ở nơi khác: ghi chú đó biến mất, ghi chú còn lại đọc được', () => {
    two(); rmSync(path.join(bin(), 'a.json'));
    expect(open()).toMatchObject({ bad: 0, bin: [{ id: 'b' }] });
  });
});

describe('bản app cũ mở dữ liệu mới', () => {
  it('bản cũ tạo lại ghi chú lịch cùng id: giữ cả hai, bản thùng rác nhận id mới', () => {
    onFiles([make('Mới', { id: 'cal-1' })]); mkdirSync(bin(), { recursive: true });
    const { transcript, ...meta } = binned(make('Cũ', { id: 'cal-1' }));
    writeFileSync(path.join(bin(), 'cal-1.json'), JSON.stringify(meta)); writeFileSync(path.join(bin(), 'cal-1.t.json'), JSON.stringify(transcript));
    const o = open(); expect(o.main.map(n => [n.id, n.title])).toEqual([['cal-1', 'Mới']]); expect(o.bin.map(n => [n.id, n.title])).toEqual([['cal-1-t2', 'Cũ']]);
    expect(open().bin.map(n => n.id)).toEqual(['cal-1-t2']);
  });

  it('bản cũ khôi phục file sao lưu của bản mới (thùng rác nằm trong tawny-v1): bản mới chuyển thùng rác sang file', () => {
    const a = binned(make('A', { id: 'a' })); onFiles([make('M', { id: 'm' })]);
    mem.set(STORE_KEY, JSON.stringify({ ...blank(), notes: undefined, notesStore: 'files', trash: [a] }));
    stopNoteFiles(); const s = load();
    expect(s.trash!.map(n => n.id)).toEqual(['a']);
    // Id đã có trên đĩa: bản trên đĩa thắng, không thêm bản thứ hai
    mem.set(STORE_KEY, JSON.stringify({ ...blank(), notes: undefined, notesStore: 'files', trash: [{ ...a, title: 'cũ' }, binned(make('M cũ', { id: 'm' }))] }));
    stopNoteFiles(); const again = load(); expect([again.notes.map(n => n.title), again.trash!.map(n => n.title)]).toEqual([['M'], ['A']]);
    expect(open().bin.map(n => n.id)).toEqual(['a']); expect(JSON.parse(mem.get(STORE_KEY)!).trash).toBeUndefined();
  });
});

describe('chuyển kho, xoá kho', () => {
  it('tawny-v1 cũ có thùng rác (bản web): chuyển cả thùng rác vào file', () => {
    mem.set(STORE_KEY, JSON.stringify({ ...blank(), notes: [make('M', { id: 'm' })], trash: [binned(make('A', { id: 'a' }))] }));
    const s = load(); expect([s.notes.map(n => n.id), s.trash!.map(n => n.id)]).toEqual([['m'], ['a']]);
    const o = open(); expect([o.main.map(n => n.id), o.bin.map(n => n.id)]).toEqual([['m'], ['a']]);
  });
  it('Xoá toàn bộ xoá cả thùng rác', () => {
    onFiles([make('M')], [binned(make('GONE-OKAPI'))]); store.wipe(); expect(scan('GONE-OKAPI')).toEqual([]); expect(existsSync(dir())).toBe(false);
  });
});

/** Hai lô đầu ghi hỏng. Trả lời của lô 1 về, lô 3 ghi được, rồi trả lời của lô 2 mới về. App bị kill trước lần lưu kế tiếp. */
async function twoFailed(first: (a: Note) => void, second: (a: Note) => void, from: 'main' | 'bin') {
  const a = make('A', { id: 'a' }); const b = make('B', { id: 'b' });
  if (from === 'main') onFiles([a, b]); else onFiles([b], [binned(a)]);
  const replies: (() => void)[] = []; let turn = 0; const notes = (window as any).tawny.notes;
  notes.write = (x: unknown) => { const bad = turn++ < 2; if (!bad) store.write(clone(x)); return new Promise((ok, no) => replies.push(() => bad ? no(new Error('ENOSPC')) : ok(true))); };
  const tick = () => new Promise(r => setTimeout(r, 0));
  first(a); save(); second(a); save();
  replies.shift()!(); await tick();
  b.raw = 'B sửa'; save();
  while (replies.length) { replies.shift()!(); await tick(); }
  const o = open(); return [...o.main, ...o.bin].map(n => n.id).sort();
}
it('R1: sửa hỏng, xoá hỏng, lô thứ ba ghi được, app bị kill', async () => { expect(await twoFailed(a => { a.raw = 'mới'; }, a => { putInTrash(a, AT); }, 'main')).toContain('a'); });
it('R2: sửa trong thùng rác hỏng, khôi phục hỏng, lô thứ ba ghi được, app bị kill', async () => { expect(await twoFailed(a => { a.raw = 'mới'; }, a => { takeFromTrash(a as TrashedNote); }, 'bin')).toContain('a'); });
