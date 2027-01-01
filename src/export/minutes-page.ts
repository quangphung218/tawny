import { isLocalSummary } from '../ai/local-summary';
import { dueTail, isDay, withoutDueTail } from '../ai/due';
import { esc } from '../core/dom';
import { personKeys, unassigned } from '../data/people';
import type { ActionItem, Note } from '../data/types';
import { bars, flagLabel, flags, readTalk, type Talk } from '../transcript/strip';
import { sourceTimes } from '../transcript/quotes';
import { decidedKey, dueDate, type PageLang, type PageText } from './page-text';
import type { QuoteOut } from './share-parts';

/* ---------- Phần biên bản của trang chia sẻ (#350) ----------
   Hàm thuần, trả HTML đã escape. share-page.ts ghép với đầu trang, ghi chú tay, ảnh và lời thoại.
   Thứ tự: sóng của cuộc họp, đã chốt, ai làm gì, tóm tắt, chi tiết, còn để ngỏ. Không có quyết định thì tóm tắt lên đầu, chữ to. */

export interface MinutesView {
  lang: PageLang; t: PageText;
  /** Tên người làm và câu chữ, đã ẩn tên khi người dùng chọn (share-page.ts names) */
  owner(a: ActionItem): string; text(s: string): string;
  /** Có đưa bản tóm tắt vào trang không */
  summary: boolean;
  /** Câu gốc của quyết định thứ i (share-parts.ts quotesOut); null thì trang không ghi */
  quote(i: number): QuoteOut | null;
}

/** Câu dài hơn hay nhiều quyết định hơn thì cả danh sách dùng cỡ chữ nhỏ */
const LONG_DECISION = 70; const MANY_DECISIONS = 5;
/** Tóm tắt lên đầu trang mà dài hơn chừng này chữ thì dùng cỡ chữ nhỏ */
const LONG_LEAD = 220;

/* Cú mèo của app (index.html #tpl-mascot) đứng yên, không có các lớp chỉ dùng cho chuyển động */
const OWL = `<g stroke="#2F2838" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"><ellipse cx="60" cy="108" rx="28" ry="4" fill="#2F2838" opacity=".14" stroke="none"/><path d="M38 38 32 20l17 9z" fill="#8E6BB3"/><path d="M82 38l6-18-17 9z" fill="#8E6BB3"/><ellipse cx="60" cy="69" rx="32" ry="36" fill="#A586C8"/><path d="M40 52c4-12 36-12 40 0" fill="none" stroke="#C4A9E0" stroke-width="5" opacity=".9"/><ellipse cx="60" cy="80" rx="19" ry="21" fill="#FBF3E8"/><path d="M52 78q4 3 8 0q4 3 8 0M54 87q3 2.5 6 0q3 2.5 6 0" fill="none" stroke="#D9C3A6" stroke-width="2"/><ellipse cx="30" cy="76" rx="8" ry="16" fill="#8E6BB3"/><ellipse cx="90" cy="76" rx="8" ry="16" fill="#8E6BB3"/><path d="M33 50a28 25 0 0 1 54 0" fill="none" stroke-width="9"/><path d="M33 50a28 25 0 0 1 54 0" fill="none" stroke="#E2784A" stroke-width="4.5"/><rect x="25" y="44" width="15" height="19" rx="7" fill="#E2784A"/><rect x="80" y="44" width="15" height="19" rx="7" fill="#E2784A"/><circle cx="48" cy="60" r="10" fill="#FFFFFF"/><circle cx="72" cy="60" r="10" fill="#FFFFFF"/><circle cx="49" cy="61" r="4.6" fill="#2F2838" stroke="none"/><circle cx="71" cy="61" r="4.6" fill="#2F2838" stroke="none"/><circle cx="50.5" cy="59" r="1.4" fill="#FFFFFF" stroke="none"/><circle cx="72.5" cy="59" r="1.4" fill="#FFFFFF" stroke="none"/><path d="M56 69l4 6 4-6z" fill="#F4C24F" stroke-width="2"/><circle cx="38" cy="70" r="3.5" fill="#F2A5C4" stroke="none" opacity=".8"/><circle cx="82" cy="70" r="3.5" fill="#F2A5C4" stroke="none" opacity=".8"/><ellipse cx="50" cy="105" rx="6" ry="3.5" fill="#F4C24F" stroke-width="2"/><ellipse cx="70" cy="105" rx="6" ry="3.5" fill="#F4C24F" stroke-width="2"/></g>`;

