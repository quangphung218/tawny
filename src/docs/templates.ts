import { state } from '../core/state';
import type { Note, Template } from '../data/types';
import { foldVi } from '../core/fold';
import { allLocales, getLocale, type Locale } from '../i18n';
import { enDocTemplates } from '../i18n/en/doc-templates';
import { viDocTemplates } from '../i18n/vi/doc-templates';

/* ---------- Mẫu tài liệu cho "Viết tài liệu" (#57) ----------
   Mẫu có sẵn theo ngôn ngữ giao diện (src/i18n/<locale>/doc-templates.ts) cộng mọi mẫu ghi chú của người dùng
   (state.templates, sửa ở Mẫu ghi chú: hướng dẫn từng mục và văn phong). Mẫu có sẵn không nằm trong state.templates
   nên lưới Mẫu ghi chú không đổi. */
const BUILTIN: Record<Locale, Template[]> = { en: enDocTemplates, vi: viDocTemplates };

export function builtinDocTemplates(l: Locale = getLocale()): Template[] { return BUILTIN[l] || enDocTemplates; }
/** Mọi mẫu dùng được để viết tài liệu: mẫu tài liệu có sẵn trước, rồi mẫu ghi chú */
export function docTemplates(): Template[] { return [...builtinDocTemplates(), ...state.templates]; }
export function docTemplateOf(id: string): Template | undefined {
  return docTemplates().find(x => x.id === id) || Object.values(BUILTIN).flat().find(x => x.id === id);
}

/* ---------- Ô "Các mục" trong form Mẫu ghi chú: mỗi dòng "Tên mục | hướng dẫn cho AI" ---------- */
const SEP = '|';
/** Dòng của ô Các mục từ mẫu: mục có hướng dẫn thì "Tên | hướng dẫn" */
export function sectionLines(tp: Pick<Template, 'sections' | 'guide'>): string {
  return tp.sections.map(s => { const g = tp.guide && tp.guide[s]; return g ? `${s} ${SEP} ${g}` : s; }).join('\n');
}
/** Đọc ô Các mục: tên mục (bỏ trùng, bỏ dòng trống) và hướng dẫn theo tên mục. Chỉ dấu | đầu tiên tách tên với hướng dẫn. */
export function parseSectionLines(text: string): { sections: string[]; guide: Record<string, string> } {
  const sections: string[] = []; const guide: Record<string, string> = {};
  for (const raw of String(text || '').split('\n')) {
    const at = raw.indexOf(SEP);
    const name = (at < 0 ? raw : raw.slice(0, at)).trim(); const g = at < 0 ? '' : raw.slice(at + 1).trim();
    if (!name || sections.includes(name)) continue;
    sections.push(name); if (g) guide[name] = g;
  }
  return { sections, guide };
}

/* ---------- Chọn mẫu tự động cho ghi chú mới (#159) ----------
   Thứ tự: luật của mẫu (tiêu đề chứa một từ khoá, so không dấu bằng foldVi; hoặc ghi chú nằm trong thư mục của mẫu),
   rồi mẫu đã nhớ cho cuộc họp lặp (settings.tplRecurring theo tiêu đề đã chuẩn hoá), rồi mẫu mặc định. */
export type TemplateBy = 'title' | 'folder' | 'recurring' | 'default';
/** Tiêu đề đã chuẩn hoá để nhận ra cuộc họp lặp: không dấu, chữ thường, gộp khoảng trắng */
export function titleKey(title: string): string { return foldVi(String(title || '')).replace(/\s+/g, ' ').trim(); }
/** Ô "Tự áp dụng khi tiêu đề chứa…": từ khoá cách nhau dấu phẩy; bỏ khoảng trắng hai đầu, bỏ rỗng, bỏ trùng (so không dấu) */
export function parseKeywords(text: string): string[] {
  const out: string[] = []; const seen = new Set<string>();
  for (const raw of String(text || '').split(',')) {
    const k = raw.normalize('NFC').replace(/\s+/g, ' ').trim(); const f = titleKey(k);
    if (!f || seen.has(f)) continue;
    seen.add(f); out.push(k);
  }
  return out;
}
/** Tiêu đề chứa một từ khoá của mẫu (so không dấu) */
export function titleHits(tp: Pick<Template, 'match'>, title: string): boolean {
  const key = titleKey(title);
  return !!key && (tp.match || []).some(k => { const f = titleKey(k); return !!f && key.includes(f); });
}
/** Mẫu cho ghi chú mới có tiêu đề và thư mục này, kèm lý do chọn. Luật theo tiêu đề trước luật theo thư mục. */
export function pickTemplate(title: string, folder = ''): { id: string; by: TemplateBy } {
  const byTitle = state.templates.find(tp => titleHits(tp, title));
  if (byTitle) return { id: byTitle.id, by: 'title' };
  const byFolder = folder ? state.templates.find(tp => tp.folder && tp.folder === folder) : undefined;
  if (byFolder) return { id: byFolder.id, by: 'folder' };
  const mem = (state.settings.tplRecurring || {})[titleKey(title)];
  if (mem && state.templates.some(tp => tp.id === mem)) return { id: mem, by: 'recurring' };
  const def = state.templates.find(tp => tp.id === state.settings.defaultTemplate);
  return { id: def ? def.id : 'general', by: 'default' };
}
/** Ghi chú này là cuộc họp lặp: ghi chú từ lịch, hoặc có ghi chú khác cùng tiêu đề đã chuẩn hoá */
export function isRecurring(n: Pick<Note, 'id' | 'title' | 'calendar'>): boolean {
  const key = titleKey(n.title); if (!key) return false;
  // Tiêu đề mặc định của ghi chú mới không phải cuộc họp lặp
  if (allLocales('editor.newNoteTitle').some(x => titleKey(x) === key)) return false;
  return !!n.calendar || state.notes.some(x => x.id !== n.id && titleKey(x.title) === key);
}
/** Nhớ mẫu cho các lần sau của cuộc họp lặp; áp luôn cho ghi chú cùng tiêu đề còn trống (lịch tạo sẵn ghi chú cho hôm nay và ngày mai).
    Trả số ghi chú đã đổi mẫu. */
export function rememberRecurring(n: Pick<Note, 'id' | 'title'>, tplId: string): number {
  const key = titleKey(n.title); if (!key) return 0;
  state.settings.tplRecurring = { ...(state.settings.tplRecurring || {}), [key]: tplId };
  let changed = 0;
  for (const x of state.notes) {
    if (x.id === n.id || titleKey(x.title) !== key || !isBlankNote(x) || x.template === tplId) continue;
    x.template = tplId; x.tplBy = 'recurring'; changed++;
  }
  return changed;
}
/** Ghi chú chưa có gì (chưa gõ, chưa ghi, chưa tóm tắt): đổi mẫu tự động không làm mất gì */
export function isBlankNote(n: Pick<Note, 'raw' | 'transcript' | 'enhanced'> & { audio?: unknown; doc?: unknown; shots?: unknown[] }): boolean {
  return !String(n.raw || '').trim() && !(n.transcript || []).length && !n.enhanced && !n.audio && !n.doc && !n.shots?.length;
}
/** Chuyển ghi chú còn trống, mẫu do mặc định chọn, vào thư mục: luật theo thư mục (hoặc tiêu đề) của mẫu áp lại */
export function repickOnMove(n: Note) {
  if (n.tplBy !== 'default' || !isBlankNote(n)) return;
  const p = pickTemplate(n.title, n.folder);
  if (p.by === 'title' || p.by === 'folder') { n.template = p.id; n.tplBy = p.by; }
}
