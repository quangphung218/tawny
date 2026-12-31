import { state } from '../core/state';
import { toast } from '../core/toast';
import { bridge } from '../platform/bridge';
import { DRAFT_KEY, slimState, STORE_KEY, storeIssue } from './store';
import { notesOnFiles, notesWriting, notesWritten, recallBatches, sendBatch, takeBatch } from './notes-store';
import { anyUnsaved, onRetry, setNotesUnsaved, unsaved as pending } from './unsaved';
import { t } from '../i18n';

// Báo một lần cho tới khi lưu lại được: lưu gộp khi gõ vẫn chạy nhiều lần liên tiếp, báo mỗi lần sẽ phủ kín màn bằng thông báo.
let warned = false;

/** Lưu gộp khi gõ (#71): chờ ngừng gõ SAVE_IDLE_MS mới lưu; gõ liên tục thì vẫn lưu muộn nhất SAVE_MAX_WAIT_MS sau phím đầu chưa lưu. */
export const SAVE_IDLE_MS = 400;
export const SAVE_MAX_WAIT_MS = 2000;
let dirty = false;
/** Lần save() gần nhất không ghi được: state có thay đổi chưa tới bộ nhớ lưu. Chỉ lần save() sau ghi được mới tắt cờ. */
let unsaved = false;
let idleTimer: ReturnType<typeof setTimeout> | null = null;
let maxTimer: ReturnType<typeof setTimeout> | null = null;
/** Ô đang chờ lưu gộp, theo `<id ghi chú>:<ô>`: ghi vào DRAFT_KEY mỗi phím (store.ts load() áp lại sau renderer crash) */
type DraftField = 'title' | 'raw';
const drafts = new Map<string, { id: string; field: DraftField; value: string }>();

/** Ghi chú có ô đang chờ lưu gộp: lưu gộp khi gõ chỉ so các ghi chú này (kho file, #160). null: có thay đổi không rõ ghi chú nào */
let dirtyIds: Set<string> | null = new Set();

/** Bỏ nháp (trong bộ nhớ và localStorage): dữ liệu đã vào khoá chính, hay người dùng Xoá toàn bộ / Đặt lại */
export function dropDraft() {
  drafts.clear();
  try { localStorage.removeItem(DRAFT_KEY); } catch (e) { /* không xoá được thì load() lần sau áp nháp đã cũ: chỉ ghi lại đúng giá trị đã lưu */ }
}
/** Kho file: bỏ các nháp đã nằm trong lô vừa ghi xuống đĩa (giá trị không đổi từ lúc gửi); nháp gõ thêm sau đó giữ lại */
function dropSentDrafts(list: { id: string; field: DraftField; value: string }[]) {
  for (const d of list) { const k = `${d.id}:${d.field}`; if (drafts.get(k)?.value === d.value) drafts.delete(k); }
  try { if (drafts.size) localStorage.setItem(DRAFT_KEY, JSON.stringify({ edits: [...drafts.values()] })); else localStorage.removeItem(DRAFT_KEY); } catch (e) { /* giữ nháp cũ: lần mở sau áp lại đúng giá trị đã lưu */ }
}

function cancelScheduled() {
  if (idleTimer) clearTimeout(idleTimer);
  if (maxTimer) clearTimeout(maxTimer);
  idleTimer = maxTimer = null;
}

/** Chạy sau mỗi lần save() ghi được xuống bộ nhớ (#165: hẹn đồng bộ bản Markdown, src/export/md-folder.ts) */
const savedListeners: (() => void)[] = [];
export function onSaved(cb: () => void) { savedListeners.push(cb); }

// Tách khỏi store.ts để core/state.ts gọi load() lúc khởi tạo mà không tạo import vòng.
/** Ghi cả state vào localStorage ngay (đồng bộ). Huỷ lần lưu gộp đang chờ vì lần ghi này đã gồm thay đổi đó.
    Trả true khi đã ghi. */