/* ---------- Sóng ----------
   SVG tĩnh một màu mực, không tên, không màu theo người. Mỗi cột cách 10, chấm 5, như sóng lúc ghi (#329).
   Hai bản vẽ: 88 cột cho màn hình rộng và giấy, 36 cột cho điện thoại; STYLE chọn một. */
const STEP = 10; const MID = 66; const REACH = 27.5; const HEIGHT = 102;
/** Chỗ của cú mèo ở cuối hàng: hàng chấm đi tiếp sau lưng nó, sóng dừng trước nó */
const OWL_COLUMNS = 11; const OWL_SIZE = 90;
const n1 = (v: number) => String(Math.round(v * 10) / 10);
function flagAt(x: number, label: string, room: number): string {
  // Nhãn dài ("10–12") thì cờ rộng ra tới sát cờ kề, chữ nhỏ lại cho vừa
  const w = label.length > 1 ? Math.max(36, Math.min(14 + 8 * label.length, room)) : 30; const size = Math.min(17, (w - 12) / (0.55 * label.length));
  return `<g class="flag" transform="translate(${esc(n1(x))} 0)"><path d="M-1.5 0H${esc(n1(w))}l-6 13 6 13H1.5V84h-3z"/><text class="num" x="${esc(n1((w - 5) / 2))}" y="${esc(n1(13 + size * 0.36))}" font-size="${esc(n1(size))}">${label}</text></g>`;
}
function wave(talk: Talk, columns: number, cls: string, times: (number | null)[], flat: boolean): string {
  const slots = columns - OWL_COLUMNS;
  const cols = flat ? [] : bars(talk, slots);
  const line = Array.from({ length: columns }, (_, i) => { const h = cols[i]?.height || 0; const y = Math.max(h && 0.08, h) * REACH; return `M${4 + i * STEP} ${n1(MID - y)}v${y ? n1(2 * y) : '.01'}`; }).join('');
  const marks = flat ? [] : flags(times, talk.seconds, slots * STEP); const owl = columns * STEP - OWL_SIZE - 2;
  return `<svg class="${esc(cls)}" viewBox="0 0 ${esc(columns * STEP)} ${HEIGHT}" focusable="false"><path class="bars" d="${esc(line)}"/>${marks.map((f, i) => flagAt(f.x + 4, flagLabel(f.numbers), (marks[i + 1]?.x ?? owl + 12) - f.x - 3)).join('')}<svg x="${esc(owl)}" y="17" width="${OWL_SIZE}" height="${OWL_SIZE}" viewBox="0 0 120 120">${OWL}</svg></svg>`;
}

/* ---------- Ai làm gì ---------- */
/** said: hạn chỉ có bằng chữ ("tuần sau"), app chưa đọc ra ngày */
interface Task { text: string; due: string; said: string; done: boolean }
interface Group { name: string; tasks: Task[] }
/** Việc gom theo người. Người có hạn sớm nhất đứng đầu, người không có hạn sau, "Chưa giao" cuối cùng. Việc đã xong không tính hạn.
    Việc của nhiều người là một nhóm riêng, giữ đúng chữ đã lưu. App ghi hạn vào cuối chữ của việc ("Gửi báo giá (hạn: thứ Sáu)"): trang
    có cột hạn nên bỏ phần đó khỏi chữ. */
export function taskGroups(actions: ActionItem[], owner: (a: ActionItem) => string): Group[] {
  const key = personKeys(); const groups = new Map<string, Group>();
  for (const a of actions) {
    const text = String(a.text ?? '').trim(); if (!text) continue;
    const name = unassigned(a) ? '' : owner(a).trim(); const k = name && key(name);
    let g = groups.get(k); if (!g) { g = { name, tasks: [] }; groups.set(k, g); }
    const due = isDay(a.due) ? a.due : ''; const said = due || a.done ? '' : dueTail(text) || '';
    g.tasks.push({ text: ((due || said) && withoutDueTail(text)) || text, due, said, done: !!a.done });
  }
  // Không hạn và đã xong đứng sau mọi ngày
  const rank = (x: Task) => (x.done ? '~~' : x.due || '~'); const first = (g: Group) => (g.name ? '0' : '1') + rank(g.tasks[0]!);
  const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  for (const g of groups.values()) g.tasks.sort((a, b) => cmp(rank(a), rank(b)));
  return [...groups.values()].sort((a, b) => cmp(first(a), first(b)));
}

