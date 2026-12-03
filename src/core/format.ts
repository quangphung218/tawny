import { intlLocale } from '../i18n';

export function pad(n: number) { return String(n).padStart(2, '0'); }
/** mm:ss; mốc lẻ (lời thoại whisper giữ 0,01 giây, #86) lấy phần giây nguyên */
export function fmtTimer(s: number) { return pad(Math.floor(s / 60)) + ':' + pad(Math.floor(s % 60)); }
/** Ngày YYYY-MM-DD theo ngôn ngữ giao diện (Intl): en "Wednesday, Dec 2" / "Dec 2", vi "Thứ Tư, 2/12" / "2/12" */
export function fmtDate(iso: string, withWeekday = true) {
  const d = new Date(iso + 'T00:00:00'); const vi = intlLocale() === 'vi-VN';
  const o: Intl.DateTimeFormatOptions = vi ? { day: 'numeric', month: 'numeric' } : { day: 'numeric', month: 'short' };
  return new Intl.DateTimeFormat(intlLocale(), withWeekday ? { ...o, weekday: 'long' } : o).format(d);
}
/** Giờ và ngày ngắn: en "14:05 Dec 2", vi "14:05 2/12" */
export function fmtTimeDate(d: Date) { return `${pad(d.getHours())}:${pad(d.getMinutes())} ${fmtDate(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, false)}`; }
/** Số theo ngôn ngữ giao diện, giữ đúng `digits` chữ số thập phân */
export function fmtNumber(n: number, digits = 0) { return new Intl.NumberFormat(intlLocale(), { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(n); }
export function fmtBytes(b: number) { if (!b) return '0 KB'; if (b < 1024 * 1024) return fmtNumber(Math.max(1, Math.round(b / 1024))) + ' KB'; return fmtNumber(b / 1024 / 1024, 1) + ' MB'; }
