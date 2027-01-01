import { mem, modalTitle, mountApp, toasts } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/* #224 + #223: lượt chép cả file đọc PCM theo luồng (tawny-helper decode ở tiến trình chính, hoặc WAV 16 kHz đọc thẳng),
   hiện tiến độ, ẩn hộp thì chạy nền, Huỷ là nút riêng. Cầu nối decode giả phục vụ PCM biết trước; server whisper giả trả lời
   khi test cho phép (release), để kiểm từng bước. */
const h = vi.hoisted(() => ({ desktop: true }));
vi.mock('../../src/config/platform', async orig => ({ ...(await orig<any>()), isDesktop: () => h.desktop }));
const db = vi.hoisted(() => new Map<string, Blob>());
// Gọi trước mỗi lần lưu file ghi âm (kiểm lượt chép cũ đã dừng trước khi file mới vào kho)
const onPut = vi.hoisted(() => ({ fn: null as null | ((id: string) => void) }));
vi.mock('../../src/data/audio-db', () => ({
  AudioDB: { put: async (id: string, b: Blob) => { onPut.fn?.(id); db.set(id, b); }, get: async (id: string) => db.get(id), del: async (id: string) => { db.delete(id); } },
}));

import { aiCfg } from '../../src/config/ai';
import { replaceState, state } from '../../src/core/state';
import { blankNote } from '../../src/data/query';
import { fresh } from '../../src/data/store';
import { closeModal, openModal } from '../../src/overlays/modal';
import { proc, procEnd } from '../../src/processing';
import { partText, wavBlob, whisperCancel, whisperProgressText, whisperRunning, whisperTranscribe } from '../../src/transcript/whisper';
import { importAudio } from '../../src/transcript/import';
import { dropAudio } from '../../src/recording/files';
import { onClick } from '../../src/events/click';
import { blobPcm, firstSpeechPcm, helperPcm, pcmWav, wav16kData } from '../../src/transcript/pcm';
import { firstSpeech } from '../../src/transcript/whisper-lang';
import { AUDIO_MAX_BYTES, importMaxBytes, STREAM_AUDIO_MAX_BYTES, STREAM_VIDEO_MAX_BYTES, VIDEO_MAX_BYTES } from '../../src/transcript/import-types';
import { tooBigText } from '../../src/transcript/import';
import { transcriptPaneHtml } from '../../src/screens/editor';

const RATE = 16000; const SECONDS = 95; const LEN = RATE * SECONDS;
// Im 0,5 giây ở 26, 55, 80 giây: đoạn [0,26), [26,55), [55,80), [80,95)
const quiet = (i: number) => (i >= 26 * RATE && i < 26.5 * RATE) || (i >= 55 * RATE && i < 55.5 * RATE) || (i >= 80 * RATE && i < 80.5 * RATE);
const f32 = Float32Array.from({ length: LEN }, (_, i) => (quiet(i) ? 0 : 0.3 * Math.sin(i / 5)));
// Như wavBytes() của renderer: âm nhân 32768, dương nhân 32767, bỏ phần lẻ (giống helper Swift)
const s16 = Int16Array.from(f32, s => Math.trunc(s < 0 ? s * 0x8000 : s * 0x7fff));
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const until = async (f: () => boolean, n = 1000) => { for (let i = 0; i < n && !f(); i++) await sleep(2); expect(f()).toBe(true); };

type Req = { bytes: Uint8Array; release: (r?: Response) => void };
let reqs: Req[] = [];
let auto = true;
let decodeCalls = 0;
let reply: () => Response;
const dec = { begun: 0, ended: [] as string[], written: 0, run: 0 };

function fakeBridge(mode: 'ok' | 'unsupported' | 'cancel' | 'error' = 'ok') {
  (window as any).tawny = {
    platform: 'darwin',
    decode: {
      available: true,
      begin: async () => `j${++dec.begun}`,
      write: async (_id: string, b: Uint8Array) => { dec.written += b.byteLength; return true; },
      run: async (_id: string, onProgress?: (s: number, d: number) => void) => { dec.run++; onProgress?.(SECONDS / 2, SECONDS); return mode === 'ok' ? { ok: true, samples: LEN, channels: 2 } : { ok: false, kind: mode }; },
      read: async (id: string, from: number, to: number) => { if (dec.ended.includes(id)) throw new Error('no job'); return new Uint8Array(s16.buffer.slice(from * 2, to * 2)); },
      end: async (id: string) => { dec.ended.push(id); return true; },
    },
  };
}

