import { isLocalSummary } from '../ai/local-summary';
import { guessLang, meetingLang } from '../ai/prompts';
import type { Note } from '../data/types';
import { type Locale, type Params, tIn } from '../i18n';
import { formatMessage } from '../i18n/format';

/* ---------- Chữ của trang biên bản (#350) ----------
   Trang gửi cho người ngoài, nên nhãn, ngày và "Người 1" theo ngôn ngữ của nội dung biên bản, không theo ngôn ngữ giao diện.
   Chữ vi và en nằm ở src/i18n. App không có giao diện tiếng Nhật: chữ tiếng Nhật chỉ dùng cho trang này nên nằm ở đây. */

export type PageLang = Locale | 'ja';

const JA = {
  'common.me': '自分', 'common.speakerN': '話者{n}', 'transcript.otherSide': '相手側', 'transcript.otherSideN': '相手側{n}', 'transcript.import.unknownSpeaker': '話者',
  'exporter.page.decided': '決定事項', 'editor.quote.maybeTitle': '決定の可能性がある発言', 'exporter.page.tasks': '担当と期限', 'exporter.page.summary': '概要', 'exporter.page.details': '詳細', 'exporter.page.open': '未決事項',
  'exporter.page.noDue': '期限なし', 'exporter.page.noOwner': '担当未定', 'exporter.page.done': '完了', 'exporter.page.range': '{start}〜{end}', 'exporter.folder': 'フォルダ:', 'exporter.tags': 'タグ:',
  'exporter.myNotes': '自分のメモ', 'exporter.transcript': '文字起こし', 'exporter.share.audio': '録音', 'exporter.share.person': '参加者{n}', 'exporter.share.search': '文字起こしを検索',
  'exporter.share.play': '{time}から再生', 'exporter.share.cantPlay': 'このブラウザでは録音を再生できません。ChromeまたはFirefoxでこのファイルを開いてください。', 'exporter.share.clip': '画面録画 {time}（このファイルには含まれません）',
  'media.shot.label': 'スクリーンショット', 'media.shot.caption': 'スクリーンショット {time}', 'media.caption.default': '画像',
} as const;
export type PageKey = keyof typeof JA;
export type PageText = (key: PageKey, params?: Params) => string;
export function pageText(lang: PageLang): PageText {
  return (key, params) => (lang === 'ja' ? formatMessage(JA[key], params, 'ja-JP') : tIn(lang, key, params));
}

/** Tóm tắt nhanh không có AI chỉ chép các câu có thể là quyết định, nên không ghi là đã chốt (#394) */
export const decidedKey = (e: Note['enhanced']): PageKey => (isLocalSummary(e) ? 'editor.quote.maybeTitle' : 'exporter.page.decided');

const KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/gu;
/** Kana chiếm từ 10% số chữ là tiếng Nhật. Tên Nhật trong câu tiếng Việt hay tiếng Anh không tới mức này. */
const isJapanese = (s: string) => { const kana = (s.match(KANA) || []).length; return kana > 0 && kana / (s.match(/\p{L}/gu) || []).length >= 0.1; };
/** Ngôn ngữ của nội dung biên bản: đoán theo chữ của bản tóm tắt, chữ ngắn quá thì theo ngôn ngữ cuộc họp */
export function pageLang(n: Note): PageLang {
  const e = n.enhanced;
  const minutes = e ? [e.summary, ...(e.points || []), ...(e.decisions || []), ...(e.actions || []).map(a => a.text), ...(e.questions || [])].join(' ') : '';
  const text = minutes.trim() ? minutes : `${n.title} ${n.raw || ''} ${n.transcript.map(l => l[1]).join(' ')}`;
  return isJapanese(text) ? 'ja' : guessLang(text) || meetingLang(n);
}

const INTL: Record<PageLang, string> = { vi: 'vi-VN', en: 'en-GB', ja: 'ja-JP' };
const pad = (n: number) => String(n).padStart(2, '0');
interface Day { d: number; m: number; y: number; at: Date }
const dayOf = (iso: string): Day | null => { const x = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || ''); if (!x) return null; const [y, m, d] = [+x[1]!, +x[2]!, +x[3]!]; return { d, m, y, at: new Date(y, m - 1, d) }; };
const named = (lang: PageLang, day: Day, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(INTL[lang], o).format(day.at);

/** Ngày đầy đủ: "Thứ Năm, 24/12/2026", "Thursday, 24 December 2026", "2026年12月24日（木）" */
export function longDate(lang: PageLang, iso: string): string {
  const x = dayOf(iso); if (!x) return '';
  if (lang === 'ja') return `${x.y}年${x.m}月${x.d}日（${named(lang, x, { weekday: 'short' })}）`;
  const weekday = named(lang, x, { weekday: 'long' });
  return lang === 'vi' ? `${weekday}, ${shortDate(lang, iso)}` : `${weekday}, ${x.d} ${named(lang, x, { month: 'long' })} ${x.y}`;
}
/** Ngày ngắn có năm: "24/12/2026", "24 Dec 2026", "2026/12/24" */
export function shortDate(lang: PageLang, iso: string): string {
  const x = dayOf(iso); if (!x) return '';
  return lang === 'ja' ? `${x.y}/${pad(x.m)}/${pad(x.d)}` : lang === 'vi' ? `${pad(x.d)}/${pad(x.m)}/${x.y}` : `${x.d} ${MONTHS[x.m - 1]} ${x.y}`;
}
/** Hạn của việc: "24/12", "24 Dec", "12月24日". Hạn trước ngày họp hay sau đó từ một năm thì kèm năm, để không đọc nhầm năm. */
export function dueDate(lang: PageLang, iso: string, meeting: string): string {
  const x = dayOf(iso); if (!x) return '';
  const from = dayOf(meeting); if (from && (iso < meeting || iso >= `${from.y + 1}${meeting.slice(4)}`)) return shortDate(lang, iso);
  return lang === 'ja' ? `${x.m}月${x.d}日` : lang === 'vi' ? `${pad(x.d)}/${pad(x.m)}` : `${x.d} ${MONTHS[x.m - 1]}`;
}
// Intl en-GB viết "Sept" ở một số bản ICU: ghi thẳng ba chữ cái
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Thứ Năm, 24/12/2026, 15:00 đến 15:45". Cuộc họp kết thúc vào ngày khác thì giờ kết thúc kèm ngày. */
export function meetingTime(lang: PageLang, n: Pick<Note, 'date' | 'start' | 'end' | 'endDate'>): string {
  const date = longDate(lang, n.date); if (!n.start) return date;
  const end = n.end && n.endDate && n.endDate > n.date ? `${n.end}${lang === 'ja' ? '（' : ', '}${shortDate(lang, n.endDate)}${lang === 'ja' ? '）' : ''}` : n.end;
  const time = end ? pageText(lang)('exporter.page.range', { start: n.start, end }) : n.start;
  return date ? `${date}${lang === 'ja' ? '' : ', '}${time}` : time;
}
