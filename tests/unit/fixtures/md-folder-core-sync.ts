/* Bản đồng bộ cũ của electron/md-folder-core.ts (f0a6ae3, trước #216), giữ nguyên văn để làm chuẩn so sánh.
   tests/unit/md-folder-golden.test.ts chạy bản này và bản async trên cùng kịch bản, cùng loại ổ, rồi so kết quả. Không sửa file này. */
import { randomUUID } from 'node:crypto';
import { closeSync, constants, fsyncSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, realpathSync, renameSync, rmdirSync, rmSync, unlinkSync, writeSync } from 'node:fs';
import path from 'node:path';

/* Bản Markdown của mọi ghi chú trong một thư mục người dùng chọn (#165). Phần không dùng Electron (test bằng thư mục tạm);
   IPC và hộp chọn thư mục ở electron/md-folder.ts.

   Một chiều: app là nguồn. Mỗi ghi chú một file `<YYYY-MM-DD> <tiêu đề>.md` ở ngay thư mục đã chọn; ảnh trong `assets/`;
   ghi chú bị xoá thì file chuyển vào `.trash/`, không xoá.

   An toàn:
   - Chỉ ghi dưới thư mục người dùng đã chọn bằng hộp native (đường dẫn thật lúc chọn). Mỗi lần ghi kiểm realpath của thư mục vẫn
     đúng đường dẫn đó: thư mục bị đổi thành symlink hay bị xoá thì không ghi gì.
   - Tên file do tiến trình chính đặt từ ngày và tiêu đề: bỏ ký tự đường dẫn (/ \ :) và ký tự điều khiển, không mở đầu bằng dấu chấm,
     tối đa 200 byte UTF-8. Renderer không gửi đường dẫn.
   - Ghi vào file tạm mở bằng O_CREAT|O_EXCL|O_NOFOLLOW trong cùng thư mục rồi rename: không đi theo symlink đặt sẵn, file đang ghi dở
     không thay bản cũ. rename lên một symlink thay chính link đó, không ghi vào đích của link.
   - `.trash/` và `assets/` là symlink hay không phải thư mục thì không ghi vào.
   - Không ghi đè file không thuộc chỉ mục: tên đã có file lạ thì thêm " (2)", " (3)"… File có front matter `tawny_id` đúng id ghi chú
     thì nhận lại (chỉ mục mất, tắt rồi bật lại, cài lại app), không sinh bản trùng.
   - Một lần đồng bộ mà chuyển hơn nửa chỉ mục (và hơn TRASH_HOLD_MIN file) vào `.trash/` thì giữ lại, trả `held` để renderer hỏi:
     state trong app có thể là dữ liệu dự phòng (kho hỏng, dữ liệu mẫu, khôi phục bản sao lưu cũ) và bản Markdown là bản cuối còn lại. */

export interface MdEntry { name: string; hash: string }
export interface MdStore { dir: string; files: Record<string, MdEntry>; assets: string[]; trashed: string[] }
export interface MdSyncNote { id: string; date: string; title: string; hash: string; content?: string; assets?: { name: string; data: Uint8Array }[] }
export type MdFail = 'not-picked' | 'missing' | 'unsafe';
export type MdSyncResult =
  | { ok: true; written: string[]; renamed: string[]; trashed: string[]; need: string[]; held: number; failed: string[] }
  | { ok: false; kind: MdFail };

export const TRASH = '.trash';
export const ASSETS = 'assets';
export const TRASH_HOLD_MIN = 2;
const NAME_MAX_BYTES = 200;
const ASSET_RE = /^[A-Za-z0-9_-]{1,64}\.(png|jpg|webm)$/;

