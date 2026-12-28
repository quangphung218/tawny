import { spawn as cpSpawn } from 'node:child_process';
import path from 'node:path';

/* Embedding giọng nói của từng người trong một file WAV (#154), tính bằng voice-embed (native/voice-embed/voice-embed.c): chương
   trình nhỏ gọi C API của đúng bản sherpa-onnx dùng để tách người nói, chạy thành tiến trình con. Không import electron:
   scripts/voices-measure.mjs chạy cùng các hàm này bằng node.
   Embedding là dữ liệu sinh trắc: không ghi vào log, không đưa vào câu lỗi. */

/** Binary nằm cạnh binary tách người nói (scripts/fetch-diarize.mjs đặt vào) */
export const embedBinaryName = (platform: NodeJS.Platform = process.platform) => path.join('bin', `voice-embed${platform === 'win32' ? '.exe' : ''}`);

export type Range = [start: number, end: number];
export type Segment = [start: number, end: number, speaker: number];
/** Giọng của một người trong một cuộc họp: vector dài 1 và số giây lời nói đã nghe */
export interface Voice { embedding: number[]; seconds: number }

/** Mỗi khúc đưa vào model dài 2–10 giây; mỗi người nghe nhiều nhất 60 giây (thêm nữa vector gần như không đổi) */
export const PIECE_MIN = 2, PIECE_MAX = 10, VOICE_MAX = 60;
/** Ít lời hơn chừng này thì không nhận giọng và không lưu mẫu (đo bằng scripts/voices-measure.mjs) */
export const VOICE_MIN = 6;

/** Bỏ phần có người khác nói cùng lúc: hai giọng trộn nhau cho vector không của ai */
export function soloRanges(segments: Segment[], speaker: number): Range[] {
  const others = segments.filter(s => s[2] !== speaker).sort((a, b) => a[0] - b[0]);
  return segments.filter(s => s[2] === speaker).flatMap(([start, end]) => {
    const out: Range[] = []; let from = start;
    for (const [s, e] of others) {
      if (e <= from || s >= end) continue;
      if (s > from) out.push([from, s]);
      from = Math.max(from, e);
    }
    if (from < end) out.push([from, end]);
    return out;
  });
}
/** Các khúc để nghe của một người: khúc dài trước, cắt còn PIECE_MAX, dừng khi đủ VOICE_MAX giây */
export function pickPieces(ranges: Range[]): Range[] {
  const cut = ranges.flatMap(([s, e]) => {
    const n = Math.max(1, Math.ceil((e - s) / PIECE_MAX)); const d = (e - s) / n;
    return Array.from({ length: n }, (_, i): Range => [s + i * d, s + (i + 1) * d]);
  }).filter(([s, e]) => e - s >= PIECE_MIN).sort((a, b) => (b[1] - b[0]) - (a[1] - a[0]) || a[0] - b[0]);
  const out: Range[] = []; let sum = 0;
  for (const r of cut) { if (sum >= VOICE_MAX) break; out.push(r); sum += r[1] - r[0]; }
  return out;
}

export function normalize(v: number[]): number[] {
  const len = Math.hypot(...v);
  return len > 0 ? v.map(x => x / len) : v;
}
export const cosine = (a: number[], b: number[]) => (a.length === b.length ? a.reduce((s, x, i) => s + x * b[i], 0) : 0);
/** Trung bình của các vector dài 1, tính theo trọng số, rồi đưa về dài 1 */
export function meanVoice(list: { embedding: number[]; seconds: number }[]): number[] {
  const out = new Array<number>(list[0]?.embedding.length || 0).fill(0);
  for (const { embedding, seconds } of list) embedding.forEach((x, i) => { out[i] += x * seconds; });
  return normalize(out);
}

/** Đọc stdout của voice-embed: mỗi dòng ứng với một khúc theo đúng thứ tự gửi; null khi khúc đó không có vector */
export function parseEmbeddings(stdout: string): (number[] | null)[] {
  return stdout.split('\n').filter(l => l.trim()).map(l => {
    const v = l.trim().split(/\s+/).slice(2).map(Number);
    return v.length && v.every(Number.isFinite) && v.some(x => x !== 0) ? normalize(v) : null;
  });
}

export interface EmbedJob { bin: string; embedding: string; wav: string; threads: number }
interface EmbedProc {
  stdin: { end(s: string): unknown; on(ev: 'error', cb: () => void): unknown } | null;
  stdout: { on(ev: 'data', cb: (d: Buffer | string) => void): unknown } | null;
  stderr: { on(ev: 'data', cb: (d: Buffer | string) => void): unknown } | null;
  kill(): boolean;
  on(ev: 'error', cb: (e: Error) => void): unknown;
  on(ev: 'close', cb: (code: number | null, signal: NodeJS.Signals | null) => void): unknown;
}
export type EmbedReply<K> = { ok: true; voices: Map<K, Voice> } | { ok: false; message: string };

/** Nghe từng người trong file WAV. done luôn resolve; kill() kết thúc tiến trình. Người có dưới VOICE_MIN giây lời nói thì không có trong kết quả. */
export function startEmbed<K>(job: EmbedJob, people: Map<K, Range[]>, spawn: (bin: string, args: string[]) => EmbedProc = (bin, args) => cpSpawn(bin, args, { stdio: ['pipe', 'pipe', 'pipe'] })) {
  const pieces = [...people].flatMap(([who, ranges]) => {
    const p = pickPieces(ranges);
    return p.reduce((s, [a, b]) => s + b - a, 0) >= VOICE_MIN ? p.map(range => ({ who, range })) : [];
  });
  let child: EmbedProc | null = null;
  const done = new Promise<EmbedReply<K>>(resolve => {
    if (!pieces.length) { resolve({ ok: true, voices: new Map() }); return; }
    let stdout = '', stderr = '';
    try { child = spawn(job.bin, [job.embedding, job.wav, String(job.threads)]); } catch (e) { resolve({ ok: false, message: (e as Error).message }); return; }
    child.stdout?.on('data', d => { stdout += d; });
    child.stderr?.on('data', d => { stderr += d; });
    child.on('error', e => resolve({ ok: false, message: e.message }));
    child.on('close', (code, signal) => {
      if (code !== 0) { resolve({ ok: false, message: `exited ${signal || `with code ${code}`}: ${stderr.trim().split('\n').slice(-2).join(' | ')}` }); return; }
      const got = parseEmbeddings(stdout);
      if (got.length !== pieces.length) { resolve({ ok: false, message: `${got.length} results for ${pieces.length} ranges` }); return; }
      const parts = new Map<K, Voice[]>();
      pieces.forEach(({ who, range }, i) => { const v = got[i]; if (v) parts.set(who, [...(parts.get(who) || []), { embedding: v, seconds: range[1] - range[0] }]); });
      const voices = new Map<K, Voice>();
      for (const [who, list] of parts) voices.set(who, { embedding: meanVoice(list), seconds: list.reduce((s, p) => s + p.seconds, 0) });
      resolve({ ok: true, voices });
    });
    // Tiến trình thoát sớm (thiếu model) thì ghi stdin báo EPIPE: close đã báo lỗi
    child.stdin?.on('error', () => {});
    child.stdin?.end(pieces.map(({ range: [s, e] }) => `${s.toFixed(3)} ${e.toFixed(3)}\n`).join(''));
  });
  return { done, kill: () => { try { child?.kill(); } catch { /* đã thoát */ } } };
}
