import { isCloud } from '../config/defaults';
import { todayISO } from '../core/clock';
import { $, esc, icon } from '../core/dom';
import { toast } from '../core/toast';
import { fmtDate } from '../core/format';
import { state, ui } from '../core/state';
import { askBudget, askLang, citedIndexes, packContext, rankNotes } from '../ai/ask';
import { chatErrorHtml, chatUse } from '../ai/chat';
import { llmChat } from '../ai/llm';
import { p } from '../ai/prompts';
import { provOf } from '../ai/providers';
import { needLLMModel } from '../ai/summary';
import { folderOf, noteById, sortedNotes } from '../data/query';
import { save } from '../data/save';
import type { Note } from '../data/types';
import { render } from '../router';
import { t } from '../i18n';
import { notesInView } from './notes';

/* =====================================================================
   HỎI NHIỀU CUỘC HỌP (#64): khung hỏi ở màn Hỏi Tawny #/ask (mọi ghi chú) và ở màn Ghi chú khi đang lọc thư mục hay nhãn
   (đúng các ghi chú đang hiện). #188: khung ở Trang chủ đã bỏ; câu hỏi gõ vào ⌘K (hàng "Hỏi Tawny") mở màn #/ask và gửi luôn. Lịch sử theo phạm vi ở state.ask, không ghi vào ghi chú nào.
   Chỉ trên máy: llmChat chặn model trên mạng như Hỏi đáp trong ghi chú.
   ===================================================================== */
export type AskKind = 'home' | 'notes';
/** Nguồn đã gói vào ngữ cảnh, theo số trích dẫn [k] = src[k-1]. Lưu tên và ngày để ghi chú đã xoá vẫn hiện được chữ. */
type AskSource = { id: string; title: string; date: string };
type AskMsg = { role: 'me'; text: string } | { role: 'ai'; text: string; src: AskSource[]; searched: number; total: number; by: string };
/** Giữ tối đa chừng này tin mỗi phạm vi */
const LOG_MAX = 40;

interface Scope { key: string; notes: Note[]; label: string }
function scopeOf(kind: AskKind): Scope {
  if (kind === 'home') return { key: 'home', notes: sortedNotes(), label: t('ask.scopeAll', { count: state.notes.length }) };
  const { list, tag } = notesInView();
  const f = ui.notesFolder !== 'all' ? folderOf(ui.notesFolder) : null;
  const name = [f ? f.name : '', tag ? '#' + tag : ''].filter(Boolean).join(' · ');
  return { key: `notes:${f ? f.id : ''}|${tag}`, notes: list, label: t('ask.scopeView', { name: esc(name), count: list.length }) };
}
/** Màn Ghi chú chỉ có khung hỏi khi đang lọc thư mục hay nhãn */
export function askInNotes() { return ui.notesFolder !== 'all' || !!ui.notesTag; }

/** Lịch sử của phạm vi; dữ liệu cũ (bản sao lưu, bản trước #64) không có state.ask thì tạo khi cần */
function askLog(key: string): AskMsg[] {
  const s = state as any; if (!s.ask || typeof s.ask !== 'object') s.ask = {};
  if (!Array.isArray(s.ask[key])) s.ask[key] = [];
  return s.ask[key];
}
const peekLog = (key: string): AskMsg[] => { const a = (state as any).ask; return a && Array.isArray(a[key]) ? a[key] : []; };

/** Câu trả lời đang chạy (một lúc một câu) và lỗi của lần hỏi gần nhất; ở bộ nhớ để vẽ lại màn không mất chữ đang hiện dần */
let pending: { key: string; text: string } | null = null;
let lastErr: { key: string; html: string } | null = null;

