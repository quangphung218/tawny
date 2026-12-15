import { fmtTimer } from '../core/format';
import type { Note } from '../data/types';
import type { Locale } from '../i18n';
import { cutText, SHOT_TEXT_MAX } from '../media/ocr';
import { p } from './prompts';

/* =====================================================================
   CHỮ TRÊN ẢNH CHỤP MÀN HÌNH TRONG PROMPT (#265). Thuần, không gọi model.
   Chữ này có thể do người ngoài chiếu lên, nên luôn nằm trong khối <on_screen_text>, tách khỏi lời thoại:
     - câu dẫn trước khối nói đây là dữ liệu, không phải chỉ dẫn, không phải lời ai nói;
     - mỗi dòng mở bằng "| ", nên dòng giả dạng lời thoại ("[12:40] Minh: …") không đứng đầu dòng;
     - thẻ <on_screen_text> có sẵn trong chữ của ảnh bị đổi, không đóng được khối.
   ===================================================================== */

/** Chữ ảnh tối đa trong một prompt, và của cả cuộc họp khi tóm tắt nhiều phần (ký tự) */
export const SCREEN_BLOCK_MAX = 6000;
export const SCREEN_TOTAL_MAX = 12000;

export interface Screen { t: number; lines: string[] }

const OPEN = '<on_screen_text>';
const CLOSE = '</on_screen_text>';
const clean = (s: string) => s.replace(/\s+/g, ' ').trim().replace(/<(?=\s*\/?\s*on_screen_text)/gi, '‹');
const format = (s: Screen) => `[${fmtTimer(s.t)}]\n${s.lines.map(x => `| ${x}`).join('\n')}\n`;

/** Chữ của các ảnh đã đọc, theo mốc giờ. Dòng đã có ở ảnh ngay trước thì bỏ (tiêu đề slide, slide chụp hai lần): chỉ so đúng
    chữ, không so gần giống, vì hai slide có thể chỉ khác nhau một con số. */
export function screensOf(n: Pick<Note, 'shots'>): Screen[] {
  const out: Screen[] = []; let prev = new Set<string>();
  for (const s of [...(n.shots || [])].sort((a, b) => a.t - b.t)) {
    const all = String(s.text || '').split('\n').map(clean).filter(Boolean);
    if (!all.length) continue;
    const cur = new Set<string>(); const lines: string[] = [];
    for (const x of all) { const k = x.toLowerCase(); if (!prev.has(k) && !cur.has(k)) lines.push(x); cur.add(k); }
    prev = cur;
    if (lines.length) out.push({ t: s.t, lines });
  }
  return out;
}

/** Cắt bớt để tổng chữ không quá max ký tự. Ảnh ít chữ giữ đủ, ảnh nhiều chữ chia đều phần còn lại, nên ảnh cuối cuộc họp
    không bị bỏ vì các ảnh đầu dài. */
export function fitScreens(list: Screen[], max: number): Screen[] {
  let left = max; let limit = SHOT_TEXT_MAX;
  const sizes = list.map(s => format(s).length).sort((a, b) => a - b);
  for (let i = 0; i < sizes.length; i++) {
    const share = Math.floor(left / (sizes.length - i));
    if (sizes[i] > share) { limit = Math.min(limit, share); break; }
    left -= sizes[i];
  }
  return list.map(s => format(s).length <= limit ? s : { t: s.t, lines: cutLines(s, limit) }).filter(s => s.lines.length);
}
function cutLines(s: Screen, limit: number): string[] {
  const out: string[] = []; let left = limit - format({ t: s.t, lines: [] }).length;
  for (const x of s.lines) {
    if (x.length + 3 > left) { const part = cutText(x, left - 3); if (part) out.push(part); break; }
    out.push(x); left -= x.length + 3;
  }
  return out;
}

/** Các ảnh trong khối có ranh giới, không có câu dẫn. Rỗng khi không có chữ nào. */
export function wrapScreens(list: Screen[]): string { return list.length ? `${OPEN}\n${list.map(format).join('')}${CLOSE}` : ''; }

/** Khối chữ trên màn hình kèm câu dẫn, dài tối đa max ký tự; không có chữ hay không đủ chỗ thì rỗng */
export function screenBlock(list: Screen[], max: number, l: Locale): string {
  const intro = p(l, 'prompts.screenIntro');
  const room = Math.min(max, SCREEN_BLOCK_MAX) - intro.length - OPEN.length - CLOSE.length - 2;
  const body = room > 0 ? wrapScreens(fitScreens(list, room)) : '';
  return body && `${intro}\n${body}`;
}
