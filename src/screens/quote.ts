import { isLocalSummary } from '../ai/local-summary';
import { peekAI } from '../config/ai';
import { $$, esc, icon, setText } from '../core/dom';
import { fmtTimer } from '../core/format';
import { ui } from '../core/state';
import { t } from '../i18n';
import { clip, quoteOf, type Quote, type Said } from '../transcript/quotes';
import { viewedSummary } from './editor';
import { canPlay, hasTimes, numbered, voiceName, voices } from './note-strip';

/* ---------- Câu gốc cạnh mỗi quyết định (#394) ----------
   Tên người nói, giờ, chữ và nút phát. App chỉ đưa ra câu đã nghe được, không bao giờ nói quyết định đúng hay sai. */
interface View { n; e; /** Bản đang dùng, sửa được */ live: boolean; /** Ghi chú trong thùng rác: chỉ chữ */ trash: boolean }
type Decision = ReturnType<typeof numbered>[number];

/** Nhiều hơn 5 quyết định: câu gốc gọn trong hai dòng */
export const decidedSize = (k: number) => (k > 5 ? 's' : k > 3 ? 'm' : 'l');
const numLabel = (d: Decision) => (d.at === null ? t('editor.strip.decisionPlain', { n: d.n, text: d.text }) : t('editor.strip.decision', { n: d.n, time: fmtTimer(d.at), text: d.text }));
const playLabel = (key: 'play' | 'playMaybe', k: number, name: string, at: number) => t(`editor.quote.${key}`, { n: k, name, time: fmtTimer(at) });
const playHtml = (n, s: Said, label: string) => (hasTimes(n) && canPlay(n) ? `<button type="button" class="quote-play" data-action="quote-play" data-t="${esc(s.at)}" data-end="${esc(s.end)}" data-name="${esc(voiceName(n, s.who))}" aria-pressed="false" aria-label="${esc(label)}">${icon('play')}${icon('pause')}</button>` : '');
const whoHtml = (n, s: Said) => `<strong>${esc(voiceName(n, s.who))}</strong> ${hasTimes(n) ? `<span class="quote-time">${fmtTimer(s.at)}</span> ` : ''}`;
/** Câu này nằm quanh chỗ nào: khoá của các quyết định đang mở hết câu */
const openKey = (n, i: number) => `${n.id}:${i}`;
const opened = (): Set<string> => (ui.quoteOpen ||= new Set<string>());
export function toggleQuotes(key: string) { const s = opened(); if (!s.delete(key)) s.add(key); }

function quoteHtml(v: View, d: Decision, s: Said, link: string): string {
  const { n, trash } = v; const name = voiceName(n, s.who); const c = clip(s); const inner = `${whoHtml(n, s)}<span class="quote-said">${esc(c.text)}</span>`;
  return `<div class="quote" data-v="${esc(voices(n).get(s.who) || '6')}">${trash ? '' : playHtml(n, s, playLabel('play', d.n, name, s.at))}<div class="quote-body">${trash ? `<p class="quote-text">${inner}</p>` : `<button type="button" class="quote-text" data-action="quote-open" data-i="${esc(s.i)}">${inner}</button>`}${link}</div></div>`;
}
function quotesHtml(v: View, d: Decision, x: Quote): string {
  const { n, trash } = v; if (!n.transcript.length) return '';
  if (!x.q) return `<div class="dec-quotes" data-part="quotes"><div class="quote is-none"><span>${t('editor.quote.none')}</span>${trash ? '' : `<button type="button" class="quote-link" data-action="t-find-open" data-note="${esc(n.id)}">${t('editor.quote.find')}</button>`}</div></div>`;
  const key = openKey(n, d.i); const all = opened().has(key) || trash; const list = all ? [...x.more, x.q].sort((a, b) => a.i - b.i) : [x.q];
  const link = x.more.length && !trash ? `<button type="button" class="quote-link" data-action="quote-more" data-id="${esc(key)}" aria-expanded="${esc(all)}">${all ? t('editor.quote.less') : t('editor.quote.more', { count: x.more.length })}</button>` : '';
  return `<div class="dec-quotes${all && x.more.length ? ' is-all' : ''}" data-part="quotes">${list.map((s, k) => quoteHtml(v, d, s, k === list.length - 1 ? link : '')).join('')}</div>`;
}
const textHtml = (v: View, i: number, text: string) => `<span class="dec-text" contenteditable="${esc(v.live)}" data-enh="decisions" data-index="${esc(i)}" data-note="${esc(v.n.id)}" spellcheck="false">${esc(text)}</span>`;

