import path from 'node:path';
import { app, ipcMain } from 'electron';
import { findDiarizer, logDiarize, runDiarize, type DiarizeRun } from './diarize.js';
import { DIARIZE_CONFIG, EMBEDDING_FILE } from './diarize-worker.js';
import { embedBinaryName, soloRanges, startEmbed, type Range, type Segment, type Voice } from './voice-embed.js';
import { VoiceStore, type VoiceChange } from './voice-store.js';

/* Nhận giọng người đã đặt tên (#154, mặc định tắt). Hồ sơ và cách khớp ở voice-store.ts, tính embedding ở voice-embed.ts.
   Renderer (src/transcript/voices.ts) chỉ gửi tên người dùng đặt và nhận tên gợi ý; embedding không ra khỏi tiến trình chính:
   không vào IPC, log, file sao lưu hay yêu cầu mạng. */

let store: VoiceStore | null = null;
type Diarizer = NonNullable<ReturnType<typeof findDiarizer>>;
const jobOf = (d: Diarizer, wav: string) => ({ bin: path.join(path.dirname(d.bin), path.basename(embedBinaryName())), embedding: d.embedding, wav, threads: DIARIZE_CONFIG.threads });
/** Nghe từng người, đưa kết quả cho keep. Lỗi thì ghi log rồi thôi: tách người nói vẫn có kết quả. */
function listen<K>(d: Diarizer, wav: string, people: Map<K, Range[]>, keep: (voices: Map<K, Voice>) => void): DiarizeRun {
  const t0 = Date.now(); const job = startEmbed(jobOf(d, wav), people);
  return { kill: job.kill, done: job.done.then(r => {
    if ('message' in r) { logDiarize(`voices: ${r.message}`); return { ok: false, kind: 'error', message: r.message }; }
    keep(r.voices); logDiarize(`voices: ${r.voices.size} of ${people.size} speakers heard in ${Math.round((Date.now() - t0) / 1000)} s`);
    return { ok: true, segments: [], rss: 0, maxRss: 0, seconds: 0 };
  }) };
}

/** Chạy ngay sau khi tách xong, trên cùng file WAV tạm (electron/diarize.ts giữ file tới khi việc này xong). Công tắc tắt thì không làm gì. */
export function hearSpeakers(run: string, wav: string, segments: Segment[], d: Diarizer): Promise<DiarizeRun | null> {
  const s = store; if (!s) return Promise.resolve(null);
  const gen = s.gen;
  return s.isOn().then(on => (on ? listen(d, wav, new Map([...new Set(segments.map(x => x[2]))].map(k => [k, soloRanges(segments, k)])), v => s.hear(run, v, gen)) : null));
}

/** Xoá toàn bộ (electron/main.ts tawny:wipe) */
export function eraseVoices(): Promise<void> { return store ? store.erase() : Promise.resolve(); }

const isText = (x: unknown): x is string => typeof x === 'string' && x.length > 0 && x.length <= 200;
/** Lượt tách của ghi chú (note.split); ghi chú cũ không có */
const splitOf = (x: unknown) => (isText(x) ? x : '');
const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const isRange = (x: unknown): x is Range => Array.isArray(x) && x.length === 2 && x.every(Number.isFinite) && x[0] >= 0 && x[1] > x[0];
function changesOf(x: unknown): VoiceChange[] {
  return (Array.isArray(x) ? x : []).filter(c => isObj(c) && isText(c.id)).map(c => ({ id: c.id, ...(isText(c.to) ? { to: c.to } : {}), ...(c.back === true ? { back: true } : {}), ...(c.redo === true ? { redo: true } : {}), ...(c.keep === true ? { keep: true } : {}), ...(c.heard === true ? { heard: true } : {}), name: isText(c.name) ? c.name : null }));
}

export function setupVoices(isAppUrl: (url: string) => boolean) {
  const s = store = new VoiceStore(path.join(app.getPath('userData'), 'voices.json'), EMBEDDING_FILE);
  let last = 0;
  const ops: Record<string, (sender: number, ...a: unknown[]) => Promise<unknown>> = {
    state: () => s.state(),
    enable: async (_w, on) => { await (on === true ? s.enable() : s.erase()); return s.state(); },
    remove: async (_w, id) => { if (isText(id)) await s.remove(id); return s.state(); },
    clear: async () => { await s.clear(); return s.state(); },
    bind: async (w, run, note, speakers, taken, split, named) => (isText(note) && isObj(speakers)
      ? s.bind(`${w}:${run}`, note, Object.fromEntries(Object.entries(speakers).filter((x): x is [string, number] => Number.isInteger(x[1]))), Array.isArray(taken) ? taken.filter(isText) : [], splitOf(split), isObj(named) ? Object.fromEntries(Object.entries(named).filter((x): x is [string, string] => typeof x[1] === 'string')) : undefined) : null),
    set: async (_w, note, changes, split) => (isText(note) ? s.set(note, changesOf(changes), splitOf(split)) : { need: [] }),
    // Tính lại từ file ghi âm: wav là kênh máy, people là giờ các dòng của từng người. Chạy như một việc tách người nói: cùng file tạm, hạn giờ, chỗ dừng
    listen: async (w, note, wav, seconds, people, split) => {
      if (!isText(note) || !(wav instanceof Uint8Array) || !wav.length || !isObj(people) || !await s.isOn()) return false;
      const gen = s.gen; const d = findDiarizer(); if (!d) return false;
      const who = new Map(Object.entries(people).filter(([k]) => s.wanted(note, k, splitOf(split))).map(([k, v]) => [k, (Array.isArray(v) ? v : []).filter(isRange)]));
      if (!who.size) return false; // mẫu đã bị xoá trong lúc chờ
      const r = await runDiarize(`${w}:voices-${++last}`, wav, Number(seconds) || 0, { diarizer: d, quiet: true, start: job => listen(d, job.wav, who, v => s.add(note, v, gen, splitOf(split))) });
      return r.ok;
    },
  };
  ipcMain.handle('tawny:voices', (e, op: unknown, ...args: unknown[]) => {
    if (!isAppUrl(e.senderFrame?.url || '')) throw new Error('Not allowed');
    if (typeof op !== 'string' || !Object.hasOwn(ops, op)) throw new Error('Unknown operation');
    return ops[op](e.sender.id, ...args);
  });
  app.on('render-process-gone', (_e, wc) => s.dropHeard(`${wc.id}:`));
}
