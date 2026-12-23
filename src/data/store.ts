import { getLocale, setLocale, systemLocale } from '../i18n';
import { bridge } from '../platform/bridge';
import { migrate } from './migrate';
import { sendBatch, takeBatch, useNoteFiles } from './notes-store';
import type { NotesLoad } from '../platform/bridge';
import { builtinTemplates, makeNotes, sampleSet, usePeople } from './sample';
import { trashedOk } from './note-check';
import type { AppState, Note, Settings, TrashedNote } from './types';

export const DEFAULT_SETTINGS: Settings = {
  // Dữ liệu prototype (tên người dùng mẫu tiếng Việt); blank() đặt tên và ngôn ngữ theo ngôn ngữ giao diện lúc tạo
  name: sampleSet('vi').people.me.name, language: 'vi', mic: 'built-in', systemAudio: true, autoEnhance: true, autoV2: true, defaultTemplate: 'general',
  calendars: { google: true, outlook: false }, onboarded: false, theme: 'system',
};

/* ---------- STATE ---------- */
export const STORE_KEY = 'tawny-v1';
/** Nháp của ô tiêu đề, ô ghi chú tay chưa vào lần lưu gộp (data/save.ts saveSoon): { edits: [{ id, field, value }] }.
    Ghi mỗi phím, chỉ chứa ô đang sửa nên nhỏ. Renderer crash trước lần lưu gộp thì load() áp nháp vào ghi chú (#71).
    Tên không bắt đầu bằng STORE_KEY để không lẫn với bản sao lưu `<STORE_KEY>-corrupt-*`. */
export const DRAFT_KEY = 'tawny-draft-v1';
/** Chuỗi tawny-v1 cũ (cả ghi chú) giữ lại sau lần chuyển ghi chú sang file (#160), tới lần mở thành công kế tiếp.
    Không bắt đầu bằng `<STORE_KEY>-corrupt-`. Tiến trình chính còn một bản ở userData/notes-premigrate.json (localStorage có thể đầy). */
export const PREMIGRATE_KEY = `${STORE_KEY}-premigrate`;
const DRAFT_FIELDS = ['title', 'raw'] as const;
/** Sự cố lúc đọc dữ liệu, để báo người dùng một lần lúc mở app (data/save.ts announceStoreIssue):
    backup: dữ liệu hỏng đã chép sang `key`; templates: đã thêm lại mẫu bị thiếu;
    blocked: dữ liệu hỏng mà không chép được (bộ nhớ đầy) nên khoá chính giữ nguyên, save() không ghi cho tới khi xử lý. */
export const storeIssue: { kind: '' | 'backup' | 'templates' | 'blocked' | 'legacy'; key: string } = { kind: '', key: '' };
/** Người dùng đã xử lý (Đặt lại, Xoá toàn bộ dữ liệu): bỏ chặn save() */
export function clearStoreIssue() { storeIssue.kind = ''; storeIssue.key = ''; }
/** Đọc dữ liệu đã lưu, nâng lên DATA_VERSION rồi lưu lại (kế hoạch P28 D1/D2).
    Thiếu templates thì thêm lại mẫu có sẵn, thiếu settings thì dùng mặc định. JSON hỏng hay thiếu notes thì dùng dữ liệu mẫu
    như prototype; migrate lỗi thì mở dữ liệu trắng. Hai trường hợp này chép chuỗi cũ sang `<STORE_KEY>-corrupt-<thời điểm>`
    trước khi ghi đè; không chép được thì không ghi đè. */
export function load(): AppState {
  const s = loadState();
  // Ngôn ngữ giao diện theo dữ liệu đã lưu; dữ liệu cũ chưa có uiLang thì English (cài mới: loadState đã đặt theo ngôn ngữ của máy)
  setLocale(s.settings.uiLang);
  useStoredPeople(s);
  return s;
}
/** Tên người trong dữ liệu mẫu theo bộ đang nằm trong kho (dữ liệu cũ không có sampleLang: bộ tiếng Việt).
    Gọi mỗi khi state đổi cả kho: mở app (load), đặt lại, khôi phục bản sao lưu (core/state replaceState). */