/** Tên file (không đuôi) từ ngày và tiêu đề: an toàn trên macOS, Windows, Linux */
export function fileBase(date: string, title: string): string {
  let tt = String(title || '').normalize('NFC').replace(/[\u0000-\u001f\u007f/\\:*?"<>|]/g, '-').replace(/\s+/g, ' ').trim();
  tt = tt.replace(/^[.\s-]+/, '').replace(/[.\s]+$/, '');
  const d = /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : '';
  let base = [d, tt || 'Untitled'].filter(Boolean).join(' ');
  const cps = Array.from(base);
  while (Buffer.byteLength(base) > NAME_MAX_BYTES) { cps.pop(); base = cps.join(''); }
  return base.replace(/[.\s]+$/, '');
}
/** Tên bỏ ".md" và hậu tố " (n)" */
export function stemOf(name: string): string { return name.replace(/\.md$/i, '').replace(/ \(\d+\)$/, ''); }
/** Tên file hiện tại của ghi chú còn khớp tiêu đề không (#193), so đúng từng ký tự nên đổi chỉ hoa/thường cũng đổi tên file.
    Khớp khi tên là `<base>.md`, hoặc `<base> (n).md` (hậu tố do trùng tên thật, giữ ổn định). Tiêu đề tự kết thúc bằng " (n)" thì
    không đoán được hậu tố là của tiêu đề hay do trùng ("Sprint review (2) (2).md"): không khớp, sync tìm lại tên bằng freeName,
    tên " (2)" do trùng thật vẫn ra đúng tên cũ. */
export function nameFits(name: string, base: string): boolean {
  if (name === `${base}.md`) return true;
  return stemOf(name) === base && stemOf(`${base}.md`) === base;
}
const key = (name: string) => name.normalize('NFC').toLowerCase();

function lst(p: string) { try { return lstatSync(p); } catch { return null; } }

/** Ghi file tạm rồi rename. Không đi theo symlink ở tên tạm; tên đích là symlink thì chính link bị thay. */
export function writeAtomic(dir: string, name: string, data: string | Uint8Array) {
  const tmp = path.join(dir, `.tawny-${randomUUID()}.tmp`);
  const fd = openSync(tmp, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW || 0), 0o644);
  try { const buf = typeof data === 'string' ? Buffer.from(data, 'utf8') : Buffer.from(data); writeSync(fd, buf, 0, buf.length); fsyncSync(fd); } finally { closeSync(fd); }
  try { renameSync(tmp, path.join(dir, name)); } catch (e) { rmSync(tmp, { force: true }); throw e; }
}

/** `tawny_id` trong front matter của file (đọc 4 KB đầu); không có thì '' */
export function idOfFile(file: string): string {
  let fd = -1;
  try {
    fd = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
    const buf = Buffer.alloc(4096); const n = readSync(fd, buf, 0, buf.length, 0);
    const head = buf.subarray(0, n).toString('utf8');
    if (!head.startsWith('---')) return '';
    const end = head.indexOf('\n---', 3); const fm = end < 0 ? head : head.slice(0, end);
    const m = /^tawny_id:\s*"([^"\n]+)"\s*$/m.exec(fm);
    return m ? m[1] : '';
  } catch { return ''; } finally { if (fd >= 0) closeSync(fd); }
}

export class MdFolder {
  private store: MdStore | null = null;
  constructor(private storeFile: string) {}