function citeLink(s: AskSource | undefined, k: number) {
  if (!s) return `[${k}]`;
  const label = `${esc(s.title)}, ${fmtDate(s.date, false)}`;
  return noteById(s.id) ? `<a class="ask-cite" href="#/note/${esc(s.id)}">${label}</a>` : `<span class="ask-cite is-gone">${label} ${t('ask.deleted')}</span>`;
}
/** Câu trả lời: [k] thành link tới cuộc họp; không trích số nào thì liệt kê các cuộc họp đã gói (tối đa 3); bỏ bớt cuộc họp thì ghi số đã tìm */
function answerHtml(m: Extract<AskMsg, { role: 'ai' }>) {
  const body = esc(m.text.trim() || t('ask.noReply')).replace(/\[(\d{1,3}(?:\s*,\s*\d{1,3})*)\]/g, (all, nums: string) => {
    const ks = nums.split(',').map(x => Number(x.trim()));
    return ks.every(k => k >= 1 && k <= m.src.length) ? ks.map(k => citeLink(m.src[k - 1], k)).join(' ') : all;
  }).replace(/\n/g, '<br>');
  const cited = citedIndexes(m.text, m.src.length);
  const foot = cited.length ? '' : m.src.length ? `<span class="ask-foot small">${t('ask.sources')} ${m.src.slice(0, 3).map((s, i) => citeLink(s, i + 1)).join(' ')}</span>` : '';
  const left = m.searched < m.total ? `<span class="ask-foot small muted">${t('ask.searched', { count: m.searched, total: m.total })}</span>` : '';
  return `${body}${foot}${left}<span class="bubble-by">${esc(m.by)}</span>`;
}
const typingHtml = () => `<span class="t-typing" aria-label="${t('ask.typing')}"><i></i><i></i><i></i></span>`;

/** Khung hỏi; kind 'home' ở màn Hỏi Tawny (tiêu đề là h1 của màn), 'notes' ở màn Ghi chú. Phạm vi không có ghi chú nào thì không vẽ. */
export function askBoxHtml(kind: AskKind) {
  const sc = scopeOf(kind); if (!sc.notes.length) return '';
  const log = peekLog(sc.key);
  const bubbles = log.map(m => m.role === 'me' ? `<div class="bubble bubble-me">${esc(m.text)}</div>` : `<div class="bubble bubble-ai">${answerHtml(m)}</div>`).join('')
    + (pending && pending.key === sc.key ? `<div class="bubble bubble-ai" id="ask-typing">${pending.text ? esc(pending.text).replace(/\n/g, '<br>') : typingHtml()}</div>` : '')
    + (lastErr && lastErr.key === sc.key ? `<div class="bubble bubble-ai">${lastErr.html}</div>` : '');
  const suggestions = [t('ask.suggest1'), t('ask.suggest2'), t('ask.suggest3')];
  const clear = log.length ? `<button class="btn btn-sm btn-ghost" data-action="ask-clear" data-value="${esc(kind)}">${t('ask.clear')}</button>` : '';
  // Màn Hỏi Tawny (#236): tiêu đề màn nằm ở đầu màn như Ghi chú, Việc cần làm, Cài đặt (.screen-head), không nằm trong khung
  const head = kind === 'home'
    ? `<div class="screen-head"><div class="od-stack"><h1 id="ask-title">${t('ask.screenTitle')}</h1><p class="muted" id="ask-scope">${sc.label}</p></div>${clear}</div>`
    : '';
  return `${head}<section class="card ask-box" id="ask-box" data-scope="${esc(sc.key)}" aria-labelledby="ask-title">
    ${kind === 'home' ? '' : `<div class="section-title"><div class="od-stack" style="--od-gap:2px"><h2 id="ask-title">${icon('chat', 'icon icon-sm')} ${t('ask.title')}</h2><span class="small muted" id="ask-scope">${sc.label}</span></div>${clear}</div>`}
    ${bubbles ? `<div class="chat-log ask-log" id="ask-log" aria-live="polite">${bubbles}</div>` : `<div class="od-rail suggest-rail" aria-label="${t('ask.suggestLabel')}">${suggestions.map(s => `<button class="chip" data-action="ask-suggest" data-value="${esc(kind)}" data-q="${esc(s)}"><span>${esc(s)}</span></button>`).join('')}</div>`}
    <form class="chat-form" data-form="ask" data-scope="${esc(kind)}"><label class="sr-only" for="ask-input">${t('ask.label')}</label><input class="input" id="ask-input" name="q" placeholder="${t('ask.placeholder')}" autocomplete="off"><button class="btn btn-icon btn-primary" type="submit" aria-label="${t('ask.send')}">${icon('send')}</button></form>
  </section>`;
}

function scrollLog() { const el = $('#ask-log'); if (el) el.scrollTop = el.scrollHeight; }
export function clearAsk(kind: AskKind) {
  const sc = scopeOf(kind); const a = (state as any).ask; if (a) delete a[sc.key];
  if (lastErr && lastErr.key === sc.key) lastErr = null;
  save(); render();
}

/** Gửi câu hỏi của khung kind. Một câu một lúc; chưa chọn model thì hộp chỉ tới Model AI như Hỏi đáp trong ghi chú.
    Trả true khi đã gửi: form chỉ xoá ô nhập lúc đó, không thì câu đang gõ còn nguyên. */
