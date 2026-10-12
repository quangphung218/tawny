import { esc } from '../core/dom';
import { fmtDate } from '../core/format';
import { whoName } from '../data/query';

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

/** Bản tóm tắt dạng Markdown: tiêu đề, ngày giờ, người dự và các mục của bản tóm tắt; không kèm lời thoại. Mục rỗng thì bỏ. */
export function summaryMarkdown(n) {
  let md = `# ${n.title}\n\n${byline(n)}\n`;
  const e = n.enhanced;
  if (!e) return md + '\n_Chưa tóm tắt._\n';
  const sec = (title, body) => { if (body) md += `\n## ${title}\n${body}\n`; };
  sec('Tổng quan', String(e.summary || '').trim());
  sec('Điểm chính', list(e.points).map(p => '- ' + p).join('\n'));
  sec('Quyết định', list(e.decisions).map(p => '- ' + p).join('\n'));
  sec('Việc cần làm', (e.actions || []).map(a => { const o = ownerOf(n, a); return `- [${a.done ? 'x' : ' '}] ${a.text}${o ? ` (${o})` : ''}`; }).join('\n'));
  sec('Câu hỏi còn mở', list(e.questions).map(p => '- ' + p).join('\n'));
  return md;
}

/** Ghi chú đầy đủ dạng Markdown: bản tóm tắt, ghi chú tay và lời thoại; tên người nói theo tên đã đặt. */
export function noteMarkdown(n) {
  let md = `# ${n.title}\n\n${byline(n)}\n\n`;
  if (n.enhanced) { const e = n.enhanced; md += `## Tổng quan\n${e.summary}\n\n## Điểm chính\n${e.points.map(p => '- ' + p).join('\n')}\n\n## Quyết định\n${e.decisions.map(p => '- ' + p).join('\n') || '-'}\n\n## Việc cần làm\n${e.actions.map(a => `- [${a.done ? 'x' : ' '}] ${a.text}`).join('\n') || '-'}\n\n`; if (e.questions.length) md += `## Câu hỏi còn mở\n${e.questions.map(p => '- ' + p).join('\n')}\n\n`; }
  if (n.raw.trim()) md += `## Ghi chú của tôi\n${keepLines(n.raw)}\n\n`;
  if (n.transcript.length) md += `## Lời thoại\n${n.transcript.map(t => `**${whoName(n, t[0])}:** ${t[1]}`).join('\n\n')}\n`;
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
