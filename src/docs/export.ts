import { esc } from '../core/dom';
import { fmtDate } from '../core/format';
import { attendeesOf } from '../data/attendees';
import { whoName } from '../data/query';
import type { Note } from '../data/types';
import { t } from '../i18n';
import { docByLabel } from './write';
import { fmtTimer } from '../core/format';
import { MEDIA_RE } from '../media/store';

/* ---------- Xuất tài liệu (#57): Markdown có front-matter, và trang HTML để in hay lưu PDF ----------
   Hàm thuần, không đụng DOM. Mục trống ghi "Chưa có thông tin" để người đọc biết mục đó không bị bỏ sót. */

/** Chuỗi YAML một dòng: JSON của chuỗi là chuỗi YAML hợp lệ trong ngoặc kép */
const y = (s: string) => JSON.stringify(String(s ?? ''));

/** Markdown của tài liệu: front-matter (tiêu đề, ngày, giờ, người dự, mẫu, trạng thái, model) rồi từng mục theo thứ tự của mẫu */
export function docMarkdown(n: Note): string {
  const d = n.doc; if (!d) return '';
  const people = attendeesOf(n).map(id => whoName(n, id));
  const by = docByLabel(d);
  const front = ['---', `title: ${y(n.title)}`, `date: ${y(n.date)}`, n.start ? `time: ${y(n.start)}` : '', `attendees: [${people.map(y).join(', ')}]`, `template: ${y(d.name)}`, `status: ${y(t('docs.meta.status'))}`, by ? `generated_by: ${y(by)}` : '', '---'].filter(Boolean).join('\n');
  const body = d.sections.map(s => `## ${s.title}\n\n${s.empty || !s.body.trim() ? `_${t('docs.empty')}_` : s.body.trim()}\n`).join('\n');
  return `${front}\n\n# ${n.title}\n\n${body}`;
}

/** Nội dung một mục để in: chữ escape, `![chú thích](media:id)` thành ảnh nhúng khi có trong imgs (id → data URL), không có thì giữ chú thích */
function bodyHtml(body: string, imgs: Record<string, string>): string {
  let out = ''; let last = 0;
  for (const m of body.matchAll(MEDIA_RE)) {
    out += esc(body.slice(last, m.index)); last = (m.index || 0) + m[0].length;
    const src = imgs[m[2]];
    out += src ? `<figure><img src="${esc(src)}" alt="${esc(m[1])}">${m[1] ? `<figcaption>${esc(m[1])}</figcaption>` : ''}</figure>` : esc(`[${m[1] || t('media.caption.default')}]`);
  }
  return out + esc(body.slice(last));
}
/** Mục ảnh chụp, clip của ghi chú khi in: ảnh có trong imgs thì nhúng kèm mốc; clip và ảnh thiếu chỉ ghi một dòng */
function shotsHtml(n: Note, imgs: Record<string, string>): string {
  const shots = n.shots || []; if (!shots.length) return '';
  const items = shots.map(s => {
    const time = fmtTimer(s.t);
    if (s.kind === 'video') return `<p class="empty">${esc(t('media.clip.notInPdf', { time }))}</p>`;
    const src = imgs[s.id]; const cap = t('media.shot.caption', { time });
    return src ? `<figure><img src="${esc(src)}" alt="${esc(cap)}"><figcaption>${esc(cap)}</figcaption></figure>` : `<p class="empty">${esc(cap)}</p>`;
  }).join('');
  return `<section class="shots"><h2>${esc(t('media.shot.label'))}</h2>${items}</section>`;
}
/** Trang HTML tự chứa để in (iframe ẩn, src/docs/view.ts printDoc). Mọi chữ đều escape; nội dung mục giữ xuống dòng.
    imgs: id ảnh → data URL (media/export.ts printImages), để PDF có ảnh của mục và ảnh chụp màn hình (#58). */
export function docPrintHtml(n: Note, imgs: Record<string, string> = {}): string {
  const d = n.doc; if (!d) return '';
  const people = attendeesOf(n).map(id => whoName(n, id)).join(', ');
  const sec = d.sections.map(s => `<section><h2>${esc(s.title)}</h2>${s.empty || !s.body.trim() ? `<p class="empty">${esc(t('docs.empty'))}</p>` : `<div class="body">${bodyHtml(s.body.trim(), imgs)}</div>`}</section>`).join('') + shotsHtml(n, imgs);
  return `<!DOCTYPE html><html lang="${esc(document.documentElement.lang || 'en')}"><head><meta charset="utf-8"><title>${esc(n.title)}</title><style>
body{font:11pt/1.5 -apple-system,"Segoe UI",Roboto,sans-serif;color:#111;margin:18mm}
h1{font-size:20pt;margin:0 0 4pt}.meta{color:#555;margin:0 0 14pt}h2{font-size:13pt;margin:14pt 0 4pt;border-bottom:1px solid #ccc;padding-bottom:2pt}
.body{white-space:pre-wrap}.empty{color:#777;font-style:italic}section{break-inside:avoid}
figure{margin:6pt 0;break-inside:avoid}figure img{max-width:100%;max-height:120mm}figcaption{color:#555;font-size:9pt}
</style></head><body><h1>${esc(n.title)}</h1><p class="meta">${esc([d.name, fmtDate(n.date) + (n.start ? ' · ' + n.start : ''), people].filter(Boolean).join(' · '))}</p>${sec}</body></html>`;
}