export function sendAsk(kind: AskKind, q: string): boolean {
  const text = String(q || '').trim(); if (!text) return false;
  if (pending) { toast(t('ask.busy'), 'info', 3000); return false; }
  if (needLLMModel()) return false;
  const sc = scopeOf(kind); if (!sc.notes.length) return false;
  const log = askLog(sc.key); log.push({ role: 'me', text }); if (log.length > LOG_MAX) log.splice(0, log.length - LOG_MAX);
  pending = { key: sc.key, text: '' }; lastErr = null;
  save(); render(); scrollLog();
  runAsk(sc, text);
  return true;
}
async function runAsk(sc: Scope, q: string) {
  // Mọi bước trong try: lỗi khi gói ngữ cảnh cũng phải nhả pending, không thì khung kẹt ở "Đang trả lời"
  try {
    const use = chatUse(); const l = askLang(q);
    const log = askLog(sc.key);
    const hist = log.slice(-7, -1).map(m => ({ role: m.role === 'me' ? 'user' : 'assistant', content: m.text }));
    const sys = p(l, 'prompts.askSystem');
    const fixed = sys.length + hist.reduce((s, m) => s + m.content.length, 0) + q.length;
    const budget = askBudget(use.provider === 'ollama' || isCloud('llm', use.provider), fixed, hist.length + 2);
    const packed = packContext(rankNotes(sc.notes, q, todayISO()), q, budget, l);
    const messages = [{ role: 'system', content: `${sys}\n\n${packed.ctx}` }, ...hist, { role: 'user', content: q }];
    const text = await llmChat({ use, messages, onToken: (_, all) => { if (!pending) return; pending.text = all; const b = $('#ask-typing'); if (b) { b.innerHTML = esc(all).replace(/\n/g, '<br>'); scrollLog(); } } });
    askLog(sc.key).push({ role: 'ai', text, src: packed.used.map(n => ({ id: n.id, title: n.title, date: n.date })), searched: packed.searched, total: packed.total, by: `${provOf('llm').name} · ${use.model}` });
    save();
  } catch (err) {
    lastErr = { key: sc.key, html: chatErrorHtml(err, pending ? pending.text : '') };
  }
  pending = null; render(); scrollLog();
}

/* ---------- Màn Hỏi Tawny (#188): mở từ hàng "Hỏi Tawny" của ⌘K ---------- */
/** Câu hỏi chờ gửi khi màn #/ask vẽ xong (router afterRender gọi flushQueuedAsk). */
let queued: string | null = null;
export function queueAsk(q: string) { queued = String(q || '').trim() || null; }
export function renderAsk() {
  const box = askBoxHtml('home');
  return `<section class="screen ask-screen" aria-labelledby="ask-title">${box || `<div class="screen-head"><h1 id="ask-title">${t('ask.screenTitle')}</h1></div><div class="empty"><h3>${t('ask.noNotes.title')}</h3><p>${t('ask.noNotes.body')}</p></div>`}</section>`;
}
/** Gửi câu chờ một lần. Không gửi được (chưa chọn model: hộp chọn AI đã mở; đang trả lời câu trước) thì để câu trong ô nhập. */
export function flushQueuedAsk() {
  if (queued == null) return;
  const q = queued; queued = null;
  if (sendAsk('home', q)) return;
  const inp = $('#ask-input') as HTMLInputElement | null;
  if (inp) { inp.value = q; if (!document.querySelector('#modal-root .modal')) inp.focus(); }
}
/** Chữ gõ ở ⌘K trông như câu hỏi: có dấu hỏi, hay mở đầu/kết thúc bằng từ để hỏi (en, vi). Khi đó hàng "Hỏi Tawny" lên đầu, Enter là hỏi. */
const Q_START = /^(what|who|whom|whose|when|where|why|how|which|did|does|do|is|are|was|were|can|could|should|will|would|has|have|sao|tại sao|vì sao|khi nào|bao giờ|làm sao|làm thế nào|ở đâu|bao nhiêu)\b/i;
const Q_END = /(?:^|\s)(gì|nào|ai|sao|đâu|không|chưa|chứ|bao nhiêu|bao giờ|thế nào)$/i;
export function looksLikeQuestion(q: string) {
  const s = String(q || '').normalize('NFC').trim().replace(/\s+/g, ' ');
  if (!s) return false;
  if (/[?？]$/.test(s)) return true;
  return s.split(' ').length >= 2 && (Q_START.test(s) || Q_END.test(s));
}
