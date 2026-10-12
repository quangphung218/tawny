import { recCfg } from '../config/recording';
import { toast } from '../core/toast';
import { AudioDB } from '../data/audio-db';
import { noteById } from '../data/query';
import { save } from '../data/save';
import type { Note, TranscriptLine } from '../data/types';
import { bridge, type DiarizeKind, type DiarizeResult } from '../platform/bridge';
import { procEnd, procSet, procStart } from '../processing';
import { render } from '../router';
import { OTHER_NAME, OTHER_SPEAKER } from './channels';
import { wavBlob } from './whisper';

/* ---------- Tách nhiều người bên kia (tuỳ chọn Tách người nói, chỉ bản desktop) ----------
   Chạy sau whisper.cpp và sau phần Tôi / Người bên kia theo kênh (transcript/channels.ts), không song song với whisper.
   sherpa-onnx (electron/diarize.ts) nghe riêng kênh máy; chỉ các đoạn của người bên kia được chia lại thành spk2..spkN.
   Lỗi hay huỷ thì giữ nguyên kết quả theo kênh. */

export type DiarizeSegment = [start: number, end: number, speaker: number];

const FAIL: Record<Exclude<DiarizeKind, 'cancel'>, string> = {
  missing: 'Bản Cú Nốt này chưa có bộ tách người nói. Lời thoại vẫn chia Tôi và Người bên kia.',
  timeout: 'Tách người nói chạy quá lâu nên đã dừng. Lời thoại vẫn chia Tôi và Người bên kia.',
  error: 'Không tách được người nói. Lời thoại vẫn chia Tôi và Người bên kia.',
};

/** Bật Tách người nói, file ghi cả micro và máy, app có bộ tách, và lời thoại có đoạn của người bên kia */
export function shouldDiarize(n: Note) {
  return !!recCfg().diarizeLocal && n.audio?.channels === 'mic+system' && !!bridge()?.diarize && n.transcript.some(l => l[0] === OTHER_SPEAKER);
}

/** Đoạn của người bên kia nhận người nói có tổng thời gian chồng lấn lớn nhất. Đoạn thứ i kéo dài tới đầu đoạn sau
    (ít nhất 1 giây vì mốc đã làm tròn), đoạn cuối tới hết file. Người nói gặp trước thành spk2, rồi spk3…; không chồng lấn ai thì giữ spk2. */
export function assignSpeakers(lines: TranscriptLine[], segs: DiarizeSegment[], duration: number): TranscriptLine[] {
  const ids = new Map<number, string>();
  return lines.map((l, i) => {
    if (l[0] !== OTHER_SPEAKER) return l;
    const from = l[2] || 0; const next = i + 1 < lines.length ? lines[i + 1][2] || 0 : duration; const to = Math.max(from + 1, next);
    const ov = new Map<number, number>();
    for (const [s, e, k] of segs) { const d = Math.min(e, to) - Math.max(s, from); if (d > 0) ov.set(k, (ov.get(k) || 0) + d); }
    let best = -1, most = 0; for (const [k, d] of ov) if (d > most) { most = d; best = k; }
    if (best < 0) return l;
    if (!ids.has(best)) ids.set(best, 'spk' + (ids.size + 2));
    const who = ids.get(best)!;
    return who === l[0] ? l : [who, ...l.slice(1)] as TranscriptLine;
  });
}

/** WAV 16 kHz mono của kênh máy (kênh 1 của file 'mic+system', recording/capture.ts) và độ dài (giây) */
export async function systemChannelWav(n: Note): Promise<{ wav: Uint8Array; seconds: number }> {
  const blob = n.audio && await AudioDB.get(n.audio.id); if (!blob) throw new Error('missing');
  const AC = window.AudioContext || (window as any).webkitAudioContext; const rate = 16000;
  let ctx; try { ctx = new AC({ sampleRate: rate }); } catch (e) { ctx = new AC(); }
  let audio; try { audio = await ctx.decodeAudioData(await blob.arrayBuffer()); } finally { ctx.close().catch(() => {}); }
  if (audio.numberOfChannels < 2) throw new Error('mono');
  let data: Float32Array<ArrayBuffer> = audio.getChannelData(1);
  if (audio.sampleRate !== rate) {
    const one = new AudioBuffer({ length: data.length, numberOfChannels: 1, sampleRate: audio.sampleRate }); one.copyToChannel(data, 0);
    const off = new OfflineAudioContext(1, Math.max(1, Math.ceil(audio.duration * rate)), rate);
    const src = off.createBufferSource(); src.buffer = one; src.connect(off.destination); src.start();
    data = (await off.startRendering()).getChannelData(0);
  }
  const d = data;
  return { wav: new Uint8Array(await wavBlob(d.length, rate, i => d[i]).arrayBuffer()), seconds: d.length / rate };
}

let lastId = 0;
/** Chạy tách người nói cho ghi chú, hiện bước 'Đang tách người nói' trên thanh xử lý (Huỷ được). Trả true khi đã chia lại lời thoại. */
export async function diarizeNote(noteId: string, load: (n: Note) => Promise<{ wav: Uint8Array; seconds: number }> = systemChannelWav): Promise<boolean> {
  const n = noteById(noteId); const api = bridge()?.diarize;
  if (!n || !api || !shouldDiarize(n)) return false;
  const id = ++lastId; const ctrl = new AbortController();
  ctrl.signal.addEventListener('abort', () => api.abort(id));
  procStart(n, 'Đang tách người nói', 'Lấy âm thanh của máy…', ctrl);
  let res: DiarizeResult;
  try {
    const { wav, seconds } = await load(n);
    if (ctrl.signal.aborted) res = { ok: false, kind: 'cancel' };
    else { procSet('Đang nghe giọng người bên kia…'); res = await api.run(id, wav, seconds); }
  } catch (e) { res = { ok: false, kind: 'error' }; }
  // Bấm Huỷ trên thanh xử lý thì procEnd đã chạy
  if (!ctrl.signal.aborted) procEnd();
  if (ctrl.signal.aborted || ('kind' in res && res.kind === 'cancel')) { toast('Đã huỷ tách người nói.', 'info', 2500); return false; }
  if ('kind' in res) { toast(FAIL[res.kind], 'error', 5000); return false; }
  const cur = noteById(noteId); if (!cur) return false;
  const lines = assignSpeakers(cur.transcript, res.segments, cur.audio?.duration || 0);
  const others = [...new Set(lines.map(l => l[0]).filter(w => /^spk\d+$/.test(w)))];
  if (others.length < 2) { toast('Chỉ nghe thấy một người bên kia.', 'info', 3000); return false; }
  cur.transcript = lines;
  // Tên mặc định Người bên kia 1, 2…; tên người dùng đã đặt thì giữ
  cur.speakers = cur.speakers || {};
  for (const w of others) if (!cur.speakers[w] || (w === OTHER_SPEAKER && cur.speakers[w] === OTHER_NAME)) cur.speakers[w] = `${OTHER_NAME} ${Number(w.slice(3)) - 1}`;
  save(); render();
  toast(`Đã tách ${others.length} người bên kia.`, 'success', 3500);
  return true;
}
