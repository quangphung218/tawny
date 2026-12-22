import { randomUUID } from 'node:crypto';
import { closeSync, constants, fsyncSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, realpathSync, renameSync, rmdirSync, rmSync, unlinkSync, writeSync } from 'node:fs';
import { open } from 'node:fs/promises';
import path from 'node:path';
import { setImmediate as nextTurn } from 'node:timers/promises';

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
     state trong app có thể là dữ liệu dự phòng (kho hỏng, dữ liệu mẫu, khôi phục bản sao lưu cũ) và bản Markdown là bản cuối còn lại.

   Không chặn tiến trình chính (#216): lần ghi đầu (bật, chọn thư mục mới, khôi phục) ghi hàng nghìn file, mỗi file một fsync (~5 ms).
   sync() chạy async: ghi file bằng fs/promises (open, write, fsync chạy trên threadpool của libuv), phần còn lại đồng bộ (lstat,
   rename, đọc 4 KB đầu) chia lát SLICE_MS rồi nhường event loop. Thứ tự các bước và kết quả trên đĩa giống bản đồng bộ cũ
   (tests/unit/md-folder-golden.test.ts). Mất điện: giống bản cũ, mỗi file fsync trước khi rename, file đích là bản cũ hoặc bản mới đủ.
   fsync của các file không phụ thuộc nhau nên chạy chồng nhau, tối đa WRITE_WINDOW file (#291); đặt tên và rename vẫn lần lượt.
   Vì sync nhường event loop nên các lệnh khác chen được vào giữa:
   - Các lần sync xếp hàng (chain), một lần chạy một lúc. Lần sau so hash nên không ghi lại file lần trước đã ghi.
   - stop() (tắt) và pick() thư mục khác tăng gen; reset() và wipe() bỏ store. Lần sync đã nhận trước đó dừng ở điểm kiểm kế
     tiếp: không ghi thêm vào thư mục cũ, file tạm đang ghi thì bỏ (kiểm ngay trước rename, không có await giữa kiểm và rename).
     Dừng vì stop() thì chỉ mục vẫn là của thư mục này: lưu lại, hash chỉ đổi cho file đã ghi xong.
   - Thư mục bị đổi thành symlink hay bị xoá giữa chừng: dừng ở điểm kiểm kế tiếp, trả missing.
   - App thoát giữa chừng: flush() (before-quit, will-quit) dừng lần sync, lưu chỉ mục, xoá mọi file tạm đang ghi. App bị tắt ngang (crash): chỉ mục
     đã được lưu ngay sau mỗi rename hay chuyển vào .trash/, nên lần mở sau không coi file đã đổi tên là file lạ; file tạm còn sót
     được xoá ở đầu lần sync sau. Hash chỉ đổi trong bộ nhớ sau khi ghi xong: mất hash chỉ làm lần sau ghi lại cùng nội dung. */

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
/** Phần đồng bộ của sync chạy tối đa chừng này (ms) rồi nhường event loop (#216) */
export const SLICE_MS = 10;
/** Số file tạm được ghi cùng lúc trong một lần sync (#291). Threadpool của libuv có 4 luồng dùng chung cho cả tiến trình chính:
    cửa sổ lớn hơn thì nhanh hơn, nhưng các lệnh fs khác phải chờ sau nhiều fsync hơn. */
export const WRITE_WINDOW = 8;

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
/** Như key nhưng gộp cả các cặp mà toLowerCase không gộp còn APFS thì có: "straße" và "STRASSE", "ς" và "σ". Chỉ dùng để nghi trùng. */
const foldKey = (name: string) => name.normalize('NFKD').toLowerCase().toUpperCase().toLowerCase().replace(/ς/g, 'σ').normalize('NFKD');

function lst(p: string) { try { return lstatSync(p); } catch { return null; } }

/** Ghi file tạm rồi rename. Không đi theo symlink ở tên tạm; tên đích là symlink thì chính link bị thay. */
export function writeAtomic(dir: string, name: string, data: string | Uint8Array, durable = true) {
  const tmp = path.join(dir, `.tawny-${randomUUID()}.tmp`);
  const fd = openSync(tmp, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW || 0), 0o644);
  try { const buf = typeof data === 'string' ? Buffer.from(data, 'utf8') : Buffer.from(data); writeSync(fd, buf, 0, buf.length); if (durable) fsyncSync(fd); } finally { closeSync(fd); }
  try { renameSync(tmp, path.join(dir, name)); } catch (e) { rmSync(tmp, { force: true }); throw e; }
}

/** Tên file tạm của writeAtomic / writeAtomicAsync */
const TMP_RE = /^\.tawny-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.tmp$/;

function dropTemp(tmp: string, pending?: Set<string>) { rmSync(tmp, { force: true }); pending?.delete(tmp); }

/** Nửa đầu của writeAtomicAsync: ghi đủ data vào một file tạm trong dir rồi fsync, chưa đổi tên. Trả đường dẫn file tạm; lỗi, hay
    alive() false sau khi mở, thì xoá file tạm (lỗi: ném tiếp; dừng: trả null). */
async function writeTemp(dir: string, data: string | Uint8Array, alive: () => boolean, pending?: Set<string>): Promise<string | null> {
  const tmp = path.join(dir, `.tawny-${randomUUID()}.tmp`);
  pending?.add(tmp);
  let whole = false;
  try {
    const fh = await open(tmp, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW || 0), 0o644);
    try {
      if (alive()) {
        const buf = typeof data === 'string' ? Buffer.from(data, 'utf8') : Buffer.from(data);
        await fh.write(buf, 0, buf.length); await fh.sync(); whole = true;
      }
    } finally { await fh.close(); }
  } catch (e) { dropTemp(tmp, pending); throw e; }
  if (!whole) { dropTemp(tmp, pending); return null; }
  return tmp;
}

