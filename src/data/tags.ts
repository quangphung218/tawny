import { hasTerm, matchText, spellings } from '../core/fold';
import { state } from '../core/state';
import { normalizeTag } from './tag-name';
import type { Note } from './types';
import { t } from '../i18n';

export { normalizeTag, TAG_MAX } from './tag-name';

/* ---------- Nhãn của ghi chú ----------
   note.tags: chữ thường, không trùng, tối đa TAG_MAX ký tự. Danh sách nhãn chung lấy từ mọi ghi chú, không lưu riêng.
   Các hàm ở đây chỉ sửa state, nơi gọi tự save(). */

/** Lỗi khi thêm nhãn v vào ghi chú n (rỗng hoặc ghi chú đã có), rỗng là hợp lệ. */
export function tagError(n: Note, v: string): string {
  const tag = normalizeTag(v);
  if (!tag) return t('data.tag.empty');
  return (n.tags || []).includes(tag) ? t('data.tag.exists', { tag }) : '';
}

/** Thêm nhãn đã chuẩn hoá; trả lại nhãn đó, hoặc '' khi tagError không rỗng (không đổi gì). */
export function addTag(n: Note, v: string): string {
  if (tagError(n, v)) return '';
  const t = normalizeTag(v);
  (n.tags || (n.tags = [])).push(t);
  return t;
}

/** Bỏ nhãn; trả về vị trí cũ để Hoàn tác (n.tags.splice(i, 0, v)), -1 khi ghi chú không có nhãn này. */
export function removeTag(n: Note, v: string): number {
  const i = (n.tags || []).indexOf(v);
  if (i >= 0) n.tags.splice(i, 1);
  return i;
}

/** Hoàn tác removeTag: chèn v lại vị trí i (giới hạn trong độ dài mảng). Ghi chú đã có lại v thì không đổi gì, trả false. */
export function restoreTag(n: Note, v: string, i: number): boolean {
  const tags = n.tags || (n.tags = []);
  if (tags.includes(v)) return false;
  tags.splice(Math.max(0, Math.min(i, tags.length)), 0, v);
  return true;
}

export interface TagCount { name: string; count: number }
/** Mọi nhãn đang dùng kèm số ghi chú có nhãn, nhiều ghi chú trước, bằng nhau thì theo tên (vi). */
export function allTags(): TagCount[] {
  const m = new Map<string, number>();
  for (const n of state.notes) for (const t of n.tags || []) m.set(t, (m.get(t) || 0) + 1);
  return [...m].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'vi'));
}

/** Gợi ý khi gõ: nhãn đã dùng có chứa q (đã chuẩn hoá), bắt đầu bằng q xếp trước, bỏ nhãn trong exclude. q rỗng là mọi nhãn. */
export function matchTags(q: string, exclude: string[] = [], limit = 8): string[] {
  const k = matchText(normalizeTag(q), false); const starts = (t: string) => spellings(k).some(x => matchText(t, false).startsWith(x)); const skip = new Set(exclude);
  const hits = allTags().map(t => t.name).filter(t => !skip.has(t) && hasTerm(matchText(t, false), k));
  return [...hits.filter(starts), ...hits.filter(t => !starts(t))].slice(0, limit);
}