/** Danh sách quyết định. Số là nút phát câu gốc; không có câu gốc thì số có viền, không bấm được */
export function decidedHtml(v: View): string {
  const { n, e } = v; const list = numbered(n, e); if (!list.length) return '';
  return `<ol class="decided" data-size="${esc(decidedSize(list.length))}">${list.map(d => {
    const x = quoteOf(n, e, d.i);
    const num = d.at === null ? `<span class="dec-num${x.q ? '' : ' is-open'}">${d.n}</span>` : `<button type="button" class="dec-num" data-action="strip-seek" data-t="${esc(d.at)}" aria-label="${esc(numLabel(d))}">${d.n}</button>`;
    return `<li>${num}<div class="dec-main">${textHtml(v, d.i, d.text)}</div>${quotesHtml(v, d, x)}</li>`;
  }).join('')}</ol>`;
}

/** Dòng lời thoại là câu gốc của quyết định nào: số thứ tự của các quyết định, theo dòng (tab Lời thoại) */
export function decidedLines(n): Map<number, number[]> {
  const out = new Map<number, number[]>(); const e = viewedSummary(n)?.e; if (!e) return out;
  for (const d of numbered(n, e)) { const { q } = quoteOf(n, e, d.i); if (q) out.set(q.i, [...(out.get(q.i) || []), d.n]); }
  return out;
}

/* ---------- Chưa có AI: các câu có thể là quyết định ---------- */
/** typed: có câu lấy từ ghi chú tay, câu đó không có người nói, giờ và nút phát */
export function maybeHtml(v: View): { html: string; typed: boolean } {
  const { n, e, trash } = v; const color = voices(n); let typed = false; let k = 0;
  const rows = (e.decisions || []).map((d: unknown, i: number) => {
    const text = String(d || '').trim(); if (!text) return ''; k++; const { q } = quoteOf(n, e, i); if (!q) typed = true;
    const who = !q ? '' : trash ? whoHtml(n, q) : `<button type="button" class="quote-who" data-action="quote-open" data-i="${esc(q.i)}" aria-label="${t('editor.quote.open', { name: esc(voiceName(n, q.who)), time: hasTimes(n) ? fmtTimer(q.at) : '' }).trim()}">${whoHtml(n, q)}</button> `;
    return `<li data-v="${esc(q ? color.get(q.who) || '6' : 'none')}">${q && !trash ? playHtml(n, q, playLabel('playMaybe', k, voiceName(n, q.who), q.at)) : ''}<p>${who}${textHtml(v, i, text)}</p></li>`;
  }).join('');
  return { html: rows && `<ol class="decided is-maybe">${rows}</ol>`, typed };
}
/** Nói rõ chưa có AI, kèm nút chọn AI. Bản cũ và thùng rác chỉ để xem nên không có nút */
export function noAiHtml(v: View, said: { html: string; typed: boolean }): string {
  return `<div class="enh-noai" role="note"><h3>${t('editor.quote.noAi')}</h3>${said.html ? `<p>${t(said.typed ? 'editor.quote.maybeTyped' : 'editor.quote.maybe')}</p>` : ''}${v.live ? `<button type="button" class="btn btn-primary" data-action="sum-ai" data-note="${esc(v.n.id)}">${t(peekAI().llm.model ? 'ai.local.redo' : 'editor.quote.pickAi')}</button>` : ''}</div>`;
}

/** Đã gỡ một dòng: số, cỡ chữ và nhãn của các dòng còn lại theo dữ liệu. Vá tại chỗ, không vẽ lại: ô khác có thể đang gõ */
export function renumber(ol: HTMLElement, n, e) {
  const relabel = (row: Element, key: 'play' | 'playMaybe', k: number) => row.querySelectorAll<HTMLElement>('.quote-play').forEach(b => b.setAttribute('aria-label', playLabel(key, k, b.dataset.name!, +b.dataset.t!)));
  if (isLocalSummary(e)) { [...ol.children].forEach((li, k) => relabel(li, 'playMaybe', k + 1)); return; }
  const list = numbered(n, e); ol.dataset.size = decidedSize(list.length);
  for (const d of list) {
    const li = $$('.dec-text', ol).find(x => x.dataset.index === String(d.i))?.closest('li'); const num = li?.querySelector('.dec-num'); if (!li || !num) continue;
    setText(num, String(d.n)); if (num.matches('button')) num.setAttribute('aria-label', numLabel(d)); relabel(li, 'play', d.n);
  }
}
/** Câu bị cắt hai dòng: lần bấm đầu mở hết câu tại chỗ. Trả true khi vừa mở */
export function unfoldQuote(btn: HTMLElement): boolean {
  const said = btn.closest<HTMLElement>('.quote'); if (!said || said.classList.contains('is-full') || btn.scrollHeight <= btn.clientHeight + 1) return false;
  said.classList.add('is-full'); return true;
}
