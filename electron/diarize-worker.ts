import { execFile, spawn as cpSpawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { ownGroup } from './child-groups.js';

/* Tách người nói bằng binary C++ của sherpa-onnx (sherpa-onnx-offline-speaker-diarization), chạy thành tiến trình con như
   whisper-server. Không dùng addon sherpa-onnx-node: Electron (V8 memory cage) chặn external buffer mà addon tạo
   (napi_no_external_buffers_allowed, "External buffers are not allowed"), kể cả với ELECTRON_RUN_AS_NODE.
   Huỷ hay quá giờ: electron/diarize.ts gọi kill() để kết thúc tiến trình. */

// Khai ở đây (không import electron) để scripts/diarize-measure.mjs và scripts/fetch-diarize.mjs chạy được bằng node
export const SEGMENTATION_FILE = 'pyannote-segmentation-3-0.onnx';
export const EMBEDDING_FILE = '3dspeaker_speech_campplus_sv_en_voxceleb_16k.onnx';
/** Binary trong thư mục diarize (resources/diarize hay Contents/Resources/diarize), thư viện nó cần nằm cùng bin/
    (macOS: @executable_path, Linux: RUNPATH $ORIGIN của bản dựng sẵn, Windows: DLL cạnh .exe) */
export const binaryName = (platform: NodeJS.Platform = process.platform) => path.join('bin', `sherpa-onnx-offline-speaker-diarization${platform === 'win32' ? '.exe' : ''}`);
export const BINARY = binaryName();
export const DIARIZE_CONFIG = { threshold: 0.5, minOn: 0.3, minOff: 0.5, threads: 2 };

export interface DiarizeJob { wav: string; bin: string; segmentation: string; embedding: string; threshold: number; minOn: number; minOff: number; threads: number }
/** segments: [bắt đầu, kết thúc (giây), số thứ tự người nói]; rss, maxRss: byte, đo trên tiến trình tách (ps, mỗi nửa giây);
    maxRss lấy số lớn hơn giữa ps và rusage lúc thoát (macOS) */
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

/** RSS của tiến trình pid cộng các tiến trình con trực tiếp (binary chạy dưới /usr/bin/time) */
const psRss = (pid: number) => new Promise<number>(resolve => {
  // Windows không có ps: không đo RSS (log ghi 0 MB)
  if (process.platform === 'win32') { resolve(0); return; }
  execFile('/bin/ps', ['-A', '-o', 'pid=,ppid=,rss='], (err, out) => {
    if (err) { resolve(0); return; }
    let kb = 0;
    for (const l of String(out).split('\n')) { const [p, pp, r] = l.trim().split(/\s+/).map(Number); if (p === pid || pp === pid) kb += r || 0; }
    resolve(kb * 1024);
  });
});
const tail = (s: string) => s.trim().split('\n').slice(-3).join(' | ');

/* Audio ngắn xong trước lần lấy mẫu ps đầu tiên nên đỉnh RSS ra 0. Node không đọc được rusage của tiến trình con, nên trên
   macOS chạy binary dưới `/usr/bin/time -l`: lúc thoát nó in rusage ra stderr, ru_maxrss tính bằng byte. time không chuyển
   SIGTERM cho binary, nên tiến trình chạy thành nhóm riêng (detached) và kill() gửi tín hiệu cho cả nhóm. */
const TIME = '/usr/bin/time';
const TIMED = process.platform === 'darwin' && existsSync(TIME);
function nativeSpawn(bin: string, args: string[]): NativeProc {
  if (!TIMED) return cpSpawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
  const c = ownGroup(cpSpawn(TIME, ['-l', bin, ...args], { stdio: ['ignore', 'pipe', 'pipe'], detached: true }));
  return Object.assign(c, { kill: (signal: NodeJS.Signals = 'SIGTERM') => { try { process.kill(-c.pid!, signal); return true; } catch { return c.kill(signal); } } });
}
/** Tách phần rusage mà `time -l` in cuối stderr (từ dòng "… real … user … sys"); maxRss: byte, 0 nếu không có */
export function splitRusage(stderr: string) {
  const at = stderr.search(/^\s*[\d.]+ real\s+[\d.]+ user\s+[\d.]+ sys\s*$/m);
  if (at < 0) return { stderr, maxRss: 0 };
  const m = stderr.slice(at).match(/^\s*(\d+)\s+maximum resident set size/m);
  return { stderr: stderr.slice(0, at), maxRss: m ? Number(m[1]) : 0 };
}

/** Chạy binary trên một file WAV. done luôn resolve (không reject); kill() kết thúc tiến trình, done thành lỗi. */
export function startJob(job: DiarizeJob, { spawn = nativeSpawn, rssOf = psRss, every = 500 }: StartOpts = {}) {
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
      const u = splitRusage(stderr);
      if (code !== 0) { end({ ok: false, kind: 'error', message: `exited ${signal || `with code ${code}`}${tail(u.stderr) ? `: ${tail(u.stderr)}` : ''}` }); return; }
      end({ ok: true, segments: parseSegments(stdout), rss, maxRss: Math.max(maxRss, u.maxRss), seconds: parseDuration(u.stderr) });
    });
  });
  return { done, kill: () => { try { child?.kill(); } catch { /* đã thoát */ } } };
}
