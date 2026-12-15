import { createHash, randomUUID } from 'node:crypto';
import { constants, type Stats } from 'node:fs';
import { lstat, mkdir, open, readdir, readFile, realpath, rename, rm, unlink, type FileHandle } from 'node:fs/promises';
import path from 'node:path';
import { writeAtomicAsync } from './md-folder-core.js';

/* Thư mục nhập tự động (#157). Phần không dùng Electron (test bằng thư mục tạm); IPC, theo dõi thư mục và hộp chọn ở electron/inbox.ts.

   Một file đi qua các bước sau, mỗi lúc một file:
   1. scan() thấy file đủ điều kiện: file thường ở ngay thư mục đã chọn (không symlink, không thư mục con), đuôi âm thanh hay video,
      đã có dữ liệu trên đĩa, cỡ và mtime không đổi trong STABLE_MS.
   2. next() mở file (O_NOFOLLOW), băm SHA-256, đọc ngày ghi, trả một mã lượt nhập. Renderer chỉ biết mã này, không gửi đường dẫn.
   3. Renderer đọc từng mẩu bằng read(), lưu âm thanh và ghi chú (ghi chú mang hash), chờ lưu xong xuống đĩa rồi gọi done().
   4. done() ghi hash vào inbox.json trước, rồi mới chuyển file vào Imported/.
   App thoát trước bước 4: lần sau file được đưa lại, renderer thấy ghi chú đã mang hash đó nên không tạo thêm.
   App thoát giữa ghi hash và chuyển file: lần sau hash đã có nên chỉ chuyển file.
   Không bước nào xoá file của người dùng. File lỗi ở lại thư mục, nhớ theo tên, cỡ và mtime: báo một lần, thử lại khi file đổi. */

export const IMPORTED = 'Imported';
/** Cỡ và mtime phải đứng yên chừng này (ms) mới coi là chép xong */
export const STABLE_MS = 3000;
/** Lượt nhập trả lại (renderer chưa lưu được): chờ chừng này rồi mới đưa lại. Mỗi lần trả lại tiếp theo chờ gấp đôi, tới RETRY_MAX_MS,
    để file luôn lỗi không bị đọc lại mỗi phút. File đổi hay mở lại app thì tính lại từ đầu. */
export const RETRY_MS = 60_000;
export const RETRY_MAX_MS = 60 * 60_000;
/** Một lần đọc tối đa 8 MB */
export const READ_MAX = 8 * 1024 * 1024;
const DONE_MAX = 5000;
const MB = 1024 * 1024;
const MEDIA = /\.(m4a|mp3|wav|webm|ogg|aac|mp4|mov|m4v)$/i;
const VIDEO = /\.(mp4|mov|m4v)$/i;

export type InboxFail = 'corrupt' | 'too-big' | 'no-audio' | 'move';
export type InboxStatus = 'off' | 'ok' | 'missing' | 'denied';
/** downloading: số file iCloud chưa tải về máy; ready: số file chờ nhập; bad: file ở lại thư mục vì lỗi */
export interface InboxState { dir: string; status: InboxStatus; ready: number; downloading: number; bad: { name: string; kind: InboxFail }[] }
/** recordedAt: mili giây. hash rỗng: file quá lớn nên không băm, renderer báo quá lớn */
export type InboxNext = { kind: 'file'; id: string; name: string; size: number; hash: string; recordedAt: number } | { kind: 'dup'; name: string };

interface Bad { size: number; mtimeMs: number; kind: InboxFail }
interface Store { dir: string; done: string[]; bad: Record<string, Bad> }
interface Seen { size: number; mtimeMs: number; ino: number; since: number; tries?: number }
interface Active { id: string; name: string; dir: string; fh: FileHandle; st: Stats; hash: string }