beforeEach(() => {
  mem.clear(); mountApp(); replaceState(fresh()); state.settings.onboarded = true; state.settings.language = 'vi'; db.clear(); h.desktop = true;
  reqs = []; auto = true; decodeCalls = 0; Object.assign(dec, { begun: 0, ended: [], written: 0, run: 0 });
  Object.assign(proc, { noteId: null, stage: '', detail: '', ctrl: null });
  aiCfg().stt.provider = 'local-stt';
  class AC { decodeAudioData() { decodeCalls++; return Promise.resolve({ sampleRate: RATE, numberOfChannels: 1, length: LEN, duration: SECONDS, getChannelData: () => f32 }); } close() { return Promise.resolve(); } }
  vi.stubGlobal('AudioContext', AC);
  if (!globalThis.CSS?.escape) vi.stubGlobal('CSS', { escape: (x: string) => x });
  reply = () => new Response(JSON.stringify({ language: 'vietnamese', segments: [{ start: 1, end: 3, text: ' Xin chào cả nhóm.' }] }), { status: 200 });
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
    const file = (init.body as FormData).get('file') as Blob;
    const bytes = new Uint8Array(await file.arrayBuffer());
    return new Promise<Response>((resolve, reject) => {
      const r: Req = { bytes, release: x => resolve(x || reply()) };
      init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
      reqs.push(r);
      if (auto) r.release();
    });
  }));
  fakeBridge();
});
// Test lỗi giữa chừng: trả lời mọi request còn treo, để lượt whisper (giữ whisperGate dùng chung) kết thúc trước test sau
afterEach(async () => { onPut.fn = null; auto = true; reqs.forEach(r => r.release()); await sleep(50); closeModal(true); delete (window as any).tawny; vi.unstubAllGlobals(); });

// File nhập giả mặc định 64 KB: PCM lấy từ cầu nối giả, không từ file. Chỉ test chép theo mẩu dùng file lớn hơn mẩu 8 MB
// (mỗi Blob lớn trong jsdom chiếm bộ nhớ worker: 20 MB mỗi test làm worker lên 1,3 GB, CI chậm cả file test khác)
function imported(mime = 'audio/mp4', name = 'hop.m4a', blob: Blob = new Blob([new Uint8Array(64 * 1024)], { type: mime })) {
  const n: any = blankNote('Họp dài'); n.audio = { id: 'a-' + n.id, mime, size: blob.size, duration: SECONDS, createdAt: 0, imported: true, name };
  n.tsource = 'whisper-pending'; n.transcript = [];
  state.notes.unshift(n); db.set(n.audio.id, blob); return n;
}
const wav16 = () => wavBlob(LEN, RATE, (i: number) => f32[i]);

