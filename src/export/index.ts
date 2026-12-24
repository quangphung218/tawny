import { esc } from '../core/dom';
import { fmtDate, fmtTimer } from '../core/format';
import { ownerName } from '../data/people';
import { folderOf, whoName } from '../data/query';
import type { ActionItem } from '../data/types';
import { lineTime } from '../transcript/times';
import { t } from '../i18n';

/* =====================================================================
   XUẤT GHI CHÚ — hàm định dạng thuần (không đụng DOM), dùng cho menu Xuất file
   ===================================================================== */
/** Ngày giờ của cuộc họp: "Thứ Hai, 6/10 · 09:30"; withYear: "Thứ Hai, 6/10/2026 · 09:30" */
export const when = (n, withYear = false) => `${fmtDate(n.date, true, withYear)}${n.start ? ' · ' + n.start : ''}`;
const people = n => (n.attendees || []).map(id => whoName(n, id)).join(', ');
const list = (arr): string[] => (arr || []).filter(x => String(x || '').trim());
/** Dòng đầu chung cho Markdown và Slack: "Thứ Hai, 6/10 · 09:30 · Người dự: …" (một dòng, Markdown không gộp) */
const byline = n => `${when(n)}${n.attendees && n.attendees.length ? ` · ${t('exporter.attendees')} ${people(n)}` : ''}`;
/** Giữ xuống dòng của chữ người dùng gõ trong Markdown: dòng chữ liền trước một dòng chữ khác (không phải mục danh sách
    hay tiêu đề) thêm hai dấu cách cuối dòng, để trình xem không gộp thành một đoạn */
