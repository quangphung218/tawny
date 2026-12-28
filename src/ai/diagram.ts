import { $, esc } from '../core/dom';
import { isTyping } from '../core/morph';
import { toast } from '../core/toast';
import { noteById } from '../data/query';
import { save, saveSoon } from '../data/save';
import type { Note } from '../data/types';
import { t } from '../i18n';
import { onRawChanged } from '../media/view';
import { showMine } from '../screens/editor';
import { llmChat } from './llm';
import { streamErrorText, unreachableText } from './providers';
import { meetingLang, p } from './prompts';
import { meetingContext, needLLMModel } from './summary';

/* ---------- AI "Vẽ sơ đồ" (#58): model đang chọn vẽ một sơ đồ Mermaid từ lời thoại, ghi chú tay và tóm tắt ----------
   Cùng nhà cung cấp và ngân sách ngữ cảnh như Hỏi đáp (ai/chat.ts): meetingContext cắt lời thoại dài, llmChat chặn
   prompt vượt trần. Câu trả lời phải là khối mermaid parse được; sai cú pháp thì báo, không chèn gì vào ghi chú. */

/** Ký tự lời thoại tối đa gửi model, như Hỏi đáp */
export const DIAGRAM_CTX = 16000;

export function diagramMessages(n: Note) {
  const l = meetingLang(n);
  const { ctx } = meetingContext(n, DIAGRAM_CTX);
  const sum = n.enhanced && n.enhanced.summary ? `\n\n${p(l, 'prompts.currentSummary', { summary: n.enhanced.summary })}` : '';
  return [{ role: 'system', content: `${p(l, 'prompts.diagramSystem')}\n\n${ctx}${sum}` }, { role: 'user', content: p(l, 'prompts.diagramAsk') }];
}

/** Từ khoá mở đầu của các loại sơ đồ Mermaid thường gặp */
const KIND_RE = /^(graph|flowchart|sequenceDiagram|classDiagram|stateDiagram(-v2)?|erDiagram|journey|gantt|pie|mindmap|timeline)\b/;
/** Code Mermaid trong câu trả lời: khối ```mermaid đầu tiên; không có thì khối ``` đầu tiên mở bằng loại sơ đồ; không có thì cả câu
    trả lời nếu nó mở bằng loại sơ đồ. Không tìm thấy thì rỗng. */
export function extractMermaid(reply: string): string {
  const s = String(reply || '').replace(/\r\n/g, '\n');
  const tagged = /```mermaid[ \t]*\n([\s\S]*?)```/.exec(s);
  if (tagged) return tagged[1].trim();
  for (const m of s.matchAll(/```[a-z]*[ \t]*\n([\s\S]*?)```/g)) { const body = m[1].trim(); if (KIND_RE.test(body)) return body; }
  const bare = s.trim();
  return KIND_RE.test(bare) && !bare.includes('```') ? bare : '';
}

/** Kiểm cú pháp bằng mermaid.parse (nạp lúc cần, như khung xem trước). Lỗi nạp thư viện tính là không hợp lệ. */
export async function validMermaid(src: string, parse: (s: string) => Promise<unknown> = mermaidParse): Promise<boolean> {
  if (!src.trim()) return false;
  try { return !!(await parse(src)); } catch { return false; }
}
async function mermaidParse(src: string) { const mm = (await import('mermaid')).default; return mm.parse(src, { suppressErrors: true }); }

/** Khối sơ đồ thêm vào cuối ghi chú tay. Ô ghi chú của ghi chú đó đang mở thì thêm qua ô (giữ con trỏ và chữ đang gõ, vì mỗi phím
    ghi n.raw = ô.value); không mở thì sửa n.raw rồi lưu. */
export function appendDiagram(n: Note, src: string) {
  const block = '```mermaid\n' + src.trim() + '\n```\n';
  const area = $('#notes-area') as HTMLTextAreaElement | null;
  if (area && area.isConnected && area.dataset.note === n.id) {
    const v = area.value; const sep = !v.trim() ? '' : v.endsWith('\n\n') ? '' : v.endsWith('\n') ? '\n' : '\n\n';
    area.setRangeText(sep + block, v.length, v.length, 'preserve');
    n.raw = area.value; saveSoon({ id: n.id, field: 'raw', value: n.raw });
  } else {
    const v = n.raw.replace(/\s+$/, '');
    n.raw = (v ? v + '\n\n' : '') + block;
  }
  save();
  onRawChanged(n);
}

/** Câu lỗi khi gọi model hỏng, cùng cách phân loại với Hỏi đáp (chatErrorHtml) */
function reasonOf(err: any): string {
  if (err && err.cloud) return esc(err.message);
  const s = streamErrorText(err); if (s) return s;
  if (err && err.kind === 'http') return t('ai.err.http', { status: err.status });
  if (err && err.kind === 'ctx') return t('ai.chat.ctx', { max: err.max });
  // Thông báo nhanh không có chỗ cho phần Chi tiết: chỉ nói server chưa chạy (#191)
  return unreachableText();
}

let busy = false;
export const diagramBusy = () => busy;
/** Menu … › Vẽ sơ đồ. Một sơ đồ một lúc. Ghi chú lấy lại khi model trả về: đã bị xoá thì bỏ kết quả. */
export async function drawDiagram(noteId: string, parse?: (s: string) => Promise<unknown>) {
  const n0 = noteById(noteId); if (!n0) return;
  if (busy) { toast(t('media.diagram.busy'), 'info'); return; }
  if (!(n0.raw.trim() || n0.transcript.length || (n0.enhanced && n0.enhanced.summary))) { toast(t('media.diagram.empty'), 'error'); return; }
  if (needLLMModel()) return;
  busy = true;
  toast(t('media.diagram.running'), 'info', 2500);
  try {
    const reply = await llmChat({ messages: diagramMessages(n0) });
    const src = extractMermaid(reply);
    if (!(await validMermaid(src, parse))) { toast(t('media.diagram.invalid'), 'error', 6000); return; }
    const n = noteById(noteId); if (!n) return;
    if (!isTyping(document.activeElement || document.body)) showMine(n); // đang gõ chỗ khác thì không đổi tab giữa chừng
    appendDiagram(n, src);
    toast(t('media.diagram.added'), 'success');
  } catch (err) {
    toast(t('media.diagram.failed', { reason: reasonOf(err) }), 'error', 8000);
  } finally { busy = false; }
}
