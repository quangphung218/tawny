import { esc } from '../core/dom';
import { fmtDate } from '../core/format';
import { whoName } from '../data/query';
import type { Note } from '../data/types';
import { t } from '../i18n';
import { docByLabel } from './write';

/* ---------- Xuất tài liệu (#57): Markdown có front-matter, và trang HTML để in hay lưu PDF ----------
   Hàm thuần, không đụng DOM. Mục trống ghi "Chưa có thông tin" để người đọc biết mục đó không bị bỏ sót. */

/** Chuỗi YAML một dòng: JSON của chuỗi là chuỗi YAML hợp lệ trong ngoặc kép */
const y = (s: string) => JSON.stringify(String(s ?? ''));

/** Markdown của tài liệu: front-matter (tiêu đề, ngày, giờ, người dự, mẫu, trạng thái, model) rồi từng mục theo thứ tự của mẫu */
export function docMarkdown(n: Note): string {
  const d = n.doc; if (!d) return '';
  const people = (n.attendees || []).map(id => whoName(n, id));
  const by = docByLabel(d);
  const front = ['---', `title: ${y(n.title)}`, `date: ${y(n.date)}`, n.start ? `time: ${y(n.start)}` : '', `attendees: [${people.map(y).join(', ')}]`, `template: ${y(d.name)}`, `status: ${y(t('docs.meta.status'))}`, by ? `generated_by: ${y(by)}` : '', '---'].filter(Boolean).join('\n');
  const body = d.sections.map(s => `## ${s.title}\n\n${s.empty || !s.body.trim() ? `_${t('docs.empty')}_` : s.body.trim()}\n`).join('\n');
  return `${front}\n\n# ${n.title}\n\n${body}`;
}

/** Trang HTML tự chứa để in (iframe ẩn, src/docs/view.ts printDoc). Mọi chữ đều escape; nội dung mục giữ xuống dòng. */
export function docPrintHtml(n: Note): string {
  const d = n.doc; if (!d) return '';
  const people = (n.attendees || []).map(id => whoName(n, id)).join(', ');
  const sec = d.sections.map(s => `<section><h2>${esc(s.title)}</h2>${s.empty || !s.body.trim() ? `<p class="empty">${esc(t('docs.empty'))}</p>` : `<div class="body">${esc(s.body.trim())}</div>`}</section>`).join('');
  return `<!DOCTYPE html><html lang="${document.documentElement.lang || 'en'}"><head><meta charset="utf-8"><title>${esc(n.title)}</title><style>
body{font:11pt/1.5 -apple-system,"Segoe UI",Roboto,sans-serif;color:#111;margin:18mm}
h1{font-size:20pt;margin:0 0 4pt}.meta{color:#555;margin:0 0 14pt}h2{font-size:13pt;margin:14pt 0 4pt;border-bottom:1px solid #ccc;padding-bottom:2pt}
.body{white-space:pre-wrap}.empty{color:#777;font-style:italic}section{break-inside:avoid}
</style></head><body><h1>${esc(n.title)}</h1><p class="meta">${esc([d.name, fmtDate(n.date) + (n.start ? ' · ' + n.start : ''), people].filter(Boolean).join(' · '))}</p>${sec}</body></html>`;
}