export function useStoredPeople(s: AppState) { usePeople(s.settings?.sampleLang === 'en' ? 'en' : 'vi'); }
/* #136 (src/data/compact.ts, electron/storage-compact.ts): lần viết lại Local Storage trước bị ngắt (app tắt sau khi xoá localStorage,
   trước khi ghi lại xong) thì preload có bản chụp từ file rescue. Khoá đang có trong kho là bản mới hơn (ghi sau lúc xoá), giữ nguyên;
   khoá thiếu thì ghi lại từ bản chụp. Còn khoá chính nghĩa là state đã lưu sau lúc chụp: không ghi lại nháp (DRAFT_KEY, đã cũ hơn
   khoá chính). Mất khoá chính thì ghi khoá chính của bản chụp, sau cùng. File rescue chỉ bị xoá sau khi app viết lại xong một lần
   nữa (hadRescue, src/main.ts). Không suy "còn khoá chính" là "đã ghi lại xong": save() (rời cửa sổ, lưu gộp) có thể chạy giữa lúc
   xoá và lúc ghi lại. */
let rescueSeen = false;
/** Lần mở này cần viết lại Local Storage một lần (#136): có bản chụp còn lại từ lần viết lại bị ngắt, hay vừa bỏ bản cũ trước khi
    chuyển ghi chú sang file (#160: chữ của bản cũ còn trong Local Storage/leveldb tới lần viết lại) */
export function hadRescue() { return rescueSeen || premigrateDropped; }
let premigrateDropped = false;
function applyRescue() {
  const r = bridge()?.storageRescue;
  if (!r || typeof r !== 'object') return;
  rescueSeen = true;
  const hasStore = localStorage.getItem(STORE_KEY) !== null;
  for (const k of Object.keys(r)) {
    if (k === STORE_KEY || (hasStore && k === DRAFT_KEY) || typeof r[k] !== 'string' || localStorage.getItem(k) !== null) continue;
    try { localStorage.setItem(k, r[k]); } catch (e) { /* bộ nhớ đầy: khoá phụ mất, khoá chính thử dưới đây */ }
  }
  if (!hasStore && typeof r[STORE_KEY] === 'string') { try { localStorage.setItem(STORE_KEY, r[STORE_KEY]); } catch (e) { /* file rescue còn nguyên cho lần mở sau */ } }
}
function loadState(): AppState {
  clearStoreIssue(); premigrateDropped = false;
  try { applyRescue(); } catch (e) { /* đọc localStorage lỗi: đi tiếp như thường, file rescue còn nguyên */ }
  let raw: string | null = null; let p: any = null;
  try { raw = localStorage.getItem(STORE_KEY); if (raw) p = JSON.parse(raw); } catch (e) { p = null; }
  // Bản desktop (#160): ghi chú nằm trong userData/notes/. Đĩa là nguồn sự thật: đã có kho thì luôn dùng, dù tawny-v1 thiếu, rút gọn
  // hay dạng cũ (bản cũ của app ghi lại). Chỉ chuyển khi đĩa chưa có kho.
  const disk = readDisk();
  if (disk?.kind === 'ok') return fromDisk(raw, p, disk);
  if (disk?.kind === 'error' || (disk?.kind === 'none' && isSlim(p))) return blockedFiles(p);
  // Cài mới (#318): theo ngôn ngữ của máy, đặt trước fresh() để dữ liệu mẫu, mẫu ghi chú và ngôn ngữ cuộc họp cùng ngôn ngữ
  if (!raw) { setLocale(systemLocale()); return persist(migrate(fresh()), ''); }
  let s: AppState | null = null; let fallback = fresh;
  if (p && typeof p === 'object' && Array.isArray(p.notes)) {
    if (!Array.isArray(p.templates)) { p.templates = blank().templates; storeIssue.kind = 'templates'; }
    if (!p.settings || typeof p.settings !== 'object') p.settings = blank().settings;
    if (p.trash !== undefined) { const ids = new Set(p.notes.map(n => n && n.id)); p.trash = okTrash(p.trash).filter(n => !ids.has(n.id)); }
    try { s = migrate(p); } catch (e) { s = null; fallback = blank; storeIssue.kind = ''; }
  }
  if (s) return persist(applyDraft(s), raw);
  const key = `${STORE_KEY}-corrupt-${Date.now()}`;
  try { localStorage.setItem(key, raw); } catch (e) {
    // Bộ nhớ đầy: giữ nguyên khoá chính, chạy với dữ liệu tạm trong bộ nhớ
    storeIssue.kind = 'blocked'; return migrate(fallback());
  }
  storeIssue.kind = 'backup'; storeIssue.key = key;
  return persist(migrate(fallback()), '');
}