describe('nguồn PCM theo luồng (#224)', () => {
  it('m4a trên desktop: giải mã bằng helper (không decodeAudioData trong renderer), chép theo mẩu ≤ 8 MB, xong thì bỏ file tạm', async () => {
    const n = imported('audio/mp4', 'hop.m4a', new Blob([new Uint8Array(9 * 1024 * 1024)], { type: 'audio/mp4' }));
    await whisperTranscribe(n.id, { confirmed: true, bg: true });
    expect(decodeCalls).toBe(0);
    expect(dec.written).toBe(9 * 1024 * 1024);
    expect(dec.ended).toEqual(['j1']);
    expect(n.tsource).toBe('whisper-local');
    expect(reqs.map(r => Math.round((r.bytes.length - 44) / 2 / RATE))).toEqual([26, 29, 25, 15]);
  });

  it('tương đương: cùng PCM, đường helper và đường cũ (decodeAudioData) gửi đúng các đoạn như nhau, từng byte', { timeout: 30_000 }, async () => {
    const a = imported(); await whisperTranscribe(a.id, { confirmed: true, bg: true });
    const viaHelper = reqs.map(r => r.bytes); reqs = [];
    fakeBridge('unsupported');
    const b = imported(); await whisperTranscribe(b.id, { confirmed: true, bg: true });
    expect(decodeCalls).toBe(1);
    // So bằng Buffer.equals: toEqual trên mảng byte lớn duyệt từng phần tử, tốn CPU
    expect(reqs.length).toBe(viaHelper.length);
    expect(reqs.every((r, i) => Buffer.from(r.bytes).equals(Buffer.from(viaHelper[i])))).toBe(true);
    expect(b.transcript).toEqual(a.transcript);
  });

  it('WAV 16 kHz mono (tiếng tách từ video): đọc thẳng, không helper, không giải mã', async () => {
    const n = imported('audio/wav', 'v.wav', wav16());
    await whisperTranscribe(n.id, { confirmed: true, bg: true });
    expect(decodeCalls).toBe(0); expect(dec.begun).toBe(0);
    expect(reqs).toHaveLength(4);
  });

  it('webm/ogg (ghi âm của app, AVFoundation không đọc) và file mic+system: giải mã trong renderer như trước', async () => {
    const w = imported('audio/webm', 'rec.webm'); await whisperTranscribe(w.id, { confirmed: true, bg: true });
    const m = imported(); m.audio.channels = 'mic+system'; await whisperTranscribe(m.id, { confirmed: true, bg: true });
    expect(dec.begun).toBe(0); expect(decodeCalls).toBe(2);
  });

  it('wav16kData: đi qua chunk LIST; từ chối stereo, 44,1 kHz, float, không phải RIFF', async () => {
    const list = new Uint8Array([...'RIFF'].map(c => c.charCodeAt(0)).concat([0, 0, 0, 0], [...'WAVE'].map(c => c.charCodeAt(0))));
    const fmt = (ch: number, rate: number, fmtTag = 1, bits = 16) => { const b = new DataView(new ArrayBuffer(24)); [...'fmt '].forEach((c, i) => b.setUint8(i, c.charCodeAt(0))); b.setUint32(4, 16, true); b.setUint16(8, fmtTag, true); b.setUint16(10, ch, true); b.setUint32(12, rate, true); b.setUint16(22, bits, true); return new Uint8Array(b.buffer); };
    const chunk = (id: string, body: Uint8Array) => { const b = new DataView(new ArrayBuffer(8)); [...id].forEach((c, i) => b.setUint8(i, c.charCodeAt(0))); b.setUint32(4, body.length, true); return [new Uint8Array(b.buffer), body]; };
    const pcm = new Uint8Array(200);
    const mk = (f: Uint8Array) => new Blob([list, ...chunk('LIST', new Uint8Array(7)), new Uint8Array(1), f, ...chunk('data', pcm)] as BlobPart[]);
    const ok = await wav16kData(mk(fmt(1, 16000)));
    expect(ok).toEqual({ offset: 12 + 8 + 7 + 1 + 24 + 8, bytes: 200 });
    expect(await wav16kData(mk(fmt(2, 16000)))).toBeNull();
    expect(await wav16kData(mk(fmt(1, 44100)))).toBeNull();
    expect(await wav16kData(mk(fmt(1, 16000, 3, 32)))).toBeNull();
    expect(await wav16kData(new Blob([new Uint8Array(100)]))).toBeNull();
  });

  it('firstSpeechPcm khớp firstSpeech; pcmWav ghép dần ra đúng WAV', async () => {
    const lead = Float32Array.from({ length: RATE * 3 }, (_, i) => (i < RATE * 1.234 ? 0 : 0.2));
    const w = wavBlob(lead.length, RATE, (i: number) => lead[i]);
    const p = blobPcm(w, (await wav16kData(w))!);
    expect(await firstSpeechPcm(p, 480 * 10)).toBe(firstSpeech(lead.length, i => lead[i], RATE));
    const again = await pcmWav(p);
    expect(new Uint8Array(await again.arrayBuffer())).toEqual(new Uint8Array(await w.arrayBuffer()));
  });

  it('helperPcm: huỷ lúc đang chép thì dừng chép, bỏ job, ném AbortError', async () => {
    const ctrl = new AbortController();
    const d = (window as any).tawny.decode; const write = d.write; d.write = async (id: string, b: Uint8Array) => { ctrl.abort(); return write(id, b); };
    await expect(helperPcm(new Blob([new Uint8Array(9 * 1024 * 1024)]), ctrl.signal)).rejects.toThrow(/abort/i);
    expect(dec.written).toBe(8 * 1024 * 1024);
    expect(dec.run).toBe(0);
    expect(dec.ended).toEqual(['j1']);
  });

  it('giới hạn cỡ: có helper thì âm thanh 2 GB, video 4 GB; webm/ogg và Mở bằng Finder giữ 500 MB / 1 GB, câu báo theo đúng giới hạn', () => {
    expect(importMaxBytes({ name: 'a.wav' }, true)).toBe(STREAM_AUDIO_MAX_BYTES);
    expect(importMaxBytes({ name: 'a.mp4' }, true)).toBe(STREAM_VIDEO_MAX_BYTES);
    expect(importMaxBytes({ name: 'a.webm' }, true)).toBe(AUDIO_MAX_BYTES);
    expect(importMaxBytes({ name: 'a.wav' })).toBe(AUDIO_MAX_BYTES);
    expect(importMaxBytes({ name: 'a.mov' })).toBe(VIDEO_MAX_BYTES);
    expect(tooBigText({ name: 'a.wav' }, true)).toContain('2 GB');
    expect(tooBigText({ name: 'a.mp4' }, true)).toContain('4 GB');
    expect(tooBigText({ name: 'a.wav' }, false)).toContain('500 MB');
    expect(tooBigText({ name: 'a.ogg' }, true)).toContain('500 MB');
  });
});

