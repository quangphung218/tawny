import { readdirSync, lstatSync, truncateSync } from 'node:fs';
import path from 'node:path';
import { dropRescue } from './storage-compact.js';

/* Xoá toàn bộ dữ liệu (#93, src/events/click.ts wipeAll). localStorage.removeItem chỉ ghi lệnh xoá vào LevelDB:
   bản cũ của ghi chú vẫn nằm trong Local Storage/leveldb/*.log tới lần compaction, có khi sau nhiều lần mở app.
   clearStorageData ở tiến trình chính viết lại cơ sở dữ liệu nên chữ cũ không còn trên đĩa (đo trên Electron 44,
   tests/e2e/electron/wipe.spec.ts quét userData sau khi thoát). */

/** Kho lưu của trang bị xoá: ghi chú (localStorage), file ghi âm (IndexedDB) và bộ nhớ đệm */
export const WIPE_STORAGES = ['localstorage', 'indexdb', 'cachestorage', 'serviceworkers', 'filesystem', 'websql', 'shadercache'] as const;

export interface WipeDeps {
  clearStorageData(o: { storages: string[] }): Promise<void>;
  clearCache(): Promise<void>;
  /** Dừng việc đang ghi file trong userData (tách người nói ghi log, file tạm) trước khi dọn */
  stopJobs(): void;
  /** Xoá kho ghi chú dạng file (userData/notes, bản chuyển dở, bản cũ trước khi chuyển; #160, electron/notes-store.ts) */
  wipeNotes?(): void;
  /** Tắt nhận giọng nói và xoá voices.json (#154, electron/voices.ts) */
  wipeVoices?(): Promise<void>;
  userData: string;
}

/** Cắt mọi file trong userData/logs về 0 byte. Không xoá: whisper-server đang mở whisper-server.log để ghi nối tiếp,
    file bị xoá thì server ghi vào file không còn tên và hộp lỗi whisper chỉ tới đường dẫn không có. */
export function truncateLogs(userData: string) {
  const dir = path.join(userData, 'logs');
  let names: string[] = [];
  try { names = readdirSync(dir); } catch { return; }
  for (const n of names) {
    const f = path.join(dir, n);
    try { if (lstatSync(f).isFile()) truncateSync(f, 0); } catch { /* file đang bị khoá hay vừa mất: bỏ qua */ }
  }
}

export async function wipeUserData(d: WipeDeps) {
  d.stopJobs();
  // Kho ghi chú dạng file xoá đồng bộ: lô ghi của renderer chạy đồng bộ trong handler nên không có lô nào đang ghi dở lúc này
  d.wipeNotes?.();
  // Không xoá được voices.json thì vẫn dọn các chỗ còn lại, rồi mới báo lỗi
  const voices = await d.wipeVoices?.().then(() => null, (e: unknown) => ({ e }));
  await d.clearStorageData({ storages: [...WIPE_STORAGES] });
  // Bản chụp của lần viết lại sau khi xoá ghi chú (#136, electron/storage-compact.ts) chứa cả kho
  dropRescue(d.userData);
  await d.clearCache();
  truncateLogs(d.userData);
  if (voices) throw voices.e;
}
