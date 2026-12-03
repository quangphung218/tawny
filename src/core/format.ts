export function pad(n: number) { return String(n).padStart(2, '0'); }
/** mm:ss; mốc lẻ (lời thoại whisper giữ 0,01 giây, #86) lấy phần giây nguyên */
export function fmtTimer(s: number) { return pad(Math.floor(s / 60)) + ':' + pad(Math.floor(s % 60)); }
export const WEEKDAYS = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
export function fmtDate(iso: string, withWeekday = true) { const d = new Date(iso + 'T00:00:00'); const s = `${d.getDate()}/${d.getMonth() + 1}`; return withWeekday ? `${WEEKDAYS[d.getDay()]}, ${s}` : s; }
export function fmtBytes(b: number) { if (!b) return '0 KB'; if (b < 1024 * 1024) return Math.max(1, Math.round(b / 1024)) + ' KB'; return (b / 1024 / 1024).toFixed(1).replace('.', ',') + ' MB'; }
