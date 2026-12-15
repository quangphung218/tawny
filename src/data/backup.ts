import { scrubWhisperSecret } from '../config/platform';
import { replaceState, state } from '../core/state';
import { DATA_VERSION, migrate } from './migrate';
import { dropDraft, save, saved } from './save';
import { clearStoreIssue } from './store';
import type { AppState } from './types';
import { t } from '../i18n';
import { MediaDB, type MediaRecord } from './media-db';
import { baseMime, gcMedia, MEDIA_MIMES, referencedIds, revokeMedia } from '../media/store';
import { scrubStorage, staleScrub } from './compact';
import { dropUnsent } from '../reminders/link';

/* =====================================================================
   SAO LƯU / KHÔI PHỤC (#91): một file JSON chứa cả kho (ghi chú, thư mục, nhãn, mẫu, cài đặt) để chép sang máy khác
   hay giữ trước khi Xoá toàn bộ. Không kèm file ghi âm (nằm trong IndexedDB) và không kèm API key.
   Định dạng: { format: BACKUP_FORMAT, version: BACKUP_VERSION, createdAt, audio: false, state, media? }.
   media (#58, tuỳ chọn): ảnh và clip mà các ghi chú đang dùng, mỗi mục là thông tin của MediaRecord kèm data base64.
   Không tăng version: bản cũ đọc file mới bỏ qua media; file cũ không có media thì ảnh hiện "không tìm thấy". state.schemaVersion là
   phiên bản dữ liệu (data/migrate.ts); file cũ hơn được nâng qua migrate(), file từ bản mới hơn thì từ chối.
   ===================================================================== */
export const BACKUP_FORMAT = 'tawny-backup';
export const BACKUP_VERSION = 1;

/** Bỏ mọi trường `key` trong settings.ai (key của hồ sơ nhà cung cấp, bản sao key ở stt/llm). Sửa trực tiếp object. */
function stripKeys(s: any) {
  const walk = (o: any) => {
    if (!o || typeof o !== 'object') return;
    for (const k of Object.keys(o)) { if (k === 'key') o[k] = ''; else walk(o[k]); }
  };
  walk(s && s.settings && s.settings.ai);
  // Địa chỉ và câu lỗi có đường dẫn bí mật của whisper-server đóng gói (#178) không đi vào file sao lưu
  if (s && s.settings && s.settings.ai) scrubWhisperSecret(s.settings.ai);
}

/** Nội dung file sao lưu của state (chuỗi JSON). State đang dùng không bị sửa. */
export function makeBackup(s: AppState = state, now = new Date()): string {
  const copy = JSON.parse(JSON.stringify(s));
  stripKeys(copy);
  return JSON.stringify({ format: BACKUP_FORMAT, version: BACKUP_VERSION, createdAt: now.toISOString(), audio: false, state: copy }, null, 1);
}

/** Một mục media trong file sao lưu: MediaRecord bỏ blob, thêm data base64 */
export type BackupMedia = Omit<MediaRecord, 'blob'> & { data: string };

