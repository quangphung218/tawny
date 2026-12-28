/* Gửi biên bản tới Notion bằng token tích hợp nội bộ (#155). Module thuần, không import 'electron'.
   Tài liệu: developers.notion.com/reference (versioning, post-search, post-page, patch-block-children, request-limits), đọc ngày 28/12/2026.

   Gửi lại cập nhật đúng trang cũ và giữ phần người dùng tự viết:
   - Mỗi khối Tawny tạo được ghi lại trong ghi chú (NotionLink.blocks: id và băm của chữ đã gửi). Khối không có trong danh sách là của người dùng, không bao giờ xoá.
   - Khối cũ còn đúng với biên bản mới thì để nguyên, kể cả khi người dùng đã sửa chữ, tick hay thêm khối con.
   - Khối cũ không còn trong biên bản mới: người dùng chưa đụng tới thì xoá, đã đụng tới thì giữ và từ đó là khối của người dùng.
   Lỗi giữa chừng không sinh trang hay khối trùng:
   - Tạo trang rỗng trước, thêm nội dung theo lô sau. Mất phản hồi lúc tạo trang (page rỗng trong link) thì lần sau tìm trang rỗng cùng tên ở cùng nơi nhận.
   - Trước mỗi lô ghi lại băm của lô (pending). Mất phản hồi thì lần sau nhận các khối của lô đó theo băm.
   - Ghi khối mới xong mới xoá khối cũ. */
import { createHash } from 'node:crypto';
import type { FetchImpl } from './cloud-models.js';
import { pieces, type SendDoc } from './send-doc.js';
import { call, type CallOpts, type SendFail } from './send-http.js';

export const NOTION_VERSION = '2026-12-01';
const API = 'https://api.notion.com/v1';
/** Giới hạn của Notion: 100 khối và 500 KB một yêu cầu, 2000 ký tự một đoạn chữ, 100 đoạn chữ một khối */
const BATCH = 100; const BATCH_BYTES = 350_000; const TEXT_MAX = 1900; const RUNS_MAX = 90; const PARA_MAX = 1800;

export interface NotionTarget { id: string; type: 'page' | 'data_source'; title: string }
/** k: băm loại khối và chữ đã gửi. d: việc đã gửi ở trạng thái đã xong. */
export interface NotionBlock { id: string; k: string; d?: true }
/** page rỗng: đã yêu cầu tạo trang mà chưa có phản hồi. title: tên đã gửi lần gần nhất. */
export interface NotionLink { page: string; url: string; title: string; target: NotionTarget; blocks: NotionBlock[]; pending?: string[] }

const ID = /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i;
const isId = (v: unknown): v is string => typeof v === 'string' && ID.test(v);
/** Link mở trang ở trình duyệt: chỉ https và tên miền của Notion (link nằm trong ghi chú, file sao lưu sửa được) */
export function notionUrl(raw: unknown): string {
  try { const u = new URL(String(raw)); return u.protocol === 'https:' && /(^|\.)notion\.(so|com|site)$/.test(u.hostname) ? u.href : ''; } catch { return ''; }
}
export function parseTarget(raw: unknown): NotionTarget | null {
  const x = raw as Partial<NotionTarget> | null;
  return x && isId(x.id) && (x.type === 'page' || x.type === 'data_source') ? { id: x.id, type: x.type, title: typeof x.title === 'string' ? x.title.slice(0, 200) : '' } : null;
}
/** Link lưu trong ghi chú; sai dạng thì null (coi như chưa gửi) */
export function parseLink(raw: unknown): NotionLink | null {
  const x = raw as Partial<NotionLink> | null; const target = parseTarget(x?.target);
  if (!x || !target || !(x.page === '' || isId(x.page)) || typeof x.title !== 'string') return null;
  const blocks = (Array.isArray(x.blocks) ? x.blocks : []).filter(b => b && isId(b.id) && typeof b.k === 'string').map(b => ({ id: b.id, k: b.k, ...(b.d ? { d: true as const } : {}) }));
  const pending = (Array.isArray(x.pending) ? x.pending : []).filter(k => typeof k === 'string');
  return { page: x.page!, url: notionUrl(x.url), title: x.title, target, blocks, ...(pending.length ? { pending } : {}) };
}

