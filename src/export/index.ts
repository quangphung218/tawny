import { esc } from '../core/dom';
import { fmtDate, fmtTimer } from '../core/format';
import { folderOf, whoName } from '../data/query';
import { lineTime } from '../transcript/times';

/* =====================================================================
   XUẤT GHI CHÚ — hàm định dạng thuần (không đụng DOM), dùng cho menu Xuất file
   ===================================================================== */
/** Ngày giờ của cuộc họp: "Thứ Hai, 6/10 · 09:30" */
const when = n => `${fmtDate(n.date)}${n.start ? ' · ' + n.start : ''}`;
const people = n => (n.attendees || []).map(id => whoName(n, id)).join(', ');
/** Người làm của một việc (bỏ trống nếu việc không gán ai) */
const ownerOf = (n, a) => a.owner ? whoName(n, a.owner) : '';
const list = (arr): string[] => (arr || []).filter(x => String(x || '').trim());
/** Dòng đầu chung cho Markdown và Slack: "Thứ Hai, 6/10 · 09:30 · Người dự: …" (một dòng, Markdown không gộp) */
const byline = n => `${when(n)}${n.attendees && n.attendees.length ? ` · Người dự: ${people(n)}` : ''}`;
/** Giữ xuống dòng của chữ người dùng gõ trong Markdown: dòng chữ liền trước một dòng chữ khác (không phải mục danh sách
    hay tiêu đề) thêm hai dấu cách cuối dòng, để trình xem không gộp thành một đoạn */
const keepLines = (s: string) => s.split('\n').map((l, i, a) => (l.trim() && a[i + 1]?.trim() && !/^\s*([-*+]|\d+[.)])\s|^\s*#/.test(a[i + 1]) ? l.replace(/\s*$/, '  ') : l)).join('\n');

/** Các mục của bản tóm tắt dạng Markdown ("\n## Tổng quan\n…\n" …), mục rỗng thì bỏ; việc cần làm kèm người làm */
function summarySections(n): string {
  const e = n.enhanced; let md = '';
  const sec = (title, body) => { if (body) md += `\n## ${title}\n${body}\n`; };
  sec('Tổng quan', String(e.summary || '').trim());
  sec('Điểm chính', list(e.points).map(p => '- ' + p).join('\n'));
  sec('Quyết định', list(e.decisions).map(p => '- ' + p).join('\n'));
  sec('Việc cần làm', (e.actions || []).map(a => { const o = ownerOf(n, a); return `- [${a.done ? 'x' : ' '}] ${a.text}${o ? ` (${o})` : ''}`; }).join('\n'));
  sec('Câu hỏi còn mở', list(e.questions).map(p => '- ' + p).join('\n'));
  return md;
}

/** Bản tóm tắt dạng Markdown: tiêu đề, ngày giờ, người dự và các mục của bản tóm tắt; không kèm lời thoại. Mục rỗng thì bỏ. */
export function summaryMarkdown(n) {
  const md = `# ${n.title}\n\n${byline(n)}\n`;
  if (!n.enhanced) return md + '\n_Chưa tóm tắt._\n';
  return md + summarySections(n);
}

/** Dòng "Thư mục: … · Nhãn: …" dưới byline; ghi chú không thư mục, không nhãn thì rỗng */
function filedUnder(n): string {
  const f = n.folder ? folderOf(n.folder) : null;
  const tags = list(n.tags);
  return [f ? `Thư mục: ${f.name}` : '', tags.length ? `Nhãn: ${tags.join(', ')}` : ''].filter(Boolean).join(' · ');
}

/** Ghi chú đầy đủ dạng Markdown (#86: giữ đủ như trong app): thư mục và nhãn, bản tóm tắt (việc cần làm kèm người làm),
    ghi chú tay và lời thoại kèm mốc [mm:ss]; tên người nói theo tên đã đặt. */
export function noteMarkdown(n) {
  let md = `# ${n.title}\n\n${byline(n)}\n`;
  const filed = filedUnder(n);
  if (filed) md += `\n${filed}\n`;
  if (n.enhanced) md += summarySections(n);
  md += '\n';
  if (n.raw.trim()) md += `## Ghi chú của tôi\n${keepLines(n.raw)}\n\n`;
  if (n.transcript.length) md += `## Lời thoại\n${n.transcript.map((t, i) => `[${fmtTimer(lineTime(t, i))}] **${whoName(n, t[0])}:** ${t[1]}`).join('\n\n')}\n`;
  return md;
}

/** Bản tóm tắt cho Slack (mrkdwn): *đậm*, • cho gạch đầu dòng, ☐/☑ cho việc cần làm. */
export function slackText(n) {
  const out = [`*${n.title}*`, byline(n)];
  const e = n.enhanced;
  if (!e) return out.concat('', '_Chưa tóm tắt._').join('\n');
  const sec = (title, lines: string[]) => { if (lines.length) out.push('', `*${title}*`, ...lines); };
  const sum = String(e.summary || '').trim();
  sec('Tổng quan', sum ? [sum] : []);
  sec('Điểm chính', list(e.points).map(p => '• ' + p));
  sec('Quyết định', list(e.decisions).map(p => '• ' + p));
  sec('Việc cần làm', (e.actions || []).map(a => { const o = ownerOf(n, a); return `${a.done ? '☑' : '☐'} ${a.text}${o ? ` (${o})` : ''}`; }));
  sec('Câu hỏi còn mở', list(e.questions).map(p => '• ' + p));
  return out.join('\n');
}

/** Bản tóm tắt dạng HTML đơn giản (h3, ul, b) để dán vào Slack, email; mọi chữ đều được escape. */
export function summaryHtml(n) {
  const ul = (items: string[]) => `<ul>${items.map(x => `<li>${x}</li>`).join('')}</ul>`;
  let html = `<h3>${esc(n.title)}</h3><p>${esc(when(n))}${n.attendees && n.attendees.length ? `<br><b>Người dự:</b> ${esc(people(n))}` : ''}</p>`;
  const e = n.enhanced;
  if (!e) return html + '<p><i>Chưa tóm tắt.</i></p>';
  const sec = (title, body) => { if (body) html += `<p><b>${title}</b></p>${body}`; };
  const sum = String(e.summary || '').trim();
  sec('Tổng quan', sum ? `<p>${esc(sum)}</p>` : '');
  const bullets = arr => { const l = list(arr); return l.length ? ul(l.map(esc)) : ''; };
  sec('Điểm chính', bullets(e.points));
  sec('Quyết định', bullets(e.decisions));
  sec('Việc cần làm', (e.actions || []).length ? ul(e.actions.map(a => { const o = ownerOf(n, a); return `${a.done ? '☑' : '☐'} ${esc(a.text)}${o ? ` (${esc(o)})` : ''}`; })) : '');
  sec('Câu hỏi còn mở', bullets(e.questions));
  return html;
}