export const isInboxMedia = (name: string) => MEDIA.test(name);
/** Tên thật của file giữ chỗ iCloud (macOS 13 trở xuống): `.Họp.m4a.icloud` → `Họp.m4a`; không phải thì '' */
export const placeholderName = (name: string) => /^\.(.+)\.icloud$/i.exec(name)?.[1] || '';
/** File "dataless" (macOS 14 trở lên): iCloud giữ tên và cỡ, đĩa chưa có khối dữ liệu nào. Đọc file này thì lệnh đọc chờ tải xong. */
export const isDataless = (st: { size: number; blocks: number }, platform = process.platform) => platform === 'darwin' && st.size > 0 && st.blocks === 0;
const tooBig = (name: string, size: number) => size > (VIDEO.test(name) ? 4096 : 2048) * MB;
const same = (a: { size: number; mtimeMs: number; ino: number }, b: { size: number; mtimeMs: number; ino: number }) => a.size === b.size && a.mtimeMs === b.mtimeMs && a.ino === b.ino;
const code = (e: unknown) => (e as NodeJS.ErrnoException)?.code || '';
const empty = (): Store => ({ dir: '', done: [], bad: {} });

/** creation_time trong hộp moov/mvhd của m4a, mp4, mov (giây từ 1904, UTC). Không có, bằng 0 hay file hỏng thì null. */
export async function mp4CreatedAt(fh: FileHandle, size: number): Promise<number | null> {
  const buf = Buffer.alloc(32);
  const walk = async (from: number, to: number, want: string): Promise<{ at: number; body: number; end: number } | null> => {
    let at = from;
    // Mỗi hộp tiến ít nhất 8 byte; giới hạn số hộp để file hỏng không giữ vòng lặp
    for (let i = 0; i < 10_000 && at + 8 <= to; i++) {
      const { bytesRead } = await fh.read(buf, 0, 16, at); if (bytesRead < 8) return null;
      let len = buf.readUInt32BE(0); let head = 8;
      if (len === 1) { if (bytesRead < 16) return null; len = Number(buf.readBigUInt64BE(8)); head = 16; } else if (len === 0) len = to - at;
      if (len < head || at + len > to) return null;
      if (buf.toString('latin1', 4, 8) === want) return { at, body: at + head, end: at + len };
      at += len;
    }
    return null;
  };
  const moov = await walk(0, size, 'moov'); if (!moov) return null;
  const mvhd = await walk(moov.body, moov.end, 'mvhd'); if (!mvhd) return null;
  const { bytesRead } = await fh.read(buf, 0, 12, mvhd.body); if (bytesRead < 12) return null;
  const secs = buf[0] === 1 ? Number(buf.readBigUInt64BE(4)) : buf.readUInt32BE(4);
  return secs ? (secs - 2_082_844_800) * 1000 : null;
}
/** Ngày ghi hợp lý: sau năm 2000 và không ở tương lai quá một ngày (đồng hồ máy ghi âm chưa đặt giờ) */
const plausible = (ms: number | null, now: number): ms is number => ms !== null && ms > 946_684_800_000 && ms < now + 864e5;
/** Ngày ghi: metadata của file, không có thì mốc sớm hơn trong ngày tạo và ngày sửa của file */
export async function recordedAt(fh: FileHandle, name: string, st: { size: number; birthtimeMs: number; mtimeMs: number }, now = Date.now()): Promise<number> {
  const meta = /\.(m4a|mp4|mov|m4v)$/i.test(name) ? await mp4CreatedAt(fh, st.size).catch(() => null) : null;
  if (plausible(meta, now)) return meta;
  const times = [st.birthtimeMs, st.mtimeMs].filter(x => plausible(x, now));
  return times.length ? Math.min(...times) : now;
}

function parseStore(text: string): Store {
  const s = empty();
  const r = JSON.parse(text);
  if (typeof r?.dir === 'string') s.dir = r.dir;
  if (Array.isArray(r?.done)) s.done = r.done.filter((x: unknown) => typeof x === 'string');
  // 'move' (chưa chuyển được vào Imported/) thử lại mỗi lần mở app
  for (const [name, b] of Object.entries((r?.bad || {}) as Record<string, Bad>)) if (b && b.kind !== 'move' && typeof b.size === 'number' && typeof b.mtimeMs === 'number') s.bad[name] = b;
  return s;
}

export interface InboxOptions {
  storeFile: string;
  now?: () => number;
  dataless?: (st: Stats) => boolean;
  /** Nhờ iCloud tải các file này về. Không được chặn. */
  download?: (files: string[]) => void;
  /** Trạng thái đổi, hoặc có file chờ nhập */
  onChange?: (s: InboxState) => void;
}