  read(): MdStore | null {
    if (this.store) return this.store;
    try {
      const s = JSON.parse(readFileSync(this.storeFile, 'utf8'));
      if (!s || typeof s.dir !== 'string' || !s.dir) return null;
      const files: Record<string, MdEntry> = {};
      for (const [id, e] of Object.entries(s.files && typeof s.files === 'object' ? s.files : {})) {
        const x = e as any; if (x && typeof x.name === 'string' && typeof x.hash === 'string') files[id] = { name: x.name, hash: x.hash };
      }
      const strs = (a: unknown) => (Array.isArray(a) ? a.filter(v => typeof v === 'string') : []);
      this.store = { dir: s.dir, files, assets: strs(s.assets), trashed: strs(s.trashed) };
    } catch { this.store = null; }
    return this.store;
  }
  private save() {
    if (!this.store) return;
    const dir = path.dirname(this.storeFile); mkdirSync(dir, { recursive: true });
    writeAtomic(dir, path.basename(this.storeFile), JSON.stringify(this.store));
  }
  /** Thư mục vừa chọn (đường dẫn thật). Cùng thư mục thì giữ chỉ mục; thư mục khác thì chỉ mục mới. */
  pick(real: string): string {
    const cur = this.read();
    if (!cur || cur.dir !== real) this.store = { dir: real, files: {}, assets: [], trashed: [] };
    this.save();
    return real;
  }
  /** Thư mục đã chọn và trạng thái: missing khi không còn hay đã thành symlink */
  state(): { dir: string; missing: boolean } | null {
    const s = this.read(); if (!s) return null;
    return { dir: s.dir, missing: !this.root(s.dir) };
  }
  /** Xoá toàn bộ dữ liệu (#93): bỏ chỉ mục (chứa tiêu đề ghi chú) */
  reset() { this.store = null; rmSync(this.storeFile, { force: true }); }

  private root(dir: string): string | null {
    try { const real = realpathSync(dir); const st = lstatSync(real); return real === dir && st.isDirectory() ? real : null; } catch { return null; }
  }
  /** Thư mục con an toàn (.trash, assets): tạo nếu chưa có; là symlink hay file thì null */
  private sub(root: string, name: string): string | null {
    const p = path.join(root, name); const st = lst(p);
    if (!st) { try { mkdirSync(p); } catch { return null; } return lst(p)?.isDirectory() ? p : null; }
    return st.isDirectory() && !st.isSymbolicLink() ? p : null;
  }
  /** Tên trống trong dir cho base: không trùng file nào đang có, không trùng tên trong chỉ mục (so không phân biệt hoa thường và
      dạng Unicode, như APFS). own: ghi chú đang tìm tên và file hiện tại của nó. Tên thử trùng (không phân biệt hoa thường) với chính
      file đó vẫn là trống (#193: tiêu đề kết thúc bằng " (n)", đổi chỉ hoa/thường), nhưng chỉ khi trên đĩa là cùng một file hay
      không có file: trên ổ phân biệt hoa thường, file "Weekly sync.md" khác của người dùng không bị đè. */
  private freeName(dir: string, base: string, taken: Map<string, string>, ext = '.md', own?: { id: string; name: string }): string {
    const mine = own ? lst(path.join(dir, own.name)) : null;
    const free = (name: string) => {
      const by = taken.get(key(name));
      if (by !== undefined && by !== own?.id) return false;
      const st = lst(path.join(dir, name));
      return !st || (by !== undefined && !!mine && st.dev === mine.dev && st.ino === mine.ino);
    };
    for (let i = 1; ; i++) {
      const name = i === 1 ? `${base}${ext}` : `${base} (${i})${ext}`;
      if (free(name)) return name;
    }
  }