/** Kho trên đĩa, lời thoại đã parse */
type Disk = Exclude<NotesLoad, { kind: 'ok' }> | { kind: 'ok'; notes: Note[]; trash: TrashedNote[]; trashBad: number; premigrate: boolean; dropped: number };
/** Tiến trình chính trả lời thoại là chữ JSON của file (#290): parse ở đây, mỗi ghi chú một lần. Chữ hỏng thì cả kho là 'error' (không ghi đè);
    JSON không phải mảng thì lời thoại rỗng. */
function readDisk(): Disk | null {
  const nb = bridge()?.notes;
  if (!nb) return null;
  try {
    const r = nb.load();
    if (!r || typeof r !== 'object' || typeof r.kind !== 'string') return { kind: 'error', message: 'Bad reply' };
    if (r.kind !== 'ok') return r;
    for (const n of r.notes as any[]) { const t = JSON.parse(n.transcript); n.transcript = Array.isArray(t) ? t : []; }
    // Thùng rác (#316): lời thoại hỏng thì bỏ qua đúng ghi chú đó, file giữ nguyên. Bản tiến trình chính cũ không có trường này
    const trash: TrashedNote[] = []; let bad = r.trashBad || 0;
    for (const n of (r.trash || []) as any[]) { try { const t = JSON.parse(n.transcript); n.transcript = Array.isArray(t) ? t : []; trash.push(n); } catch (e) { bad++; } }
    return { ...r, notes: r.notes as unknown as Note[], trash, trashBad: bad };
  } catch (e) { return { kind: 'error', message: String(e) }; }
}
/** Phần state ghi vào localStorage khi ghi chú nằm trong file (#160): mọi thứ trừ ghi chú và thùng rác, kèm dấu notesStore */
export function slimState(s: AppState): string { return JSON.stringify({ ...s, notes: undefined, trash: undefined, notesStore: 'files' }); }
/** Thùng rác đọc từ localStorage: chỉ giữ ghi chú đúng dạng, id không trùng */
function okTrash(x: unknown): TrashedNote[] {
  const seen = new Set<string>();
  return (Array.isArray(x) ? x : []).filter(n => trashedOk(n) && !seen.has(n.id) && !!seen.add(n.id));
}
/** Có ghi chú trong thùng rác không đọc được lúc mở (#316). Không biết chúng dùng ảnh nào nên phiên này không dọn ảnh (media/store.ts). */
let trashUnread = false;
export const trashNotRead = () => trashUnread;
/** Vừa xoá cả kho (Xoá toàn bộ): không còn file nào không đọc được */
export function trashCleared() { trashUnread = false; }
/** tawny-v1 dạng rút gọn: ghi chú nằm trong file */
const isSlim = (p: any) => !!p && typeof p === 'object' && p.notesStore === 'files';
/** Phần cài đặt của tawny-v1 (rút gọn hay dạng cũ); thiếu thì như blank(). Thiếu mẫu thì thêm lại như load() dạng cũ. */
function shell(p: any): AppState {
  const b = blank();
  if (!p || typeof p !== 'object' || Array.isArray(p)) return { ...b, notes: [] };
  const s: AppState = { ...p, notes: [] };
  delete (s as any).notesStore; delete s.trash;
  if (!Array.isArray(s.templates)) { s.templates = b.templates; storeIssue.kind = 'templates'; }
  if (!s.settings || typeof s.settings !== 'object') s.settings = b.settings;
  if (!Array.isArray(s.folders)) s.folders = [];
  return s;
}
/** Đã có kho file: ghép cài đặt từ tawny-v1 với ghi chú trên đĩa. tawny-v1 dạng cũ (có notes) là do bản cũ của app hay dữ liệu
    ghi lại sau lần chuyển: không chuyển đè lên kho, chép chuỗi sang khoá `<STORE_KEY>-legacy-<thời điểm>` rồi báo. */
