import { mem, modalTitle, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/* #61: lượt chép cả file trên desktop chia thành đoạn ≤ 30 giây; đoạn của lời thoại trực tiếp được gửi trước các đoạn file còn lại.
   Server giả xử lý lần lượt như whisper-server thật (một request một lúc), mỗi request tốn MS_PER_S mili giây cho mỗi giây âm thanh. */
const h = vi.hoisted(() => ({ desktop: true }));
vi.mock('../../src/config/platform', async orig => ({ ...(await orig<any>()), isDesktop: () => h.desktop }));
const db = vi.hoisted(() => new Map<string, Blob>());
vi.mock('../../src/data/audio-db', () => ({
  AudioDB: { put: async (id: string, b: Blob) => { db.set(id, b); }, get: async (id: string) => db.get(id), del: async (id: string) => { db.delete(id); } },
}));

import { aiCfg } from '../../src/config/ai';
import { replaceState, state } from '../../src/core/state';
import { blankNote } from '../../src/data/query';
import { fresh } from '../../src/data/store';
import { t } from '../../src/i18n';
import { proc } from '../../src/processing';
import { wavBlob, whisperBusy, whisperSegment, whisperTranscribe } from '../../src/transcript/whisper';
import { whisperGate } from '../../src/transcript/whisper-gate';

const RATE = 16000; const SECONDS = 95; const LEN = RATE * SECONDS;
// Im 0,5 giây ở 26 và 55 giây để chỗ cắt đoán được: đoạn [0, 26), [26, 55), [55, 80)…, đoạn cuối tới 95
const quiet = (i: number) => (i >= 26 * RATE && i < 26.5 * RATE) || (i >= 55 * RATE && i < 55.5 * RATE) || (i >= 80 * RATE && i < 80.5 * RATE);
const pcm = Float32Array.from({ length: LEN }, (_, i) => (quiet(i) ? 0 : 0.3 * Math.sin(i / 5)));
const MS_PER_S = 4;
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

type Call = { kind: 'file' | 'live'; seconds: number; language: string; arrived: number; done?: number; busy: boolean };
let calls: Call[] = [];
let chain: Promise<unknown> = Promise.resolve();
let reply: (c: Call, i: number) => Response | Promise<Response>;

beforeEach(() => {
  mem.clear(); mountApp(); replaceState(fresh()); state.settings.onboarded = true; state.settings.language = 'vi'; db.clear(); calls = []; chain = Promise.resolve(); h.desktop = true;
  aiCfg().stt.provider = 'local-stt';
  class AC { decodeAudioData() { return Promise.resolve({ sampleRate: RATE, numberOfChannels: 1, length: LEN, duration: SECONDS, getChannelData: () => pcm }); } close() { return Promise.resolve(); } }
  vi.stubGlobal('AudioContext', AC);
  if (!globalThis.CSS?.escape) vi.stubGlobal('CSS', { escape: (x: string) => x });
  reply = c => new Response(JSON.stringify({ language: c.language === 'en' ? 'english' : 'vietnamese', segments: [{ start: 1, end: 3, text: ` Câu ${calls.indexOf(c)} một nhé.` }, { start: 4, end: 6, text: ` Câu ${calls.indexOf(c)} hai nhé.` }] }), { status: 200 });
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
    const f = init.body as FormData; const file = f.get('file') as Blob; const seconds = (file.size - 44) / 2 / RATE;
    const c: Call = { kind: seconds < 10 ? 'live' : 'file', seconds, language: String(f.get('language')), arrived: performance.now(), busy: whisperBusy() };
    calls.push(c); const i = calls.length - 1;
    // Lần lượt như whisper-server: request sau chờ request trước xong
    const run = chain.then(async () => { if (init.signal?.aborted) throw new DOMException('aborted', 'AbortError'); await sleep(seconds * MS_PER_S); c.done = performance.now(); return reply(c, i); });
    chain = run.catch(() => {});
    return run;
  }));
});
afterEach(() => { vi.unstubAllGlobals(); });

function recorded() {
  const n: any = blankNote('Họp dài'); n.audio = { id: 'a-1', mime: 'audio/webm', size: 10, duration: SECONDS, createdAt: 0 }; n.tsource = 'whisper-pending'; n.whisperQueue = { at: 1 };
  state.notes.unshift(n); db.set('a-1', new Blob(['x'])); return n;
}
const liveWav = () => wavBlob(2 * RATE, RATE, (i: number) => 0.3 * Math.sin(i / 3));
const until = async (f: () => boolean) => { for (let i = 0; i < 500 && !f(); i++) await sleep(2); expect(f()).toBe(true); };

