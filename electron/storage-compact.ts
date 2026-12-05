import { closeSync, fsyncSync, openSync, readFileSync, renameSync, rmSync, writeSync } from 'node:fs';
import path from 'node:path';

/* Viết lại Local Storage sau khi xoá một ghi chú hay xoá lời thoại (#136, src/data/compact.ts). localStorage.setItem chỉ ghi bản mới
   vào LevelDB: bản cũ (tiêu đề, lời thoại đã xoá) còn trong Local Storage/leveldb/*.log tới lần compaction, có khi sau nhiều lần
   mở app. Như Xoá toàn bộ (electron/wipe.ts), clearStorageData viết lại cơ sở dữ liệu; khác ở chỗ dữ liệu còn lại phải được ghi lại.
   Thứ tự:
   1. renderer gửi bản chụp mọi khoá localStorage; ở đây ghi nó vào userData/storage-rescue.json (fsync rồi rename), rồi xoá localStorage;
   2. renderer ghi lại các khoá, nhờ flush xuống đĩa, rồi báo xong; ở đây flush lần nữa rồi xoá file rescue.
   App tắt giữa 1 và 2: lần mở sau preload đọc file rescue, renderer (src/data/store.ts) ghi lại các khoá nếu kho không còn khoá chính.
   File rescue hỏng (không đọc được JSON, sai dạng) thì không trả về và KHÔNG xoá: lần viết lại sau ghi đè nó. */
export const RESCUE_FILE = 'storage-rescue.json';
/** Giới hạn bản chụp: localStorage của trang tối đa ~10 MB chữ (UTF-16) */
const MAX_KEYS = 10_000;

export type Snapshot = Record<string, string>;

export function isSnapshot(x: unknown): x is Snapshot {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return false;
  const keys = Object.keys(x);
  return keys.length <= MAX_KEYS && keys.every(k => typeof (x as Record<string, unknown>)[k] === 'string');
}

const file = (dir: string) => path.join(dir, RESCUE_FILE);

/** Ghi bản chụp: file tạm mở bằng 'wx' (xoá trước, không đi theo symlink đặt sẵn), fsync, rồi rename đè file rescue */
export function writeRescue(dir: string, snap: Snapshot) {
  const tmp = file(dir) + '.tmp';
  rmSync(tmp, { force: true });
  const fd = openSync(tmp, 'wx', 0o600);
  try { writeSync(fd, JSON.stringify(snap)); fsyncSync(fd); } finally { closeSync(fd); }
  renameSync(tmp, file(dir));
}

/** Bản chụp còn lại từ lần viết lại bị ngắt; không có, hỏng hay sai dạng thì null (file hỏng giữ nguyên) */
export function readRescue(dir: string): Snapshot | null {
  try { const v = JSON.parse(readFileSync(file(dir), 'utf8')); return isSnapshot(v) ? v : null; } catch { return null; }
}

export function dropRescue(dir: string) {
  rmSync(file(dir), { force: true });
  rmSync(file(dir) + '.tmp', { force: true });
}

export interface CompactDeps {
  userData: string;
  /** session.clearStorageData({ storages: ['localstorage'] }) */
  clearLocalStorage(): Promise<void>;
  /** session.flushStorageData() */
  flush(): void;
}

/** Theo dõi lần viết lại đang chạy (từ lúc nhận bản chụp tới lúc renderer báo xong), để lúc thoát app chờ renderer ghi lại xong */
export function createCompactor(d: CompactDeps) {
  let busy = 0;
  let waiters: (() => void)[] = [];
  const settle = () => { if (busy) return; const w = waiters; waiters = []; w.forEach(f => f()); };
  return {
    /** Bước 1. Bản chụp sai dạng thì từ chối, không xoá gì */
    async begin(snap: unknown) {
      if (!isSnapshot(snap)) throw new Error('Bad snapshot');
      writeRescue(d.userData, snap);
      busy++;
      try { await d.clearLocalStorage(); } catch (e) { busy--; settle(); throw e; }
    },
    /** Bước 2: renderer đã ghi lại các khoá */
    end() {
      d.flush();
      dropRescue(d.userData);
      busy = Math.max(0, busy - 1);
      settle();
    },
    busy: () => busy > 0,
    /** Chờ hết lần viết lại đang chạy, tối đa ms */
    idle(ms: number) {
      if (!busy) return Promise.resolve();
      return new Promise<void>(res => { const t = setTimeout(res, ms); waiters.push(() => { clearTimeout(t); res(); }); });
    },
  };
}
