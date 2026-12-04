import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, renameSync, statSync, truncateSync, unlinkSync } from 'node:fs';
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

const FILE_RE = /^ggml-[A-Za-z0-9._-]+\.bin$/;
const SHA_RE = /^[0-9a-f]{64}$/;
/** Danh mục thay thế cho dev và e2e (TAWNY_WHISPER_CATALOG, bản đóng gói bỏ qua): bỏ mục sai dạng. */
export function parseCatalog(raw: unknown): WhisperModel[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((x: any) => x && typeof x.id === 'string' && /^[\w.-]{1,40}$/.test(x.id) && FILE_RE.test(x.file) && SHA_RE.test(x.sha256) && /^https?:\/\//.test(x.url))
    .map((x: any) => ({ id: x.id, file: x.file, sizeMB: Number(x.sizeMB) || 0, quality: Number(x.quality) || 1, speed: Number(x.speed) || 1, sha256: x.sha256, url: x.url, ...(x.recommended ? { recommended: true } : {}) }));
}
export const isModelFile = (f: string) => FILE_RE.test(f);

export class DownloadError extends Error {
  constructor(public kind: 'http' | 'checksum' | 'network' | 'aborted', message: string, public status = 0) { super(message); }
}

export interface DownloadOpts {
  url: string;
  /** Đường dẫn file cuối; tải vào `${dest}.part` rồi đổi tên khi SHA-256 khớp */
  dest: string;
  sha256: string;
  fetch?: typeof fetch;
  signal?: AbortSignal;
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
export async function downloadModel({ url, dest, sha256, fetch: f = fetch, signal, onProgress = () => {} }: DownloadOpts): Promise<void> {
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
    try {
      res = await f(url, { headers: have ? { Range: `bytes=${have}-` } : {}, redirect: 'follow', signal });
    } catch (e: any) {
      if (signal?.aborted) throw new DownloadError('aborted', 'aborted');
      throw new DownloadError('network', String(e?.message || e));
    }
    if (res.status === 416 && have) {
      await res.body?.cancel().catch(() => {});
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
      body.on('data', (c: Buffer) => { got += c.length; onProgress(got, total); });
      await pipeline(body, out, { signal });
    } catch (e: any) {
      if (signal?.aborted) throw new DownloadError('aborted', 'aborted');
      throw new DownloadError('network', String(e?.message || e));
    }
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