export class Inbox {
  private store: Store = empty();
  private loading: Promise<void> | null = null;
  private saving: Promise<unknown> = Promise.resolve();
  private seen = new Map<string, Seen>();
  private ready: string[] = [];
  private downloading = 0;
  private status: InboxStatus = 'off';
  private active: Active | null = null;
  /** Tăng khi tắt, đổi thư mục hay xoá dữ liệu: việc đang chạy dở dừng, không ghi trạng thái cũ */
  private gen = 0;
  private scanning: Promise<boolean> | null = null;
  private last = '';
  private now: () => number;
  private dataless: (st: Stats) => boolean;
  constructor(private o: InboxOptions) { this.now = o.now || Date.now; this.dataless = o.dataless || isDataless; }

  private load() { return (this.loading ||= readFile(this.o.storeFile, 'utf8').then(x => { this.store = parseStore(x); }).catch(() => { this.store = empty(); })); }
  /** Ghi inbox.json (file tạm, fsync, rename). Các lần ghi xếp hàng; xoá dữ liệu thì lần ghi đang chờ không tạo lại file. */
  private save(): Promise<void> {
    const gen = this.gen;
    const job = this.saving.then(async () => {
      const dir = path.dirname(this.o.storeFile);
      await mkdir(dir, { recursive: true });
      await writeAtomicAsync(dir, path.basename(this.o.storeFile), JSON.stringify(this.store), () => this.gen === gen);
    });
    this.saving = job.catch(() => {});
    return job;
  }

  state(): InboxState {
    return { dir: this.store.dir, status: this.status, ready: this.ready.length, downloading: this.downloading, bad: Object.entries(this.store.bad).map(([name, b]) => ({ name, kind: b.kind })) };
  }
  private changed() {
    const s = this.state(); const key = JSON.stringify(s);
    if (key === this.last && !(s.ready && !this.active)) return;
    this.last = key; this.o.onChange?.(s);
  }

  private async clear() { this.gen++; this.seen.clear(); this.ready = []; this.downloading = 0; await this.drop(); }
  /** Bật hay đổi thư mục. real: đường dẫn thật do hộp chọn của hệ điều hành trả về */
  async setDir(real: string) { await this.load(); await this.clear(); this.store.dir = real; this.store.bad = {}; this.status = 'ok'; await this.save(); }
  /** Tắt: không đọc thư mục nữa; giữ danh sách hash để bật lại không nhập trùng */
  async off() { await this.load(); await this.clear(); this.store.dir = ''; this.store.bad = {}; this.status = 'off'; await this.save(); this.changed(); }
  /** Xoá toàn bộ dữ liệu: dừng và xoá inbox.json. File trong thư mục giữ nguyên. */
  async reset() {
    await this.load(); await this.clear();
    this.store = empty(); this.status = 'off';
    await this.saving; await rm(this.o.storeFile, { force: true }); this.changed();
  }

  /** Thư mục còn đúng là thư mục đã chọn (không bị xoá, không bị thay bằng symlink) */
  private async root(dir: string) { if ((await realpath(dir)) !== dir || !(await lstat(dir)).isDirectory()) throw Object.assign(new Error('moved'), { code: 'ENOENT' }); }

