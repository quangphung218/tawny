import { allLocales, onLocaleChange, t } from '../i18n';
import type { TranscriptLine } from '../data/types';
import type { Track } from './segmenter';
/* ---------- Tôi / Người bên kia theo kênh âm thanh ---------- */
/* File ghi 'mic+system' (recording/capture.ts): kênh 0 là micro, kênh 1 là âm thanh của máy (người bên kia trong Zoom/Meet/Teams).
   Hai kênh được chép riêng (#287), nên kênh quyết định người nói. */
export const OTHER_SPEAKER = 'spk2';
export const speakerOf = (track?: Track) => (track === 'them' ? OTHER_SPEAKER : 'me');
/** Track của một dòng; null khi người dùng đã đổi người nói (cờ 2, transcript/edit.ts EDIT_SPK) nên không còn biết */
export const trackOf = (l: TranscriptLine): Track | null => ((l[4] || 0) & 2 ? null : l[0] === 'me' ? 'me' : 'them');
/* Tên mặc định của người bên kia, ghi vào note.speakers theo ngôn ngữ lúc tạo. `let` + onLocaleChange: nơi import đọc qua
   live binding nên luôn có chữ của ngôn ngữ đang dùng. So với tên đã lưu thì dùng isOtherName() (nhận mọi ngôn ngữ). */
export let OTHER_NAME = t('transcript.otherSide');
onLocaleChange(() => { OTHER_NAME = t('transcript.otherSide'); });
export function isOtherName(v: unknown) { return typeof v === 'string' && allLocales('transcript.otherSide').includes(v); }