  sync(dir: string, notes: MdSyncNote[], allowTrash = false): MdSyncResult {
    const s = this.read();
    if (!s || s.dir !== dir) return { ok: false, kind: 'not-picked' };
    const root = this.root(dir);
    if (!root) return { ok: false, kind: 'missing' };
    const out = { ok: true as const, written: [] as string[], renamed: [] as string[], trashed: [] as string[], need: [] as string[], held: 0, failed: [] as string[] };
    const incoming = new Set(notes.map(n => n.id));

    // Ghi chú không còn: chuyển file vào .trash/ (giữ lại nếu quá nhiều cùng lúc)
    const gone = Object.keys(s.files).filter(id => !incoming.has(id));
    if (gone.length > TRASH_HOLD_MIN && gone.length * 2 > Object.keys(s.files).length && !allowTrash) out.held = gone.length;
    else if (gone.length) {
      const trash = this.sub(root, TRASH);
      for (const id of gone) {
        const name = s.files[id].name; const from = path.join(root, name); const st = lst(from);
        if (!st || !st.isFile()) { delete s.files[id]; continue; }
        if (!trash) { out.failed.push(id); continue; }
        try {
          // Giữ nguyên tên (bỏ ".md"): stemOf làm mất " (2)" của tiêu đề kiểu "Sprint review (2)" (#193)
          const tname = this.freeName(trash, name.replace(/\.md$/i, ''), new Map());
          renameSync(from, path.join(trash, tname)); s.trashed.push(tname); delete s.files[id]; out.trashed.push(id);
        } catch { out.failed.push(id); }
      }
    }

    const taken = new Map<string, string>(Object.entries(s.files).map(([id, e]) => [key(e.name), id]));
    let adopt: Map<string, string> | null = null;
    const adoptable = () => {
      if (adopt) return adopt;
      adopt = new Map();
      let names: string[] = []; try { names = readdirSync(root); } catch { /* đọc không được: không nhận lại */ }
      for (const name of names) {
        if (!/\.md$/i.test(name) || name.startsWith('.')) continue;
        const p = path.join(root, name); if (!lst(p)?.isFile()) continue;
        const id = idOfFile(p); if (id && !adopt.has(id)) adopt.set(id, name);
      }
      return adopt;
    };

    for (const n of notes) {
      try {
        const base = fileBase(n.date, n.title);
        let e = s.files[n.id];
        if (!e) {
          const found = adoptable().get(n.id);
          if (found && !taken.has(key(found))) { e = s.files[n.id] = { name: found, hash: '' }; taken.set(key(found), n.id); }
        }
        if (!e || !nameFits(e.name, base)) {
          const name = this.freeName(root, base, taken, '.md', e ? { id: n.id, name: e.name } : undefined);
          const old = e && lst(path.join(root, e.name));
          // So đúng từng ký tự: đổi chỉ hoa/thường cũng rename (APFS đổi tại chỗ, cùng một file)
          if (e && old && old.isFile() && e.name !== name) { renameSync(path.join(root, e.name), path.join(root, name)); out.renamed.push(n.id); }
          if (e) taken.delete(key(e.name));
          e = s.files[n.id] = { name, hash: e && old && old.isFile() ? e.hash : '' };
          taken.set(key(name), n.id);
        }
        const cur = lst(path.join(root, e.name));
        if (e.hash === n.hash && cur && cur.isFile()) continue;
        if (typeof n.content !== 'string') { out.need.push(n.id); continue; }
        writeAtomic(root, e.name, n.content);
        e.hash = n.hash; out.written.push(n.id);
        if (n.assets && n.assets.length) {
          const adir = this.sub(root, ASSETS);
          for (const a of n.assets) {
            if (!adir || !ASSET_RE.test(a.name) || lst(path.join(adir, a.name))) continue;
            writeAtomic(adir, a.name, a.data); if (!s.assets.includes(a.name)) s.assets.push(a.name);
          }
        }
      } catch { out.failed.push(n.id); }
    }
    this.save();
    return out;
  }

  /** Xoá toàn bộ dữ liệu: deleteFiles thì xoá đúng các file app đã ghi (ghi chú, ảnh, file trong .trash/), không xoá thư mục của
      người dùng; rồi bỏ chỉ mục. Trả số file đã xoá. */
  wipe(deleteFiles: boolean): number {
    const s = this.read(); let n = 0;
    const root = s ? this.root(s.dir) : null;
    if (s && root && deleteFiles) {
      const del = (dir: string, name: string) => { const p = path.join(dir, name); const st = lst(p); if (st && st.isFile()) { try { unlinkSync(p); n++; } catch { /* bỏ qua */ } } };
      for (const e of Object.values(s.files)) del(root, e.name);
      for (const [sub, list] of [[ASSETS, s.assets], [TRASH, s.trashed]] as const) {
        const d = path.join(root, sub); const st = lst(d);
        if (!st || !st.isDirectory() || st.isSymbolicLink()) continue;
        for (const name of list) del(d, name);
        try { rmdirSync(d); } catch { /* còn file khác của người dùng: giữ thư mục */ }
      }
    }
    this.reset();
    return n;
  }
}
