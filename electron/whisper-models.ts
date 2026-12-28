import { createHash } from 'node:crypto';
import { constants, createReadStream, createWriteStream, existsSync, renameSync, rmSync, statSync, truncateSync, unlinkSync } from 'node:fs';
import { copyFile } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

/* =====================================================================
   MODEL WHISPER TẢI THEO NHU CẦU (#56): danh mục model và trình tải.
   File thuần Node (không import electron) để test đơn vị chạy được với server HTTP thật trên 127.0.0.1.
   SHA-256 là nguồn sự thật: trùng bảng MODEL_SHA256 ở scripts/whisper-dev-env.mjs (tests/unit/whisper-models.test.ts so khớp).
   ===================================================================== */
export const HF_BASE = 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/';

export interface WhisperModel {
  id: string;
  /** Tên file ggml-*.bin trên Hugging Face và trên đĩa */
  file: string;
  /** Dung lượng gần đúng (MB) để hiện trước khi tải; số byte thật lấy từ máy chủ */
  sizeMB: number;
  /** 1..5: chất lượng nghe tiếng Việt, tốc độ trên máy (càng cao càng tốt) */
  quality: number;
  speed: number;
  recommended?: boolean;
  sha256: string;
  url: string;
  /** Model dịch (#287): không phải model whisper, nằm ở thư mục riêng */
  kind?: 'translate';
}

const m = (id: string, file: string, sizeMB: number, quality: number, speed: number, sha256: string, recommended = false): WhisperModel =>
  ({ id, file, sizeMB, quality, speed, sha256, url: HF_BASE + file, ...(recommended ? { recommended } : {}) });

export const CATALOG: WhisperModel[] = [
  m('tiny', 'ggml-tiny.bin', 75, 1, 5, 'be07e048e1e599ad46341c8d2a135645097a538221678b7acdd1b1919c6e1b21'),
  m('base-q5_1', 'ggml-base-q5_1.bin', 60, 2, 5, '422f1ae452ade6f30a004d7e5c6a43195e4433bc370bf23fac9cc591f01a8898'),
  m('small-q5_1', 'ggml-small-q5_1.bin', 190, 3, 4, 'ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb', true),
  m('medium-q5_0', 'ggml-medium-q5_0.bin', 540, 4, 2, '19fea4b380c3a618ec4723c3eef2eb785ffba0d0538cf43f8f235e7b3b34220f'),
  m('large-v3-turbo-q5_0', 'ggml-large-v3-turbo-q5_0.bin', 550, 5, 3, '394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2'),
  m('large-v3-turbo', 'ggml-large-v3-turbo.bin', 1600, 5, 2, '1fc70f774d38eb169993ac391eea357ef47c88757ef72ee5943879b7e8e2bc69'),
];

/** Model dịch trực tiếp Anh → Việt (#287), llama.cpp chạy (electron/translate.ts). Ghim theo commit của repo: file trên nhánh main có thể đổi. */
export const TRANSLATE_MODEL: WhisperModel = {
  id: 'hy-mt3-1.8b', file: 'Hy-MT3-1.8B-Q4_K_M.gguf', sizeMB: 1348, quality: 0, speed: 0, kind: 'translate',
  sha256: 'bae6e591103654ff43ef0de7d1492f6e6df1f955505f6bb2cc52e86fc399a942',
  url: 'https://huggingface.co/tencent/Hy-MT3-1.8B-GGUF/resolve/02969629feae5b30a9c084179517a5de188f8862/Hy-MT3-1.8B-Q4_K_M.gguf',
};