const filled = (arr: unknown): string[] => (Array.isArray(arr) ? arr : []).map(x => String(x || '').trim()).filter(Boolean);
const flagIcon = (n: number) => `<svg class="flag" viewBox="0 0 36 48" aria-hidden="true" focusable="false"><path d="M0 0h36l-7 13 7 13H3v22H0z"/><text class="num" x="16" y="19" font-size="${n > 9 ? 17 : 20}">${n}</text></svg>`;

/** top: sóng và khối màu (nằm ngay dưới tên cuộc họp); rest: các mục còn lại */
export function minutesHtml(n: Note, v: MinutesView): { wave: string; band: string; rest: string } {
  const { t, text } = v; const e = v.summary ? n.enhanced : null; const say = (s: string) => esc(text(s));
  const times = e ? sourceTimes(n, e) : [];
  // Bỏ quyết định trống trước khi đánh số; giờ là của câu gốc (#394), không có câu gốc thì không có cờ, như dải trên ghi chú
  const decisions = (e?.decisions || []).map((d, i) => ({ text: String(d || '').trim(), at: times[i] ?? null, quote: v.quote(i) })).filter(d => d.text);
  const groups = e ? taskGroups(e.actions || [], v.owner) : []; const summary = String(e?.summary || '').trim(); const points = filled(e?.points); const open = filled(e?.questions);
  const flat = !!summary && !decisions.length && !groups.length && !points.length && !open.length;
  const talk = readTalk(n.transcript, n.audio?.duration || 0);
  const lines = `<div class="wave" aria-hidden="true">${wave(talk, 88, 'wide', decisions.map(d => d.at), flat)}${wave(talk, 36, 'narrow', decisions.map(d => d.at), flat)}</div>`;

  // quotesOut đã ẩn tên: chỉ escape
  const said = (q: QuoteOut) => `<blockquote class="said"><strong>${esc(q.who)}</strong> ${q.time ? `<span class="ts">${esc(q.time)}</span> ` : ''}${esc(q.text)}</blockquote>`;
  const maybe = isLocalSummary(e);
  let band = '<div class="band bare"></div>';
  if (decisions.length) {
    const small = decisions.length >= MANY_DECISIONS || decisions.some(d => d.text.length > LONG_DECISION);
    band = `<section class="band"><div class="in"><h2${maybe ? ' class="over"' : ''}>${t(decidedKey(e))}</h2><ol class="decided big${small ? ' small' : ''}">${decisions.map((d, i) => `<li>${flagIcon(i + 1)}${d.quote ? `<div><span>${say(d.text)}</span>${said(d.quote)}</div>` : `<span>${say(d.text)}</span>`}</li>`).join('')}</ol></div></section>`;
  } else if (summary) band = `<section class="band"><div class="in"><h2>${t('exporter.page.summary')}</h2><p class="lead big${summary.length > LONG_LEAD ? ' small' : ''}">${say(summary)}</p></div></section>`;

  const due = (x: Task) => (x.done ? `<span class="due none">${t('exporter.page.done')}</span>` : x.due ? `<span class="due">${dueDate(v.lang, x.due, n.date)}</span>` : x.said ? `<span class="due said">${say(x.said)}</span>` : `<span class="due none">${t('exporter.page.noDue')}</span>`);
  const rows = (title: string, items: string[]) => (items.length ? `<section class="in"><div class="sec"><h2>${title}</h2><ul class="body rows">${items.map(x => `<li>${say(x)}</li>`).join('')}</ul></div></section>\n` : '');
  const rest = (groups.length ? `<section class="in"><div class="sec tasks"><h2>${t('exporter.page.tasks')}</h2>${groups.map(g => `<div class="group"><h3>${g.name ? esc(g.name) : t('exporter.page.noOwner')}</h3><ul>${g.tasks.map(x => `<li><span>${say(x.text)}</span>${due(x)}</li>`).join('')}</ul></div>`).join('')}</div></section>\n` : '')
    + (summary && decisions.length ? `<section class="in"><div class="sec"><h2>${t('exporter.page.summary')}</h2><p class="body text">${say(summary)}</p></div></section>\n` : '')
    + rows(t('exporter.page.details'), points) + rows(t('exporter.page.open'), open);
  return { wave: lines, band, rest };
}