  /** Quét một lượt. Trả true khi có file đang chờ ổn định (cần quét lại sớm). Gọi lúc đang quét thì dùng chung lượt đó. */
  scan(): Promise<boolean> { return (this.scanning ||= this.scanNow().finally(() => { this.scanning = null; })); }
  private async scanNow(): Promise<boolean> {
    await this.load();
    const { dir } = this.store; const gen = this.gen;
    if (!dir) { this.status = 'off'; return false; }
    let names: string[];
    try {
      await this.root(dir);
      names = (await readdir(dir, { withFileTypes: true })).filter(e => e.isFile()).map(e => e.name);
    } catch (e) {
      if (this.gen !== gen) return false;
      this.status = /^(EACCES|EPERM)$/.test(code(e)) ? 'denied' : 'missing'; this.ready = []; this.downloading = 0; this.seen.clear(); this.changed();
      return false;
    }
    const live = new Set<string>(); const ready: string[] = []; const fetch: string[] = []; let unstable = false;
    for (const name of names) {
      const real = placeholderName(name);
      if (real) { if (isInboxMedia(real)) { live.add(real); fetch.push(path.join(dir, name)); } continue; }
      if (name.startsWith('.') || !isInboxMedia(name)) continue;
      const st = await lstat(path.join(dir, name)).catch(() => null);
      if (this.gen !== gen) return false;
      if (!st?.isFile()) continue;
      live.add(name);
      const bad = this.store.bad[name];
      if (bad && bad.size === st.size && bad.mtimeMs === st.mtimeMs) continue;
      if (this.dataless(st)) { this.seen.delete(name); fetch.push(path.join(dir, name)); continue; }
      const was = this.seen.get(name);
      if (!was || !same(was, st)) { this.seen.set(name, { size: st.size, mtimeMs: st.mtimeMs, ino: st.ino, since: this.now() }); unstable ||= st.size > 0; continue; }
      // 0 byte: file vừa tạo, chưa có dữ liệu. Chờ tới khi cỡ đổi.
      if (!st.size) continue;
      if (this.now() - was.since < STABLE_MS) { unstable ||= was.since <= this.now(); continue; }
      if (this.active?.name !== name) ready.push(name);
    }
    for (const n of [...this.seen.keys()]) if (!live.has(n)) this.seen.delete(n);
    const gone = Object.keys(this.store.bad).filter(n => !live.has(n));
    for (const n of gone) delete this.store.bad[n];
    if (gone.length) void this.save().catch(() => {});
    this.status = 'ok'; this.ready = ready.sort(); this.downloading = fetch.length;
    if (fetch.length) this.o.download?.(fetch);
    this.changed();
    return unstable;
  }

  /** Đóng lượt nhập đang mở (renderer nạp lại, tắt, đổi thư mục, thoát app). File chưa bị đụng tới. */
  async drop() { const a = this.active; this.active = null; if (a) await a.fh.close().catch(() => {}); return a; }
  private take(id: unknown): Active | null { const a = this.active; return a && a.id === id ? a : null; }