const FILE_RE = /^ggml-[A-Za-z0-9._-]+\.bin$/;
const GGUF_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*\.gguf$/;
const SHA_RE = /^[0-9a-f]{64}$/;
/** Danh mục thay thế cho dev và e2e (TAWNY_WHISPER_CATALOG, bản đóng gói bỏ qua): bỏ mục sai dạng. */
export function parseCatalog(raw: unknown): WhisperModel[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((x: any) => x && typeof x.id === 'string' && /^[\w.-]{1,40}$/.test(x.id) && (x.kind === 'translate' ? GGUF_RE : FILE_RE).test(x.file) && SHA_RE.test(x.sha256) && /^https?:\/\//.test(x.url))
    .map((x: any) => ({ id: x.id, file: x.file, sizeMB: Number(x.sizeMB) || 0, quality: Number(x.quality) || 1, speed: Number(x.speed) || 1, sha256: x.sha256, url: x.url, ...(x.recommended ? { recommended: true } : {}), ...(x.kind === 'translate' ? { kind: 'translate' as const } : {}) }));
}
export const isModelFile = (f: string) => FILE_RE.test(f);

export class DownloadError extends Error {
  constructor(public kind: DownloadErrorKind, message: string, public status = 0) { super(message); }
}
/** stalled: không có byte mới trong idleMs. disk: ổ đĩa hết chỗ. write: thư mục model không cho ghi. */
export type DownloadErrorKind = 'http' | 'checksum' | 'network' | 'stalled' | 'disk' | 'write' | 'aborted';
export const errorKind = (e: any): DownloadErrorKind => e instanceof DownloadError ? e.kind : e?.code === 'ENOSPC' || e?.code === 'EDQUOT' ? 'disk' : e?.code === 'EACCES' || e?.code === 'EROFS' ? 'write' : 'network';

export interface DownloadOpts {
  url: string;
  /** Đường dẫn file cuối; tải vào `${dest}.part` rồi đổi tên khi SHA-256 khớp */
  dest: string;
  sha256: string;
  fetch?: typeof fetch;
  signal?: AbortSignal;
  /** Không nhận được byte nào trong chừng này ms thì dừng với lỗi 'stalled' (giữ `.part`). Bỏ trống: không giới hạn */
  idleMs?: number;
  onProgress?: (have: number, total: number) => void;
}

const sizeOf = (f: string) => { try { return statSync(f).size; } catch { return 0; } };
export async function sha256File(f: string) {
  const h = createHash('sha256');
  await pipeline(createReadStream(f), h);
  return h.digest('hex');
}

/** Tổng số byte của file trên máy chủ theo Content-Range ("bytes 100-199/1000") hoặc Content-Length */
function totalOf(res: Response, have: number) {
  const cr = /\/(\d+)\s*$/.exec(res.headers.get('content-range') || '');
  if (cr) return Number(cr[1]);
  const len = Number(res.headers.get('content-length') || 0);
  return res.status === 206 ? have + len : len;
}

/** Tải một file model. Tiếp tục từ `.part` bằng Range; máy chủ bỏ qua Range (200) hay trả đoạn lệch thì tải lại từ đầu;
    416 (`.part` đã đủ hay dài hơn file) thì kiểm SHA của `.part`. SHA sai: xoá `.part`, ném DownloadError('checksum').
    Huỷ bằng signal: giữ `.part` để lần sau tải tiếp, ném DownloadError('aborted'). */
export async function downloadModel(o: DownloadOpts): Promise<void> {
  // Đồng hồ không có byte mới (#321): chạy từ lúc gửi request, đặt lại mỗi mẩu, dừng trước khi kiểm SHA-256
  const idle = new AbortController(); let timer: ReturnType<typeof setTimeout> | undefined;
  const rest = () => clearTimeout(timer);
  const beat = () => { rest(); if (o.idleMs) timer = setTimeout(() => idle.abort(), o.idleMs); };
  const failed = (e: any) => o.signal?.aborted ? new DownloadError('aborted', 'aborted')
    : idle.signal.aborted ? new DownloadError('stalled', 'no data received') : new DownloadError(errorKind(e), String(e?.message || e));
  try { await transfer({ ...o, signal: o.signal ? AbortSignal.any([o.signal, idle.signal]) : idle.signal }, { beat, rest, failed }); } finally { rest(); }
}
async function transfer({ url, dest, sha256, fetch: f = fetch, signal, onProgress = () => {} }: DownloadOpts, { beat, rest, failed }: { beat(): void; rest(): void; failed(e: unknown): DownloadError }): Promise<void> {
  const part = dest + '.part';
  const reset = () => { try { truncateSync(part, 0); } catch { /* chưa có .part */ } };
  const finish = async () => {
    if ((await sha256File(part)) !== sha256) { try { unlinkSync(part); } catch { /* đã xoá */ } throw new DownloadError('checksum', 'checksum mismatch'); }
    // Đổi tên trong cùng thư mục: không bao giờ có file model dở dang mang tên thật
    renameSync(part, dest);
  };
  for (let attempt = 0; attempt < 2; attempt++) {
    const have = sizeOf(part);
    let res: Response;
    beat();
    try {
      res = await f(url, { headers: have ? { Range: `bytes=${have}-` } : {}, redirect: 'follow', signal });
    } catch (e) { throw failed(e); }
    if (res.status === 416 && have) {
      await res.body?.cancel().catch(() => {}); rest();
      try { await finish(); return; } catch (e) { if (e instanceof DownloadError && e.kind === 'checksum' && attempt === 0) continue; throw e; }
    }
    if (res.status !== 200 && res.status !== 206) { await res.body?.cancel().catch(() => {}); throw new DownloadError('http', `HTTP ${res.status}`, res.status); }
    // 206 phải bắt đầu đúng ở byte đang có; 200 là cả file: viết lại từ đầu
    const start = res.status === 206 ? Number((/bytes\s+(\d+)-/.exec(res.headers.get('content-range') || '') || [])[1] ?? -1) : 0;
    if (res.status === 206 && start !== have) { await res.body?.cancel().catch(() => {}); reset(); continue; }
    if (start === 0 && have) reset();
    const total = totalOf(res, start);
    let got = start;
    onProgress(got, total);
    const out = createWriteStream(part, { flags: start ? 'a' : 'w' });
    try {
      const body = Readable.fromWeb(res.body as any);
      body.on('data', (c: Buffer) => { got += c.length; beat(); onProgress(got, total); });
      await pipeline(body, out, { signal });
    } catch (e) { throw failed(e); }
    rest();
    if (total && got < total) throw new DownloadError('network', 'connection closed early');
    await finish(); return;
  }
  throw new DownloadError('network', 'could not resume');
}

/** Trạng thái file của một model trong thư mục: đã có, đang dở (`.part`), chưa có */
export function fileState(dir: string, model: WhisperModel, join: (...p: string[]) => string) {
  const dest = join(dir, model.file);
  if (existsSync(dest)) return { state: 'ready' as const, have: sizeOf(dest) };
  const p = sizeOf(dest + '.part');
  return p ? { state: 'partial' as const, have: p } : { state: 'none' as const, have: 0 };
}

/* NHẬP FILE MODEL TỪ ĐĨA (#129): máy không có mạng chép file model người dùng đã có (USB, máy khác) vào thư mục model. */
export type ImportResult = { result: 'ok' | 'exists' | 'checksum' | 'unknown' | 'error'; file: string };
/** Tên file tạm trong thư mục đích: không khớp ggml-*.bin hay tên model nào nên app không bao giờ chọn nó */
export const IMPORT_TMP = 'import.tmp';

/** Chép file `src` vào `dir`. Chép vào `dir/import.tmp`, tính SHA-256 trên chính bản đã chép (bytes app sẽ dùng),
    hợp lệ thì đổi tên sang tên thật; không hợp lệ thì xoá bản tạm, thư mục không thêm file nào.
    - Tên file có trong `candidates`: SHA phải khớp mục đó, lệch thì `checksum`.
    - Tên lạ mà SHA trùng một mục (người dùng đổi tên file): lưu theo tên của mục đó.
    - Tên lạ, SHA lạ: nhận nếu `allowUnknown(tên)` (model whisper tự tìm), không thì `unknown`.
    - File đích đã có: `exists`, không ghi đè. Không đọc hay ghi được: `error`. */
export async function importModelFile(src: string, dir: string, candidates: { file: string; sha256: string }[], allowUnknown: (name: string) => boolean = () => false): Promise<ImportResult> {
  const name = path.basename(src);
  const known = candidates.find(c => c.file === name);
  if (known && existsSync(path.join(dir, known.file))) return { result: 'exists', file: known.file };
  const tmp = path.join(dir, IMPORT_TMP);
  const drop = () => { try { rmSync(tmp, { force: true }); } catch { /* đã xoá */ } };
  try {
    // Bản tạm còn lại từ lần nhập bị ngắt, hay symlink đặt sẵn: xoá chính nó (không theo link), chép với EXCL
    drop();
    await copyFile(src, tmp, constants.COPYFILE_EXCL);
    const sha = await sha256File(tmp);
    const target = known ? (sha === known.sha256 ? known.file : '') : candidates.find(c => c.sha256 === sha)?.file || (allowUnknown(name) ? name : '');
    if (!target) { drop(); return { result: known ? 'checksum' : 'unknown', file: name }; }
    if (existsSync(path.join(dir, target))) { drop(); return { result: 'exists', file: target }; }
    renameSync(tmp, path.join(dir, target));
    return { result: 'ok', file: target };
  } catch {
    drop();
    return { result: 'error', file: name };
  }
}
