import { closeSync, fsyncSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, writeSync } from 'node:fs';
import path from 'node:path';

/* Kho ghi chú của bản desktop (#160). localStorage của trang chỉ chứa được ~5,2 triệu ký tự (khoảng 50–60 giờ lời thoại), nên
   mỗi ghi chú là file riêng trong userData/notes/. Không dùng IndexedDB: LevelDB của nó giữ bản cũ (ghi chú đã xoá) trong *.ldb
   tới lần compaction mà trang không gọi được (đo trên Electron 44), phá bảo đảm #136; còn clearStorageData xoá luôn file ghi âm.
   Bố cục:
     notes/<tên>.json     ghi chú bỏ transcript (tiêu đề, ghi chú tay, tóm tắt, versions…)
     notes/<tên>.t.json   transcript (mảng dòng): gõ ghi chú tay chỉ ghi file .json vài KB
     notes/index.json     { v: 1, order: [id…] }: thứ tự state.notes, và là danh sách ghi chú đang có
     notes/journal.json   lô đang áp dở (ghi trước khi áp, xoá sau khi áp xong)
   <tên> là id với chữ hoa đổi thành ^ + chữ thường (macOS, Windows không phân biệt hoa thường: "Ab" và "ab" phải là hai file).
   Mọi lần ghi chạy đồng bộ ở tiến trình chính, mỗi lô trọn trong một lượt event loop: lô của renderer, Xoá toàn bộ và lúc thoát
   không xen nhau. Ghi file: tmp mở 'wx' (không theo symlink đặt sẵn), fsync, rename. App tắt giữa lô: lần mở sau áp lại journal.
   Ghi chú có file mà không có trong index (đã xoá, app tắt trước khi xoá file) bị xoá lúc mở. */
export const NOTES_DIR = 'notes';
/** Chuỗi tawny-v1 cũ (cả ghi chú) giữ lại sau lần chuyển, tới lần mở thành công kế tiếp */
export const PREMIGRATE_FILE = 'notes-premigrate.json';
const INDEX = 'index.json';
const JOURNAL = 'journal.json';
const TMP_PREFIX = 'notes.tmp-';
/** Id ghi chú như backup.ts ID_RE: chữ, số, gạch nối, gạch dưới */
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

export type NoteRec = Record<string, unknown> & { id: string };
/** Một lô ghi từ renderer. put: ghi chú đổi (meta là ghi chú bỏ transcript; transcript chỉ có khi lời thoại đổi);
    del: id bị xoá; order: danh sách id sau lô, theo thứ tự */
export interface Batch { put: { id: string; meta?: NoteRec; transcript?: unknown[] }[]; del: string[]; order: string[] }
/** Ghi chú trong kết quả load(): transcript là chữ JSON nguyên văn của file .t.json (#290). Renderer parse một lần (src/data/store.ts readDisk) */
export type LoadedNote = NoteRec & { transcript: string };
export type LoadResult =
  | { kind: 'none' }
  | { kind: 'ok'; notes: LoadedNote[]; premigrate: boolean; dropped: number }
  | { kind: 'error'; message: string };

export const fileId = (id: string) => id.replace(/[A-Z]/g, c => '^' + c.toLowerCase());
const isId = (x: unknown): x is string => typeof x === 'string' && ID_RE.test(x);

export function isBatch(b: unknown): b is Batch {
  if (!b || typeof b !== 'object') return false;
  const x = b as Batch;
  if (!Array.isArray(x.put) || !Array.isArray(x.del) || !Array.isArray(x.order)) return false;
  if (!x.order.every(isId) || new Set(x.order).size !== x.order.length || !x.del.every(isId)) return false;
  return x.put.every(p => p && typeof p === 'object' && isId(p.id)
    && (p.meta === undefined || (!!p.meta && typeof p.meta === 'object' && !Array.isArray(p.meta) && p.meta.id === p.id))
    && (p.transcript === undefined || Array.isArray(p.transcript)));
}

/** fsync thư mục để rename đã xong nằm trên đĩa. Windows không mở được thư mục để fsync: bỏ qua */
function syncDir(dir: string) {
  if (process.platform === 'win32') return;
  let fd = -1;
  try { fd = openSync(dir, 'r'); fsyncSync(fd); } catch { /* hệ tệp không hỗ trợ: bỏ qua */ } finally { if (fd >= 0) closeSync(fd); }
}

