import { rec } from '../core/state';
import type { Note, TranscriptLine } from '../data/types';
import { whoName } from '../data/query';
import { t } from '../i18n';
import { isOtherName, OTHER_SPEAKER, trackOf } from '../transcript/channels';
import type { Track } from '../transcript/segmenter';

/* Người nói của một câu trong lúc ghi (#328 mảnh 5, #329 mảnh 6): màu và tên ở màn đang ghi và cửa sổ nổi.
   Chỉ biết khi câu được chép từ kênh riêng của người đó. Ghi một nguồn âm thanh, trình duyệt chép lời hay lời thoại mẫu: '' (màu trung tính,
   không tên), dù dòng vẫn mang id 'me'. Chốt lúc câu tới, nên màu của câu đang hiện không đổi khi nguồn âm thanh đổi. */
export type LineVoice = '' | Track;
const tracks = new WeakMap<object, Track>();
/** Bản ghi có tiếng của cả hai bên. 'ended': kênh máy vừa bị ngắt, câu nói trước đó vẫn đang được chép */
export const twoVoices = () => rec.other === 'on' || rec.other === 'ended';
export function noteVoice(line: TranscriptLine, track?: Track) { if (track && twoVoices()) tracks.set(line, track); }
export function lineVoice(line: TranscriptLine): LineVoice {
  // Người dùng đã tự đổi người nói của dòng: theo lựa chọn đó
  return trackOf(line) ? tracks.get(line) || '' : line[0] === 'me' ? 'me' : 'them';
}
export const voiceLabel = (v: LineVoice) => (v ? t(v === 'me' ? 'recording.other.you' : 'recording.other.others') : '');
/** Tên hiện cùng màu; '' khi chưa biết ai nói. Người dùng đã đặt tên thì dùng tên đó */
export function lineName(n: Note, line: TranscriptLine): string {
  const v = lineVoice(line); const id = line[0]; const own = n.speakers?.[id];
  return !v || id === 'me' || (id === OTHER_SPEAKER && (!own || isOtherName(own))) ? voiceLabel(v) : whoName(n, id);
}
