import { execFile, spawn as cpSpawn } from 'node:child_process';
import path from 'node:path';

/* Tách người nói bằng binary C++ của sherpa-onnx (sherpa-onnx-offline-speaker-diarization), chạy thành tiến trình con như
   whisper-server. Không dùng addon sherpa-onnx-node: Electron (V8 memory cage) chặn external buffer mà addon tạo
   (napi_no_external_buffers_allowed, "External buffers are not allowed"), kể cả với ELECTRON_RUN_AS_NODE.
   Huỷ hay quá giờ: electron/diarize.ts gọi kill() để kết thúc tiến trình. */

// Khai ở đây (không import electron) để scripts/diarize-measure.mjs và scripts/fetch-diarize.mjs chạy được bằng node
export const SEGMENTATION_FILE = 'pyannote-segmentation-3-0.onnx';
export const EMBEDDING_FILE = '3dspeaker_speech_campplus_sv_en_voxceleb_16k.onnx';
/** Binary trong thư mục diarize (resources/diarize hay Contents/Resources/diarize), thư viện nó cần nằm cùng bin/ */
export const BINARY = path.join('bin', 'sherpa-onnx-offline-speaker-diarization');
export const DIARIZE_CONFIG = { threshold: 0.5, minOn: 0.3, minOff: 0.5, threads: 2 };

export interface DiarizeJob { wav: string; bin: string; segmentation: string; embedding: string; threshold: number; minOn: number; minOff: number; threads: number }
/** segments: [bắt đầu, kết thúc (giây), số thứ tự người nói]; rss, maxRss: byte, đo trên tiến trình tách (ps, mỗi nửa giây) */
export type DiarizeReply =
  | { ok: true; segments: [number, number, number][]; rss: number; maxRss: number; seconds: number }
  | { ok: false; kind: 'missing' | 'error'; message: string };

/** Tham số dòng lệnh, tên theo sherpa-onnx/csrc (offline-speaker-diarization.cc, fast-clustering-config.cc…) */
export function diarizeArgs(job: DiarizeJob): string[] {
  return [
    `--segmentation.pyannote-model=${job.segmentation}`,
    `--segmentation.num-threads=${job.threads}`,
    `--embedding.model=${job.embedding}`,
    `--embedding.num-threads=${job.threads}`,
    // Không biết trước số người: num-clusters -1, gom theo ngưỡng
    '--clustering.num-clusters=-1',
    `--clustering.cluster-threshold=${job.threshold}`,
    `--min-duration-on=${job.minOn}`,
    `--min-duration-off=${job.minOff}`,
    job.wav,
  ];
}

/** Đọc các dòng "0.318 -- 6.865 speaker_00" (OfflineSpeakerDiarizationSegment::ToString) trong stdout, bỏ qua dòng khác */
export function parseSegments(stdout: string): [number, number, number][] {
  const out: [number, number, number][] = [];
  for (const l of stdout.split('\n')) {
    const m = l.trim().match(/^(\d+(?:\.\d+)?) -- (\d+(?:\.\d+)?) speaker_(\d+)\b/);
    if (m) out.push([Number(m[1]), Number(m[2]), Number(m[3])]);
  }
  return out;
}
/** "Duration : 12.345 s" mà binary in ra stderr; không có thì 0 */
export function parseDuration(stderr: string) {
  const m = stderr.match(/Duration\s*:\s*(\d+(?:\.\d+)?)\s*s/);
  return m ? Number(m[1]) : 0;
}

/** Tiến trình con tối thiểu mà startJob cần; child_process.spawn trả kiểu này */
export interface NativeProc {
  pid?: number;
  stdout: { on(ev: 'data', cb: (d: Buffer | string) => void): unknown } | null;
  stderr: { on(ev: 'data', cb: (d: Buffer | string) => void): unknown } | null;
  kill(signal?: NodeJS.Signals): boolean;
  on(ev: 'error', cb: (e: NodeJS.ErrnoException) => void): unknown;
  // close (không phải exit): stdout đã đọc hết
  on(ev: 'close', cb: (code: number | null, signal: NodeJS.Signals | null) => void): unknown;
}
export interface StartOpts {
  spawn?: (bin: string, args: string[]) => NativeProc;
  /** RSS (byte) của tiến trình pid, 0 nếu không đọc được */
  rssOf?: (pid: number) => Promise<number>;
  every?: number;
}

const psRss = (pid: number) => new Promise<number>(resolve => {
  execFile('ps', ['-o', 'rss=', '-p', String(pid)], (err, out) => resolve(err ? 0 : (Number(String(out).trim()) || 0) * 1024));
});
const tail = (s: string) => s.trim().split('\n').slice(-3).join(' | ');

/** Chạy binary trên một file WAV. done luôn resolve (không reject); kill() kết thúc tiến trình, done thành lỗi. */
export function startJob(job: DiarizeJob, { spawn = (bin, args) => cpSpawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] }), rssOf = psRss, every = 500 }: StartOpts = {}) {
  let child: NativeProc | null = null;
  let stdout = '', stderr = '', rss = 0, maxRss = 0, timer: NodeJS.Timeout | undefined;
  const done = new Promise<DiarizeReply>(resolve => {
    let settled = false;
    const end = (r: DiarizeReply) => { if (!settled) { settled = true; clearInterval(timer); resolve(r); } };
    try { child = spawn(job.bin, diarizeArgs(job)); } catch (e) { end({ ok: false, kind: 'missing', message: (e as Error).message }); return; }
    const sample = () => { if (child?.pid) rssOf(child.pid).then(b => { if (b) { rss = b; maxRss = Math.max(maxRss, b); } }, () => {}); };
    sample(); timer = setInterval(sample, every);
    child.stdout?.on('data', d => { stdout += d; });
    child.stderr?.on('data', d => { stderr += d; });
    child.on('error', e => end({ ok: false, kind: e.code === 'ENOENT' || e.code === 'EACCES' ? 'missing' : 'error', message: e.message }));
    child.on('close', (code, signal) => {
      if (code !== 0) { end({ ok: false, kind: 'error', message: `thoát ${signal || `mã ${code}`}${tail(stderr) ? `: ${tail(stderr)}` : ''}` }); return; }
      end({ ok: true, segments: parseSegments(stdout), rss, maxRss, seconds: parseDuration(stderr) });
    });
  });
  return { done, kill: () => { try { child?.kill(); } catch { /* đã thoát */ } } };
}
