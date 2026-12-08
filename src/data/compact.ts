import { bridge } from '../platform/bridge';
import { save } from './save';
import { PREMIGRATE_KEY, STORE_KEY, storeIssue } from './store';

/* =====================================================================
   Viết lại Local Storage sau khi xoá chữ của người dùng (#136), chỉ bản desktop. localStorage.setItem chỉ ghi bản mới vào LevelDB:
   tiêu đề, lời thoại của ghi chú đã xoá còn đọc được trong Local Storage/leveldb/*.log tới lần compaction. Tiến trình chính
   (electron/storage-compact.ts) giữ bản chụp trong file rescue rồi xoá localStorage khỏi đĩa; ở đây ghi lại các khoá.
   Gọi sau: Xoá ghi chú, Xoá lời thoại, ghi đè bản ghi, nhập file thay bản ghi, Đặt lại, Khôi phục bản sao lưu.
   ===================================================================== */
let running: Promise<void> | null = null;
let again = false;
/** Tăng khi cả kho bị thay (Xoá toàn bộ, Đặt lại, Khôi phục): lần viết lại đang chạy không ghi lại bản chụp cũ */
let gen = 0;

/** Cả kho vừa bị thay: bản chụp đang giữ đã cũ, không được ghi lại */
export function staleScrub() { gen++; }

/** Viết lại Local Storage. Đang chạy thì hẹn thêm đúng một lần sau đó (một loạt xoá → tối đa hai lần viết lại).
    Bản web (không có cầu nối) không làm gì. Promise không bao giờ reject. */
export function scrubStorage(): Promise<void> {
  const b = bridge();
  if (!b || !b.compactStorage) return Promise.resolve();
  if (running) { again = true; return running; }
  running = (async () => { do { again = false; await once(); } while (again); })().finally(() => { running = null; });
  return running;
}

function snapshot(): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); const v = k === null ? null : localStorage.getItem(k); if (k !== null && v !== null) out[k] = v; }
  return out;
}

/** Ghi lại sau khi tiến trình chính đã xoá localStorage. Bộ đệm localStorage của trang có lúc vẫn trả giá trị cũ sau khi
    clearStorageData xoá trên đĩa (đo trên Electron: khoá phụ mất sau khi tắt ngang), nên không dựa vào getItem để biết khoá nào
    còn: chụp giá trị trang đang thấy, xoá hết ở phía trang (bộ đệm khớp với đĩa), rồi ghi lại mọi khoá. Giá trị trang đang thấy
    khác bản chụp là bản ghi sau lúc chụp, mới hơn. Khoá chính ghi cuối từ state trong bộ nhớ (gồm cả thay đổi trong lúc chờ).
    fresh=false (cả kho vừa bị thay trong lúc chờ): không ghi lại khoá cũ nào, chỉ lưu state hiện tại. */
export function writeBack(snap: Record<string, string>, fresh: boolean) {
  const cur = snapshot();
  try { localStorage.clear(); } catch (e) { /* không xoá được: setItem dưới đây vẫn ghi đè */ }
  if (fresh) {
    for (const k of new Set([...Object.keys(snap), ...Object.keys(cur)])) {
      if (k === STORE_KEY) continue;
      try { localStorage.setItem(k, k in cur ? cur[k] : snap[k]); } catch (e) { /* bộ nhớ đầy: khoá phụ (nháp, bản hỏng đã chép) mất, khoá chính vẫn ghi dưới đây */ }
    }
  }
  if (save()) return;
  // save() không ghi được (bộ nhớ đầy, dữ liệu bị chặn): ghi lại khoá chính trang đang thấy hay của bản chụp để kho không trống
  const store = cur[STORE_KEY] ?? snap[STORE_KEY];
  if (localStorage.getItem(STORE_KEY) === null && store !== undefined) {
    try { localStorage.setItem(STORE_KEY, store); } catch (e) { /* tiến trình chính còn giữ file rescue: lần mở sau ghi lại */ }
  }
}

async function once() {
  const b = bridge();
  // Dữ liệu hỏng chưa chép được (save() bị chặn): không xoá gì cho tới khi người dùng xử lý
  if (!b || !b.compactStorage || storeIssue.kind === 'blocked') return;
  const my = gen;
  // Bản cũ trước khi chuyển ghi chú sang file (#160) còn chữ của ghi chú vừa xoá: bỏ luôn (kho file đã đếm lại lúc chuyển)
  try { localStorage.removeItem(PREMIGRATE_KEY); } catch (e) { /* bỏ qua */ }
  try { b.notes?.dropPremigrate(); } catch (e) { /* lần mở sau bỏ */ }
  const snap = snapshot();
  if (snap[STORE_KEY] === undefined) return;
  // Lỗi ở tiến trình chính (ghi file rescue, xoá) vẫn ghi lại: các khoá còn nguyên thì writeBack chỉ save() như thường
  await b.compactStorage(snap).catch(() => false);
  writeBack(snap, my === gen);
  b.flushStorage?.();
  // compactDone chỉ xoá file rescue khi khoá chính đã ghi lại; không ghi được thì giữ file cho lần mở sau
  if (localStorage.getItem(STORE_KEY) !== null) await b.compactDone?.().catch(() => false);
}
