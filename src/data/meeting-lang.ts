import { state } from '../core/state';
import { langCode } from '../transcript/whisper-lang';
import type { LangSpan, MeetLang, Note } from './types';

/* Ngôn ngữ cuộc họp của từng ghi chú (#318). Đổi ngôn ngữ giao diện làm settings.language đổi theo, còn bản đang ghi, đang chờ
   model hay chờ chép lại vẫn là cuộc họp nói thứ tiếng lúc nó được ghi. */

/** Gọi khi ghi chú nhận âm thanh mới: bắt đầu ghi, nhập file, thư mục nhập tự động */
export function stampLang(n: Note) { n.recLang = state.settings.language; }

/** Ngôn ngữ để chép lời ghi chú này. Người dùng đã tự chọn trong Cài đặt thì lựa chọn đó thắng, kể cả với ghi chú đang chờ */
export function noteLang(n?: Pick<Note, 'recLang'> | null): string {
  return (state.settings.languageFollowsUi && n?.recLang) || state.settings.language;
}

/** Ghi chú sẽ chép (hay đã chép) bằng ngôn ngữ khác Cài đặt hiện tại vì người dùng đổi giao diện sau khi ghi. App không biết cuộc họp
    nói tiếng nào: ghi chú đang chờ có nút đổi, và file ghi âm không bị xoá sau khi chép. */
export function langDiffers(n: Pick<Note, 'recLang' | 'whisper'>): boolean { return !n.whisper?.chosen && noteLang(n) !== state.settings.language; }

/* ---------- Ngôn ngữ riêng của từng track (#287) ----------
   Bản ghi hai kênh: "Bạn" và "Người khác" có thể nói hai thứ tiếng. note.trackLang giữ các lần đổi theo giây trong file ghi, nên đổi
   giữa chừng không làm phần đã nói trước đó bị chép lại bằng ngôn ngữ mới. Track không có gì ở đây thì theo ngôn ngữ cuộc họp, trừ "Người khác" khi
   người dùng chưa tự chọn ngôn ngữ trong Cài đặt (#363): app tự nhận, vì ngôn ngữ cuộc họp lúc đó chỉ là ngôn ngữ của máy. */
type Track = 'me' | 'them';
type Tracked = Pick<Note, 'recLang' | 'trackLang'>;
/** Giây cộng dồn bằng số thực lệch với giây tính từ chỉ số mẫu (84,83200000000001 và 84,832): sớm hơn dưới 1 mili giây vẫn là chỗ đổi */
const SAME_S = 0.001;
const spanAt = (n: Tracked | null | undefined, track: Track, at: number) => (n?.trackLang?.[track] || []).filter(x => x.from <= at + SAME_S).at(-1);

/** App tự nhận ngôn ngữ của track này */
export const detects = (n: Tracked | null | undefined, track: Track) => noteLang(n) === 'auto' || (track === 'them' && !!state.settings.languageFollowsUi);
/** Ngôn ngữ để chép track tại giây `at`: người dùng chọn cho track → app tự nhận (chưa biết thì 'auto') → ngôn ngữ cuộc họp */
export function trackLang(n: Tracked | null | undefined, track: Track, at = Infinity): MeetLang | 'auto' {
  const s = spanAt(n, track, at); const auto = detects(n, track);
  if (s && (!s.auto || auto)) return s.lang;
  return auto ? 'auto' : langCode(noteLang(n)) || 'vi';
}
/** Ngôn ngữ đang dùng của track (tại giây `at`) là do app tự nhận */
export const trackLangAuto = (n: Tracked, track: Track, at = Infinity) => !!spanAt(n, track, at)?.auto && detects(n, track);
/** Ngôn ngữ mà lời thoại hiện có của track (tại giây `at`) đã được chép, '' khi chỉ có n.whisper.lang. Không đọc Cài đặt: Cài đặt có thể đã đổi sau khi chép. */
export const usedTrackLang = (n: Tracked, track: Track, at = Infinity) => spanAt(n, track, at)?.lang || '';

/** Người dùng chọn ngôn ngữ cho track, áp dụng từ giây `from`. Các lần chọn sau giây đó không còn. */
export function setTrackLang(n: Note, track: Track, lang: LangSpan['lang'], from = 0) {
  n.trackLang = { ...n.trackLang, [track]: [...(n.trackLang?.[track] || []).filter(x => x.from < from), { from, lang }] };
}
/** App nhận ra ngôn ngữ của track: khoá từ đầu file, hay từ giây `from` khi track đổi tiếng giữa cuộc họp (#393). Phần người dùng đã chọn giữ nguyên. */
export function lockTrackLang(n: Note, track: Track, lang: LangSpan['lang'], from = 0) {
  // Người dùng đã chọn ngôn ngữ cho phần này: không ghi đè
  const cur = spanAt(n, track, from); if (from > 0 && cur && !cur.auto) return;
  const kept = (n.trackLang?.[track] || []).filter(x => (x.auto ? x.from < from : x.from > 0 || from > 0) && x.from !== from);
  n.trackLang = { ...n.trackLang, [track]: [...kept, { from, lang, auto: true as const }].sort((a, b) => a.from - b.from) };
}
/** Vừa chép lại track mà không dùng ngôn ngữ tự nhận (người dùng đã tự chọn trong Cài đặt): bỏ kết quả nhận cũ */
export function dropAutoLang(n: Note, track: Track) {
  if (n.trackLang?.[track]?.some(x => x.auto) && !detects(n, track)) n.trackLang = { ...n.trackLang, [track]: n.trackLang[track]!.filter(x => !x.auto) };
}
/** Các giây mà ngôn ngữ của track đổi (không tính đầu file) */
export const trackLangCuts = (n: Tracked, track: Track) => (n.trackLang?.[track] || []).map(x => x.from).filter(x => x > 0 && trackLang(n, track, x) !== trackLang(n, track, x - 0.01));
/** Một ngôn ngữ cho cả ghi chú (tóm tắt, dòng "Ngôn ngữ" ở lời thoại): của "Bạn"; chưa biết thì của "Người khác". Không phải bản ghi hai kênh
    thì là ngôn ngữ cuộc họp. */
export function mainLang(n: Tracked & Pick<Note, 'audio'>): string {
  if (n.audio?.channels !== 'mic+system') return noteLang(n);
  const me = trackLang(n, 'me'); return me === 'auto' ? trackLang(n, 'them') : me;
}
