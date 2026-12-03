import { allLocales, onLocaleChange, t } from '../i18n';
/* ---------- Tôi / Người bên kia theo kênh âm thanh ---------- */
/* File ghi 'mic+system' (recording/capture.ts): kênh 0 là micro, kênh 1 là âm thanh của máy (người bên kia trong Zoom/Meet/Teams).
   Chỉ giữ năng lượng trung bình của từng khung 100 ms (60 phút là 2 × 36.000 số, khoảng 288 KB), không giữ bản sao PCM. */
export const OTHER_SPEAKER = 'spk2';
/* Tên mặc định của người bên kia, ghi vào note.speakers theo ngôn ngữ lúc tạo. `let` + onLocaleChange: nơi import đọc qua
   live binding nên luôn có chữ của ngôn ngữ đang dùng. So với tên đã lưu thì dùng isOtherName() (nhận mọi ngôn ngữ). */
export let OTHER_NAME = t('transcript.otherSide');
onLocaleChange(() => { OTHER_NAME = t('transcript.otherSide'); });
export function isOtherName(v: unknown) { return typeof v === 'string' && allLocales('transcript.otherSide').includes(v); }
/** Kênh này có RMS lớn hơn kênh kia từ 1,5 lần thì đoạn thuộc về kênh này; gần bằng thì giữ người nói của đoạn trước */
export const CHANNEL_RATIO = 1.5;
const WIN_SEC = 0.1;
const SILENT_RMS = 1e-4;

export type ChannelEnergy = { win: number; mic: Float32Array; sys: Float32Array };

/** Bình phương trung bình của kênh micro và kênh máy theo từng khung; ít hơn 2 kênh thì null (file mono, file cũ) */
export function channelEnergy(chans: ArrayLike<number>[], rate: number): ChannelEnergy | null {
  if (chans.length < 2 || !(rate > 0)) return null;
  const [a, b] = chans; const len = Math.min(a.length, b.length);
  const step = Math.max(1, Math.round(rate * WIN_SEC)); const k = Math.ceil(len / step);
  const mic = new Float32Array(k), sys = new Float32Array(k);
  for (let w = 0; w < k; w++) {
    const from = w * step, to = Math.min(len, from + step); let sa = 0, sb = 0;
    for (let i = from; i < to; i++) { sa += a[i] * a[i]; sb += b[i] * b[i]; }
    mic[w] = sa / (to - from); sys[w] = sb / (to - from);
  }
  return { win: step / rate, mic, sys };
}

/** Người nói của đoạn [from, to] giây: 'me' khi micro trội, OTHER_SPEAKER khi máy trội, còn lại (gần bằng, im lặng, ngoài file) là prev */
export function channelSpeaker(e: ChannelEnergy, from: number, to: number, prev: string) {
  const k = e.mic.length; const i0 = Math.max(0, Math.floor(from / e.win)); const i1 = Math.min(k, Math.max(i0 + 1, Math.ceil(to / e.win)));
  if (i0 >= k) return prev;
  let m = 0, s = 0; for (let i = i0; i < i1; i++) { m += e.mic[i]; s += e.sys[i]; }
  const mic = Math.sqrt(m / (i1 - i0)), sys = Math.sqrt(s / (i1 - i0));
  if (mic < SILENT_RMS && sys < SILENT_RMS) return prev;
  if (mic > sys * CHANNEL_RATIO) return 'me';
  if (sys > mic * CHANNEL_RATIO) return OTHER_SPEAKER;
  return prev;
}