const keepLines = (s: string) => s.split('\n').map((l, i, a) => (l.trim() && a[i + 1]?.trim() && !/^\s*([-*+]|\d+[.)])\s|^\s*#/.test(a[i + 1]) ? l.replace(/\s*$/, '  ') : l)).join('\n');

/** Các mục của bản tóm tắt dạng Markdown ("\n## Tổng quan\n…\n" …), mục rỗng thì bỏ; việc cần làm kèm người làm */
function summarySections(n): string {
  const e = n.enhanced; let md = '';
  const sec = (title, body) => { if (body) md += `\n## ${title}\n${body}\n`; };
  sec(t('exporter.overview'), String(e.summary || '').trim());
  sec(t('exporter.points'), list(e.points).map(p => '- ' + p).join('\n'));
  sec(t('exporter.decisions'), list(e.decisions).map(p => '- ' + p).join('\n'));
  sec(t('exporter.tasks'), (e.actions || []).map(a => { const o = ownerName(n, a); return `- [${a.done ? 'x' : ' '}] ${a.text}${o ? ` (${o})` : ''}`; }).join('\n'));
  sec(t('exporter.questions'), list(e.questions).map(p => '- ' + p).join('\n'));
  return md;
}

/** Bản tóm tắt dạng Markdown: tiêu đề, ngày giờ, người dự và các mục của bản tóm tắt; không kèm lời thoại. Mục rỗng thì bỏ. */
export function summaryMarkdown(n) {
  const md = `# ${n.title}\n\n${byline(n)}\n`;
  if (!n.enhanced) return md + `\n_${t('exporter.notSummarized')}_\n`;
  return md + summarySections(n);
}

/** Dòng "Thư mục: … · Nhãn: …" dưới byline; ghi chú không thư mục, không nhãn thì rỗng */
function filedUnder(n): string {
  const f = n.folder ? folderOf(n.folder) : null;
  const tags = list(n.tags);
  return [f ? `${t('exporter.folder')} ${f.name}` : '', tags.length ? `${t('exporter.tags')} ${tags.join(', ')}` : ''].filter(Boolean).join(' · ');
}

/** Ghi chú đầy đủ dạng Markdown (#86: giữ đủ như trong app): thư mục và nhãn, bản tóm tắt (việc cần làm kèm người làm),
    ghi chú tay và lời thoại kèm mốc [mm:ss]; tên người nói theo tên đã đặt. */
export function noteMarkdown(n) {
  let md = `# ${n.title}\n\n${byline(n)}\n`;
  const filed = filedUnder(n);
  if (filed) md += `\n${filed}\n`;
  if (n.enhanced) md += summarySections(n);
  md += '\n';
  if (n.raw.trim()) md += `## ${t('exporter.myNotes')}\n${keepLines(n.raw)}\n\n`;
  if (n.transcript.length) md += `## ${t('exporter.transcript')}\n${n.transcript.map((ln, i) => `[${fmtTimer(lineTime(ln, i))}] **${whoName(n, ln[0])}:** ${ln[1]}`).join('\n\n')}\n`;
  return md;
}

/** Bản tóm tắt cho Slack (mrkdwn): *đậm*, • cho gạch đầu dòng, ☐/☑ cho việc cần làm. */
export function slackText(n) {
  const out = [`*${n.title}*`, byline(n)];
  const e = n.enhanced;
  if (!e) return out.concat('', `_${t('exporter.notSummarized')}_`).join('\n');
  const sec = (title, lines: string[]) => { if (lines.length) out.push('', `*${title}*`, ...lines); };
  const sum = String(e.summary || '').trim();
  sec(t('exporter.overview'), sum ? [sum] : []);
  sec(t('exporter.points'), list(e.points).map(p => '• ' + p));
  sec(t('exporter.decisions'), list(e.decisions).map(p => '• ' + p));
  sec(t('exporter.tasks'), (e.actions || []).map(a => { const o = ownerName(n, a); return `${a.done ? '☑' : '☐'} ${a.text}${o ? ` (${o})` : ''}`; }));
  sec(t('exporter.questions'), list(e.questions).map(p => '• ' + p));
  return out.join('\n');
}

/** Các mục của bản tóm tắt dạng HTML, mọi chữ đều được escape; mục rỗng thì bỏ. head: vẽ tiêu đề mục. owner: tên người làm,
    text: câu chữ của mục (trang chia sẻ ẩn tên, share-page.ts) */
export function summarySectionsHtml(n, head: (title: string) => string, owner: (a: ActionItem) => string = a => ownerName(n, a), text: (s: string) => string = s => s): string {
  const e = n.enhanced; if (!e) return '';
  const ul = (items: string[]) => `<ul>${items.map(x => `<li>${x}</li>`).join('')}</ul>`;
  let html = '';
  const sec = (title, body) => { if (body) html += head(title) + body; };
  const sum = String(e.summary || '').trim();
  sec(t('exporter.overview'), sum ? `<p>${esc(text(sum))}</p>` : '');
  const bullets = arr => { const l = list(arr); return l.length ? ul(l.map(x => esc(text(String(x))))) : ''; };
  sec(t('exporter.points'), bullets(e.points));
  sec(t('exporter.decisions'), bullets(e.decisions));
  sec(t('exporter.tasks'), (e.actions || []).length ? ul(e.actions.map(a => { const o = owner(a); return `${a.done ? '☑' : '☐'} ${esc(text(String(a.text ?? '')))}${o ? ` (${esc(o)})` : ''}`; })) : '');
  sec(t('exporter.questions'), bullets(e.questions));
  return html;
}

/** Bản tóm tắt dạng HTML đơn giản (h3, ul, b) để dán vào Slack, email; mọi chữ đều được escape. */
export function summaryHtml(n) {
  const html = `<h3>${esc(n.title)}</h3><p>${esc(when(n))}${n.attendees && n.attendees.length ? `<br><b>${t('exporter.attendees')}</b> ${esc(people(n))}` : ''}</p>`;
  if (!n.enhanced) return html + `<p><i>${t('exporter.notSummarized')}</i></p>`;
  return html + summarySectionsHtml(n, title => `<p><b>${title}</b></p>`);
}

/** Tên file xuất theo ngôn ngữ giao diện. base: tên ghi chú đã slug (events/click.ts) */
export function summaryFileName(base: string) { return `${base}-${t('exporter.file.summarySuffix')}.md`; }
export function allNotesFileName() { return `${t('exporter.file.all')}.md`; }
