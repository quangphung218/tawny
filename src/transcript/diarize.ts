import { recCfg } from '../config/recording';
import { toast } from '../core/toast';
import { noteById } from '../data/query';
import { saveResult } from '../data/save';
import type { Note, TranscriptLine } from '../data/types';
import { bridge, type DiarizeKind, type DiarizeResult } from '../platform/bridge';
import { procEnd, procSet, procStart } from '../processing';
import { render } from '../router';
import { isOtherName, OTHER_SPEAKER } from './channels';
import { isGuess, suggestNames } from './voice-names';
import { t } from '../i18n';

/* ---------- Tách nhiều người bên kia (tuỳ chọn Tách người nói, chỉ bản desktop) ----------
   Chạy sau whisper.cpp và sau phần Tôi / Người bên kia theo kênh (transcript/channels.ts), không song song với whisper.
   sherpa-onnx (electron/diarize.ts) nghe riêng kênh máy; chỉ các đoạn của người bên kia được chia lại thành spk2..spkN.
   Lỗi hay huỷ thì giữ nguyên kết quả theo kênh. */

export type DiarizeSegment = [start: number, end: number, speaker: number];

const FAIL = (): Record<Exclude<DiarizeKind, 'cancel'>, string> => ({
  missing: t('transcript.diarize.missing'),
  timeout: t('transcript.diarize.timeout'),
  error: t('transcript.diarize.error'),
});

/** Bật Tách người nói, file ghi cả micro và máy, và app có bộ tách (whisper.ts lấy sẵn kênh máy lúc giải mã) */
export function canDiarize(n: Note) {
  return !!recCfg().diarizeLocal && n.audio?.channels === 'mic+system' && !!bridge()?.diarize;
}
/** canDiarize và lời thoại có đoạn của người bên kia */
export function shouldDiarize(n: Note) {
  return canDiarize(n) && n.transcript.some(l => l[0] === OTHER_SPEAKER);
}

/** Đoạn của người bên kia nhận người nói có tổng thời gian chồng lấn lớn nhất. Đoạn thứ i kéo dài tới đầu đoạn sau
    (ít nhất 1 giây vì mốc đã làm tròn), đoạn cuối tới hết file. Người nói gặp trước thành spk2, rồi spk3…; không chồng lấn ai thì giữ spk2.
    ids: nhận số thứ tự của bộ tách → người nói. */
export function assignSpeakers(lines: TranscriptLine[], segs: DiarizeSegment[], duration: number, ids = new Map<number, string>()): TranscriptLine[] {
  return lines.map((l, i) => {
    // Người nói đã đổi tay (#153, cờ 2 ở phần tử thứ 5, transcript/edit.ts EDIT_SPK): giữ nguyên
    if (l[0] !== OTHER_SPEAKER || ((typeof l[4] === 'number' ? l[4] : 0) & 2)) return l;
    const from = l[2] || 0; const next = i + 1 < lines.length ? lines[i + 1][2] || 0 : duration; const to = Math.max(from + 1, next, l[3] ?? 0); // l[3]: "Bạn" nói chen giữa câu này (#287)
    const ov = new Map<number, number>();
    for (const [s, e, k] of segs) { const d = Math.min(e, to) - Math.max(s, from); if (d > 0) ov.set(k, (ov.get(k) || 0) + d); }
    let best = -1, most = 0; for (const [k, d] of ov) if (d > most) { most = d; best = k; }
    if (best < 0) return l;
    if (!ids.has(best)) ids.set(best, 'spk' + (ids.size + 2));
    const who = ids.get(best)!;
    return who === l[0] ? l : [who, ...l.slice(1)] as TranscriptLine;
  });
}

let lastId = 0;
/** Ghi chú đang tách người nói: lời thoại sắp được chia lại, chưa cho sửa (transcript/edit.ts) */
const active = new Set<string>();
export const diarizeRunning = (noteId: string) => active.has(noteId);
/** Chạy tách người nói cho ghi chú, hiện bước 'Đang tách người nói' trên thanh xử lý (Huỷ được). Trả true khi đã chia lại lời thoại.
    load trả WAV 16 kHz mono của kênh máy (kênh 1 của file 'mic+system', recording/capture.ts) và độ dài (giây);
    whisper.ts lấy từ bản đã giải mã cho whisper.cpp (toWav16k), không giải mã file lần hai. */
export async function diarizeNote(noteId: string, load: (n: Note) => Promise<{ wav: Uint8Array; seconds: number }>): Promise<boolean> {
  const n = noteById(noteId); const api = bridge()?.diarize;
  if (!n || !api || !shouldDiarize(n)) return false;
  active.add(noteId);
  try { return await runDiarize(noteId, n, api, load); } finally { active.delete(noteId); }
}
async function runDiarize(noteId: string, n: Note, api: NonNullable<NonNullable<ReturnType<typeof bridge>>['diarize']>, load: (n: Note) => Promise<{ wav: Uint8Array; seconds: number }>): Promise<boolean> {
  const id = ++lastId; const ctrl = new AbortController();
  ctrl.signal.addEventListener('abort', () => api.abort(id));
  procStart(n, t('transcript.diarize.stage'), t('transcript.diarize.loading'), ctrl);
  let res: DiarizeResult;
  try {
    const { wav, seconds } = await load(n);
    if (ctrl.signal.aborted) res = { ok: false, kind: 'cancel' };
    else { procSet(t('transcript.diarize.listening')); res = await api.run(id, wav, seconds); }
  } catch (e) { res = { ok: false, kind: 'error' }; }
  // Bấm Huỷ trên thanh xử lý thì procEnd đã chạy
  if (!ctrl.signal.aborted) procEnd();
  if (!noteById(noteId)) return false; // đã vào thùng rác (#316): không báo gì
  if (ctrl.signal.aborted || ('kind' in res && res.kind === 'cancel')) { toast(t('transcript.diarize.cancelled'), 'info', 2500); return false; }
  if ('kind' in res) { toast(FAIL()[res.kind], 'error', 5000); return false; }
  const cur = noteById(noteId)!;
  const ids = new Map<number, string>(); const lines = assignSpeakers(cur.transcript, res.segments, cur.audio?.duration || 0, ids);
  const who = new Map([...ids].map(([k, spk]) => [spk, k])); // người nói → số thứ tự, để nhận giọng (#154)
  if (cur.audio) cur.diarized = cur.audio.id;
  const before = cur.splitNames; delete cur.splitNames;
  const others = [...new Set(lines.map(l => l[0]).filter(w => /^spk\d+$/.test(w)))];
  if (others.length < 2) { if (await suggestNames(noteId, id, who, before)) render(); if (!noteById(noteId)) return false; saveResult(); toast(t('transcript.diarize.onlyOne'), 'info', 3000); return false; }
  cur.transcript = lines;
  // Tên mặc định Người bên kia 1, 2…; tên người dùng đã đặt thì giữ
  cur.speakers = cur.speakers || {};
  // Gợi ý của lần tách trước không còn đúng người
  for (const w of others) if (isGuess(cur, w)) delete cur.speakers[w];
  delete cur.guessed;
  for (const w of others) if (!cur.speakers[w] || (w === OTHER_SPEAKER && isOtherName(cur.speakers[w]))) cur.speakers[w] = t('transcript.otherSideN', { n: Number(w.slice(3)) - 1 });
  await suggestNames(noteId, id, who, before);
  if (!noteById(noteId)) return false;
  saveResult(); render();
  toast(t('transcript.diarize.done', { count: others.length }), 'success', 3500);
  return true;
}
