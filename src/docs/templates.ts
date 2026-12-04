import { state } from '../core/state';
import type { Template } from '../data/types';
import { getLocale, type Locale } from '../i18n';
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
