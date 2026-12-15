import { pad } from './format';

/* ---------- Đồng hồ thật (thay DEMO_NOW của prototype). Test đóng băng giờ qua page.clock / vi.setSystemTime. ---------- */
export function now(): Date { return new Date(); }
/** Ngày theo giờ máy, dạng YYYY-MM-DD, lệch n ngày so với hôm nay */
export function dayOffsetISO(n: number): string {
  const d = now(); d.setDate(d.getDate() + n);
  return dateISO(d);
}
/** Ngày theo giờ máy, dạng YYYY-MM-DD */
export function dateISO(d: Date): string { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
/** Giờ theo giờ máy, dạng HH:MM */
export function hm(d: Date): string { return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
export function todayISO(): string { return dayOffsetISO(0); }
/** Số phút từ 0h đến giờ hiện tại */
export function nowMinutes(): number { const d = now(); return d.getHours() * 60 + d.getMinutes(); }
/** Giờ hiện tại dạng HH:MM */
export function nowHM(): string { return hm(now()); }