/* ---------- Nội dung ---------- */
interface Run { type: 'text'; text: { content: string }; annotations?: { bold: true } }
type BlockType = 'paragraph' | 'heading_2' | 'bulleted_list_item' | 'to_do';
export interface NewBlock { object: 'block'; type: BlockType; [body: string]: unknown }
const runs = (text: string, bold = false): Run[] => pieces(text, TEXT_MAX).map(content => ({ type: 'text', text: { content }, ...(bold ? { annotations: { bold: true as const } } : {}) }));
const titleRuns = (s: string) => runs(s).slice(0, RUNS_MAX);
const block = (type: BlockType, rich_text: Run[], extra: Record<string, unknown> = {}): NewBlock => ({ object: 'block', type, [type]: { rich_text, ...extra } });

/** Các khối của trang. Lời thoại gom nhiều câu một đoạn: họp hai giờ có hàng nghìn câu, mỗi yêu cầu chỉ nhận 100 khối. */
export function notionBlocks(doc: SendDoc): NewBlock[] {
  const out: NewBlock[] = [];
  const add = (type: BlockType, rich: Run[], extra?: Record<string, unknown>) => { for (let i = 0; i < rich.length; i += RUNS_MAX) out.push(block(type, rich.slice(i, i + RUNS_MAX), extra)); };
  for (const m of doc.meta) add('paragraph', runs(m));
  for (const s of doc.sections) {
    add('heading_2', runs(s.title));
    if (s.kind === 'tasks') for (const x of s.tasks) add('to_do', [...runs(x.text), ...(x.owner ? [...runs(' · '), ...runs(x.owner, true)] : []), ...(x.due ? runs(` · ${x.due}`) : [])], { checked: x.done });
    else if (s.kind === 'lines') {
      let cur: Run[] = []; let used = 0; const flush = () => { if (cur.length) add('paragraph', cur); cur = []; used = 0; };
      for (const x of s.lines) {
        const size = x.time.length + x.who.length + x.text.length + 6;
        if (cur.length && (used + size > PARA_MAX || cur.length + 3 > RUNS_MAX)) flush();
        if (cur.length) cur.at(-1)!.text.content += '\n';
        cur.push(...runs(`[${x.time}] ${x.who}: `, true), ...runs(x.text)); used += size;
      }
      flush();
    } else for (const x of s.items) add(s.kind === 'bullets' ? 'bulleted_list_item' : 'paragraph', runs(x));
  }
  return out;
}
const keyOf = (type: string, text: string) => createHash('sha256').update(`${type}\n${text.normalize('NFC').replace(/\s+/g, ' ').trim()}`).digest('hex').slice(0, 12);
const richText = (b: any): string => (Array.isArray(b?.[b?.type]?.rich_text) ? b[b.type].rich_text : []).map((r: any) => r?.plain_text ?? r?.text?.content ?? '').join('');
const blockKey = (b: any) => keyOf(b.type, richText(b));
const isDone = (b: NewBlock) => b.type === 'to_do' && (b.to_do as { checked?: boolean }).checked === true;

/** Cặp (cũ, mới) trùng băm dài nhất mà vẫn giữ thứ tự: các khối để nguyên tại chỗ */
export function keep(old: string[], next: string[]): [number, number][] {
  const len = Array.from({ length: old.length + 1 }, () => new Uint32Array(next.length + 1));
  for (let i = old.length - 1; i >= 0; i--) for (let j = next.length - 1; j >= 0; j--) len[i][j] = old[i] === next[j] ? len[i + 1][j + 1] + 1 : Math.max(len[i + 1][j], len[i][j + 1]);
  const out: [number, number][] = [];
  for (let i = 0, j = 0; i < old.length && j < next.length;) { if (old[i] === next[j]) out.push([i++, j++]); else if (len[i + 1][j] >= len[i][j + 1]) i++; else j++; }
  return out;
}