export function save(opts: { sync?: boolean } = {}): boolean { return write(!!opts.sync, false); }
/** narrow: lần lưu gộp do saveSoon hẹn (timer, rời ô, ẩn cửa sổ), chỉ so các ghi chú có ô đang chờ. Mọi lần lưu khác so cả kho (#160). */
function write(sync: boolean, narrow: boolean): boolean {
  cancelScheduled();
  if (sync) recallBatches();
  // Dữ liệu hỏng chưa sao lưu được: không ghi đè bản cũ cho tới khi người dùng Đặt lại hay Xoá toàn bộ dữ liệu
  const ok = storeIssue.kind !== 'blocked' && (notesOnFiles() ? saveFiles(sync, narrow) : saveLocal());
  unsaved = !ok;
  mark(ok, sync);
  // Lần lưu gộp sau phải so cả kho: thay đổi vừa lưu hỏng có thể nằm ở ghi chú khác ghi chú đang gõ
  if (ok) { fireSaved(); void runWaiting(); } else dirtyIds = null;
  return ok;
}
/** Trạng thái chung "chưa lưu được" (data/unsaved.ts, #405) theo kết quả ghi thật. Lô gửi không đồng bộ thì chờ biết kết quả rồi mới hết báo.
    Kho đang bị chặn (storeIssue) thì mọi lần lưu đều hỏng và đã có thông báo riêng: chỉ báo khi có kết quả cuộc họp (saveResult). */
function mark(ok: boolean, sync: boolean) {
  if (!ok) { if (!pending.notes && storeIssue.kind !== 'blocked') setNotesUnsaved(true); return; }
  if (!pending.notes) return;
  if (sync) setNotesUnsaved(false); else void saved().then(done => { if (done) setNotesUnsaved(false); });
}
onRetry(async () => { if (pending.notes) { save(); await saved(); } });
/** Còn lô đang ghi mà chưa biết kết quả: chưa được nói là đã lưu */
export const saving = () => notesOnFiles() && notesWriting();
function saveLocal(): boolean {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); warned = false; dirty = false; dirtyIds = new Set(); dropDraft(); } catch (e) {
    // Ghi không được thì giữ cờ dirty: lần flush sau (rời ô, ẩn cửa sổ, đóng trang) thử lại
    warnFull();
    return false;
  }
  return true;
}
function fireSaved() { for (const cb of savedListeners) { try { cb(); } catch (e) { /* người nghe lỗi không làm hỏng lần lưu */ } } }
function warnFull(key: 'data.save.full' | 'data.save.diskFail' = 'data.save.full') {
  if (warned) return;
  warned = true;
  toast(t(key), 'error', 8000);
}

/** Bản desktop đã chuyển ghi chú sang file (#160): localStorage chỉ nhận phần nhỏ (cài đặt, mẫu, thư mục); ghi chú đổi đi thành một lô
    xuống tiến trình chính. Chỉ lần lưu gộp do saveSoon hẹn mới so riêng các ghi chú có ô đang chờ; save() gọi trực tiếp, saveResult() và
    flush lúc đóng trang luôn so cả kho, vì ghi chú khác có thể đã đổi mà chưa lưu (kết quả whisper, tóm tắt). Nháp gõ phím chỉ bỏ khi lô chứa nó đã tới đĩa.
    sync (lúc đóng trang): ghi lô đồng bộ, xong mới trả. Trả true khi phần localStorage đã ghi và lô đã gửi (sync: đã ghi). */
function saveFiles(sync: boolean, narrow: boolean): boolean {
  try { localStorage.setItem(STORE_KEY, slimState(state)); } catch (e) { warnFull(); return false; }
  const only = narrow && dirty && dirtyIds && dirtyIds.size ? dirtyIds : undefined;
  const batch = takeBatch(state.notes, only, state.trash || []);
  const list = [...drafts.values()];
  dirty = false; dirtyIds = new Set();
  if (!batch) { dropSentDrafts(list); warned = false; return true; }
  const ok = sendBatch(batch, sync, done => {
    if (done) { dropSentDrafts(list); warned = false; return; }
    // Ghi xuống đĩa hỏng: ghi chú trong lô chờ lần lưu sau (notes-store undo); lần flush sau thử lại
    dirty = true; dirtyIds = null; warnFull('data.save.diskFail');
    setNotesUnsaved([...batch.put.map(p => p.id), ...batch.del, ...(batch.trash?.put || []).map(p => p.id)]);
  });
  return ok;
}