describe('tiến độ, chạy nền, huỷ riêng (#223)', () => {
  it('hộp hiện "Phần i/N · còn khoảng"; panel lời thoại hiện "Đang tạo lời thoại… i/N" thay vì "Chưa có lời thoại"', async () => {
    auto = false;
    const n = imported();
    const job = whisperTranscribe(n.id, { confirmed: true });
    await until(() => reqs.length === 1);
    expect(document.querySelector('#w-progress-text')!.textContent).toBe('Part 1 of 4');
    expect((document.querySelector('#w-progress') as HTMLElement).hidden).toBe(false);
    expect(whisperRunning(n.id)).toBe(true);
    // Panel phía sau: vẽ bằng hàm của màn ghi chú
    const pane = document.createElement('div'); pane.innerHTML = transcriptPaneHtml(n); document.body.appendChild(pane);
    expect(pane.textContent).not.toContain('No transcript yet');
    expect(pane.querySelector('[data-wprogress]')!.textContent).toBe('Creating transcript… 1/4');
    // Tiến độ chỉ vá chữ tại chỗ, không vẽ lại màn (vẽ lại xoá chữ đang gõ ở Ghi chú của tôi): cùng node, ô nhập bên cạnh giữ chữ
    const node = pane.querySelector('[data-wprogress]'); const typing = document.createElement('textarea'); typing.value = 'đang gõ'; pane.appendChild(typing);
    reqs[0].release();
    await until(() => reqs.length === 2);
    expect(document.querySelector('#w-progress-text')!.textContent).toMatch(/^Part 2 of 4 · (about \d+ min|less than 1 min) left$/);
    expect(pane.querySelector('[data-wprogress]')!.textContent).toBe('Creating transcript… 2/4');
    expect(pane.querySelector('[data-wprogress]')).toBe(node); expect(typing.isConnected && typing.value).toBe('đang gõ');
    auto = true; reqs[1].release();
    await job;
    expect(n.tsource).toBe('whisper-local');
  });

  it('partText: còn khoảng N phút, dưới 1 phút, chưa có đoạn nào xong thì chỉ có phần', () => {
    expect(partText(0, 141, null)).toBe('Part 1 of 141');
    expect(partText(36, 141, 4 * 60000)).toBe('Part 37 of 141 · about 4 min left');
    expect(partText(140, 141, 20000)).toBe('Part 141 of 141 · less than 1 min left');
  });

  it('chạy lượt thứ hai cho ghi chú đang chép: báo đang tạo, không chạy thêm', async () => {
    auto = false;
    const n = imported();
    const job = whisperTranscribe(n.id, { confirmed: true, bg: true });
    await until(() => reqs.length === 1);
    await whisperTranscribe(n.id, { confirmed: true });
    expect(toasts().join(' ')).toContain('This note is already creating a transcript.');
    auto = true; reqs[0].release(); await job;
    expect(dec.begun).toBe(1);
  });

  it('file ghi âm bị thay giữa chừng (nhập file khác vào ghi chú): không ghi lời thoại của file cũ', async () => {
    auto = false;
    const n = imported();
    const job = whisperTranscribe(n.id, { confirmed: true, bg: true });
    await until(() => reqs.length === 1);
    n.audio = { ...n.audio, id: 'a-moi' };
    auto = true; reqs[0].release(); await job;
    expect(n.transcript).toEqual([]);
    expect(n.tsource).toBe('whisper-pending');
  });

  it('việc khác giữ thanh xử lý (tóm tắt ghi chú khác): job nền không ghi đè chữ của thanh, xong không xoá thanh đó', async () => {
    auto = false;
    const n = imported();
    const job = whisperTranscribe(n.id, { confirmed: true, bg: true });
    await until(() => reqs.length === 1);
    const other = new AbortController();
    Object.assign(proc, { noteId: 'khac', stage: 'Đang tóm tắt', detail: 'Phần 1/2', ctrl: other });
    reqs[0].release();
    await until(() => reqs.length === 2);
    expect(proc.detail).toBe('Phần 1/2');
    auto = true; reqs[1].release(); await job;
    expect(proc.noteId).toBe('khac');
    expect(proc.ctrl).toBe(other);
    expect(n.tsource).toBe('whisper-local');
  });

  it('hai job: tiến độ của job nền không sửa hộp của job đang mở', async () => {
    auto = false;
    const a = imported(); const ja = whisperTranscribe(a.id, { confirmed: true });
    await until(() => reqs.length === 1);
    closeModal(); // A chạy nền
    const b = imported('audio/wav', 'b.wav', wavBlob(RATE * 70, RATE, (i: number) => f32[i])); const jb = whisperTranscribe(b.id, { confirmed: true });
    await until(() => !!document.querySelector('#w-progress-text')?.textContent);
    const before = document.querySelector('#w-progress-text')!.textContent;
    reqs[0].release(); // đoạn 1 của A xong: A cập nhật tiến độ (thanh xử lý), đoạn 1 của B tới lượt gửi
    await until(() => reqs.length >= 2);
    expect(proc.detail).toMatch(/^Part 2 of 4/);
    expect(document.querySelector('#w-progress-text')!.textContent).toBe(before);
    expect(proc.noteId).toBe(a.id);
    auto = true; reqs.forEach(r => r.release());
    await Promise.all([ja, jb]);
  });
});