/* ---------- API ---------- */
type Api = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, body?: unknown, repeat?: boolean) => Promise<{ ok: true; json: any } | SendFail>;
function api(token: string, fetchImpl: FetchImpl, o: CallOpts): Api {
  const headers = { Authorization: `Bearer ${token}`, 'Notion-Version': NOTION_VERSION, 'Content-Type': 'application/json' };
  return (method, path, body, repeat = method === 'GET' || method === 'DELETE') => call(fetchImpl, API + path, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }, { ...o, repeat, json: true });
}
/** Mọi trang của một danh sách. Dừng ở con trỏ lặp lại để không chạy mãi. */
async function all(get: (cursor: string) => ReturnType<Api>): Promise<{ ok: true; list: any[] } | SendFail> {
  const list: any[] = []; const seen = new Set<string>(); let cursor = '';
  do {
    seen.add(cursor); const r = await get(cursor); if ('kind' in r) return r;
    list.push(...(Array.isArray(r.json?.results) ? r.json.results : []));
    cursor = r.json?.has_more === true && typeof r.json.next_cursor === 'string' ? r.json.next_cursor : '';
  } while (cursor && !seen.has(cursor));
  return { ok: true, list };
}
const children = (a: Api, id: string) => all(c => a('GET', `/blocks/${id}/children?page_size=100${c ? `&start_cursor=${encodeURIComponent(c)}` : ''}`));
const plain = (rich: unknown) => (Array.isArray(rich) ? rich : []).map((r: any) => r?.plain_text ?? r?.text?.content ?? '').join('');
const titleProp = (properties: any): [string, any] | null => Object.entries<any>(properties || {}).find(([, p]) => p?.type === 'title') || null;

const TOKEN = /^[\x21-\x7e]{8,512}$/;
/** Token đưa vào header được thì trả lại token, không thì '' */
export const notionToken = (raw: unknown): string => (typeof raw === 'string' && TOKEN.test(raw.trim()) ? raw.trim() : '');

export async function notionWorkspace(token: string, fetchImpl: FetchImpl, o: CallOpts = {}): Promise<{ ok: true; workspace: string } | SendFail> {
  const r = await api(token, fetchImpl, o)('GET', '/users/me'); if ('kind' in r) return r;
  const name = r.json?.bot?.workspace_name; return { ok: true, workspace: typeof name === 'string' ? name : '' };
}
/** Trang và database đã chia sẻ với tích hợp. Dòng của database cũng là trang: xếp sau. */
export async function notionSearch(token: string, query: string, fetchImpl: FetchImpl, o: CallOpts = {}): Promise<{ ok: true; found: NotionTarget[] } | SendFail> {
  const r = await api(token, fetchImpl, o)('POST', '/search', { ...(query ? { query } : {}), page_size: 50, sort: { timestamp: 'last_edited_time', direction: 'descending' } }, true); if ('kind' in r) return r;
  const list = (Array.isArray(r.json?.results) ? r.json.results : []).filter((x: any) => (x?.object === 'page' || x?.object === 'data_source') && isId(x.id) && x.in_trash !== true);
  const row = (x: any) => (x.object === 'page' && /^(data_source|database)_id$/.test(x.parent?.type || '') ? 1 : 0);
  return { ok: true, found: list.sort((a: any, b: any) => row(a) - row(b)).map((x: any) => ({ id: x.id, type: x.object, title: (x.object === 'page' ? plain(titleProp(x.properties)?.[1].title) : plain(x.title)).slice(0, 200) })) };
}

/* Cột của database nhận ngày họp và người dự: theo tên cột, để không ghi nhầm vào cột khác như "Hạn". Không có cột thì hai thông tin này
   vẫn nằm ở đầu trang. */
