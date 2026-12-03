import { aiCfg } from '../config/ai';
import { $, esc } from '../core/dom';
import { save } from '../data/save';
import { llmChat } from './llm';
import { llmBase, localOnlyText, provOf, streamErrorText } from './providers';
import { meetingContext } from './summary';

/* ---------- Hỏi đáp về cuộc họp bằng model đang chọn (trên máy hay đám mây, đều gọi thật) ---------- */
function chatUse() { const c = aiCfg().llm; return c.chat && c.chat.on && c.chat.model ? { ...c, model: c.chat.model } : c; }

export async function chatReal(n, q, bubble) {
  const { ctx } = meetingContext(n, 16000);
  const sum = n.enhanced ? `\n\nBản tóm tắt hiện có:\n${n.enhanced.summary}` : '';
  const hist = (n.chat || []).slice(-7, -1).map(m => ({ role: m.role === 'me' ? 'user' : 'assistant', content: m.text || String(m.html || '').replace(/<[^>]+>/g, ' ') }));
  const messages = [{ role: 'system', content: `Bạn trả lời câu hỏi về một cuộc họp, bằng tiếng Việt, ngắn gọn. Chỉ dựa trên nội dung dưới đây; nếu không có thông tin thì nói rõ là cuộc họp không nhắc tới.\n\n${ctx}${sum}` }, ...hist, { role: 'user', content: q }];
  const use = chatUse(); const by = `<span class="bubble-by">${esc(provOf('llm').name)} · ${esc(use.model)}</span>`;
  // Chữ đã hiện dần: lỗi giữa chừng thì giữ trong bong bóng để đọc tiếp, nhưng không lưu vào n.chat như câu trả lời đủ (#85)
  let partial = '';
  try {
    const text = await llmChat({ use, messages, onToken: (_, all) => { if (!partial) bubble.innerHTML = ''; partial = all; bubble.innerHTML = esc(all).replace(/\n/g, '<br>'); const log = $('#chat-log'); if (log) log.scrollTop = log.scrollHeight; } });
    const html = esc(text.trim() || 'Model không trả lời gì.').replace(/\n/g, '<br>') + by;
    n.chat.push({ role: 'ai', html, text }); save(); bubble.id = ''; bubble.innerHTML = html;
  } catch (err) {
    const html = `${partial ? `${esc(partial).replace(/\n/g, '<br>')}<br><br><strong>Câu trả lời chưa xong.</strong>` : '<strong>Chưa hỏi được model.</strong>'} ${err.cloud ? esc(err.message) : err.kind === 'local-only' ? localOnlyText(err.model, err.provider) : streamErrorText(err) ? streamErrorText(err) : err.kind === 'http' ? `Lỗi ${err.status}.` : err.kind === 'ctx' ? `Câu hỏi kèm lịch sử hỏi đáp dài quá ngữ cảnh tối đa ${err.max} token. Hỏi ngắn hơn rồi thử lại.` : `Không gọi được ${esc(llmBase())}.`} <a href="#/ai">Kiểm tra Model AI</a>`;
    bubble.id = ''; bubble.innerHTML = html;
  }
}
