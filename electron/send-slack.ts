/* Gửi biên bản tới Slack qua incoming webhook (#155). Module thuần, không import 'electron'.
   docs.slack.dev/messaging/sending-messages-using-incoming-webhooks: POST JSON { text, blocks }, thành công là 200 "ok", không trả ts.
   Giới hạn Block Kit: 50 khối một tin, section 3000 ký tự, header 150 ký tự. Webhook nhận khoảng một tin mỗi giây. */
import { wait } from './cloud-chat.js';
import type { FetchImpl } from './cloud-models.js';
import { pieces, type SendDoc } from './send-doc.js';
import { call, type CallOpts, type SendFail } from './send-http.js';

const HEADER_MAX = 150; const SECTION_MAX = 2900; const BLOCKS_MAX = 45;
/** Slack không ghi giới hạn tổng chữ của một tin webhook. Mức này thấp hơn nhiều so với 45 section đầy, để tin không bị từ chối. */
const MESSAGE_MAX = 10_000;
const GAP_MS = 1100;

/** URL webhook đúng dạng thì trả lại URL, không thì ''. Chỉ nhận hooks.slack.com: chữ biên bản không đi tới máy khác. */
export function webhookUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  try {
    const u = new URL(raw.trim());
    return u.origin === 'https://hooks.slack.com' && !u.username && !u.password && /^\/services\/[\w/-]+$/.test(u.pathname) ? u.origin + u.pathname : '';
  } catch { return ''; }
}

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;' };
/** Ba ký tự Slack đọc thành link, nhắc tên hay kênh ("<!channel>") */
const esc = (s: string) => s.replace(/[&<>]/g, c => ESC[c]);
const width = (ch: string) => (ESC[ch] || ch).length;
const cut = (s: string, max: number) => (s.length > max ? `${pieces(s, max - 1)[0].trimEnd()}…` : s);
const mrkdwn = (text: string) => ({ type: 'mrkdwn', text, verbatim: true });

/** Các dòng của biên bản, đã escape; mỗi dòng vừa một section */
function rows(doc: SendDoc): { head?: string; lines: string[] }[] {
  const lines = (lead: string, text: string, tail = '') => { const parts = pieces(text, SECTION_MAX - lead.length - tail.length - 10, width).map(esc); return parts.map((p, i) => (i ? '' : lead) + p + (i === parts.length - 1 ? tail : '')); };
  return doc.sections.map(s => ({
    head: s.title,
    lines: s.kind === 'tasks' ? s.tasks.flatMap(x => lines(x.done ? '☑ ' : '☐ ', x.text, `${x.owner ? ` · *${esc(cut(x.owner, 200))}*` : ''}${x.due ? ` · ${esc(cut(x.due, 100))}` : ''}`))
      : s.kind === 'lines' ? s.lines.flatMap(x => lines(`[${esc(x.time)}] *${esc(cut(x.who, 200))}:* `, x.text))
        : s.items.flatMap((x, i) => { const q = s.quotes?.[i]; return [...lines(s.kind === 'bullets' ? '• ' : '', x), ...(q ? lines(`> *${esc(cut(q.who, 200))}*${q.time ? ` ${esc(q.time)}` : ''} `, q.text) : [])]; }),
  }));
}

export interface SlackMessage { text: string; blocks: unknown[] }
/** Các tin sẽ gửi. Biên bản dài (có lời thoại) thành nhiều tin, mỗi tin có số thứ tự. */
export function slackMessages(doc: SendDoc): SlackMessage[] {
  const title = doc.title || 'Tawny'; const sections: string[] = [];
  for (const { head, lines } of rows(doc)) {
    let cur = `*${esc(cut(head || '', 200))}*`;
    for (const l of lines) { if (cur.length + 1 + l.length > SECTION_MAX) { sections.push(cur); cur = l; } else cur += `\n${l}`; }
    sections.push(cur);
  }
  const groups: string[][] = [[]]; let used = 0;
  for (const s of sections) {
    if (groups.at(-1)!.length && (used + s.length > MESSAGE_MAX || groups.at(-1)!.length >= BLOCKS_MAX)) { groups.push([]); used = 0; }
    groups.at(-1)!.push(s); used += s.length;
  }
  const meta = doc.meta.flatMap(m => pieces(m, SECTION_MAX, width).map(esc)).slice(0, 10);
  return groups.map((g, i) => {
    const mark = groups.length > 1 ? ` (${i + 1}/${groups.length})` : ''; const name = cut(title, HEADER_MAX - mark.length) + mark;
    return {
      // Chữ của thông báo và trình đọc màn hình
      text: esc(name),
      blocks: [
        ...(i ? [{ type: 'context', elements: [mrkdwn(esc(name))] }] : [{ type: 'header', text: { type: 'plain_text', text: name, emoji: false } }, ...(meta.length ? [{ type: 'context', elements: meta.map(mrkdwn) }] : [])]),
        ...g.map(text => ({ type: 'section', text: mrkdwn(text) })),
      ],
    };
  });
}

export type SlackResult = { ok: true; total: number } | SendFail;
/** Gửi từ tin thứ `from` (lần trước đã gửi được chừng đó). Lỗi thì dừng, done là số tin Slack đã nhận. */
export async function sendSlack(url: string, messages: SlackMessage[], fetchImpl: FetchImpl, o: CallOpts & { from?: number; gapMs?: number } = {}): Promise<SlackResult> {
  const total = messages.length;
  for (let i = o.from || 0; i < total; i++) {
    if (i > (o.from || 0) && !await wait(o.gapMs ?? GAP_MS, o.signal)) return { ok: false, kind: 'stopped', done: i, total };
    const r = await call(fetchImpl, url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(messages[i]) }, o);
    if ('kind' in r) return { ...r, done: i, total, ...(i ? { partial: true as const } : {}) };
  }
  return { ok: true, total };
}