const DATE_NAME = /^(date|meeting date|ngày|ngày họp|日付|開催日)$/i; const PEOPLE_NAME = /^(attendees?|participants?|người dự|người dự họp|người tham dự|参加者|出席者)$/i;
function columns(schema: any, doc: SendDoc): Record<string, unknown> {
  const title = titleProp(schema)?.[0] || 'title'; const out: Record<string, unknown> = { [title]: { title: titleRuns(doc.title) } };
  for (const [name, p] of Object.entries<any>(schema || {})) {
    if (doc.when && p?.type === 'date' && DATE_NAME.test(name.trim())) { const { start, end, zone } = doc.when; out[name] = { date: { start, ...(end ? { end } : {}), ...(zone && start.includes('T') ? { time_zone: zone } : {}) } }; }
    if (!doc.people.length || !PEOPLE_NAME.test(name.trim())) continue;
    if (p?.type === 'rich_text') out[name] = { rich_text: titleRuns(doc.people.join(', ')) };
    // Tên lựa chọn của Notion không được có dấu phẩy
    if (p?.type === 'multi_select') out[name] = { multi_select: [...new Set(doc.people.map(x => x.replace(/,/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100)))].filter(Boolean).slice(0, 100).map(x => ({ name: x })) };
  }
  return out;
}
const atTarget = (r: SendFail): SendFail => (r.kind === 'missing' ? { ...r, kind: 'target' } : r);
async function createPage(a: Api, target: NotionTarget, doc: SendDoc): Promise<{ ok: true; json: any } | SendFail> {
  let properties: Record<string, unknown> = { title: { title: titleRuns(doc.title) } };
  if (target.type === 'data_source') { const s = await a('GET', `/data_sources/${target.id}`); if ('kind' in s) return atTarget(s); properties = columns(s.json?.properties, doc); }
  const parent = target.type === 'page' ? { type: 'page_id', page_id: target.id } : { type: 'data_source_id', data_source_id: target.id };
  const r = await a('POST', '/pages', { parent, properties }); if ('kind' in r) return atTarget(r);
  return isId(r.json?.id) ? r : { ok: false, kind: 'unsure' };
}
/** Trang rỗng cùng tên ở nơi nhận: trang mà lần gửi trước tạo xong nhưng không nhận được phản hồi */
async function findEmpty(a: Api, target: NotionTarget, title: string): Promise<{ ok: true; id: string; url: string } | SendFail> {
  let ids: string[] = [];
  if (target.type === 'page') {
    const r = await children(a, target.id); if ('kind' in r) return r;
    ids = r.list.filter(b => b?.type === 'child_page' && b.in_trash !== true && b.child_page?.title === title).map(b => b.id);
  } else {
    const s = await a('GET', `/data_sources/${target.id}`); if ('kind' in s) return s;
    const r = await a('POST', `/data_sources/${target.id}/query`, { filter: { property: titleProp(s.json?.properties)?.[0] || 'title', title: { equals: title } }, sorts: [{ timestamp: 'created_time', direction: 'descending' }], page_size: 20 }, true); if ('kind' in r) return r;
    ids = (Array.isArray(r.json?.results) ? r.json.results : []).map((p: any) => p?.id);
  }
  for (const id of ids.filter(isId)) {
    const kids = await children(a, id); if ('kind' in kids) return kids; if (kids.list.length) continue;
    const p = await a('GET', `/pages/${id}`); if ('kind' in p) return p;
    return { ok: true, id, url: notionUrl(p.json?.url) };
  }
  return { ok: true, id: '', url: '' };
}

/** Các lô vừa giới hạn số khối và số byte */
function batches(list: NewBlock[]): NewBlock[][] {
  const out: NewBlock[][] = []; let bytes = 0;
  for (const b of list) { const n = Buffer.byteLength(JSON.stringify(b)); if (!out.length || out.at(-1)!.length >= BATCH || bytes + n > BATCH_BYTES) { out.push([]); bytes = 0; } out.at(-1)!.push(b); bytes += n; }
  return out;
}

