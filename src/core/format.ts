import { intlLocale } from '../i18n';

/* Tạo Intl.*Format mỗi lần gọi mất ~38 µs, cache sẵn ~0,6 µs: danh sách 1.010 ghi chú vượt ngưỡng long task 50 ms (#110 review). */
const dateFmts = new Map<string, Intl.DateTimeFormat>();
const numFmts = new Map<string, Intl.NumberFormat>();
function dateFmt(locale: string, o: Intl.DateTimeFormatOptions) {
  const k = locale + JSON.stringify(o); let f = dateFmts.get(k);
  if (!f) { f = new Intl.DateTimeFormat(locale, o); dateFmts.set(k, f); }
  return f;
}
function numFmt(locale: string, digits: number) {
  const k = locale + '|' + digits; let f = numFmts.get(k);
  if (!f) { f = new Intl.NumberFormat(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits }); numFmts.set(k, f); }
  return f;
}

export function pad(n: number) { return String(n).padStart(2, '0'); }
/** mm:ss, từ một giờ trở lên H:MM:SS (#68: họp 2 giờ hiện 1:59:44, không phải 119:44); mốc lẻ (lời thoại whisper giữ
    0,01 giây, #86) lấy phần giây nguyên */
export function fmtTimer(s: number) {
  const sec = Math.floor(s); const h = Math.floor(sec / 3600); const ms = pad(Math.floor(sec % 3600 / 60)) + ':' + pad(sec % 60);
  return h ? h + ':' + ms : ms;
}
/** Ngày YYYY-MM-DD theo ngôn ngữ giao diện (Intl): en "Wednesday, Dec 2" / "Dec 2", vi "Thứ Tư, 2/12" / "2/12". withYear thêm năm:
    "Wednesday, Dec 2, 2026", "Thứ Tư, 2/12/2026" */
export function fmtDate(iso: string, withWeekday = true, withYear = false) {
  const d = new Date(iso + 'T00:00:00'); const vi = intlLocale() === 'vi-VN';
  const o: Intl.DateTimeFormatOptions = vi ? { day: 'numeric', month: 'numeric' } : { day: 'numeric', month: 'short' };
  if (withYear) o.year = 'numeric';
  return dateFmt(intlLocale(), withWeekday ? { ...o, weekday: 'long' } : o).format(d);
}
/** Thứ viết tắt và ngày: en "Tue, Dec 22", vi "T3 22/12" */
export function fmtDayShort(iso: string) {
  const vi = intlLocale() === 'vi-VN'; const day = dateFmt(intlLocale(), { weekday: vi ? 'narrow' : 'short' }).format(new Date(iso + 'T00:00:00'));
  return `${day}${vi ? ' ' : ', '}${fmtDate(iso, false)}`;
}
/** Giờ và ngày ngắn: en "14:05 Dec 2", vi "14:05 2/12" */
export function fmtTimeDate(d: Date) { return `${pad(d.getHours())}:${pad(d.getMinutes())} ${fmtDate(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, false)}`; }
/** Số theo ngôn ngữ giao diện, giữ đúng `digits` chữ số thập phân */
export function fmtNumber(n: number, digits = 0) { return numFmt(intlLocale(), digits).format(n); }
/** KB, MB như prototype; từ 1 GB (10^9 byte, như dung lượng đĩa ở Model AI, whisper-models.ts) đổi sang GB một chữ số thập phân (#177) */
export function fmtBytes(b: number) { if (!b) return '0 KB'; if (b < 1024 * 1024) return fmtNumber(Math.max(1, Math.round(b / 1024))) + ' KB'; if (b >= 1e9) return fmtNumber(b / 1e9, 1) + ' GB'; return fmtNumber(b / 1024 / 1024, 1) + ' MB'; }
