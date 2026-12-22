import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/* =====================================================================
   Ý ĐỊNH TẢI MODEL (#56): danh sách lượt tải người dùng đã bấm mà chưa xong, để lần mở app sau tải tiếp.
   File <userData>/models/downloads.json: { "whisper": ["small-q5_1"], "diarize": ["diarize"] }.
   Thêm khi bấm Tải/Tiếp tục. Bỏ khi Tạm dừng, Huỷ, tải xong, SHA-256 sai, máy chủ từ chối (HTTP).
   Giữ khi mất mạng, ổ đĩa đầy hay app tắt giữa chừng. Xoá toàn bộ dữ liệu (#93) xoá cả file.
   File thuần Node (không import electron) để test đơn vị.
   ===================================================================== */
export type IntentKind = 'whisper' | 'diarize';
type Intents = Record<IntentKind, string[]>;

const ID_RE = /^[\w.-]{1,40}$/;
export const intentFile = (modelsDir: string) => path.join(modelsDir, 'downloads.json');

/** Đọc file ý định. Không có, hỏng hay sai dạng thì coi như rỗng (không chặn lúc mở app). */
export function readIntents(modelsDir: string): Intents {
  const out: Intents = { whisper: [], diarize: [] };
  let raw: any;
  try { raw = JSON.parse(readFileSync(intentFile(modelsDir), 'utf8')); } catch { return out; }
  for (const k of ['whisper', 'diarize'] as IntentKind[]) {
    const v = raw && raw[k];
    if (Array.isArray(v)) out[k] = [...new Set(v.filter((x: unknown): x is string => typeof x === 'string' && ID_RE.test(x)))];
  }
  return out;
}
/** Ghi file tạm rồi đổi tên: app tắt giữa chừng không để lại file nửa vời. Không ghi được thì bỏ qua: chỉ mất phần tải tiếp
    khi mở app, lượt tải đang chạy không bị chặn. */
function write(modelsDir: string, v: Intents) {
  try {
    mkdirSync(modelsDir, { recursive: true });
    const f = intentFile(modelsDir); const tmp = f + '.tmp';
    writeFileSync(tmp, JSON.stringify(v)); renameSync(tmp, f);
  } catch { /* ổ đầy, không có quyền */ }
}
export function addIntent(modelsDir: string, kind: IntentKind, id: string) {
  const v = readIntents(modelsDir);
  if (v[kind].includes(id)) return;
  v[kind].push(id); write(modelsDir, v);
}
export function dropIntent(modelsDir: string, kind: IntentKind, id: string) {
  const v = readIntents(modelsDir);
  if (!v[kind].includes(id)) return;
  v[kind] = v[kind].filter(x => x !== id); write(modelsDir, v);
}
export function clearIntents(modelsDir: string) { rmSync(intentFile(modelsDir), { force: true }); rmSync(intentFile(modelsDir) + '.tmp', { force: true }); }

/** Kết quả một lượt tải có giữ ý định không: mất mạng, không có byte mới, ổ đĩa đầy (đều tải tiếp được) và app tắt giữa chừng
    (không tới đây) thì giữ. */
export const keepIntent = (kind: 'http' | 'checksum' | 'network' | 'stalled' | 'disk' | 'write' | 'aborted' | 'ok') => kind === 'network' || kind === 'stalled' || kind === 'disk';