/** updated: trang đã có từ lần gửi trước. kept: số khối cũ giữ lại vì người dùng đã sửa. */
export type NotionResult = { ok: true; url: string; updated: boolean; kept: number } | SendFail;
export interface NotionJob { target: NotionTarget | null; doc: SendDoc; link: NotionLink | null; /** Gọi trước và sau mỗi lần ghi; null là không còn trang nào. Trả true khi link đã nằm trên đĩa: app tắt ngay sau đó thì lần gửi sau vẫn thấy trang */ onLink: (l: NotionLink | null) => Promise<boolean> }

class Unsaved extends Error {}
export async function sendNotion(token: string, job: NotionJob, fetchImpl: FetchImpl, o: CallOpts = {}): Promise<NotionResult> {
  try { return await push(token, job, fetchImpl, o); } catch (e) { if (e instanceof Unsaved) return { ok: false, kind: o.signal?.aborted ? 'stopped' : 'unsaved' }; throw e; }
}
async function push(token: string, job: NotionJob, fetchImpl: FetchImpl, o: CallOpts): Promise<NotionResult> {
  const onLink = async (l: NotionLink | null) => { if (!await job.onLink(l)) throw new Unsaved(); };
  const a = api(token, fetchImpl, o); const { doc } = job; const title = doc.title;
  let link = job.link ? { ...job.link, blocks: [...job.link.blocks] } : null; let updated = !!link?.page; let remote: any[] = [];

  if (link && !link.page) {
    const f = await findEmpty(a, link.target, link.title);
    // Nơi nhận cũ không còn mở được thì không có trang nào để dùng lại
    if ('kind' in f) { if (f.kind !== 'missing' && f.kind !== 'forbidden') return f; link = null; } else link = f.id ? { ...link, page: f.id, url: f.url } : null;
  }
  if (!link) {
    if (!job.target) return { ok: false, kind: 'notarget' };
    await onLink({ page: '', url: '', title, target: job.target, blocks: [] });
    const r = await createPage(a, job.target, doc);
    // Chỉ quên lần tạo này khi chắc chắn Notion chưa tạo trang
    if ('kind' in r) { if (!['unsure', 'server', 'stopped'].includes(r.kind)) await job.onLink(null); return r; }
    link = { page: r.json.id, url: notionUrl(r.json.url), title, target: job.target, blocks: [] }; await onLink(link); updated = false;
  } else {
    const p = await a('GET', `/pages/${link.page}`); if ('kind' in p) return p.kind === 'missing' ? { ...p, kind: 'page' } : p;
    if (p.json?.in_trash === true || p.json?.is_archived === true) return { ok: false, kind: 'page' };
    link.url = notionUrl(p.json?.url) || link.url;
    const prop = titleProp(p.json?.properties);
    // Người dùng đã đổi tên trang trên Notion thì giữ tên đó
    if (prop && plain(prop[1].title) === link.title && title !== link.title) { const r = await a('PATCH', `/pages/${link.page}`, { properties: { [prop[0]]: { title: titleRuns(title) } } }, true); if ('kind' in r) return r; link.title = title; await onLink(link); }
    const kids = await children(a, link.page); if ('kind' in kids) return kids; remote = kids.list.filter(b => b && isId(b.id) && b.in_trash !== true);
    // Khối của lô lần trước mất phản hồi: nhận lại theo băm, chỉ khối do chính tích hợp tạo
    const known = new Set(link.blocks.map(b => b.id)); const waiting = [...(link.pending || [])]; const bot = p.json?.created_by?.id;
    for (const b of remote) { const k = blockKey(b); const at = waiting.indexOf(k); if (at < 0 || known.has(b.id) || b.created_by?.id !== bot) continue; waiting.splice(at, 1); link.blocks.push({ id: b.id, k, ...(b.to_do?.checked ? { d: true as const } : {}) }); }
    delete link.pending;
  }

  const l = link; const next = notionBlocks(doc); const keys = next.map(b => blockKey(b));
  const at = new Map(remote.map((b, i) => [b.id as string, i])); const mine = l.blocks.filter(b => at.has(b.id)).sort((x, y) => at.get(x.id)! - at.get(y.id)!);
  const pairs = keep(mine.map(b => b.k), keys); const stay = new Map(pairs.map(([i, j]) => [j, mine[i]])); const kept = new Set(pairs.map(([i]) => mine[i].id));
  const old = mine.filter(b => !kept.has(b.id)); l.blocks = [...mine];
  const fail = async (r: SendFail): Promise<SendFail> => { await job.onLink(l); return { ...r, ...(l.blocks.length ? { partial: true as const } : {}) }; };

  // Chỗ chèn: sau khối ngay trước khối đầu tiên của Tawny; Tawny chưa có khối nào thì cuối trang
  const first = mine.length ? at.get(mine[0].id)! : -1; let after = first > 0 ? remote[first - 1].id as string : first === 0 ? 'start' : 'end';
  for (let j = 0; j < next.length;) {
    const same = stay.get(j);
    if (same) {
      // Việc đổi trạng thái trong Tawny thì đổi theo; không đổi thì để nguyên dấu tick của người dùng
      if (next[j].type === 'to_do' && isDone(next[j]) !== !!same.d) { const r = await a('PATCH', `/blocks/${same.id}`, { to_do: { checked: isDone(next[j]) } }, true); if ('kind' in r) return fail(r); if (isDone(next[j])) same.d = true; else delete same.d; }
      after = same.id; j++; continue;
    }
    let end = j; while (end < next.length && !stay.has(end)) end++;
    for (const batch of batches(next.slice(j, end))) {
      const ks = keys.slice(j, j + batch.length); l.pending = ks; await onLink(l);
      const position = after === 'start' || after === 'end' ? { type: after } : { type: 'after_block', after_block: { id: after } };
      const r = await a('PATCH', `/blocks/${l.page}/children`, { children: batch, position }); if ('kind' in r) return fail(r);
      const ids = (Array.isArray(r.json?.results) ? r.json.results : []).map((b: any) => b?.id);
      // Phản hồi không khớp lô: giữ pending để lần sau nhận lại theo băm
      if (ids.length !== batch.length || !ids.every(isId)) return fail({ ok: false, kind: 'unsure' });
      l.blocks.push(...batch.map((b, i) => ({ id: ids[i], k: ks[i], ...(isDone(b) ? { d: true as const } : {}) }))); delete l.pending; await onLink(l);
      after = ids.at(-1); j += batch.length;
    }
  }
  let edited = 0;
  for (const b of old) {
    const now = remote[at.get(b.id)!];
    if (now.has_children === true || blockKey(now) !== b.k) edited++;
    else { const r = await a('DELETE', `/blocks/${b.id}`); if ('kind' in r && r.kind !== 'missing') return fail(r); }
    l.blocks = l.blocks.filter(x => x.id !== b.id);
  }
  await onLink(l);
  return { ok: true, url: l.url, updated, kept: edited };
}

/** Gửi thử: tạo một trang ở nơi nhận rồi chuyển vào thùng rác. Thử đủ hai quyền mà lần gửi thật cần: thêm và sửa nội dung. */
export async function testNotion(token: string, target: NotionTarget, doc: SendDoc, fetchImpl: FetchImpl, o: CallOpts = {}): Promise<{ ok: true } | SendFail> {
  const a = api(token, fetchImpl, o); const r = await createPage(a, target, doc); if ('kind' in r) return r;
  const d = await a('PATCH', `/pages/${r.json.id}`, { in_trash: true }, true); return 'kind' in d ? d : { ok: true };
}