function fromDisk(raw: string | null, p: any, disk: Extract<Disk, { kind: 'ok' }>): AppState {
  // App tắt sau khi chuyển xong, trước khi ghi tawny-v1 rút gọn: chuỗi cũ chính là bản đã giữ lúc chuyển, chỉ cần rút gọn
  const interrupted = raw !== null && !!p && typeof p === 'object' && Array.isArray(p.notes) && disk.premigrate && premigrateIs(raw);
  if (raw !== null && !interrupted && (!p || typeof p !== 'object' || Array.isArray(p.notes))) {
    const key = `${STORE_KEY}-${p && typeof p === 'object' ? 'legacy' : 'corrupt'}-${Date.now()}`;
    try { localStorage.setItem(key, raw); storeIssue.kind = p && typeof p === 'object' ? 'legacy' : 'backup'; storeIssue.key = key; } catch (e) { /* đầy: bỏ bản cũ, ghi chú trên đĩa còn nguyên */ }
  }
  const base = shell(p);
  let s: AppState;
  // tawny-v1 rút gọn còn thùng rác (#316): bản app cũ đã khôi phục file sao lưu của bản mới. Chuyển phần chưa có trên đĩa sang file
  const have = new Set([...disk.notes, ...disk.trash].map(n => n.id));
  const extra = isSlim(p) ? okTrash(p.trash).filter(n => !have.has(n.id)) : [];
  trashUnread = disk.trashBad > 0;
  try { s = migrate({ ...base, notes: disk.notes, trash: [...disk.trash, ...extra] }); } catch (e) { return blockedFiles(p); }
  // Bản đã gửi là ghi chú vừa đọc, sau migrate (migrate sửa chính các object này), trước nháp: thay đổi của nháp đi vào lô đầu.
  // Không cần chép sâu: snap() tự giữ meta dạng chuỗi và chép từng dòng lời thoại (#289)
  useNoteFiles(disk.notes, disk.trash);
  applyDraft(s);
  // Nháp còn lại từ lần crash ghi xuống đĩa ngay (như persist() của dạng cũ); ghi xong mới bỏ nháp
  const b = takeBatch(s.notes, undefined, s.trash);
  let written = !b;
  if (b) sendBatch(b, true, ok => { written = ok; });
  if (written) { try { localStorage.removeItem(DRAFT_KEY); } catch (e) { /* bỏ qua */ } }
  // tawny-v1 thiếu, hỏng hay dạng cũ: ghi lại dạng rút gọn ngay, lần mở sau không chép bản cũ lần nữa
  if (!isSlim(p) || (p.trash !== undefined && written)) { try { localStorage.setItem(STORE_KEY, slimState(s)); } catch (e) { /* lần lưu sau ghi */ } }
  // Lần mở sau lần chuyển đã thành công: bỏ bản cũ, viết lại Local Storage một lần (main.ts) để chữ của nó không còn trên đĩa
  let pre = disk.premigrate;
  try { if (localStorage.getItem(PREMIGRATE_KEY) !== null) { localStorage.removeItem(PREMIGRATE_KEY); pre = true; } } catch (e) { /* bỏ qua */ }
  if (pre) { try { bridge()?.notes?.dropPremigrate(); } catch (e) { /* lần mở sau thử lại */ } premigrateDropped = true; }
  return s;
}
function premigrateIs(raw: string) { try { return bridge()?.notes?.premigrateIs(raw) === true; } catch (e) { return false; } }
/** Kho file có mà đọc lỗi, hay tawny-v1 nói ghi chú nằm trong file mà đĩa không có: không ghi đè gì (save() bị chặn) tới khi người dùng
    Xoá toàn bộ dữ liệu. Mở với cài đặt đã lưu và không ghi chú. */
function blockedFiles(p: any): AppState {
  storeIssue.kind = 'blocked'; storeIssue.key = 'files';
  try { return migrate(shell(p)); } catch (e) { return migrate(blank()); }
}
/** Áp nháp còn lại từ lần chạy trước (renderer crash trước lần lưu gộp) rồi bỏ nháp. Nháp của ghi chú không còn
    (đã xoá, dữ liệu đã đặt lại) hay sai dạng thì bỏ qua. Gọi trước persist() nên nháp vào khoá chính trước khi bị xoá. */