  /** File kế tiếp để nhập; null khi hết. Lượt trước còn mở (trang vừa nạp lại) thì đóng và đưa lại file đó. */
  async next(): Promise<InboxNext | null> {
    await this.load();
    const old = await this.drop(); if (old && !this.ready.includes(old.name)) this.ready.unshift(old.name);
    const gen = this.gen;
    for (;;) {
      const name = this.ready.shift(); if (!name || this.gen !== gen) return null;
      const r = await this.prepare(name, gen).catch(() => null);
      if (r) return r;
    }
  }
  private async prepare(name: string, gen: number): Promise<InboxNext | null> {
    const { dir } = this.store; const was = this.seen.get(name);
    await this.root(dir);
    const fh = await open(path.join(dir, name), constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
    let keep = false;
    try {
      const st = await fh.stat();
      // Đổi từ lần quét trước, hay vừa bị iCloud gỡ khỏi đĩa: để lần quét sau
      if (!was || !st.isFile() || !same(was, st) || this.dataless(st)) return null;
      let hash = '';
      if (!tooBig(name, st.size)) {
        const h = createHash('sha256'); const buf = Buffer.alloc(MB);
        for (let at = 0; at < st.size;) {
          const { bytesRead } = await fh.read(buf, 0, buf.length, at);
          if (!bytesRead || this.gen !== gen) return null;
          h.update(buf.subarray(0, bytesRead)); at += bytesRead;
        }
        hash = h.digest('hex');
        if (!same(st, await fh.stat())) return null;
        if (this.store.done.includes(hash)) { await fh.close(); keep = true; if (await this.move(dir, name, st)) return { kind: 'dup', name }; this.changed(); return null; }
      }
      const at = await recordedAt(fh, name, st, this.now());
      if (this.gen !== gen) return null;
      this.active = { id: randomUUID(), name, dir, fh, st, hash }; keep = true;
      return { kind: 'file', id: this.active.id, name, size: st.size, hash, recordedAt: at };
    } finally { if (!keep) await fh.close().catch(() => {}); }
  }

  /** Byte [from, to) của file đang nhập. Renderer đọc lần lượt từ đầu tới cuối. */
  async read(id: unknown, from: unknown, to: unknown): Promise<Uint8Array> {
    const a = this.take(id); if (!a) throw new Error('no file');
    if (!Number.isInteger(from) || !Number.isInteger(to)) throw new Error('bad range');
    const [lo, hi] = [from as number, to as number];
    if (lo < 0 || hi < lo || hi > a.st.size || hi - lo > READ_MAX) throw new Error('bad range');
    const out = new Uint8Array(hi - lo);
    for (let off = 0; off < out.length;) {
      const { bytesRead } = await a.fh.read(out, off, out.length - off, lo + off);
      if (!bytesRead) throw new Error('short read'); off += bytesRead;
    }
    // Mẩu cuối: file bị ghi tiếp trong lúc nhập thì byte đã đưa không còn khớp hash, bỏ lượt này
    if (hi === a.st.size && !same(a.st, await a.fh.stat())) throw new Error('changed');
    return out;
  }

  /** Ghi chú và âm thanh đã xuống đĩa: ghi hash, rồi chuyển file vào Imported/. false: chưa ghi được hash, file ở nguyên chỗ cũ. */
  async done(id: unknown): Promise<boolean> {
    const a = this.take(id); if (!a || !a.hash) return false;
    const gen = this.gen;
    await this.drop(); if (this.gen !== gen) return false;
    this.store.done = [...this.store.done.filter(h => h !== a.hash), a.hash].slice(-DONE_MAX);
    try { await this.save(); } catch { this.store.done = this.store.done.filter(h => h !== a.hash); this.later(a.name); return false; }
    // Vừa tắt, đổi thư mục hay xoá dữ liệu: không đụng vào thư mục nữa
    if (this.gen !== gen) return false;
    await this.move(a.dir, a.name, a.st);
    this.changed();
    return true;
  }
  /** File không nhập được: ở lại thư mục, không thử lại tới khi file đổi */
  async fail(id: unknown, kind: InboxFail): Promise<boolean> {
    const a = this.take(id); if (!a) return false;
    const gen = this.gen;
    await this.drop(); await this.mark(gen, a.name, a.st, kind);
    this.changed();
    return true;
  }
  /** Chưa lưu được ghi chú: trả file lại, đưa ra lần nữa sau RETRY_MS */
  async release(id: unknown): Promise<boolean> { const a = this.take(id); if (!a) return false; await this.drop(); this.later(a.name); return true; }
  private later(name: string) { const s = this.seen.get(name); if (!s) return; s.since = this.now() + Math.min(RETRY_MAX_MS, RETRY_MS * 2 ** (s.tries || 0)); s.tries = (s.tries || 0) + 1; }
  private async mark(gen: number, name: string, st: Stats, kind: InboxFail) { if (this.gen !== gen) return; this.store.bad[name] = { size: st.size, mtimeMs: st.mtimeMs, kind }; await this.save().catch(() => {}); }

  /** Chuyển file vào Imported/. Tên đã có thì thêm " (2)", " (3)"…, không ghi đè. Không chuyển được thì file ở lại, ghi lỗi 'move'.
      Trả true chỉ khi đã chuyển. */
  private async move(dir: string, name: string, st: Stats): Promise<boolean> {
    const from = path.join(dir, name); const gen = this.gen;
    try {
      await this.root(dir);
      // File đã bị thay hay ghi tiếp sau lúc nhập: để lại, lần quét sau coi là file mới
      const cur = await lstat(from); if (!cur.isFile() || !same(cur, st)) return false;
      const box = path.join(dir, IMPORTED);
      await mkdir(box).catch(e => { if (code(e) !== 'EEXIST') throw e; });
      if (!(await lstat(box)).isDirectory()) throw new Error('not a folder');
      const ext = path.extname(name); const stem = name.slice(0, name.length - ext.length);
      for (let n = 1; n < 10_000; n++) {
        const to = path.join(box, n === 1 ? name : `${stem} (${n})${ext}`);
        // rename ghi đè file đã có: giữ chỗ tên trước bằng một file rỗng của app ('wx' báo lỗi khi tên đã có, kể cả symlink)
        let hold: FileHandle;
        try { hold = await open(to, 'wx'); } catch (e) { if (code(e) === 'EEXIST') continue; throw e; }
        await hold.close();
        try { await rename(from, to); } catch (e) { if ((await lstat(to).catch(() => null))?.size === 0) await unlink(to).catch(() => {}); throw e; }
        this.seen.delete(name);
        return true;
      }
    } catch (e) { if (code(e) !== 'ENOENT' || (await lstat(from).catch(() => null))) await this.mark(gen, name, st, 'move'); }
    return false;
  }
}
