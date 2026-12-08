import { state } from '../core/state';
import { toast } from '../core/toast';
import { bridge } from '../platform/bridge';
import { DRAFT_KEY, STORE_KEY, storeIssue } from './store';
import { t } from '../i18n';

// Báo một lần cho tới khi lưu lại được: lưu gộp khi gõ vẫn chạy nhiều lần liên tiếp, báo mỗi lần sẽ phủ kín màn bằng thông báo.
let warned = false;

/** Lưu gộp khi gõ (#71): chờ ngừng gõ SAVE_IDLE_MS mới lưu; gõ liên tục thì vẫn lưu muộn nhất SAVE_MAX_WAIT_MS sau phím đầu chưa lưu. */
export const SAVE_IDLE_MS = 400;
export const SAVE_MAX_WAIT_MS = 2000;
let dirty = false;
let idleTimer: ReturnType<typeof setTimeout> | null = null;
let maxTimer: ReturnType<typeof setTimeout> | null = null;
/** Ô đang chờ lưu gộp, theo `<id ghi chú>:<ô>`: ghi vào DRAFT_KEY mỗi phím (store.ts load() áp lại sau renderer crash) */
type DraftField = 'title' | 'raw';
const drafts = new Map<string, { id: string; field: DraftField; value: string }>();

/** Bỏ nháp (trong bộ nhớ và localStorage): dữ liệu đã vào khoá chính, hay người dùng Xoá toàn bộ / Đặt lại */
export function dropDraft() {
  drafts.clear();
  try { localStorage.removeItem(DRAFT_KEY); } catch (e) { /* không xoá được thì load() lần sau áp nháp đã cũ: chỉ ghi lại đúng giá trị đã lưu */ }
}

function cancelScheduled() {
  if (idleTimer) clearTimeout(idleTimer);
  if (maxTimer) clearTimeout(maxTimer);
  idleTimer = maxTimer = null;
}

// Tách khỏi store.ts để core/state.ts gọi load() lúc khởi tạo mà không tạo import vòng.
/** Ghi cả state vào localStorage ngay (đồng bộ). Huỷ lần lưu gộp đang chờ vì lần ghi này đã gồm thay đổi đó.
    Trả true khi đã ghi. */
export function save(): boolean {
  cancelScheduled();
  // Dữ liệu hỏng chưa sao lưu được: không ghi đè bản cũ cho tới khi người dùng Đặt lại hay Xoá toàn bộ dữ liệu
  if (storeIssue.kind === 'blocked') return false;
  try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); warned = false; dirty = false; dropDraft(); return true; } catch (e) {
    // Ghi không được thì giữ cờ dirty: lần flush sau (rời ô, ẩn cửa sổ, đóng trang) thử lại
    if (warned) return false;
    warned = true;
    toast(t('data.save.full'), 'error', 8000);
    return false;
  }
}

/** Lưu kết quả cuộc họp (lời thoại whisper, lời thoại trực tiếp, tóm tắt, Xem lại, nhập lời thoại): lưu hỏng thì báo **mỗi lần**,
    không qua cờ `warned` của lưu gộp, vì kết quả này chỉ còn trong bộ nhớ tới khi thoát app (#160). Trả true khi đã ghi.
    Chỗ gọi xoá dữ liệu nguồn (file ghi âm, bản ghi dở) chỉ khi được true. */
export function saveResult(): boolean {
  const before = warned;
  if (save()) return true;
  // save() vừa báo lần đầu thì không báo trùng
  if (before) toast(t('data.save.full'), 'error', 8000);
  return false;
}

/** Số ký tự localStorage đang dùng (khoá + giá trị, đơn vị UTF-16 như Chromium tính hạn mức) và hạn mức đo được (#160) */
export const STORAGE_LIMIT = 5_234_375;
export function storageUsed(): number {
  let n = 0;
  try {
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k === null) continue; n += k.length + (localStorage.getItem(k) || '').length; }
  } catch (e) { /* không đọc được: trả số đã đếm */ }
  return n;
}

/** Đánh dấu state đã đổi, hẹn lưu gộp. Dùng cho chỗ chạy theo từng phím gõ (ô tiêu đề, ô ghi chú tay): ghi cả kho mỗi phím tốn
    hàng chục ms khi kho vài MB. State trong bộ nhớ đã đổi ngay; chỉ lần ghi xuống localStorage bị hoãn. */
export function saveSoon(draft?: { id: string; field: DraftField; value: string }) {
  dirty = true;
  // Nháp chỉ gồm các ô đang chờ lưu (vài KB), không stringify cả kho: vẫn trong ngân sách 2 ms mỗi phím.
  // setItem đồng bộ sang tiến trình storage của trình duyệt, nên còn lại khi renderer crash trước lần lưu gộp.
  if (draft) {
    drafts.set(`${draft.id}:${draft.field}`, draft);
    try { localStorage.setItem(DRAFT_KEY, JSON.stringify({ edits: [...drafts.values()] })); } catch (e) { /* bộ nhớ đầy: lần lưu gộp sẽ báo */ }
  }
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = setTimeout(flushSave, SAVE_IDLE_MS);
  if (!maxTimer) maxTimer = setTimeout(flushSave, SAVE_MAX_WAIT_MS);
}

/** Có thay đổi chưa lưu thì lưu ngay. Bản desktop còn nhờ tiến trình chính ghi localStorage xuống đĩa ngay (QA-001):
    Chromium tự ghi sau một quãng trễ, app bị tắt ngang trong quãng đó thì mất chữ vừa gõ. */
export function flushSave() {
  if (!dirty) { cancelScheduled(); return; }
  if (save()) bridge()?.flushStorage?.();
}

/** Có lần lưu gộp đang chờ không (test, và chỗ cần biết state chưa xuống localStorage) */
export function savePending() { return dirty; }

/** Lưu ngay khi cửa sổ mất focus, bị ẩn hay trang sắp đóng (⌘Q, tải lại): không để chữ vừa gõ nằm chờ hẹn lưu. Gọi một lần lúc khởi động. */
export function installSaveFlush() {
  window.addEventListener('blur', flushSave);
  window.addEventListener('pagehide', flushSave);
  window.addEventListener('beforeunload', flushSave);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushSave(); });
}

/** Báo một dòng lúc mở app khi load() đã sửa hay sao lưu dữ liệu (store.ts storeIssue) */
export function announceStoreIssue() {
  const { kind, key } = storeIssue;
  if (kind === 'backup') toast(t('data.save.corruptBackup', { key }), 'error', 10000);
  else if (kind === 'templates') toast(t('data.save.templatesRestored'), 'info', 6000);
  else if (kind === 'blocked') toast(t('data.save.blocked'), 'error', 12000);
}