function applyDraft(s: AppState): AppState {
  let d: any = null;
  try { const raw = localStorage.getItem(DRAFT_KEY); if (raw) d = JSON.parse(raw); } catch (e) { d = null; }
  for (const e of (d && Array.isArray(d.edits) ? d.edits : [])) {
    const n = e && s.notes.find(x => x.id === e.id);
    if (n && DRAFT_FIELDS.includes(e.field) && typeof e.value === 'string') (n as any)[e.field] = e.value;
  }
  return s;
}
// Chưa dùng save() của data/save.ts: lúc này state chưa tạo xong. Ghi được khoá chính thì nháp đã nằm trong đó, bỏ nháp.
// Bản desktop chưa có kho file: chuyển ghi chú sang file (#160) trước. raw: chuỗi tawny-v1 cũ ('' khi cài mới hay dữ liệu hỏng đã chép đi).
function persist(s: AppState, raw: string) {
  if (bridge()?.notes && toFiles(s, raw)) return s;
  try { localStorage.setItem(STORE_KEY, JSON.stringify(s)); localStorage.removeItem(DRAFT_KEY); } catch (e) { /* bộ nhớ đầy: giữ nháp cho lần mở sau */ }
  return s;
}
/** Chuyển một lần (#160 bước 3). Tiến trình chính ghi cả kho vào thư mục tạm, đếm lại rồi mới đổi tên thành notes/, giữ chuỗi cũ ở
    notes-premigrate.json. Rồi giữ chuỗi cũ ở PREMIGRATE_KEY (localStorage đầy thì ghi tawny-v1 rút gọn trước để có chỗ) và ghi
    tawny-v1 rút gọn: lần ghi này là điểm chuyển. App tắt trước đó thì lần mở sau đọc được kho trên đĩa (fromDisk), không chuyển lại.
    Không chuyển được thì false: chạy tiếp với localStorage như cũ, lần mở sau thử lại. */
function toFiles(s: AppState, raw: string): boolean {
  let ok = false;
  try { ok = bridge()!.notes!.importAll(s.notes, raw, s.trash || []) === true; } catch (e) { ok = false; }
  if (!ok) return false;
  useNoteFiles(s.notes, s.trash);
  const slim = slimState(s);
  let kept = !raw;
  if (raw) { try { localStorage.setItem(PREMIGRATE_KEY, raw); kept = true; } catch (e) { kept = false; } }
  try { localStorage.setItem(STORE_KEY, slim); localStorage.removeItem(DRAFT_KEY); } catch (e) { /* kho file đã có: lần mở sau đọc từ đĩa */ }
  if (!kept) { try { localStorage.setItem(PREMIGRATE_KEY, raw); } catch (e) { /* bản cũ còn ở notes-premigrate.json */ } }
  // #160 bước 5: xin trình duyệt giữ kho (IndexedDB của file ghi âm, ảnh) không bị dọn khi máy thiếu chỗ
  try { void navigator.storage?.persist?.().catch(() => false); } catch (e) { /* không hỗ trợ */ }
  return true;
}
/** Dữ liệu mẫu như prototype, theo ngôn ngữ giao diện lúc tạo: ghi chú mẫu cùng bốn thư mục của chúng.
    settings.sampleLang ghi bộ dữ liệu mẫu đã dùng để tên người trong lời thoại mẫu khớp về sau (usePeople). */
export function fresh(): AppState {
  const b = blank(); const l = getLocale();
  usePeople(l);
  return { ...b, notes: makeNotes(l), folders: sampleSet(l).folders.map(f => ({ ...f })), settings: { ...b.settings, sampleLang: l } };
}
/** Sau khi xoá toàn bộ dữ liệu: không ghi chú, không thư mục, mẫu có sẵn, cài đặt mặc định (onboarded false nên app hiện lại phần hướng dẫn người mới).
    Mẫu ghi chú, tên mặc định, ngôn ngữ giao diện và ngôn ngữ cuộc họp mặc định theo ngôn ngữ giao diện lúc tạo. */
export function blank(): AppState {
  const l = getLocale();
  return { notes: [], folders: [], ask: {}, templates: builtinTemplates(l), settings: { ...DEFAULT_SETTINGS, name: sampleSet(l).people.me.name, language: l, uiLang: l, languageFollowsUi: true, calendars: { ...DEFAULT_SETTINGS.calendars } } };
}
