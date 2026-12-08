import { TRANSCRIPT_EXT } from './subtitles';

/* Loại file nhập được và giới hạn cỡ (#164). Module thuần (không DOM) để test và electron/open-files.ts so cùng danh sách. */
export type FileLike = { type?: string; name: string };
const AUDIO_EXT = /\.(m4a|mp3|wav|webm|ogg|aac)$/i;
const VIDEO_EXT = /\.(mp4|mov|m4v)$/i;
/** Video của Zoom, Teams, Meet (#164): MP4 / QuickTime. Chỉ lấy tiếng, giải mã một lần lúc nhập. */
export const isVideoFile = (file: FileLike) => /^video\/(mp4|quicktime|x-m4v)$/i.test(file.type || '') || VIDEO_EXT.test(file.name);
/** File có tiếng nhập được (âm thanh hay video, theo đuôi hay kiểu MIME) */
export const isMediaFile = (file: FileLike) => /^audio\//.test(file.type || '') || AUDIO_EXT.test(file.name) || isVideoFile(file);
/** File lời thoại (#164): .vtt, .srt, .txt (theo đuôi; kiểu MIME của .vtt/.srt khác nhau theo máy) */
export const isTranscriptFile = (file: FileLike) => !isMediaFile(file) && TRANSCRIPT_EXT.test(file.name);
/** Nhập được (âm thanh, video, lời thoại) */
export const isImportFile = (file: FileLike) => isMediaFile(file) || isTranscriptFile(file);
const MB = 1024 * 1024;
/** Giới hạn cỡ: âm thanh 500 MB; video 1 GB (tiếng tách ra lúc nhập, cả file nằm trong bộ nhớ khi giải mã); lời thoại 20 MB */
export const AUDIO_MAX_BYTES = 500 * MB, VIDEO_MAX_BYTES = 1024 * MB, TRANSCRIPT_MAX_BYTES = 20 * MB;
export function importMaxBytes(file: FileLike) { return isVideoFile(file) ? VIDEO_MAX_BYTES : isTranscriptFile(file) ? TRANSCRIPT_MAX_BYTES : AUDIO_MAX_BYTES; }