/* Bảng {hộp, nền từ đầu, hộp → nền} × {xong, lỗi server, lỗi đọc, không có tiếng, Huỷ ở hộp, Huỷ ở thanh}.
   Mỗi ô: thanh xử lý trống khi kết thúc, lời thoại chỉ ghi khi xong, hộp người dùng đang gõ (chạy nền) còn nguyên chữ.
   Ô không có: Huỷ ở hộp khi chạy nền (không có hộp); Huỷ ở thanh khi đang mở hộp (thanh chỉ hiện khi chạy nền). */
type Mode = 'modal' | 'bg' | 'modal-bg';
type End = 'done' | 'server' | 'read' | 'empty' | 'cancel-modal' | 'cancel-bar';
const CELLS: [Mode, End][] = [];
for (const m of ['modal', 'bg', 'modal-bg'] as Mode[]) for (const e of ['done', 'server', 'read', 'empty', 'cancel-modal', 'cancel-bar'] as End[]) {
  if (e === 'cancel-modal' && m !== 'modal') continue;
  if (e === 'cancel-bar' && m === 'modal') continue;
  CELLS.push([m, e]);
}
describe('bảng kết thúc × cách chạy (#223)', () => {
  for (const [mode, end] of CELLS) {
    it(`${mode} × ${end}`, async () => {
      auto = false;
      const n = imported();
      if (end === 'empty') reply = () => new Response(JSON.stringify({ segments: [] }), { status: 200 });
      if (end === 'server') reply = () => new Response('boom', { status: 500 });
      const job = whisperTranscribe(n.id, { confirmed: true, bg: mode === 'bg' });
      await until(() => reqs.length === 1);
      if (mode === 'modal-bg') { closeModal(); expect(proc.noteId).toBe(n.id); expect(proc.ctrl).toBeTruthy(); }
      // Chạy nền: người dùng mở một hộp khác và gõ chữ
      const typing = mode !== 'modal';
      if (typing) { openModal({ title: 'Hộp của người dùng', body: '<input id="u-in">' }); (document.querySelector('#u-in') as HTMLInputElement).value = 'đang gõ dở'; }
      if (end === 'read') (window as any).tawny.decode.read = async () => { throw new Error('no job'); };
      // Huỷ ở hộp: không bật thanh xử lý (không chuyển sang chạy nền) dù chỉ một lúc
      if (end === 'cancel-modal') { (document.querySelector('#w-cancel') as HTMLElement).click(); closeModal(); expect(proc.noteId).toBeNull(); }
      if (end === 'cancel-bar') { proc.ctrl.abort(); }
      if (end !== 'cancel-modal' && end !== 'cancel-bar') { auto = true; reqs[0].release(); }
      await job;
      expect(proc.noteId).toBeNull();
      expect(dec.ended).toEqual(['j1']);
      expect(n.tsource).toBe(end === 'done' ? 'whisper-local' : 'whisper-pending');
      if (typing) {
        expect(modalTitle()).toBe('Hộp của người dùng');
        expect((document.querySelector('#u-in') as HTMLInputElement).value).toBe('đang gõ dở');
      } else if (end === 'server' || end === 'read') expect(modalTitle()).not.toBeNull();
      else expect(modalTitle()).toBeNull();
      if (end.startsWith('cancel')) expect(toasts().join(' ')).toContain('cancelled');
      if ((end === 'server' || end === 'read') && typing) expect(toasts().join(' ')).toContain('Họp dài');
      expect(whisperProgressText(n.id)).toBe('Creating transcript…');
    });
  }
});

