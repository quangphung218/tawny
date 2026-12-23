import { promises as fs } from 'node:fs';

/* Vị trí của cửa sổ nổi (#328): một góc của một màn hình. Cửa sổ trong suốt có cỡ cố định, tờ giấy bên trong neo vào góc đó
   và đổi cỡ, nên vị trí chỉ đổi khi người dùng kéo hoặc khi màn hình đổi. Phần tính là hàm thuần, không gọi Electron. */

export interface Rect { x: number; y: number; width: number; height: number }
export type Corner = 'tr' | 'tl' | 'br' | 'bl';
/** Phần của Display (Electron) cần để nhận lại màn hình ở lần mở sau */
export interface DisplayInfo { id: number; label: string; bounds: Rect; workArea: Rect }
/** Màn hình và góc người dùng đã kéo tới. id có thể đổi sau khi cắm lại, nên giữ thêm tên và cỡ */
export interface Place { corner: Corner; id: number; label: string; width: number; height: number }

/** Bề rộng tờ giấy ở cỡ thẻ và cỡ tấm cao; khớp --sheet-w trong src/popup/popup.css */
export const SHEET_W = 340;
/** Chiều cao tối đa của tấm cao */
export const PANEL_H = 600;
/** Phần trong suốt quanh tờ giấy: chỗ cho cú ở trên, bóng ở dưới và hai bên; khớp --pad-* trong src/popup/popup.css */
export const PAD = { x: 12, top: 34, bottom: 14 };
/** Mép tờ giấy cách mép trái, phải của vùng làm việc */
const MARGIN = 12;
/** Tờ giấy ở góc trên bắt đầu cách mép trên vùng làm việc chừng này */
export const TOP = 96;
/** Tờ giấy ở góc dưới dừng ở đây: 25% dưới màn hình là chỗ app họp đặt nút điều khiển */
export const MAX_BOTTOM = 0.75;

const isTop = (c: Corner) => c[0] === 't';
const isRight = (c: Corner) => c[1] === 'r';
/** Đáy của tờ giấy khi neo ở góc dưới */
const lowEdge = (area: Rect) => area.y + Math.floor(area.height * MAX_BOTTOM);

/** Chiều cao tấm cao vừa với vùng làm việc, tính từ góc neo */
export function panelHeight(area: Rect, corner: Corner): number {
  const room = isTop(corner) ? area.height - TOP - PAD.bottom : Math.floor(area.height * MAX_BOTTOM) - PAD.top;
  return Math.max(160, Math.min(PANEL_H, room));
}

/** Khung cửa sổ cho một góc của vùng làm việc */
export function windowBounds(area: Rect, corner: Corner): Rect {
  const width = SHEET_W + 2 * PAD.x; const height = PAD.top + panelHeight(area, corner) + PAD.bottom;
  const x = isRight(corner) ? area.x + area.width - MARGIN - SHEET_W - PAD.x : area.x + MARGIN - PAD.x;
  const y = isTop(corner) ? area.y + TOP - PAD.top : lowEdge(area) + PAD.bottom - height;
  return { x: Math.round(x), y: Math.round(y), width, height };
}

/** Góc gần tâm tờ giấy nhất khi người dùng thả */
export function nearestCorner(area: Rect, sheet: Rect): Corner {
  const right = sheet.x + sheet.width / 2 >= area.x + area.width / 2;
  // Giữa hai chỗ tờ giấy có thể nằm: sát TOP và sát MAX_BOTTOM
  const top = sheet.y + sheet.height / 2 < (area.y + TOP + lowEdge(area)) / 2;
  return `${top ? 't' : 'b'}${right ? 'r' : 'l'}` as Corner;
}

/** Màn hình đã nhớ: cùng id, không có thì cùng tên và cỡ; không còn thì undefined */
export function findDisplay<T extends DisplayInfo>(all: T[], p: Place): T | undefined {
  const same = (d: T) => d.label === p.label && d.bounds.width === p.width && d.bounds.height === p.height;
  // macOS có thể cấp lại id cũ cho màn hình khác: ưu tiên màn hình khớp cả hai
  return all.find(d => d.id === p.id && same(d)) ?? all.find(same) ?? all.find(d => d.id === p.id);
}
export const placeOf = (d: DisplayInfo, corner: Corner): Place => ({ corner, id: d.id, label: d.label, width: d.bounds.width, height: d.bounds.height });

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
export function parsePlace(raw: unknown): Place | null {
  if (!raw || typeof raw !== 'object') return null;
  const p = raw as Record<string, unknown>;
  if (!['tr', 'tl', 'br', 'bl'].includes(p.corner as string) || !num(p.id) || !num(p.width) || !num(p.height)) return null;
  return { corner: p.corner as Corner, id: p.id, label: typeof p.label === 'string' ? p.label.slice(0, 200) : '', width: p.width, height: p.height };
}

/** Thiếu file hay file hỏng thì null: cửa sổ về chỗ mặc định */
export async function readPlace(file: string): Promise<Place | null> {
  try { return parsePlace(JSON.parse(await fs.readFile(file, 'utf8'))); } catch { return null; }
}
/** Không ghi được thì lần mở sau về chỗ mặc định */
export async function writePlace(file: string, p: Place | null): Promise<void> {
  try { if (p) await fs.writeFile(file, JSON.stringify(p)); else await fs.rm(file, { force: true }); } catch { /* xem trên */ }
}