/** Ghi file nguyên khối: tmp mở 'wx' sau khi xoá tmp cũ (không đi theo symlink đặt sẵn), fsync, rename đè */
export function writeAtomic(file: string, text: string) {
  const tmp = file + '.tmp';
  rmSync(tmp, { force: true });
  const fd = openSync(tmp, 'wx', 0o600);
  try { writeSync(fd, text); fsyncSync(fd); } finally { closeSync(fd); }
  try { renameSync(tmp, file); } catch (e) {
    // Windows: rename đè file đang mở ở chỗ khác báo EPERM; xoá đích rồi đổi tên lại
    if ((e as NodeJS.ErrnoException).code !== 'EPERM') throw e;
    rmSync(file, { force: true }); renameSync(tmp, file);
  }
}

/** Đọc file thường (không theo symlink); không có thì null; có mà đọc lỗi thì ném */
function readPlain(file: string): string | null {
  let st;
  try { st = lstatSync(file); } catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null; throw e; }
  if (!st.isFile()) return null;
  return readFileSync(file, 'utf8');
}

export function createNotesStore(userData: string) {
  const dir = path.join(userData, NOTES_DIR);
  const f = (name: string) => path.join(dir, name);
  const metaFile = (id: string) => f(fileId(id) + '.json');
  const txFile = (id: string) => f(fileId(id) + '.t.json');

  function apply(b: Batch) {
    for (const p of b.put) {
      if (p.meta) writeAtomic(metaFile(p.id), JSON.stringify(p.meta));
      if (p.transcript) writeAtomic(txFile(p.id), JSON.stringify(p.transcript));
    }
    writeAtomic(f(INDEX), JSON.stringify({ v: 1, order: b.order }));
    for (const id of b.del) { if (b.order.includes(id)) continue; rmSync(metaFile(id), { force: true }); rmSync(txFile(id), { force: true }); }
  }

  /** Xoá file không thuộc ghi chú nào trong index (ghi chú đã xoá mà app tắt trước khi xoá file) và file tmp còn lại.
      Có file phải xoá thì parse thử lời thoại trước: một file hỏng là cả kho báo lỗi, khi đó không được xoá gì. */
  function sweep(notes: LoadedNote[]) {
    const keep = new Set<string>([INDEX]);
    for (const { id } of notes) { keep.add(fileId(id) + '.json'); keep.add(fileId(id) + '.t.json'); }
    // Bỏ qua thư mục con (không xoá): tính cả chúng thì lần mở nào cũng parse thử
    const extra = readdirSync(dir, { withFileTypes: true }).filter(e => !keep.has(e.name) && !e.isDirectory()).map(e => e.name);
    if (extra.length) for (const n of notes) JSON.parse(n.transcript);
    let dropped = 0;
    for (const name of extra) {
      rmSync(f(name), { force: true }); if (name.endsWith('.json') && !name.endsWith('.tmp')) dropped++;
    }
    return dropped;
  }

  /** Lần chuyển dở (thư mục notes.tmp-*): bản thật vẫn là tawny-v1 cũ, chuyển lại từ đầu */
  function dropTmpDirs() {
    let names: string[] = [];
    try { names = readdirSync(userData); } catch { return; }
    for (const n of names) if (n.startsWith(TMP_PREFIX)) rmSync(path.join(userData, n), { recursive: true, force: true });
  }

  return {
    dir,
    /** Đọc cả kho lúc mở app (đồng bộ). Thư mục notes/ chưa có index.json: 'none' (chưa chuyển). Có mà đọc lỗi: 'error',
        renderer không ghi đè. Ghi chú có trong index mà thiếu file .json thì bỏ (đếm vào dropped); thiếu .t.json là chưa có lời thoại.
        Lời thoại trả nguyên chữ trong file: parse rồi clone hàng trăm nghìn dòng qua IPC làm chậm lúc mở (#290). */
    load(): LoadResult {
      try {
        dropTmpDirs();
        const j = readPlain(f(JOURNAL));
        if (j !== null) {
          // journal ghi bằng rename nên luôn trọn vẹn; JSON sai (sửa tay) thì bỏ, bản trước lô còn nguyên
          let b: unknown = null; try { b = JSON.parse(j); } catch { b = null; }
          if (isBatch(b)) apply(b);
          rmSync(f(JOURNAL), { force: true });
        }
        const raw = readPlain(f(INDEX));
        if (raw === null) return { kind: 'none' };
        const idx = JSON.parse(raw);
        if (!idx || !Array.isArray(idx.order) || !idx.order.every(isId)) return { kind: 'error', message: 'Bad index' };
        const notes: LoadedNote[] = [];
        let dropped = 0;
        for (const id of idx.order as string[]) {
          const m = readPlain(metaFile(id));
          if (m === null) { dropped++; continue; }
          const meta = JSON.parse(m);
          if (!meta || typeof meta !== 'object' || meta.id !== id) { dropped++; continue; }
          const t = readPlain(txFile(id));
          notes.push({ ...meta, transcript: t === null ? '[]' : t });
        }
        dropped += sweep(notes);
        let premigrate = false; try { premigrate = lstatSync(path.join(userData, PREMIGRATE_FILE)).isFile(); } catch { premigrate = false; }
        return { kind: 'ok', notes, premigrate, dropped };
      } catch (e) {
        return { kind: 'error', message: (e as Error).message };
      }
    },
    /** Ghi một lô: journal, áp, xoá journal. Lô sai dạng thì từ chối, không ghi gì */
    write(b: unknown) {
      if (!isBatch(b)) throw new Error('Bad batch');
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      writeAtomic(f(JOURNAL), JSON.stringify(b));
      apply(b);
      rmSync(f(JOURNAL), { force: true });
      syncDir(dir);
    },
    /** Chuyển một lần từ tawny-v1 cũ (#160 bước 3): ghi cả kho vào notes.tmp-<thời điểm>/, đọc lại đếm số ghi chú, số lời thoại,
        so id từng file, rồi mới đổi tên thành notes/. Sai số đếm thì xoá thư mục tạm và ném: renderer giữ dạng cũ, lần mở sau làm lại.
        raw (chuỗi tawny-v1 cũ) ghi vào notes-premigrate.json trước khi đổi tên. Không bao giờ ghi đè notes/ đã có index. */
    importAll(notes: unknown, raw: unknown) {
      if (!Array.isArray(notes) || typeof raw !== 'string') throw new Error('Bad import');
      if (readPlain(f(INDEX)) !== null) throw new Error('Notes already moved');
      const order = notes.map(n => (n as NoteRec)?.id);
      const b: Batch = { put: notes.map((n: NoteRec) => { const { transcript, ...meta } = n; return { id: n.id, meta: meta as NoteRec, transcript: Array.isArray(transcript) ? transcript : [] }; }), del: [], order };
      if (!isBatch(b)) throw new Error('Bad import');
      const tmp = path.join(userData, TMP_PREFIX + Date.now());
      mkdirSync(tmp, { recursive: true, mode: 0o700 });
      try {
        for (const p of b.put) {
          writeAtomic(path.join(tmp, fileId(p.id) + '.json'), JSON.stringify(p.meta));
          writeAtomic(path.join(tmp, fileId(p.id) + '.t.json'), JSON.stringify(p.transcript));
        }
        writeAtomic(path.join(tmp, INDEX), JSON.stringify({ v: 1, order }));
        syncDir(tmp);
        // Đếm lại trên đĩa
        const files = readdirSync(tmp);
        const metas = files.filter(n => n.endsWith('.json') && !n.endsWith('.t.json') && n !== INDEX);
        const txs = files.filter(n => n.endsWith('.t.json'));
        const idx = JSON.parse(readFileSync(path.join(tmp, INDEX), 'utf8'));
        const ok = metas.length === order.length && txs.length === order.length && idx.order.length === order.length
          && order.every((id, i) => idx.order[i] === id && JSON.parse(readFileSync(path.join(tmp, fileId(id) + '.json'), 'utf8')).id === id
            && JSON.parse(readFileSync(path.join(tmp, fileId(id) + '.t.json'), 'utf8')).length === (b.put[i].transcript as unknown[]).length);
        if (!ok) throw new Error('Count mismatch');
        if (raw) writeAtomic(path.join(userData, PREMIGRATE_FILE), raw);
        // notes/ không có index (thư mục rỗng hay chỉ còn file lẻ): thay bằng bản vừa ghi
        rmSync(dir, { recursive: true, force: true });
        renameSync(tmp, dir);
        syncDir(userData);
      } catch (e) {
        rmSync(tmp, { recursive: true, force: true });
        throw e;
      }
    },
    /** raw có đúng là chuỗi tawny-v1 cũ đã giữ lúc chuyển không (app tắt sau khi chuyển, trước khi ghi tawny-v1 rút gọn) */
    premigrateIs(raw: unknown) { try { return typeof raw === 'string' && readPlain(path.join(userData, PREMIGRATE_FILE)) === raw; } catch { return false; } },
    /** Lần mở sau lần chuyển đã thành công: bỏ bản cũ */
    dropPremigrate() { rmSync(path.join(userData, PREMIGRATE_FILE), { force: true }); },
    /** Xoá toàn bộ dữ liệu (#93): bỏ cả kho, bản chuyển dở và bản cũ */
    wipe() { rmSync(dir, { recursive: true, force: true }); dropTmpDirs(); rmSync(path.join(userData, PREMIGRATE_FILE), { force: true }); },
  };
}
export type NotesStore = ReturnType<typeof createNotesStore>;