/* Vòng sửa review: nhánh dự phòng không giải mã cả file lớn, helper bị dừng từ ngoài không quay về renderer (#224) */
describe('nhánh dự phòng của helper (#224, review)', () => {
  it('helper trả cancel (app tắt helper, người dùng chưa huỷ): báo không đọc được file, không giải mã cả file trong renderer', async () => {
    fakeBridge('cancel');
    const n = imported();
    await whisperTranscribe(n.id, { confirmed: true });
    expect(decodeCalls).toBe(0);
    expect(modalTitle()).toBe('Couldn’t read the audio file');
    expect(n.tsource).toBe('whisper-pending');
  });

  for (const kind of ['unsupported', 'error'] as const) {
    it(`helper trả ${kind} với file nhập > 500 MB: báo quá cỡ, không giải mã trong renderer`, async () => {
      fakeBridge(kind);
      const big = new Blob([new Uint8Array(1024)], { type: 'audio/mp4' }); Object.defineProperty(big, 'size', { value: 600 * 1024 * 1024 });
      const n = imported('audio/mp4', 'hop.m4a', big);
      await whisperTranscribe(n.id, { confirmed: true });
      expect(decodeCalls).toBe(0);
      expect(modalTitle()).toBe('Couldn’t read the audio file');
      // #281: câu cho người dùng, không nêu giới hạn kỹ thuật (500 MB) hay tên tawny-helper
      expect(document.querySelector('#modal-root')!.textContent).toContain('Tawny can’t read this file.');
      expect(document.querySelector('#modal-root')!.textContent).not.toMatch(/500 MB|tawny-helper/);
    });
  }

  it('helper trả unsupported với file nhỏ: vẫn giải mã trong renderer như trước, lời thoại xong', async () => {
    fakeBridge('unsupported');
    const n = imported();
    await whisperTranscribe(n.id, { confirmed: true });
    expect(decodeCalls).toBe(1);
    expect(n.tsource).toBe('whisper-local');
  });

  it('ghi âm trong app (không phải file nhập) lớn: giữ đường cũ, không chặn theo cỡ', async () => {
    fakeBridge('unsupported');
    const big = new Blob([new Uint8Array(1024)], { type: 'audio/mp4' }); Object.defineProperty(big, 'size', { value: 600 * 1024 * 1024 });
    const n = imported('audio/mp4', 'hop.m4a', big); delete n.audio.imported;
    await whisperTranscribe(n.id, { confirmed: true });
    expect(decodeCalls).toBe(1);
  });
});

describe('video: nhánh dự phòng của helper (#224, review)', () => {
  class FakeAudio { duration = 30; preload = ''; onloadedmetadata: any = null; onerror: any = null; set src(_v: string) { queueMicrotask(() => this.onloadedmetadata?.()); } }
  const video = (size: number) => { const f = new File([new Uint8Array(1024)], 'hop.mp4', { type: 'video/mp4' }); Object.defineProperty(f, 'size', { value: size }); return f; };
  it('helper không đọc được video > 1 GB: báo quá cỡ (1 GB), không giải mã trong renderer, không tạo ghi chú', async () => {
    vi.stubGlobal('Audio', FakeAudio); fakeBridge('unsupported');
    const before = state.notes.length;
    expect(await importAudio(video(1.5 * 1024 ** 3), { target: null })).toBeNull();
    expect(decodeCalls).toBe(0);
    expect(toasts().join(' ')).toContain('1 GB');
    expect(state.notes).toHaveLength(before);
  });
  it('helper bị dừng từ ngoài (cancel) khi tách tiếng video: báo không đọc được tiếng, không giải mã trong renderer', async () => {
    vi.stubGlobal('Audio', FakeAudio); fakeBridge('cancel');
    expect(await importAudio(video(10 * 1024 ** 2), { target: null })).toBeNull();
    expect(decodeCalls).toBe(0);
    expect(toasts().join(' ')).toContain('Could not read the sound from hop.mp4');
  });
});

