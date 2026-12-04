import { replaceState, state } from '../core/state';
import { DATA_VERSION, migrate } from './migrate';
import { dropDraft, save } from './save';
import { clearStoreIssue } from './store';
import type { AppState } from './types';
import { t } from '../i18n';

/* =====================================================================
   SAO LƯU / KHÔI PHỤC (#91): một file JSON chứa cả kho (ghi chú, thư mục, nhãn, mẫu, cài đặt) để chép sang máy khác
   hay giữ trước khi Xoá toàn bộ. Không kèm file ghi âm (nằm trong IndexedDB) và không kèm API key.
   Định dạng: { format: BACKUP_FORMAT, version: BACKUP_VERSION, createdAt, audio: false, state }. state.schemaVersion là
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
}

/** Nội dung file sao lưu của state (chuỗi JSON). State đang dùng không bị sửa. */
export function makeBackup(s: AppState = state, now = new Date()): string {
  const copy = JSON.parse(JSON.stringify(s));
  stripKeys(copy);
  return JSON.stringify({ format: BACKUP_FORMAT, version: BACKUP_VERSION, createdAt: now.toISOString(), audio: false, state: copy }, null, 1);
}

/** Tên file sao lưu theo ngày trên máy: tawny-backup-2026-12-03.json (giao diện tiếng Việt: tawny-sao-luu-…) */
export function backupName(now = new Date()) {
  const p = (x: number) => String(x).padStart(2, '0');
  return t('data.backup.fileName', { date: `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}` });
}

export type BackupRead = { ok: true; data: any; notes: number } | { ok: false; msg: string };

const BAD = () => t('data.backup.bad');
const isStr = (x: unknown) => typeof x === 'string';
const isObj = (x: unknown) => !!x && typeof x === 'object' && !Array.isArray(x);
/** Mỗi ghi chú đủ các trường màn hình đọc thẳng (n.raw.trim(), n.transcript.length…), id không trùng */
function notesOk(notes: unknown): boolean {
  if (!Array.isArray(notes)) return false;
  const ids = new Set<string>();
  for (const n of notes) {
    if (!isObj(n) || !isStr(n.id) || !n.id || ids.has(n.id)) return false;
    ids.add(n.id);
    if (!isStr(n.title) || !isStr(n.raw) || !isStr(n.date)) return false;
    if (!Array.isArray(n.transcript) || !Array.isArray(n.attendees)) return false;
    if (n.tags !== undefined && !Array.isArray(n.tags)) return false;
    if (n.enhanced != null && !isObj(n.enhanced)) return false;
  }
  return true;
}
const listOk = (arr: unknown, extra: (x: any) => boolean = () => true) => Array.isArray(arr) && arr.every(x => isObj(x) && isStr(x.id) && isStr(x.name) && extra(x));

/** Đọc và kiểm file sao lưu, chưa đổi gì trong app. Lỗi thì trả câu báo người dùng. */
export function readBackup(text: string): BackupRead {
  let f: any;
  try { f = JSON.parse(text); } catch (e) { return { ok: false, msg: BAD() }; }
  if (!isObj(f) || f.format !== BACKUP_FORMAT || !isObj(f.state)) return { ok: false, msg: BAD() };
  const s = f.state;
  const sv = s.schemaVersion === undefined ? 0 : s.schemaVersion;
  if (typeof f.version !== 'number' || typeof sv !== 'number') return { ok: false, msg: BAD() };
  if (f.version > BACKUP_VERSION || sv > DATA_VERSION) return { ok: false, msg: t('data.backup.newer') };
  if (f.version < 1 || !notesOk(s.notes) || !listOk(s.folders) || !listOk(s.templates, tp => Array.isArray(tp.sections)) || !isObj(s.settings)) return { ok: false, msg: BAD() };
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
  // Nháp ô tiêu đề/ghi chú tay của dữ liệu cũ: load() lần sau sẽ áp vào ghi chú khôi phục cùng id
  dropDraft();
  clearStoreIssue();
  replaceState(next);
  return save() ? 'saved' : 'unsaved';
}

/** settings.agents (thư mục làm việc theo thư mục ghi chú, agent chọn lần trước) giữ của máy này. Lệnh agent và cờ đã đồng ý
    cảnh báo không nằm trong settings mà ở userData/agents.json của tiến trình chính (electron/agents.ts). */
function keepAgents(next: AppState) {
  if (!next.settings) return;
  const cur = state.settings && (state.settings as any).agents;
  if (cur) (next.settings as any).agents = JSON.parse(JSON.stringify(cur)); else delete (next.settings as any).agents;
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
