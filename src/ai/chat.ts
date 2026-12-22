import { noteById } from '../data/query';
import { aiCfg } from '../config/ai';
import { $, esc } from '../core/dom';
import { t } from '../i18n';
import { save } from '../data/save';
import { llmChat } from './llm';
import { detailsHtml } from '../core/details';
import { cliExtraHtml, llmBase, provOf, streamErrorText, unreachableText } from './providers';
import { meetingLang, p } from './prompts';
import { meetingContext } from './summary';
import { shotsReady } from '../media/ocr';

/* ---------- Hỏi đáp về cuộc họp bằng model đang chọn (trên máy hay đám mây, đều gọi thật) ---------- */
export function chatUse() { const c = aiCfg().llm; return c.chat && c.chat.on && c.chat.model ? { ...c, model: c.chat.model } : c; }

export async function chatReal(n, q, bubble) {
  // Lịch sử lấy trước khi chờ đọc ảnh (#265): câu hỏi gửi thêm trong lúc chờ không lẫn vào request này
  const hist = (n.chat || []).slice(-7, -1).map(m => ({ role: m.role === 'me' ? 'user' : 'assistant', content: m.text || String(m.html || '').replace(/<[^>]+>/g, ' ') }));
  await shotsReady(n);
  // Ghi chú đã vào thùng rác (#316): không gửi đi, không ghi câu trả lời
  const gone = () => noteById(n.id) !== n; if (gone()) return;
  const l = meetingLang(n); const sys = p(l, 'prompts.chatSystem');
  const sum = n.enhanced ? `\n\n${p(l, 'prompts.currentSummary', { summary: n.enhanced.summary })}` : '';
  const reserve = sys.length + sum.length + q.length + hist.reduce((s, m) => s + m.content.length, 0) + 200;
  const { ctx } = meetingContext(n, 16000, reserve);
  const messages = [{ role: 'system', content: `${sys}\n\n${ctx}${sum}` }, ...hist, { role: 'user', content: q }];
  const use = chatUse(); const by = `<span class="bubble-by">${esc(provOf('llm').name)} · ${esc(use.model)}</span>`;
  // Chữ đã hiện dần: lỗi giữa chừng thì giữ trong bong bóng để đọc tiếp, nhưng không lưu vào n.chat như câu trả lời đủ (#85)
  let partial = '';
  try {
    const text = await llmChat({ use, messages, onToken: (_, all) => { if (!partial) bubble.innerHTML = ''; partial = all; bubble.innerHTML = esc(all).replace(/\n/g, '<br>'); const log = $('#chat-log'); if (log) log.scrollTop = log.scrollHeight; } });
    if (gone()) return;
    const html = esc(text.trim() || t('ai.chat.noReply')).replace(/\n/g, '<br>') + by;
    n.chat.push({ role: 'ai', html, text }); save(); bubble.id = ''; bubble.innerHTML = html;
  } catch (err) {
    bubble.id = ''; bubble.innerHTML = chatErrorHtml(err, partial);
  }
}
/** Bong bóng khi hỏi lỗi: phần chữ đã nhận (nếu có) và lý do, dùng chung cho Hỏi đáp trong ghi chú và Hỏi nhiều cuộc họp (ai/ask.ts) */
export function chatErrorHtml(err, partial = '') {
  // Không gọi được server (#191): nói bằng lời người dùng, địa chỉ để trong Chi tiết
  const unreachable = !err.cloud && !streamErrorText(err) && err.kind !== 'http' && err.kind !== 'ctx';
  const reason = err.cloud ? esc(err.message) : streamErrorText(err) ? streamErrorText(err) : err.kind === 'http' ? t('ai.err.http', { status: err.status }) : err.kind === 'ctx' ? t('ai.chat.ctx', { max: err.max }) : unreachableText();
  return `${partial ? `${esc(partial).replace(/\n/g, '<br>')}<br><br><strong>${t('ai.chat.unfinished')}</strong>` : `<strong>${t('ai.chat.failed')}</strong>`} ${reason} <a href="#/settings/ai">${t('ai.chat.checkModels')}</a>${unreachable ? detailsHtml(t('ai.err.cantReachCode', { url: esc(llmBase()) })) : ''}${err.cli ? cliExtraHtml(err) : ''}`;
}