/* Vòng sửa review: file ghi âm của ghi chú đổi khi lượt chép nền đang chạy (nhập file, ghi âm đè, xoá file) */
describe('file đổi khi đang chép nền (#223, review)', () => {
  it('ghi âm đè (Xem lại gọi whisperTranscribe với file mới): huỷ lượt cũ không báo, chép file mới, giữ then', async () => {
    auto = false;
    const n = imported();
    const old = whisperTranscribe(n.id, { confirmed: true, bg: true });
    await until(() => reqs.length === 1);
    // Như recording/review.ts: file mới thay vào ghi chú, rồi chạy lượt mới với then/drop của lượt ghi
    const blob = new Blob([new Uint8Array(1024 * 1024)], { type: 'audio/mp4' });
    db.set('a-moi', blob); n.audio = { ...n.audio, id: 'a-moi', size: blob.size };
    reply = () => new Response(JSON.stringify({ language: 'vietnamese', segments: [{ start: 1, end: 3, text: ' Bản ghi mới.' }] }), { status: 200 });
    auto = true;
    await whisperTranscribe(n.id, { confirmed: true, bg: true, then: 'none' });
    await old;
    expect(n.tsource).toBe('whisper-local');
    expect(n.transcript.map((l: any) => l[1])).toEqual(['Bản ghi mới.']);
    expect(toasts().join(' ')).not.toContain('already creating');
    expect(toasts().join(' ')).not.toContain('cancelled');
    expect(whisperRunning(n.id)).toBe(false);
  });

  it('xoá file ghi âm khi đang chép: lượt dừng ở đoạn kế, không gửi thêm đoạn nào', async () => {
    auto = false;
    const n = imported();
    const job = whisperTranscribe(n.id, { confirmed: true, bg: true });
    await until(() => reqs.length === 1);
    dropAudio(n);
    reqs[0].release();
    await job;
    expect(reqs).toHaveLength(1);
    expect(n.transcript).toEqual([]);
    expect(whisperRunning(n.id)).toBe(false);
    expect(proc.noteId).toBeNull();
  });

  it('nhập file khác vào ghi chú đang chép (import.ts): lượt cũ dừng hẳn trước khi file mới vào kho', async () => {
    class FakeAudio { duration = 30; preload = ''; onloadedmetadata: any = null; onerror: any = null; set src(_v: string) { queueMicrotask(() => this.onloadedmetadata?.()); } }
    vi.stubGlobal('Audio', FakeAudio);
    auto = false;
    const n = imported();
    const job = whisperTranscribe(n.id, { confirmed: true, bg: true });
    await until(() => reqs.length === 1);
    const atPut: boolean[] = []; onPut.fn = () => atPut.push(whisperRunning(n.id));
    const file = new File([new Uint8Array(4096)], 'moi.m4a', { type: 'audio/mp4' });
    void importAudio(file, { target: n.id });
    await until(() => !!document.querySelector('#modal-root [data-action="confirm-ok"]'));
    (document.querySelector('#modal-root [data-action="confirm-ok"]') as HTMLElement).click();
    await until(() => atPut.length === 1);
    expect(atPut).toEqual([false]);
    await job;
  });
  it('ghi chú có bản ghi mới đang chép trong lúc hỏi Thay file: file nhập sang ghi chú riêng, lượt chép đó chạy tiếp', async () => {
    vi.stubGlobal('Audio', class { duration = 30; preload = ''; onloadedmetadata: any = null; set src(_v: string) { queueMicrotask(() => this.onloadedmetadata?.()); } });
    auto = false; const n = imported(); void importAudio(new File([new Uint8Array(4096)], 'moi.m4a', { type: 'audio/mp4' }), { target: n.id });
    await until(() => !!document.querySelector('#modal-root [data-action="confirm-ok"]'));
    const fresh = imported().audio!; n.audio = fresh; const job = whisperTranscribe(n.id, { confirmed: true, bg: true }); await until(() => reqs.length === 1); const before = state.notes.length;
    (document.querySelector('#modal-root [data-action="confirm-ok"]') as HTMLElement).click(); await until(() => state.notes.length > before);
    await until(() => !!state.notes[0]!.audio); expect(state.notes[0]).toMatchObject({ title: 'moi', audio: { name: 'moi.m4a' } }); expect(n.audio).toBe(fresh); expect(whisperRunning(n.id)).toBe(true);
    auto = true; reqs.forEach(r => r.release()); await job;
  });
});

