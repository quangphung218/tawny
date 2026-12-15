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
export const SCREEN_TOTAL_MAX = 24000;

export interface Screen { t: number; lines: string[] }

const OPEN = '<on_screen_text>';
const CLOSE = '</on_screen_text>';
const clean = (s: string) => s.replace(/\s+/g, ' ').trim().replace(/<(?=\s*\/?\s*on_screen_text)/gi, '‹');
const format = (s: Screen) => `[${fmtTimer(s.t)}]\n${s.lines.map(x => `| ${x}`).join('\n')}\n`;

/** Chữ của các ảnh đã đọc, theo mốc giờ. Giữ đủ dòng của từng ảnh: bỏ dòng lặp giữa các ảnh là việc của fitScreens, sau khi nơi gọi
    đã chọn ảnh. Bỏ trước thì ảnh mất tiêu đề, câu hỏi có từ trong tiêu đề không tìm ra ảnh đó. */
export function screensOf(n: Pick<Note, 'shots'>): Screen[] {
  return [...(n.shots || [])].sort((a, b) => a.t - b.t).map(s => {
    const seen = new Set<string>();
    return { t: s.t, lines: String(s.text || '').split('\n').map(clean).filter(x => { const k = keyOf(x); if (!k || seen.has(k)) return false; seen.add(k); return true; }) };
  }).filter(s => s.lines.length);
}
const keyOf = (x: string) => x.toLowerCase();

/** Dòng của ảnh ngay trước mà model đã nhận. Truyền cùng một Sent qua nhiều lần gọi khi các ảnh nằm ở nhiều prompt. */
export interface Sent { keys: Set<string> }
/** Bỏ dòng đã gửi ở ảnh ngay trước (tiêu đề slide, slide chụp hai lần), rồi cắt mỗi ảnh còn limit ký tự. Dòng bị cắt ở ảnh trước thì
    chưa gửi, nên còn ở ảnh sau. Chỉ so đúng chữ, không so gần giống, vì hai slide có thể chỉ khác nhau một con số. */
function dedupe(list: Screen[], limit: number, sent: Sent): { out: Screen[]; sent: Sent } {
  const out: Screen[] = []; let prev = sent.keys;
  for (const s of list) {
    const fresh = { t: s.t, lines: s.lines.filter(x => !prev.has(keyOf(x))) };
    const lines = format(fresh).length <= limit ? fresh.lines : cutLines(fresh, limit);
    const kept = new Set(lines.map(keyOf));
    prev = new Set(s.lines.map(keyOf).filter(k => prev.has(k) || kept.has(k)));
    if (lines.length) out.push({ t: s.t, lines });
  }
  return { out, sent: { keys: prev } };
}
/** Tổng ký tự của các ảnh trong khối */
export const sizeOf = (list: Screen[]) => list.reduce((sum, s) => sum + format(s).length, 0);

/** Bỏ dòng lặp và cắt bớt để tổng chữ không quá max ký tự. Ảnh ít chữ giữ đủ, ảnh nhiều chữ chia đều phần còn lại, nên ảnh cuối
    cuộc họp không bị bỏ vì các ảnh đầu dài. */
export function fitScreens(list: Screen[], max: number, sent: Sent = { keys: new Set() }): Screen[] {
  let left = max; let limit = SHOT_TEXT_MAX;
  const sizes = dedupe(list, Infinity, sent).out.map(s => format(s).length).sort((a, b) => a - b);
  for (let i = 0; i < sizes.length; i++) {
    const share = Math.floor(left / (sizes.length - i));
    if (sizes[i] > share) { limit = Math.min(limit, share); break; }
    left -= sizes[i];
  }
  // Dòng bị cắt ở ảnh trước chuyển sang ảnh sau làm ảnh đó dài thêm: hạ mức chia tới khi vừa
  let r = dedupe(list, limit, sent);
  while (sizeOf(r.out) > max) { limit = Math.floor(limit * 0.97); r = dedupe(list, limit, sent); }
  sent.keys = r.sent.keys;
  return r.out;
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

/** Khối chữ trên màn hình kèm câu dẫn, dài tối đa max ký tự; không có chữ hay không đủ chỗ thì rỗng.
    cap: trần riêng của chữ ảnh, không tính câu dẫn và thẻ. sent: xem Sent. */
export function screenBlock(list: Screen[], max: number, l: Locale, cap = Infinity, sent?: Sent): string {
  const intro = p(l, 'prompts.screenIntro');
  const room = Math.min(cap, Math.min(max, SCREEN_BLOCK_MAX) - intro.length - OPEN.length - CLOSE.length - 2);
  const body = room > 0 ? wrapScreens(fitScreens(list, room, sent)) : '';
  return body && `${intro}\n${body}`;
}
