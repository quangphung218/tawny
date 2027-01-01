import { isLocalSummary } from '../ai/local-summary';
import { esc } from '../core/dom';
import { fmtDate, fmtTimer } from '../core/format';
import { attendeesOf } from '../data/attendees';
import { ownerName, unassigned } from '../data/people';
import { folderOf, whoName } from '../data/query';
import type { ActionItem, Enhanced } from '../data/types';
import { lineTime } from '../transcript/times';
import { lineReader } from '../transcript/translated';
import { t } from '../i18n';

/* =====================================================================
   XUẤT GHI CHÚ — hàm định dạng thuần (không đụng DOM), dùng cho menu Xuất file
   ===================================================================== */
/** Ngày giờ của cuộc họp: "Thứ Hai, 6/10 · 09:30"; withYear: "Thứ Hai, 6/10/2026 · 09:30" */
export const when = (n, withYear = false) => `${fmtDate(n.date, true, withYear)}${n.start ? ' · ' + n.start : ''}`;
const people = n => attendeesOf(n).map(id => whoName(n, id)).join(', ');
const list = (arr): string[] => (arr || []).filter(x => String(x || '').trim());
/** Dòng đầu của bản Markdown: "Thứ Hai, 6/10 · 09:30 · Người dự: …" (một dòng, Markdown không gộp) */
const byline = n => `${when(n)}${people(n) ? ` · ${t('exporter.attendees')} ${people(n)}` : ''}`;
/** Giữ xuống dòng của chữ người dùng gõ trong Markdown: dòng chữ liền trước một dòng chữ khác (không phải mục danh sách
    hay tiêu đề) thêm hai dấu cách cuối dòng, để trình xem không gộp thành một đoạn */
const keepLines = (s: string) => s.split('\n').map((l, i, a) => (l.trim() && a[i + 1]?.trim() && !/^\s*([-*+]|\d+[.)])\s|^\s*#/.test(a[i + 1]) ? l.replace(/\s*$/, '  ') : l)).join('\n');

/** Người làm ghi cạnh việc: model không trả tên thì "Chưa giao" (#350) */
const taskOwner = (a: ActionItem, name: (a: ActionItem) => string) => (unassigned(a) ? t('exporter.noOwner') : name(a));
/** Tiêu đề của mục quyết định: tóm tắt nhanh chỉ chép các câu có thể là quyết định (#394) */
const decisionsTitle = (e: Enhanced) => t(isLocalSummary(e) ? 'editor.quote.maybeTitle' : 'exporter.decisions');
/** Các mục của bản tóm tắt dạng Markdown ("\n## Tổng quan\n…\n" …), mục rỗng thì bỏ; việc cần làm kèm người làm */
function summarySections(n): string {
  const e = n.enhanced; let md = '';
  const sec = (title, body) => { if (body) md += `\n## ${title}\n${body}\n`; };
  sec(t('exporter.overview'), String(e.summary || '').trim());
  sec(t('exporter.points'), list(e.points).map(p => '- ' + p).join('\n'));
  sec(decisionsTitle(e), list(e.decisions).map(p => '- ' + p).join('\n'));
  sec(t('exporter.tasks'), (e.actions || []).map(a => { const o = taskOwner(a, () => ownerName(n, a)); return `- [${a.done ? 'x' : ' '}] ${a.text}${o ? ` (${o})` : ''}`; }).join('\n'));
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
    ghi chú tay và lời thoại kèm mốc [mm:ss]; tên người nói theo tên đã đặt.
    shown: nút Xuất dùng cách xem lời thoại đang chọn (#287). Thiếu thì bản gốc: chữ gửi cho agent và bản tự đồng bộ vào thư mục Markdown. */
export function noteMarkdown(n, shown = false) {
  let md = `# ${n.title}\n\n${byline(n)}\n`;
  const filed = filedUnder(n);
  if (filed) md += `\n${filed}\n`;
  if (n.enhanced) md += summarySections(n);
  md += '\n';
  if (n.raw.trim()) md += `## ${t('exporter.myNotes')}\n${keepLines(n.raw)}\n\n`;
  const text = shown ? lineReader(n, '\n\n') : l => l[1];
  if (n.transcript.length) md += `## ${t('exporter.transcript')}\n${n.transcript.map((ln, i) => `[${fmtTimer(lineTime(ln, i))}] **${whoName(n, ln[0])}:** ${text(ln)}`).join('\n\n')}\n`;
  return md;
}

/** Các mục của bản tóm tắt dạng HTML, mọi chữ đều được escape; mục rỗng thì bỏ. head: vẽ tiêu đề mục. Trang chia sẻ có dáng riêng (minutes-page.ts) */
function summarySectionsHtml(n, head: (title: string) => string): string {
  const e = n.enhanced; if (!e) return '';
  const ul = (items: string[]) => `<ul>${items.map(x => `<li>${x}</li>`).join('')}</ul>`;
  let html = '';
  const sec = (title, body) => { if (body) html += head(title) + body; };
  const sum = String(e.summary || '').trim();
  sec(t('exporter.overview'), sum ? `<p>${esc(sum)}</p>` : '');
  const bullets = arr => { const l = list(arr); return l.length ? ul(l.map(x => esc(String(x)))) : ''; };
  sec(t('exporter.points'), bullets(e.points));
  sec(decisionsTitle(e), bullets(e.decisions));
  sec(t('exporter.tasks'), (e.actions || []).length ? ul(e.actions.map(a => { const o = taskOwner(a, () => ownerName(n, a)); return `${a.done ? '☑' : '☐'} ${esc(String(a.text ?? ''))}${o ? ` (${esc(o)})` : ''}`; })) : '');
  sec(t('exporter.questions'), bullets(e.questions));
  return html;
}

/** Bản tóm tắt dạng HTML đơn giản (h3, ul, b) để dán vào Slack, email; mọi chữ đều được escape. */
export function summaryHtml(n) {
  const html = `<h3>${esc(n.title)}</h3><p>${esc(when(n))}${people(n) ? `<br><b>${t('exporter.attendees')}</b> ${esc(people(n))}` : ''}</p>`;
  if (!n.enhanced) return html + `<p><i>${t('exporter.notSummarized')}</i></p>`;
  return html + summarySectionsHtml(n, title => `<p><b>${title}</b></p>`);
}

/** Tên file xuất theo ngôn ngữ giao diện. base: tên ghi chú đã slug (events/click.ts) */
export function summaryFileName(base: string) { return `${base}-${t('exporter.file.summarySuffix')}.md`; }
export function allNotesFileName() { return `${t('exporter.file.all')}.md`; }