describe('lượt chép cả file trên desktop: chia đoạn, nhường đoạn live', () => {
  it('đoạn live gửi khi job đang chạy: chờ nhiều nhất hết một đoạn file, không phải cả file', async () => {
    // Đo khi không có job khác
    const a0 = performance.now(); await whisperSegment(liveWav()); const alone = performance.now() - a0;
    calls = [];
    const n = recorded();
    const job = whisperTranscribe(n.id, { confirmed: true, bg: true });
    await until(() => calls.some(c => c.kind === 'file'));
    const t0 = performance.now(); await whisperSegment(liveWav()); const withJob = performance.now() - t0;
    await job;
    // Một đoạn file dài nhất 30 giây (120 ms ở server giả); cả file 95 giây là 380 ms
    expect(withJob).toBeLessThan(alone + 30 * MS_PER_S + 60);
    const live = calls.findIndex(c => c.kind === 'live');
    // Đoạn live được server làm ngay sau đoạn file đầu, trước các đoạn file còn lại
    expect(live).toBe(1);
    expect(calls.filter(c => c.kind === 'file').map(c => Math.round(c.seconds))).toEqual([26, 29, 25, 15]);
    // Lời thoại gộp: đủ 2 dòng mỗi đoạn, mốc cộng đầu đoạn, tăng dần
    // (cắt ở khung im cuối cùng của khoảng im, nên đầu đoạn lệch tới 0,5 giây sau 26, 55, 80)
    expect(n.transcript.map((l: any) => Math.floor(l[2]))).toEqual([1, 4, 27, 30, 56, 59, 81, 84]);
    expect(n.tsource).toBe('whisper-local'); expect(n.whisperQueue).toBeUndefined();
    expect(whisperBusy()).toBe(false); expect(whisperGate.busy).toBe(false);
  });

  it('whisperBusy() đúng suốt job, cả lúc giữa hai đoạn (#56 chặn đổi model)', async () => {
    const n = recorded(); const between: boolean[] = [];
    reply = (c, i) => { queueMicrotask(() => between.push(whisperBusy())); return new Response(JSON.stringify({ segments: [{ start: 0, end: 1, text: ` Đoạn ${i} nhé bạn.` }] }), { status: 200 }); };
    await whisperTranscribe(n.id, { confirmed: true, bg: true });
    expect(calls.length).toBe(4);
    expect(calls.every(c => c.busy)).toBe(true); expect(between).toEqual([true, true, true, true]);
    expect(whisperBusy()).toBe(false);
  });

  it('Huỷ lúc đang chép đoạn 2: không gửi đoạn sau, không ghi lời thoại, nhả lượt', async () => {
    const n = recorded(); const before = n.transcript;
    const orig = reply; reply = (c, i) => { if (i === 1) { proc.ctrl!.abort(); throw new DOMException('aborted', 'AbortError'); } return orig(c, i); };
    await whisperTranscribe(n.id, { confirmed: true, bg: true });
    expect(calls.length).toBe(2);
    expect(n.transcript).toBe(before); expect(n.tsource).toBe('whisper-pending'); expect(n.whisperQueue).toBeTruthy();
    expect(whisperBusy()).toBe(false); expect(whisperGate.busy).toBe(false);
  });

  it('Huỷ lúc đoạn file đang chờ lượt sau đoạn live: rời hàng, đoạn live vẫn xong', async () => {
    const n = recorded();
    const job = whisperTranscribe(n.id, { confirmed: true, bg: true });
    await until(() => calls.length === 1);
    const live = whisperSegment(liveWav());
    await until(() => calls.length === 2);
    // Đoạn file 2 đang chờ lượt (đoạn live giữ lượt): huỷ
    proc.ctrl!.abort();
    await expect(live).resolves.toBeTruthy();
    await job;
    expect(calls.map(c => c.kind)).toEqual(['file', 'live']);
    expect(n.transcript.length).toBe(0); expect(whisperGate.busy).toBe(false); expect(whisperBusy()).toBe(false);
  });

  it.each([
    ['HTTP 500', () => new Response('model crashed', { status: 500 }), () => t('transcript.whisper.serverErrTitle')],
    ['server chết (lỗi mạng)', () => { throw new TypeError('Failed to fetch'); }, () => t('transcript.whisper.connectTitle')],
  ])('đoạn 2 lỗi (%s): hộp lỗi như cũ, không ghi lời thoại dở, giữ hàng chờ', async (_name, bad, title) => {
    const n = recorded();
    const orig = reply; reply = (c, i) => (i === 1 ? bad() : orig(c, i));
    await whisperTranscribe(n.id, { confirmed: true, bg: true });
    expect(calls.length).toBe(2);
    expect(modalTitle()).toBe(title());
    expect(n.transcript.length).toBe(0); expect(n.whisperQueue).toBeTruthy();
    expect(whisperBusy()).toBe(false); expect(whisperGate.busy).toBe(false);
  });

  it.each([
    ['zh', ['auto', 'vi', 'vi']], ['english', ['en', 'en', 'en']],
  ])('dò ngôn ngữ lỗi, đoạn 1 báo %s: đoạn sau gửi %j (chỉ khoá theo vi/en đầu tiên), ghi chú không bị khoá ngôn ngữ', async (got, next) => {
    state.settings.language = 'auto';
    const n = recorded();
    reply = (c, i) => (c.seconds === 30 && i === 0 ? new Response('bad', { status: 500 }) : new Response(JSON.stringify({ language: i === 1 ? got : 'vietnamese', segments: [{ start: 0, end: 1, text: ` Đoạn ${i} nhé bạn.` }] }), { status: 200 }));
    await whisperTranscribe(n.id, { confirmed: true, bg: true });
    // calls[0] là request dò (30 giây từ chỗ có tiếng), rồi 4 đoạn; đoạn 2 trở đi server báo vietnamese
    expect(calls.map(c => c.language)).toEqual(['auto', 'auto', ...next]);
    expect(n.whisper.auto).toBeUndefined();
  });

  it('bản web: một request cả file như trước', async () => {
    h.desktop = false;
    const n = recorded();
    await whisperTranscribe(n.id, { confirmed: true, bg: true });
    expect(calls.map(c => Math.round(c.seconds))).toEqual([SECONDS]);
    expect(n.transcript.map((l: any) => l[2])).toEqual([1, 4]);
  });

  it('xem trước khi job file đang chạy: bỏ lượt, không gửi request', async () => {
    const n = recorded();
    const job = whisperTranscribe(n.id, { confirmed: true, bg: true });
    await until(() => calls.length === 1);
    expect(await whisperSegment(liveWav(), undefined, 'preview')).toBeNull();
    await job;
    expect(calls.every(c => c.kind === 'file')).toBe(true);
    // Rảnh thì xem trước chạy
    expect(await whisperSegment(liveWav(), undefined, 'preview')).toBeTruthy();
  });
});