/** Nửa sau: đổi file tạm thành name. alive() được gọi ngay trước rename, không có await ở giữa: false thì xoá file tạm, trả false. */
function commitTemp(tmp: string | null, dir: string, name: string, alive: () => boolean, pending?: Set<string>): boolean {
  if (!tmp) return false;
  if (!alive()) { dropTemp(tmp, pending); return false; }
  try { renameSync(tmp, path.join(dir, name)); } catch (e) { dropTemp(tmp, pending); throw e; }
  pending?.delete(tmp);
  return true;
}

/** Như writeAtomic nhưng không chặn event loop (#216): open, write, fsync, close chạy async. alive() false thì không đổi tên, không
    còn file tạm, trả false. pending giữ đường dẫn file tạm đang ghi để flush() xoá được khi app thoát giữa chừng. */
export async function writeAtomicAsync(dir: string, name: string, data: string | Uint8Array, alive: () => boolean, pending?: Set<string>): Promise<boolean> {
  return commitTemp(await writeTemp(dir, data, alive, pending), dir, name, alive, pending);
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
  /** Phần đồng bộ chạy tối đa chừng này (ms) rồi nhường event loop. Test đặt 0 để dừng đúng ở từng điểm kiểm. */
  static sliceMs = SLICE_MS;
  /** Tăng khi lần sync đã nhận không còn được ghi: stop, chọn thư mục khác (#216) */
  private gen = 0;
  /** Đã tắt (stop) và chưa chọn lại thư mục: sync tới sau (IPC đã gửi trước khi renderer biết) không ghi */
  private stopped = false;
  /** Các lần sync xếp hàng, một lần chạy một lúc */
  private chain: Promise<unknown> = Promise.resolve();
  /** File tạm đang ghi (writeAtomicAsync): flush() xoá khi app thoát */
  private pending = new Set<string>();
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
  /** Lưu chỉ mục. durable false (lưu giữa lần sync, sau mỗi rename): không fsync. Chống app bị tắt ngang (bản ghi đã nằm trong bộ
      đệm của hệ điều hành), không chống mất điện; lần lưu cuối sync và flush() có fsync. fsync mỗi rename làm lượt đổi tên 2,000
      file mất ~9 s thay vì ~0.4 s. */
  private save(durable = true) {
    if (!this.store) return;
    const dir = path.dirname(this.storeFile); mkdirSync(dir, { recursive: true });
    writeAtomic(dir, path.basename(this.storeFile), JSON.stringify(this.store), durable);
  }
  /** Thư mục vừa chọn (đường dẫn thật). Cùng thư mục thì giữ chỉ mục; thư mục khác thì chỉ mục mới. */
  pick(real: string): string {
    const cur = this.read();
    // Cùng thư mục: lần sync đang chạy ghi tiếp (cùng chỉ mục). Thư mục khác: lần sync đang chạy dừng.
    if (!cur || cur.dir !== real) { this.store = { dir: real, files: {}, assets: [], trashed: [] }; this.gen++; }
    this.stopped = false;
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
  /** Tắt (#216): lần sync đang chạy hay đang xếp hàng dừng, không ghi thêm. Chỉ mục giữ (bật lại không sinh bản trùng). */
  stop() { this.gen++; this.stopped = true; }
  /** App thoát (before-quit): lần sync đang chạy dừng, chỉ mục trong bộ nhớ lưu ngay (đồng bộ), file tạm đang ghi bị xoá.
      Không đặt stopped: người dùng huỷ thoát (hộp "đang ghi âm") thì lần sync sau vẫn chạy. Gọi nhiều lần không sao. */
  flush() {
    this.gen++;
    // Không bỏ khỏi pending: file tạm có open() còn chờ trong threadpool hiện ra sau dòng này; lần sync tự xoá, hoặc flush() lần sau xoá
    for (const tmp of this.pending) rmSync(tmp, { force: true });
    try { this.save(); } catch { /* đĩa đầy, mất quyền: lần mở sau nhận lại file theo tawny_id */ }
  }
  /** Xoá file tạm còn sót (app bị tắt ngang giữa lúc ghi) ở gốc thư mục và assets/. Chỉ xoá file thường đúng mẫu tên file tạm. */
  private sweep(root: string) {
    for (const d of [root, path.join(root, ASSETS)]) {
      const st = lst(d); if (!st || !st.isDirectory() || st.isSymbolicLink()) continue;
      let names: string[] = []; try { names = readdirSync(d); } catch { continue; }
      for (const name of names) if (TMP_RE.test(name) && lst(path.join(d, name))?.isFile()) { try { unlinkSync(path.join(d, name)); } catch { /* bỏ qua */ } }
    }
  }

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

  /** Đồng bộ thư mục với danh sách ghi chú. Không chặn event loop; các lần gọi xếp hàng (#216). */
  sync(dir: string, notes: MdSyncNote[], allowTrash = false): Promise<MdSyncResult> {
    const gen = this.gen;
    const run = this.chain.then(() => this.syncNow(gen, dir, notes, allowTrash));
    this.chain = run.catch(() => undefined);
    return run;
  }

  private async syncNow(gen: number, dir: string, notes: MdSyncNote[], allowTrash: boolean): Promise<MdSyncResult> {
    const s = this.read();
    if (this.stopped || this.gen !== gen || !s || s.dir !== dir) return { ok: false, kind: 'not-picked' };
    const root = this.root(dir);
    if (!root) return { ok: false, kind: 'missing' };
    // Lần sync trước bị tắt ngang (crash, mất điện): xoá file tạm còn sót. Sync xếp hàng nên không có lần ghi nào khác đang chạy.
    this.sweep(root);
    const rootStat = lst(root);
    const out = { ok: true as const, written: [] as string[], renamed: [] as string[], trashed: [] as string[], need: [] as string[], held: 0, failed: [] as string[] };
    const incoming = new Set(notes.map(n => n.id));

    /** Lần sync này còn được ghi không: chưa tắt, chưa đổi thư mục, chưa xoá chỉ mục; thư mục vẫn là đường dẫn thật lúc chọn */
    let lost: MdFail | null = null;
    const alive = () => {
      if (!lost && (this.gen !== gen || this.store !== s)) lost = 'not-picked';
      if (!lost && this.root(dir) !== root) lost = 'missing';
      return !lost;
    };
    /** Điểm kiểm đầu mỗi vòng: phần đồng bộ chạy quá SLICE_MS thì nhường event loop; rồi kiểm alive */
    /** Lưu chỉ mục giữa lần sync (sau rename, sau chuyển vào .trash/). Lỗi thì bỏ qua: lần lưu cuối thử lại, rename đã xong vẫn tính. */
    const checkpoint = () => { try { this.save(false); } catch { /* lưu cuối lần sync thử lại */ } };
    let slice = performance.now();
    const step = async () => {
      if (performance.now() - slice >= MdFolder.sliceMs) { await nextTurn(); slice = performance.now(); }
      return alive();
    };

    // Ghi chú không còn: chuyển file vào .trash/ (giữ lại nếu quá nhiều cùng lúc)
    const gone = Object.keys(s.files).filter(id => !incoming.has(id));
    if (gone.length > TRASH_HOLD_MIN && gone.length * 2 > Object.keys(s.files).length && !allowTrash) out.held = gone.length;
    else if (gone.length) {
      const trash = this.sub(root, TRASH);
      for (const id of gone) {
        if (!(await step())) break;
        const name = s.files[id].name; const from = path.join(root, name); const st = lst(from);
        if (!st || !st.isFile()) { delete s.files[id]; continue; }
        if (!trash) { out.failed.push(id); continue; }
        try {
          // Giữ nguyên tên (bỏ ".md"): stemOf làm mất " (2)" của tiêu đề kiểu "Sprint review (2)" (#193)
          const tname = this.freeName(trash, name.replace(/\.md$/i, ''), new Map());
          renameSync(from, path.join(trash, tname)); s.trashed.push(tname); delete s.files[id]; out.trashed.push(id);
          // Lưu ngay: app bị tắt ngang trước cuối lần sync thì chỉ mục vẫn biết file đã vào .trash/ (Xoá toàn bộ xoá được)
          checkpoint();
        } catch { out.failed.push(id); }
      }
    }

    const taken = new Map<string, string>(Object.entries(s.files).map(([id, e]) => [key(e.name), id]));
    let adopt: Map<string, string> | null = null;
    const adoptable = async () => {
      if (adopt) return adopt;
      const found = new Map<string, string>(); adopt = found;
      let names: string[] = []; try { names = readdirSync(root); } catch { /* đọc không được: không nhận lại */ }
      for (const name of names) {
        if (!(await step())) break;
        if (!/\.md$/i.test(name) || name.startsWith('.')) continue;
        const p = path.join(root, name); if (!lst(p)?.isFile()) continue;
        const id = idOfFile(p); if (id && !found.has(id)) found.set(id, name);
      }
      return found;
    };

    // Cửa sổ ghi (#291): tối đa WRITE_WINDOW file tạm được ghi và fsync cùng lúc; rename, hash và written vẫn lần lượt theo thứ tự ghi chú
    const inFlight: { id: string; hash: string; e: MdEntry; tmp: Promise<string | null> }[] = [];
    /** Chờ lượt ghi cũ nhất xong rồi đổi tên. Đã dừng thì xoá file tạm: file giữ bản cũ, hash giữ giá trị cũ, lần sau ghi lại. */
    const land = async () => {
      const w = inFlight.shift()!;
      try { if (commitTemp(await w.tmp, root, w.e.name, alive, this.pending)) { w.e.hash = w.hash; out.written.push(w.id); } } catch { out.failed.push(w.id); }
    };
    const landAll = async () => { while (inFlight.length) await land(); };

    for (const n of notes) {
      if (lost || !(await step())) break;
      try {
        // Cùng id hai lần trong danh sách: bản trước phải nằm trên đĩa rồi mới xét bản sau
        if (inFlight.some(w => w.id === n.id)) { await landAll(); if (!alive()) break; }
        const base = fileBase(n.date, n.title);
        let e = s.files[n.id];
        if (!e) {
          const found = (await adoptable()).get(n.id);
          // Quét bị dừng giữa chừng: danh sách nhận lại thiếu, đặt tên mới sẽ giữ chỗ " (2)" cho file đã có
          if (!alive()) break;
          if (found && !taken.has(key(found))) { e = s.files[n.id] = { name: found, hash: '' }; taken.set(key(found), n.id); }
        }
        if (!e || !nameFits(e.name, base)) {
          const own = e ? { id: n.id, name: e.name } : undefined;
          let name = this.freeName(root, base, taken, '.md', own);
          // Tên của file chưa rename chỉ có trong taken, và taken so bằng key(). Nghi trùng theo luật của ổ đĩa thì chờ file đó xuống đĩa
          // rồi tìm lại: freeName thấy nó bằng lstat, không ghi chú nào đè ghi chú nào.
          if (inFlight.some(w => foldKey(w.e.name) === foldKey(name))) {
            await landAll(); if (!alive()) break;
            name = this.freeName(root, base, taken, '.md', own);
          }
          const old = e && lst(path.join(root, e.name));
          // So đúng từng ký tự: đổi chỉ hoa/thường cũng rename (APFS đổi tại chỗ, cùng một file)
          if (e && old && old.isFile() && e.name !== name) { renameSync(path.join(root, e.name), path.join(root, name)); out.renamed.push(n.id); }
          if (e) taken.delete(key(e.name));
          const renamed = !!(e && old && old.isFile() && e.name !== name);
          e = s.files[n.id] = { name, hash: e && old && old.isFile() ? e.hash : '' };
          taken.set(key(name), n.id);
          // Lưu ngay sau rename: app bị tắt ngang trước cuối lần sync thì lần mở sau không coi file đã đổi tên là file lạ (" (2)")
          if (renamed) checkpoint();
        }
        const cur = lst(path.join(root, e.name));
        if (e.hash === n.hash && cur && cur.isFile()) continue;
        if (typeof n.content !== 'string') { out.need.push(n.id); continue; }
        if (!n.assets?.length) {
          if (inFlight.length >= WRITE_WINDOW) { await land(); if (!alive()) break; }
          const tmp = writeTemp(root, n.content, alive, this.pending);
          tmp.catch(() => { /* land() đọc lỗi khi tới lượt; không có dòng này thì lỗi tới sớm thành unhandledRejection */ });
          inFlight.push({ id: n.id, hash: n.hash, e, tmp });
          continue;
        }
        // Ghi chú có ảnh: ghi lần lượt sau các file đang chờ. Dừng giữa lần ghi: file giữ bản cũ, hash giữ giá trị cũ, lần sau ghi lại
        await landAll();
        if (!(await writeAtomicAsync(root, e.name, n.content, alive, this.pending))) break;
        const before = e.hash;
        e.hash = n.hash; out.written.push(n.id);
        const adir = this.sub(root, ASSETS);
        for (const a of n.assets) {
          if (!adir || !ASSET_RE.test(a.name) || lst(path.join(adir, a.name))) continue;
          // Dừng khi ảnh chưa ghi xong: trả hash cũ để lần sau ghi lại ghi chú và ảnh
          if (!(await writeAtomicAsync(adir, a.name, a.data, alive, this.pending))) { e.hash = before; break; }
          if (!s.assets.includes(a.name)) s.assets.push(a.name);
        }
      } catch { out.failed.push(n.id); }
    }
    // Hết danh sách: rename nốt. Đã dừng: chờ từng lượt ghi kết thúc rồi xoá file tạm của nó
    await landAll();
    if (lost) {
      // Thư mục bị dời đi: file tạm nằm trong thư mục đã dời, đường dẫn cũ không tới được. macOS mở được thư mục theo số inode
      if (lost === 'missing' && rootStat && process.platform === 'darwin') this.sweep(`/.vol/${rootStat.dev}/${rootStat.ino}`);
      // Tắt giữa chừng: chỉ mục vẫn là của thư mục này, lưu để khớp các file đã ghi. Thư mục khác, reset, wipe: không lưu.
      if (this.store === s) this.save();
      return { ok: false, kind: lost };
    }
    this.save();
    return out;
  }

  /** Xoá toàn bộ dữ liệu: deleteFiles thì xoá đúng các file app đã ghi (ghi chú, ảnh, file trong .trash/), không xoá thư mục của
      người dùng; rồi bỏ chỉ mục. Trả số file đã xoá. Lần sync đang chạy dừng nhờ reset() (bỏ store); wipe không có await
      nên sync không chen được vào giữa lúc xoá. */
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