function b64(bytes: Uint8Array): string {
  let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
function unb64(s: string): Uint8Array { const bin = atob(s); const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; }

/** Media các ghi chú đang dùng, đọc từ kho (thiếu trong kho thì bỏ qua) */
export async function backupMedia(s: AppState = state): Promise<BackupMedia[]> {
  const out: BackupMedia[] = [];
  for (const id of referencedIds(s.notes)) {
    const r = await MediaDB.get(id).catch(() => undefined);
    if (!r || !r.blob) continue;
    const { blob, ...meta } = r;
    out.push({ ...meta, mime: baseMime(meta.mime), data: b64(new Uint8Array(await blob.arrayBuffer())) });
  }
  return out;
}
/** File sao lưu kèm ảnh và clip (nút Sao lưu ở Cài đặt) */
export async function makeBackupFull(s: AppState = state, now = new Date()): Promise<string> {
  const media = await backupMedia(s).catch(() => [] as BackupMedia[]);
  const f = JSON.parse(makeBackup(s, now));
  if (media.length) f.media = media;
  return JSON.stringify(f, null, 1);
}

/** Tên file sao lưu theo ngày trên máy: tawny-backup-2026-12-03.json (giao diện tiếng Việt: tawny-sao-luu-…) */
export function backupName(now = new Date()) {
  const p = (x: number) => String(x).padStart(2, '0');
  return t('data.backup.fileName', { date: `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}` });
}

export type BackupRead = { ok: true; data: any; notes: number } | { ok: false; msg: string };

const BAD = () => t('data.backup.bad');
const isStr = (x: unknown): x is string => typeof x === 'string';
const isObj = (x: unknown) => !!x && typeof x === 'object' && !Array.isArray(x);
/** Id ghi chú, thư mục, mẫu, media: chữ, số, gạch nối, gạch dưới (uid(), id mẫu, calNoteId). Id đi vào thuộc tính HTML
    (data-note, data-folder, href) nên file sao lưu không được mang ký tự khác (#135). */
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
/** Màu chấm thư mục: mã hex (FOLDER_COLORS, dữ liệu mẫu). Màu đi vào style="background:…" */
const COLOR_RE = /^#[0-9a-fA-F]{3,8}$/;
const isId = (x: unknown) => isStr(x) && ID_RE.test(x);
const optId = (x: unknown) => x === undefined || x === null || x === '' || isId(x);
const strList = (x: unknown) => Array.isArray(x) && x.every(isStr);
const optTime = (x: unknown) => x === undefined || x === null || typeof x === 'number';
/** Dòng lời thoại [người nói, câu, giây bắt đầu?, giây kết thúc?, cờ sửa?]: lời thoại mẫu chỉ có 2 phần tử, whisper có 4,
    dòng đã sửa tay có 5 (#153); mốc có thể là null (NaN của whisper-lines qua JSON, hay dòng mẫu được sửa) */
const lineOk = (l: unknown) => Array.isArray(l) && l.length >= 2 && l.length <= 5 && isStr(l[0]) && isStr(l[1]) && optTime(l[2]) && optTime(l[3]) && optTime(l[4]);
/** Ảnh chụp và clip của ghi chú: id trong kho ảnh, mốc giây, chữ đọc được (#265) */
const shotOk = (s: unknown) => isObj(s) && isId((s as any).id) && typeof (s as any).t === 'number' && ((s as any).text === undefined || isStr((s as any).text)) && ((s as any).auto === undefined || (s as any).auto === true) && ((s as any).slide === undefined || isId((s as any).slide));
/** Mỗi ghi chú đủ các trường màn hình đọc thẳng (n.raw.trim(), n.transcript.length…), đúng dạng, id không trùng */
function notesOk(notes: unknown): boolean {
  if (!Array.isArray(notes)) return false;
  const ids = new Set<string>();
  for (const n of notes) {
    if (!isObj(n) || !isId(n.id) || ids.has(n.id)) return false;
    ids.add(n.id);
    if (!isStr(n.title) || !isStr(n.raw) || !isStr(n.date)) return false;
    if (!Array.isArray(n.transcript) || !n.transcript.every(lineOk) || !strList(n.attendees)) return false;
    if (n.tags !== undefined && !strList(n.tags)) return false;
    if (!optId(n.folder) || !optId(n.template) || (isObj(n.folderSuggest) && !optId(n.folderSuggest.folderId))) return false;
    if (n.enhanced != null && !isObj(n.enhanced)) return false;
    if (n.shots != null && !(Array.isArray(n.shots) && n.shots.every(shotOk))) return false;
  }
  return true;
}
const B64_RE = /^[A-Za-z0-9+/]*={0,2}$/;
/** media tuỳ chọn: id hợp lệ, không trùng, loại file kho nhận (bỏ tham số codecs), data base64 */
function mediaOk(media: unknown): boolean {
  if (media === undefined) return true;
  if (!Array.isArray(media)) return false;
  const ids = new Set<string>();
  for (const m of media) {
    if (!isObj(m) || !isStr(m.id) || !ID_RE.test(m.id) || ids.has(m.id)) return false;
    ids.add(m.id);
    if (!isStr(m.mime) || !MEDIA_MIMES.includes(baseMime(m.mime)) || !isStr(m.data) || m.data.length % 4 !== 0 || !B64_RE.test(m.data)) return false;
    if (m.t !== undefined && typeof m.t !== 'number') return false;
  }
  return true;
}
/** Thư mục, mẫu: id hợp lệ không trùng, có tên */
function listOk(arr: unknown, extra: (x: any) => boolean = () => true): boolean {
  if (!Array.isArray(arr)) return false;
  const ids = new Set<string>();
  return arr.every(x => { if (!isObj(x) || !isId(x.id) || ids.has(x.id) || !isStr(x.name)) return false; ids.add(x.id); return extra(x); });
}

/** Đọc và kiểm file sao lưu, chưa đổi gì trong app. Lỗi thì trả câu báo người dùng. */
export function readBackup(text: string): BackupRead {
  let f: any;
  try { f = JSON.parse(text); } catch (e) { return { ok: false, msg: BAD() }; }
  if (!isObj(f) || f.format !== BACKUP_FORMAT || !isObj(f.state)) return { ok: false, msg: BAD() };
  const s = f.state;
  const sv = s.schemaVersion === undefined ? 0 : s.schemaVersion;
  if (typeof f.version !== 'number' || typeof sv !== 'number') return { ok: false, msg: BAD() };
  if (f.version > BACKUP_VERSION || sv > DATA_VERSION) return { ok: false, msg: t('data.backup.newer') };
  if (f.version < 1 || !notesOk(s.notes) || !listOk(s.folders, fo => isStr(fo.color) && COLOR_RE.test(fo.color)) || !listOk(s.templates, tp => strList(tp.sections)) || !isObj(s.settings) || !mediaOk(f.media)) return { ok: false, msg: BAD() };
  return { ok: true, data: f, notes: s.notes.length };
}

/** Thay toàn bộ dữ liệu bằng bản sao lưu đã qua readBackup. Key đang có trên máy này giữ nguyên (bản desktop: Keychain không đổi;
    bản web: chép key đang lưu sang hồ sơ khôi phục). Trả 'saved' khi đã ghi xuống bộ nhớ, 'unsaved' khi app đã dùng dữ liệu khôi phục
    nhưng chưa ghi được (bộ nhớ đầy), 'failed' khi migrate lỗi (state giữ nguyên). */
export function restoreBackup(data: any): 'saved' | 'unsaved' | 'failed' {
  let next: AppState;
  try {
    const copy = JSON.parse(JSON.stringify(data.state));
    // Bỏ key trước migrate: migration v2 chép key trong dữ liệu vào Keychain, file sao lưu không được ghi đè key của máy này
    stripKeys(copy);
    next = migrate(copy);
  } catch (e) { return 'failed'; }
  keepKeys(next);
  // Agent trên máy (#55): thư mục làm việc đã nhớ là đường dẫn của máy này, không lấy từ file sao lưu
  keepAgents(next);
  // Thư mục Markdown (#165) là đường dẫn của máy này (tiến trình chính chỉ ghi vào thư mục đã chọn trên máy này)
  keepMdFolder(next);
  // Lời nhắc (#156): công tắc, danh sách và quyền là của máy này; khôi phục không tự bật hay xin quyền
  keepReminders(next); dropUnsent(next.notes);
  // Nháp ô tiêu đề/ghi chú tay của dữ liệu cũ: load() lần sau sẽ áp vào ghi chú khôi phục cùng id
  dropDraft();
  clearStoreIssue();
  replaceState(next);
  const saved = save();
  // Ghi chú cũ không còn trong kho: viết lại Local Storage để chữ của chúng không còn trên đĩa (#136)
  staleScrub(); if (saved) void scrubStorage();
  return saved ? 'saved' : 'unsaved';
}

/** Ghi ảnh và clip của file sao lưu (đã qua readBackup) vào kho, chỉ mục mà ghi chú khôi phục dùng. Gọi sau restoreBackup.
    Chỉ dọn ảnh không ai dùng (gcMedia) khi dữ liệu khôi phục đã ghi xuống bộ nhớ (res 'saved'): 'unsaved' nghĩa là bộ nhớ vẫn
    giữ ghi chú cũ, lần mở sau chúng quay lại và vẫn cần ảnh của mình. Trả số mục không ghi được. */
export async function restoreMedia(data: any, res: 'saved' | 'unsaved'): Promise<number> {
  const used = referencedIds(state.notes);
  let failed = 0;
  for (const m of (Array.isArray(data.media) ? data.media : []) as BackupMedia[]) {
    if (!used.has(m.id)) continue;
    const { data: b, ...meta } = m;
    const mime = baseMime(meta.mime);
    try { await MediaDB.put({ ...meta, mime, blob: new Blob([unb64(b) as BlobPart], { type: mime }) }); revokeMedia(m.id); } catch { failed++; }
  }
  // Bản desktop (#160): ghi chú khôi phục phải tới đĩa trước khi xoá ảnh của ghi chú cũ, không thì lần mở sau ghi chú cũ quay lại thiếu ảnh
  if (res === 'saved' && await saved()) await gcMedia(state.notes);
  return failed;
}

/** settings.agents (thư mục làm việc theo thư mục ghi chú, agent chọn lần trước) giữ của máy này. Lệnh agent và cờ đã đồng ý
    cảnh báo không nằm trong settings mà ở userData/agents.json của tiến trình chính (electron/agents.ts). */
function keepAgents(next: AppState) {
  if (!next.settings) return;
  const cur = state.settings && (state.settings as any).agents;
  if (cur) (next.settings as any).agents = JSON.parse(JSON.stringify(cur)); else delete (next.settings as any).agents;
}

function keepMdFolder(next: AppState) {
  if (!next.settings) return;
  const cur = state.settings && state.settings.mdFolder;
  if (cur) next.settings.mdFolder = { ...cur }; else delete next.settings.mdFolder;
}
/** since: mọi bản tóm tắt trong file đều là việc có từ trước, kể cả file của máy có giờ khác */
function keepReminders(next: AppState) {
  if (!next.settings) return;
  const cur = state.settings && state.settings.reminders;
  if (cur) next.settings.reminders = { ...cur, del: [...cur.del], since: Date.now() }; else delete next.settings.reminders;
}
/** Bản web: key nằm trong settings.ai.profiles của state đang dùng; chép sang dữ liệu khôi phục */
function keepKeys(next: AppState) {
  const cur = state.settings && state.settings.ai; const to = next.settings && next.settings.ai;
  if (!cur || !cur.profiles || !to) return;
  if (!to.profiles) to.profiles = {};
  for (const id of Object.keys(cur.profiles)) {
    const k = cur.profiles[id] && cur.profiles[id].key;
    if (k) to.profiles[id] = { ...(to.profiles[id] || {}), key: k };
  }
  for (const slot of ['stt', 'llm'] as const) {
    const c = to[slot]; const p = c && to.profiles[c.provider];
    if (c && p && p.key) c.key = p.key;
  }
}