/** Chờ các lần lưu đã gửi ghi xong xuống đĩa. Trả true khi lần save() gần nhất ghi được và không lô nào còn chờ ghi lại, cho cả hai
    kiểu kho. Chỗ xoá dữ liệu nguồn của nhiều ghi chú hay sau khi xoá ghi chú (ảnh, bản ghi dở) chờ hàm này (#160); chỉ cần biết một
    ghi chú thì dùng noteWritten. */
export async function saved(): Promise<boolean> { return (!notesOnFiles() || await notesWritten()) && !unsaved; }

let waiting: (() => void)[] = [];
/** Chạy cb một lần khi thay đổi vừa save() đã nằm trên đĩa. Lưu hỏng thì cb chờ lần lưu sau ghi được. Dùng cho chỗ xoá file của ghi chú
    vừa xoá: ghi chú không còn trong state nên không có lần dọn nào khác nhớ tới file đó. */
export function whenSaved(cb: () => void) { waiting.push(cb); void runWaiting(); }
async function runWaiting() {
  if (!waiting.length || !(await saved())) return;
  const run = waiting; waiting = [];
  for (const cb of run) cb();
}

/** Lưu kết quả cuộc họp (lời thoại whisper, lời thoại trực tiếp, tóm tắt, Xem lại, nhập lời thoại): lưu hỏng thì báo **mỗi lần**,
    không qua cờ `warned` của lưu gộp, vì kết quả này chỉ còn trong bộ nhớ tới khi thoát app (#160). Trả true khi đã ghi.
    Chỗ gọi xoá dữ liệu nguồn (file ghi âm, bản ghi dở) chỉ khi được true. */
export function saveResult(): boolean {
  const before = warned;
  if (save()) return true;
  setNotesUnsaved(true);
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
  if (!draft) dirtyIds = null; else if (dirtyIds) dirtyIds.add(draft.id);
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
    Chromium tự ghi sau một quãng trễ, app bị tắt ngang trong quãng đó thì mất chữ vừa gõ.
    sync (đóng trang) so cả kho; lần lưu gộp thường (timer, rời ô, ẩn cửa sổ) chỉ so các ghi chú trong dirtyIds để giữ ngân sách 2 ms. */
export function flushSave(sync = false) {
  if (!dirty) { cancelScheduled(); return; }
  if (write(sync, !sync)) bridge()?.flushStorage?.();
}

/** Có lần lưu gộp đang chờ không (test, và chỗ cần biết state chưa xuống localStorage) */
export function savePending() { return dirty; }

/** Lưu ngay khi cửa sổ mất focus, bị ẩn hay trang sắp đóng (⌘Q, tải lại): không để chữ vừa gõ nằm chờ hẹn lưu. Gọi một lần lúc khởi động. */
export function installSaveFlush() {
  window.addEventListener('blur', () => flushSave());
  // Đóng trang: kho file ghi lô đồng bộ, không thì cửa sổ đóng trước khi lô tới đĩa (#160)
  window.addEventListener('pagehide', () => flushSave(true));
  // Còn thay đổi chưa tới đĩa (#405): thử lần cuối, vẫn không được thì hỏi trước khi đóng (bản desktop: hộp của electron/main.ts)
  window.addEventListener('beforeunload', e => {
    if ((dirty || pending.notes || saving()) && write(true, false)) bridge()?.flushStorage?.();
    if (anyUnsaved()) { e.preventDefault(); e.returnValue = ''; }
  });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushSave(); });
}

/** Báo một dòng lúc mở app khi load() đã sửa hay sao lưu dữ liệu (store.ts storeIssue) */
export function announceStoreIssue() {
  const { kind, key } = storeIssue;
  if (kind === 'backup') toast(t('data.save.corruptBackup'), 'error', 10000);
  else if (kind === 'templates') toast(t('data.save.templatesRestored'), 'info', 6000);
  else if (kind === 'blocked') toast(t(key === 'files' ? 'data.save.filesBlocked' : 'data.save.blocked'), 'error', 12000);
  else if (kind === 'legacy') toast(t('data.save.legacy'), 'info', 10000);
}
