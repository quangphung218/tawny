import { state } from '../core/state';
import type { Note } from './types';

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