/* Vòng sửa review (ux): mỗi job nền có cách huỷ đúng job đó; thanh trống thì job đang chờ hiện ngay */
describe('hai job nền (#223, review)', () => {
  it('job không giữ thanh: báo đang chờ một lần; nút Huỷ ở panel huỷ đúng job đó; job giữ thanh chạy tiếp', async () => {
    auto = false;
    const a = imported(); const ja = whisperTranscribe(a.id, { confirmed: true, bg: true });
    await until(() => reqs.length === 1);
    const b = imported(); const jb = whisperTranscribe(b.id, { confirmed: true, bg: true });
    await until(() => whisperProgressText(b.id) !== 'Creating transcript…' || dec.begun === 2);
    await until(() => toasts().some(x => x.includes('is being created in the background')));
    expect(toasts().filter(x => x.includes('is being created in the background'))).toHaveLength(1);
    expect(proc.noteId).toBe(a.id);
    const pane = document.createElement('div'); pane.innerHTML = transcriptPaneHtml(b); document.body.appendChild(pane);
    const btn = pane.querySelector<HTMLElement>(`[data-action="whisper-cancel"][data-note="${b.id}"]`)!;
    expect(btn).toBeTruthy();
    document.addEventListener('click', onClick);
    try { btn.click(); await jb; } finally { document.removeEventListener('click', onClick); }
    expect(whisperRunning(b.id)).toBe(false);
    expect(toasts().join(' ')).toContain('cancelled');
    expect(whisperRunning(a.id)).toBe(true);
    expect(proc.noteId).toBe(a.id);
    auto = true; reqs.forEach(r => r.release()); await ja;
    expect(a.tsource).toBe('whisper-local');
    expect(b.tsource).toBe('whisper-pending');
  });

  it('Huỷ trên thanh huỷ job đang hiện; job đang chờ giành thanh trong 1 giây, không đợi đoạn kế', async () => {
    auto = false;
    const a = imported(); const ja = whisperTranscribe(a.id, { confirmed: true, bg: true });
    await until(() => reqs.length === 1);
    const b = imported(); const jb = whisperTranscribe(b.id, { confirmed: true, bg: true });
    // B đã chia đoạn và báo tiến độ (lúc đó thanh bận): sau đây B không còn tick nào cho tới khi đoạn đầu có trả lời
    await until(() => whisperProgressText(b.id) === 'Creating transcript… 1/4');
    expect(proc.noteId).toBe(a.id);
    // Như nút Huỷ của thanh (events/click.ts 'proc-cancel'): huỷ việc đang hiện rồi xoá thanh
    proc.ctrl.abort(); procEnd();
    await ja;
    expect(a.tsource).toBe('whisper-pending');
    // Đoạn của B chưa có trả lời (không có tick mới): thanh vẫn chuyển sang B nhờ đồng hồ 1 giây
    await until(() => proc.noteId === b.id, 700);
    expect(whisperProgressText(b.id)).toBe('Creating transcript… 1/4');
    expect(proc.ctrl).toBeTruthy();
    auto = true; reqs.forEach(r => r.release()); await jb;
    expect(b.tsource).toBe('whisper-local');
    expect(proc.noteId).toBeNull();
  });

  it('whisperCancel mặc định không báo "Đã huỷ" (huỷ vì file đổi); nút Huỷ thì báo', async () => {
    auto = false;
    const n = imported(); const job = whisperTranscribe(n.id, { confirmed: true, bg: true });
    await until(() => reqs.length === 1);
    await whisperCancel(n.id); await job;
    expect(toasts().join(' ')).not.toContain('cancelled');
  });
});
