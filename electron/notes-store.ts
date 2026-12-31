import { closeSync, fsyncSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/* Kho ghi chú của bản desktop (#160). localStorage của trang chỉ chứa được ~5,2 triệu ký tự (khoảng 50–60 giờ lời thoại), nên
   mỗi ghi chú là file riêng trong userData/notes/. Không dùng IndexedDB: LevelDB của nó giữ bản cũ (ghi chú đã xoá) trong *.ldb
   tới lần compaction mà trang không gọi được (đo trên Electron 44), phá bảo đảm #136; còn clearStorageData xoá luôn file ghi âm.
   Bố cục:
     notes/<tên>.json     ghi chú bỏ transcript (tiêu đề, ghi chú tay, tóm tắt, versions…)
     notes/<tên>.t.json   transcript (mảng dòng): gõ ghi chú tay chỉ ghi file .json vài KB
     notes/index.json     { v: 1, order: [id…] }: thứ tự state.notes, và là danh sách ghi chú đang có
     notes/journal.json   lô đang áp dở (ghi trước khi áp, xoá sau khi áp xong)
     notes/trash/         ghi chú trong thùng rác (#316), cùng cách đặt tên. Không có trong index.json. Bản app cũ bỏ qua thư mục con
                          của notes/ nên không xoá các file này.
   <tên> là id với chữ hoa đổi thành ^ + chữ thường (macOS, Windows không phân biệt hoa thường: "Ab" và "ab" phải là hai file).
   Mọi lần ghi chạy đồng bộ ở tiến trình chính, mỗi lô trọn trong một lượt event loop: lô của renderer, Xoá toàn bộ và lúc thoát
   không xen nhau. Ghi file: tmp mở 'wx' (không theo symlink đặt sẵn), fsync, rename. App tắt giữa lô: lần mở sau áp lại journal.
   Ghi chú có file mà không có trong index (đã xoá, app tắt trước khi xoá file) bị xoá lúc mở.
   Chuyển vào thùng rác (#316): bản trong trash/ ghi trước, tên <tên>.new.json; index.json không còn id là lúc ghi chú đổi chỗ; sau đó
   .new đổi thành tên thật. App tắt giữa chừng thì lần mở sau nhìn index: id còn trong index thì bỏ bản .new, không còn thì nhận nó. */
export const NOTES_DIR = 'notes';
/** Chuỗi tawny-v1 cũ (cả ghi chú) giữ lại sau lần chuyển, tới lần mở thành công kế tiếp */
export const PREMIGRATE_FILE = 'notes-premigrate.json';
const INDEX = 'index.json';
const JOURNAL = 'journal.json';
const TMP_PREFIX = 'notes.tmp-';
/** Thư mục con của notes/ giữ ghi chú trong thùng rác */
export const TRASH_DIR = 'trash';
/** Id ghi chú như backup.ts ID_RE: chữ, số, gạch nối, gạch dưới */
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

export type NoteRec = Record<string, unknown> & { id: string };
/** Một lô ghi từ renderer. put: ghi chú đổi (meta là ghi chú bỏ transcript; transcript chỉ có khi lời thoại đổi);
    del: id bị xoá; order: danh sách id sau lô, theo thứ tự */
export interface Batch { put: Put[]; del: string[]; order: string[]; trash?: { put: Put[]; del: string[] } }
type Put = { id: string; meta?: NoteRec; transcript?: unknown[] };
/** Ghi chú trong kết quả load(): transcript là chữ JSON nguyên văn của file .t.json (#290). Renderer parse một lần (src/data/store.ts readDisk) */
export type LoadedNote = NoteRec & { transcript: string };
export type LoadResult =
  | { kind: 'none' }
  /** trash: ghi chú trong thùng rác. trashBad: số ghi chú trong thùng rác có file mà không đọc được (file giữ nguyên) */
  | { kind: 'ok'; notes: LoadedNote[]; trash: LoadedNote[]; trashBad: number; premigrate: boolean; dropped: number }
  | { kind: 'error'; message: string };

export const fileId = (id: string) => id.replace(/[A-Z]/g, c => '^' + c.toLowerCase());
const isId = (x: unknown): x is string => typeof x === 'string' && ID_RE.test(x);

export function isBatch(b: unknown): b is Batch {
  if (!b || typeof b !== 'object') return false;
  const x = b as Batch;
  if (!Array.isArray(x.put) || !Array.isArray(x.del) || !Array.isArray(x.order)) return false;
  if (!x.order.every(isId) || new Set(x.order).size !== x.order.length || !x.del.every(isId)) return false;
  const t = x.trash;
  // Một id không được vừa ở danh sách chính vừa được ghi vào thùng rác
  if (t !== undefined && !(t && typeof t === 'object' && Array.isArray(t.put) && t.put.every(isPut) && t.put.every(p => !x.order.includes(p.id)) && Array.isArray(t.del) && t.del.every(isId))) return false;
  return x.put.every(isPut);
}
const isPut = (p: Put) => !!p && typeof p === 'object' && isId(p.id)
  && (p.meta === undefined || (!!p.meta && typeof p.meta === 'object' && !Array.isArray(p.meta) && p.meta.id === p.id))
  && (p.transcript === undefined || Array.isArray(p.transcript));

/** Xoá file nếu có (symlink thì chỉ bỏ chính link) */
const rm = (file: string) => rmSync(file, { force: true });
/** Xoá cả thư mục nếu có */
const rmTree = (d: string) => rmSync(d, { recursive: true, force: true });

/** fsync thư mục để rename đã xong nằm trên đĩa. Windows không mở được thư mục để fsync: bỏ qua */
function syncDir(dir: string) {
  if (process.platform === 'win32') return;
  let fd = -1;
  try { fd = openSync(dir, 'r'); fsyncSync(fd); } catch { /* hệ tệp không hỗ trợ: bỏ qua */ } finally { if (fd >= 0) closeSync(fd); }
}

/** Ghi file nguyên khối: tmp mở 'wx' sau khi xoá tmp cũ (không đi theo symlink đặt sẵn), fsync, rename đè */
export function writeAtomic(file: string, text: string) {
  const tmp = file + '.tmp';
  rm(tmp);
  const fd = openSync(tmp, 'wx', 0o600);
  // writeFileSync ghi tới hết: đĩa gần đầy thì writeSync ghi được một phần mà không ném lỗi, rồi rename đè lên bản tốt (#405)
  try { writeFileSync(fd, text); fsyncSync(fd); } finally { closeSync(fd); }
  try { renameSync(tmp, file); } catch (e) {
    // Windows: rename đè file đang mở ở chỗ khác báo EPERM; xoá đích rồi đổi tên lại
    if ((e as NodeJS.ErrnoException).code !== 'EPERM') throw e;
    rm(file); renameSync(tmp, file);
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

  const trashDir = f(TRASH_DIR);
  const tf = (name: string) => path.join(trashDir, name);

  /** Danh sách id trong index.json; null: chưa có hay không đọc được */
  function readOrder(): string[] | null {
    try { const o = JSON.parse(readPlain(f(INDEX)) || '').order; return Array.isArray(o) && o.every(isId) ? o : null; } catch { return null; }
  }
  function apply(b: Batch) {
    for (const p of b.put) {
      if (p.meta) writeAtomic(metaFile(p.id), JSON.stringify(p.meta));
      if (p.transcript) writeAtomic(txFile(p.id), JSON.stringify(p.transcript));
    }
    // Id rời index mà lô không nói xoá: lô mang lệnh xoá hay chuyển vào thùng rác trước đó ghi hỏng (đĩa đầy). Giữ id tới khi lô đó được
    // gửi lại, không thì lần mở sau dọn mất file của nó
    const keep = new Set([...b.order, ...b.del]);
    const lost = (readOrder() || []).filter(id => !keep.has(id));
    writeAtomic(f(INDEX), JSON.stringify({ v: 1, order: [...b.order, ...lost] }));
    for (const id of b.del) { if (b.order.includes(id)) continue; rm(metaFile(id)); rm(txFile(id)); }
    for (const id of b.trash?.del || []) for (const ext of ['.json', '.t.json', '.new.json', '.new.t.json']) rm(tf(fileId(id) + ext));
  }

  /** Thư mục trash/ thật, không phải symlink đặt sẵn hay file */
  function hasTrashDir(): boolean {
    try { return lstatSync(trashDir).isDirectory(); } catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return false; throw e; }
  }
  /** Bước đầu của lô có ghi chú vào thùng rác: bản .new nằm trên đĩa trước khi index bỏ id */
  function stageTrash(put: Put[]) {
    if (!hasTrashDir()) { rm(trashDir); mkdirSync(trashDir, { recursive: true, mode: 0o700 }); syncDir(dir); }
    for (const p of put) {
      if (p.transcript) writeAtomic(tf(fileId(p.id) + '.new.t.json'), JSON.stringify(p.transcript));
      if (p.meta) writeAtomic(tf(fileId(p.id) + '.new.json'), JSON.stringify(p.meta));
    }
    syncDir(trashDir);
  }
  /** Xử lý các bản .new và file .tmp còn trong trash/. main: id đang ở danh sách chính */
  function settleTrash(main: Set<string>) {
    if (!hasTrashDir()) return;
    const names = readdirSync(trashDir); const have = new Set(names);
    // .t.json trước .json: có .json thì lời thoại đã ở đúng chỗ
    for (const ext of ['.new.t.json', '.new.json']) for (const name of names) {
      if (!name.endsWith(ext) || (ext === '.new.json' && name.endsWith('.new.t.json'))) continue;
      const base = name.slice(0, -ext.length);
      if (!main.has(base) && (have.has(base + '.new.json') || have.has(base + '.json'))) renameSync(tf(name), tf(base + ext.slice(4)));
      else rm(tf(name));
    }
    for (const name of names) if (name.endsWith('.tmp')) rm(tf(name));
    syncDir(trashDir);
  }
  /** Đọc thùng rác lúc mở. notes: danh sách chính vừa đọc. Lỗi ở một ghi chú không chặn kho: đếm vào bad, file giữ nguyên.
      Ghi chú vừa ở danh sách chính vừa ở thùng rác: giống nhau (khôi phục bị ngắt, bản app cũ áp nốt journal) thì bỏ bản thùng rác; khác nhau
      (bản app cũ tạo lại ghi chú lịch cùng id) thì giữ cả hai, bản thùng rác nhận id mới. */
  function loadTrash(notes: LoadedNote[]): { trash: LoadedNote[]; bad: number } {
    const main = new Map(notes.map(n => [fileId(n.id), n])); const trash: LoadedNote[] = []; let bad = 0;
    try {
      settleTrash(new Set(main.keys()));
      const names = hasTrashDir() ? readdirSync(trashDir) : [];
      for (const name of names) {
        if (!name.endsWith('.json') || name.endsWith('.t.json')) continue;
        const base = name.slice(0, -5);
        try {
          const m = readPlain(tf(name)); if (m === null) continue; // symlink hay thư mục: không theo
          const meta = JSON.parse(m); if (!meta || !isId(meta.id) || fileId(meta.id) !== base) { bad++; continue; }
          const t = readPlain(tf(base + '.t.json')) ?? '[]'; const twin = main.get(base);
          if (twin) {
            const { deletedAt: _at, ...was } = meta; const { transcript, ...now } = twin;
            if (transcript === t && JSON.stringify(was) === JSON.stringify(now)) { rm(tf(name)); rm(tf(base + '.t.json')); continue; }
            let id = ''; for (let i = 2; !id || main.has(fileId(id)) || names.includes(fileId(id) + '.json'); i++) id = `${String(meta.id).slice(0, 58)}-t${i}`;
            meta.id = id;
            writeAtomic(tf(fileId(id) + '.t.json'), t); writeAtomic(tf(fileId(id) + '.json'), JSON.stringify(meta));
            rm(tf(name)); rm(tf(base + '.t.json'));
          }
          trash.push({ ...meta, transcript: t });
        } catch { bad++; }
      }
    } catch { bad++; }
    return { trash, bad };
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
      rm(f(name)); if (name.endsWith('.json') && !name.endsWith('.tmp')) dropped++;
    }
    return dropped;
  }

  /** Lần chuyển dở (thư mục notes.tmp-*): bản thật vẫn là tawny-v1 cũ, chuyển lại từ đầu */
  function dropTmpDirs() {
    let names: string[] = [];
    try { names = readdirSync(userData); } catch { return; }
    for (const n of names) if (n.startsWith(TMP_PREFIX)) rmTree(path.join(userData, n));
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
          rm(f(JOURNAL));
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
        const { trash, bad } = loadTrash(notes);
        let premigrate = false; try { premigrate = lstatSync(path.join(userData, PREMIGRATE_FILE)).isFile(); } catch { premigrate = false; }
        return { kind: 'ok', notes, trash, trashBad: bad, premigrate, dropped };
      } catch (e) {
        return { kind: 'error', message: (e as Error).message };
      }
    },
    /** Ghi một lô: bản thùng rác (.new), journal, áp, đổi tên bản .new, xoá journal. Lô sai dạng thì từ chối, không ghi gì */
    write(b: unknown) {
      if (!isBatch(b)) throw new Error('Bad batch');
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      const into = b.trash?.put || [];
      if (into.length) stageTrash(into);
      // Nội dung ghi chú vào thùng rác đã nằm ở bản .new, journal không chép lại
      writeAtomic(f(JOURNAL), JSON.stringify(b.trash ? { ...b, trash: { put: [], del: b.trash.del } } : b));
      apply(b);
      if (into.length) settleTrash(new Set((readOrder() || b.order).map(fileId)));
      rm(f(JOURNAL));
      syncDir(dir);
    },
    /** Chuyển một lần từ tawny-v1 cũ (#160 bước 3): ghi cả kho vào notes.tmp-<thời điểm>/, đọc lại đếm số ghi chú, số lời thoại,
        so id từng file, rồi mới đổi tên thành notes/. Sai số đếm thì xoá thư mục tạm và ném: renderer giữ dạng cũ, lần mở sau làm lại.
        raw (chuỗi tawny-v1 cũ) ghi vào notes-premigrate.json trước khi đổi tên. Không bao giờ ghi đè notes/ đã có index. */
    importAll(notes: unknown, raw: unknown, trash: unknown = []) {
      if (!Array.isArray(notes) || typeof raw !== 'string' || !Array.isArray(trash)) throw new Error('Bad import');
      if (readPlain(f(INDEX)) !== null) throw new Error('Notes already moved');
      const order = notes.map(n => (n as NoteRec)?.id);
      const toPut = (n: NoteRec): Put => { const { transcript, ...meta } = n; return { id: n?.id, meta: meta as NoteRec, transcript: Array.isArray(transcript) ? transcript : [] }; };
      const b: Batch = { put: notes.map(toPut), del: [], order, trash: { put: trash.map(toPut), del: [] } };
      if (!isBatch(b)) throw new Error('Bad import');
      const tmp = path.join(userData, TMP_PREFIX + Date.now());
      mkdirSync(tmp, { recursive: true, mode: 0o700 });
      try {
        const putAll = (to: string, list: Put[]) => {
          for (const p of list) {
            writeAtomic(path.join(to, fileId(p.id) + '.json'), JSON.stringify(p.meta));
            writeAtomic(path.join(to, fileId(p.id) + '.t.json'), JSON.stringify(p.transcript));
          }
        };
        putAll(tmp, b.put);
        const bin = path.join(tmp, TRASH_DIR); const gone = b.trash!.put;
        if (gone.length) { mkdirSync(bin, { mode: 0o700 }); putAll(bin, gone); syncDir(bin); }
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
        const trashOk = !gone.length || (readdirSync(bin).length === gone.length * 2
          && gone.every(p => { const t = readPlain(path.join(bin, fileId(p.id) + '.t.json')); return t !== null && JSON.parse(t).length === (p.transcript as unknown[]).length; }));
        if (!ok || !trashOk) throw new Error('Count mismatch');
        if (raw) writeAtomic(path.join(userData, PREMIGRATE_FILE), raw);
        // notes/ không có index (thư mục rỗng hay chỉ còn file lẻ): thay bằng bản vừa ghi
        rmTree(dir);
        renameSync(tmp, dir);
        syncDir(userData);
      } catch (e) {
        rmTree(tmp);
        throw e;
      }
    },
    /** raw có đúng là chuỗi tawny-v1 cũ đã giữ lúc chuyển không (app tắt sau khi chuyển, trước khi ghi tawny-v1 rút gọn) */
    premigrateIs(raw: unknown) { try { return typeof raw === 'string' && readPlain(path.join(userData, PREMIGRATE_FILE)) === raw; } catch { return false; } },
    /** Lần mở sau lần chuyển đã thành công: bỏ bản cũ */
    dropPremigrate() { rm(path.join(userData, PREMIGRATE_FILE)); },
    /** Xoá toàn bộ dữ liệu (#93): bỏ cả kho, thùng rác, bản chuyển dở và bản cũ */
    wipe() { rmTree(dir); dropTmpDirs(); rm(path.join(userData, PREMIGRATE_FILE)); },
  };
}
export type NotesStore = ReturnType<typeof createNotesStore>;
