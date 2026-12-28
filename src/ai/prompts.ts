import { state } from '../core/state';
import { allLocales, getLocale, isLocale, tIn, type Key, type Locale, type Params } from '../i18n';
import { noteLang } from '../data/meeting-lang';
import { langCode } from '../transcript/whisper-lang';
import type { Note } from '../data/types';

/* ---------- Prompt gửi model theo ngôn ngữ của cuộc họp ----------
   Tóm tắt và hỏi đáp trả lời bằng ngôn ngữ của lời thoại, không theo ngôn ngữ giao diện: giao diện English mà họp
   tiếng Việt vẫn nhận tóm tắt tiếng Việt. Chữ prompt nằm ở vùng từ điển "prompts" (src/i18n/<locale>/prompts.ts). */

/** Chữ cái tiếng Việt có dấu, để đoán ngôn ngữ lời thoại */
const VI_LETTER = /[àáảãạăắằẳẵặâấầẩẫậèéẻẽẹêếềểễệìíỉĩịòóỏõọôốồổỗộơớờởỡợùúủũụưứừửữựỳýỷỹỵđ]/giu;
/** Cần ít nhất chừng này chữ cái mới đoán */
const MIN_LETTERS = 40;

/** Đoán ngôn ngữ một đoạn chữ: tỉ lệ chữ cái có dấu tiếng Việt. Ít chữ quá thì null. */
export function guessLang(text: string): Locale | null {
  const letters = (text.match(/\p{L}/gu) || []).length;
  if (letters < MIN_LETTERS) return null;
  const vi = (text.match(VI_LETTER) || []).length;
  return vi / letters >= 0.03 ? 'vi' : 'en';
}

/** Ngôn ngữ của cuộc họp: ngôn ngữ whisper đã nhận ra → đoán theo lời thoại và ghi chú tay → Ngôn ngữ cuộc họp
    trong Cài đặt (vi/en) → ngôn ngữ giao diện. */
export function meetingLang(n: Pick<Note, 'transcript' | 'raw'> & { whisper?: any; recLang?: string }): Locale {
  // whisper.cpp server trả tên đầy đủ ("vietnamese", "english"), không phải mã 2 chữ
  const raw = String((n.whisper && n.whisper.lang) || '').toLowerCase();
  const w = ({ vietnamese: 'vi', english: 'en' } as Record<string, string>)[raw] || raw;
  if (isLocale(w)) return w;
  // Họp bằng tiếng Nhật (#287): app không có prompt tiếng Nhật, viết biên bản bằng ngôn ngữ giao diện
  if (langCode(w) === 'ja') return getLocale();
  const text = (n.transcript || []).map(l => l[1]).join(' ') + ' ' + (n.raw || '');
  const g = guessLang(text);
  if (g) return g;
  const s = state.settings && noteLang(n);
  return isLocale(s) ? s : getLocale();
}

/** Chuỗi prompt theo ngôn ngữ cuộc họp */
export function p(l: Locale, key: Key & `prompts.${string}`, params?: Params) { return tIn(l, key, params); }

/** Prompt tóm tắt đã lưu là mặc định (trống, hoặc đúng chuỗi mặc định của bất kỳ ngôn ngữ nào: dữ liệu cũ lưu nguyên
    câu tiếng Việt) chứ không phải người dùng tự viết */
export function isDefaultPrompt(stored: string | undefined | null): boolean {
  const v = String(stored ?? '').trim();
  return !v || allLocales('prompts.default').includes(v);
}
/** Prompt tóm tắt sẽ dùng: mặc định theo ngôn ngữ cuộc họp, hoặc nguyên văn prompt người dùng tự viết */
export function effectivePrompt(stored: string | undefined | null, l: Locale): string {
  return isDefaultPrompt(stored) ? tIn(l, 'prompts.default') : String(stored);
}
/** Câu yêu cầu ngôn ngữ đầu ra, ghép sau prompt (kể cả prompt tự viết) */
export function outputRule(l: Locale) { return tIn(l, 'prompts.outputLang'); }
