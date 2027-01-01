/* Gửi biên bản tới Notion bằng token tích hợp nội bộ (#155). Module thuần, không import 'electron'.
   Tài liệu: developers.notion.com/reference (versioning, post-search, post-page, patch-block-children, request-limits), đọc ngày 28/12/2026.

   Gửi lại cập nhật đúng trang cũ và giữ phần người dùng tự viết:
   - Mỗi khối Tawny tạo được ghi lại trong ghi chú (NotionLink.blocks: id và băm của chữ đã gửi). Khối không có trong danh sách là của người dùng, không bao giờ xoá.
   - Khối cũ còn đúng với biên bản mới thì để nguyên, kể cả khi người dùng đã sửa chữ, tick hay thêm khối con.
   - Khối cũ không còn trong biên bản mới: đọc lại ngay trước khi xoá. Người dùng chưa đụng tới thì xoá, đã đụng tới thì giữ và từ đó là khối của người dùng.
   - Việc đổi người làm, đổi hạn hay ẩn tên thành khối mới: dấu tick của người dùng chuyển sang khối mới. Việc khác, dù chữ gần giống, thì không.
   - Khối người dùng đã dời vào toggle hay cột: để nguyên ở đó, không ghi thêm bản nữa khi nội dung không đổi.
   - Tên trang, cột ngày và cột người dự cũng được cập nhật, trừ khi người dùng đã sửa. Mọi phần giữ lại vì người dùng đã sửa đều tính vào kept.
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
/** k: băm loại khối và chữ đã gửi. t: việc nào (SendTask.same). d: việc đã gửi ở trạng thái đã xong. r: id khối việc cũ mà khối này thay, tới khi khối cũ được xoá. */
export interface NotionBlock { id: string; k: string; t?: string; d?: true; r?: string }
/** Một cột của database, theo id cột. s: băm giá trị đã gửi. g: băm giá trị Notion trả về sau khi ghi.
    p: băm giá trị đang ghi mà chưa có phản hồi; lần sau thấy đúng giá trị đó thì là của Tawny. */
export interface NotionColumn { s: string; g: string; p?: string }
/** page rỗng: đã yêu cầu tạo trang mà chưa có phản hồi. title: tên đã gửi lần gần nhất. naming: tên đang ghi mà chưa có phản hồi. pending: băm của các khối đang ghi, việc thì kèm t. */
export interface NotionLink { page: string; url: string; title: string; target: NotionTarget; blocks: NotionBlock[]; naming?: string; pending?: string[]; cols?: Record<string, NotionColumn> }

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
  const blocks = (Array.isArray(x.blocks) ? x.blocks : []).filter(b => b && isId(b.id) && typeof b.k === 'string').map(b => ({ id: b.id, k: b.k, ...(typeof b.t === 'string' ? { t: b.t } : {}), ...(b.d ? { d: true as const } : {}), ...(isId(b.r) ? { r: b.r } : {}) }));
  const cols = Object.entries(x.cols && typeof x.cols === 'object' ? x.cols : {}).filter(([, c]) => typeof c?.s === 'string' && typeof c.g === 'string').map(([id, c]) => [id, { s: c.s, g: c.g, ...(typeof c.p === 'string' ? { p: c.p } : {}) }]);
  const pending = (Array.isArray(x.pending) ? x.pending : []).filter(k => typeof k === 'string');
  return { page: x.page!, url: notionUrl(x.url), title: x.title, target, blocks, ...(typeof x.naming === 'string' ? { naming: x.naming } : {}), ...(pending.length ? { pending } : {}), ...(cols.length ? { cols: Object.fromEntries(cols) } : {}) };
}

/* ---------- Nội dung ---------- */
interface Run { type: 'text'; text: { content: string }; annotations?: { bold: true } }
type BlockType = 'paragraph' | 'heading_2' | 'bulleted_list_item' | 'quote' | 'to_do';
export interface NewBlock { object: 'block'; type: BlockType; [body: string]: unknown }
const runs = (text: string, bold = false): Run[] => pieces(text, TEXT_MAX).map(content => ({ type: 'text', text: { content }, ...(bold ? { annotations: { bold: true as const } } : {}) }));
const titleRuns = (s: string) => runs(s).slice(0, RUNS_MAX);
const block = (type: BlockType, rich_text: Run[], extra: Record<string, unknown> = {}): NewBlock => ({ object: 'block', type, [type]: { rich_text, ...extra } });

/** Các khối của trang. Lời thoại gom nhiều câu một đoạn: họp hai giờ có hàng nghìn câu, mỗi yêu cầu chỉ nhận 100 khối. */
export const notionBlocks = (doc: SendDoc): NewBlock[] => layout(doc).map(x => x.b);
/** t: việc nào, '' khi không phải việc */
function layout(doc: SendDoc): { b: NewBlock; t: string }[] {
  const out: { b: NewBlock; t: string }[] = [];
  const add = (type: BlockType, rich: Run[], extra?: Record<string, unknown>, t = '') => { for (let i = 0; i < rich.length; i += RUNS_MAX) out.push({ b: block(type, rich.slice(i, i + RUNS_MAX), extra), t }); };
  for (const m of doc.meta) add('paragraph', runs(m));
  for (const s of doc.sections) {
    add('heading_2', runs(s.title));
    if (s.kind === 'tasks') for (const x of s.tasks) add('to_do', [...runs(x.text), ...(x.owner ? [...runs(' · '), ...runs(x.owner, true)] : []), ...(x.due ? runs(` · ${x.due}`) : [])], { checked: x.done }, x.same || hash(squash(x.text)));
    else if (s.kind === 'lines') {
      let cur: Run[] = []; let used = 0; const flush = () => { if (cur.length) add('paragraph', cur); cur = []; used = 0; };
      for (const x of s.lines) {
        const size = x.time.length + x.who.length + x.text.length + 6;
        if (cur.length && (used + size > PARA_MAX || cur.length + 3 > RUNS_MAX)) flush();
        if (cur.length) cur.at(-1)!.text.content += '\n';
        cur.push(...runs(`[${x.time}] ${x.who}: `, true), ...runs(x.text)); used += size;
      }
      flush();
    } else s.items.forEach((x, i) => {
      add(s.kind === 'bullets' ? 'bulleted_list_item' : 'paragraph', runs(x));
      const q = s.quotes?.[i]; if (q) add('quote', [...runs(q.who, true), ...runs(`${q.time ? ` ${q.time}` : ''} ${q.text}`)]);
    });
  }
  return out;
}
const hash = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 12); const squash = (s: string) => s.normalize('NFC').replace(/\s+/g, ' ').trim();
const keyOf = (type: string, text: string) => hash(`${type}\n${squash(text)}`);
const richText = (b: any): string => (Array.isArray(b?.[b?.type]?.rich_text) ? b[b.type].rich_text : []).map((r: any) => r?.plain_text ?? r?.text?.content ?? '').join('');
const blockKey = (b: any) => keyOf(b.type, richText(b));
const isDone = (b: NewBlock) => b.type === 'to_do' && (b.to_do as { checked?: boolean }).checked === true;

/** Việc mà người dùng đã tô màu, in nghiêng, gắn link hay nhắc tên. Tawny chỉ in đậm tên người làm. */
const styled = (b: any): boolean => (b.to_do?.color ?? 'default') !== 'default' || (b.to_do?.rich_text || []).some((x: any, i: number) => {
  const { bold, color = 'default', ...rest } = x?.annotations || {}; return (x?.type ?? 'text') !== 'text' || !!(x.href ?? x.text?.link) || (bold && i === 0) || color !== 'default' || Object.values(rest).some(Boolean);
});

/** Khối việc mới (vị trí trong next) → id khối việc cũ mà nó thay: cùng một việc (t), chỉ đổi người làm, hạn hay ẩn tên. Không đoán theo chữ gần giống:
    ghép nhầm là tick nhầm việc. Hai việc cùng chữ thì không biết việc nào thay việc nào, nên không ghép. */
export function heirs(mine: NotionBlock[], old: NotionBlock[], next: { t: string }[], fresh: (at: number) => boolean): Map<number, string> {
  const count = (list: { t?: string }[], t: string) => list.filter(x => x.t === t).length; const out = new Map<number, string>();
  next.forEach(({ t }, at) => { const o = t && fresh(at) && old.find(b => b.t === t); if (o && count(mine, t) === 1 && count(next, t) === 1) out.set(at, o.id); });
  return out;
}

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
const isOurs = (name: string, type: string) => (type === 'date' ? DATE_NAME : PEOPLE_NAME).test(name.trim());
/** Giá trị của cột theo biên bản; null khi Tawny không ghi loại cột này */
function columnValue(type: string, doc: SendDoc): any {
  if (type === 'date') { const w = doc.when; return { date: w ? { start: w.start, ...(w.end ? { end: w.end } : {}), ...(w.zone && w.start.includes('T') ? { time_zone: w.zone } : {}) } : null }; }
  if (type === 'rich_text') return { rich_text: doc.people.length ? titleRuns(doc.people.join(', ')) : [] };
  // Tên lựa chọn của Notion không được có dấu phẩy
  if (type === 'multi_select') return { multi_select: [...new Set(doc.people.map(x => squash(x.replace(/,/g, ' ')).slice(0, 100)))].filter(Boolean).slice(0, 100).map(x => ({ name: x })) };
  return null;
}
/** Giá trị cột thành chữ để so; rỗng là cột trống. Notion trả ngày kèm mili giây và múi giờ: chỉ so tới phút. */
function columnText(type: string, v: any): string {
  if (type === 'date') return v?.date ? [v.date.start, v.date.end].map(x => String(x || '').slice(0, 16)).join('|') : '';
  if (type === 'multi_select') return (v?.multi_select || []).map((x: any) => squash(String(x?.name || '')).toLocaleLowerCase()).sort().join('\n');
  return squash(plain(v?.rich_text));
}
function columns(schema: any, doc: SendDoc): Record<string, unknown> {
  const title = titleProp(schema)?.[0] || 'title'; const out: Record<string, unknown> = { [title]: { title: titleRuns(doc.title) } };
  for (const [name, p] of Object.entries<any>(schema || {})) { const v = columnValue(p?.type, doc); if (v && isOurs(name, p.type) && columnText(p.type, v)) out[name] = v; }
  return out;
}
/** Ghi nhớ các cột vừa gửi, theo id cột: người dùng đổi tên cột thì vẫn nhận ra */
function sentColumns(sent: Record<string, any>, answer: any): Record<string, NotionColumn> {
  return Object.fromEntries(Object.entries(answer || {}).filter(([name, p]: [string, any]) => sent[name] && p?.type !== 'title' && typeof p?.id === 'string').map(([name, p]: [string, any]) => [p.id, { s: hash(columnText(p.type, sent[name])), g: hash(columnText(p.type, p)) }]));
}
/** Cột cần ghi lại khi gửi lại. cols: những gì đã biết về các cột sau khi đọc trang. edited: số cột mà nội dung đã đổi nhưng người dùng đã sửa cột, nên giữ. ours: trang vừa được nhận lại, chưa ai viết gì. */
function columnChanges(properties: any, doc: SendDoc, known: Record<string, NotionColumn>, ours: boolean): { patch: Record<string, any>; cols: Record<string, NotionColumn>; edited: number } {
  const patch: Record<string, any> = {}; const cols: Record<string, NotionColumn> = {}; let edited = 0;
  for (const [name, p] of Object.entries<any>(properties || {})) {
    const had = known[p?.id]; if (p?.type === 'title' || !(had || isOurs(name, p?.type))) continue;
    const now = columnText(p.type, p); const h = hash(now);
    // Lần ghi trước mất phản hồi: Notion có thể đã ghi hoặc chưa
    const was = had?.p === undefined ? had : had.p === h ? { s: h, g: h } : had.s ? { s: had.s, g: had.g } : undefined; if (was) cols[p.id] = was;
    const want = columnValue(p.type, doc); if (!want) { if (was) edited++; continue; } // người dùng đã đổi loại cột
    const text = columnText(p.type, want); if (was?.s === hash(text)) continue;
    if (!was && text === now) { if (now) cols[p.id] = { s: h, g: h }; continue; }
    if (was ? h === was.g || now === text : ours || !now) patch[name] = want; else if (was) edited++;
  }
  return { patch, cols, edited };
}
const atTarget = (r: SendFail): SendFail => (r.kind === 'missing' ? { ...r, kind: 'target' } : r);
async function createPage(a: Api, target: NotionTarget, doc: SendDoc): Promise<{ ok: true; json: any; cols: Record<string, NotionColumn> } | SendFail> {
  let properties: Record<string, unknown> = { title: { title: titleRuns(doc.title) } };
  if (target.type === 'data_source') { const s = await a('GET', `/data_sources/${target.id}`); if ('kind' in s) return atTarget(s); properties = columns(s.json?.properties, doc); }
  const parent = target.type === 'page' ? { type: 'page_id', page_id: target.id } : { type: 'data_source_id', data_source_id: target.id };
  const r = await a('POST', '/pages', { parent, properties }); if ('kind' in r) return atTarget(r);
  return isId(r.json?.id) ? { ...r, cols: sentColumns(properties, r.json.properties) } : { ok: false, kind: 'unsure' };
}
/** Trang rỗng cùng tên ở nơi nhận, do chính kết nối này (me) tạo: trang mà lần gửi trước tạo xong nhưng không nhận được phản hồi */
async function findEmpty(a: Api, me: string, target: NotionTarget, title: string): Promise<{ ok: true; id: string; url: string } | SendFail> {
  let ids: string[] = [];
  if (target.type === 'page') {
    const r = await children(a, target.id); if ('kind' in r) return r;
    ids = r.list.filter(b => b?.type === 'child_page' && b.created_by?.id === me && b.in_trash !== true && b.child_page?.title === title).map(b => b.id);
  } else {
    const s = await a('GET', `/data_sources/${target.id}`); if ('kind' in s) return s;
    const r = await a('POST', `/data_sources/${target.id}/query`, { filter: { property: titleProp(s.json?.properties)?.[0] || 'title', title: { equals: title } }, sorts: [{ timestamp: 'created_time', direction: 'descending' }], page_size: 20 }, true); if ('kind' in r) return r;
    ids = (Array.isArray(r.json?.results) ? r.json.results : []).filter((p: any) => p?.created_by?.id === me).map((p: any) => p.id);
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

/** updated: trang đã có từ lần gửi trước. kept: số khối, cột và tên trang đã đổi trong biên bản nhưng giữ lại vì người dùng đã sửa. */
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
  let edited = 0; const bots = new Set<unknown>(); let me = ''; let found = false;
  if (link) { const r = await a('GET', '/users/me'); if ('kind' in r) return r; me = String(r.json?.id || ''); bots.add(me); }

  if (link && !link.page) {
    const f = await findEmpty(a, me, link.target, link.title);
    // Nơi nhận cũ không còn mở được thì không có trang nào để dùng lại
    if ('kind' in f) { if (f.kind !== 'missing' && f.kind !== 'forbidden') return f; link = null; } else link = f.id ? { ...link, page: f.id, url: f.url } : null; found = !!link;
  }
  if (!link) {
    if (!job.target) return { ok: false, kind: 'notarget' };
    await onLink({ page: '', url: '', title, target: job.target, blocks: [] });
    const r = await createPage(a, job.target, doc);
    // Chỉ quên lần tạo này khi chắc chắn Notion chưa tạo trang
    if ('kind' in r) { if (!['unsure', 'server', 'stopped'].includes(r.kind)) await job.onLink(null); return r; }
    link = { page: r.json.id, url: notionUrl(r.json.url), title, target: job.target, blocks: [], ...(Object.keys(r.cols).length ? { cols: r.cols } : {}) }; await onLink(link); updated = false;
  } else {
    const p = await a('GET', `/pages/${link.page}`); if ('kind' in p) return p.kind === 'missing' ? { ...p, kind: 'page' } : p;
    if (p.json?.in_trash === true || p.json?.is_archived === true) return { ok: false, kind: 'page' };
    link.url = notionUrl(p.json?.url) || link.url;
    const { patch, cols, edited: kept } = columnChanges(p.json?.properties, doc, link.cols || {}, found); const cells = { ...patch }; edited += kept;
    // Người dùng đã đổi tên trang trên Notion thì giữ tên đó
    const prop = titleProp(p.json?.properties); const name = prop ? plain(prop[1].title) : ''; if (link.naming !== undefined && name === link.naming) link.title = name; delete link.naming; const renamed = !!prop && title !== link.title && name !== link.title && name !== title;
    if (renamed) edited++; else if (prop && name !== title && title !== link.title) patch[prop[0]] = { title: titleRuns(title) };
    if (Object.keys(patch).length) {
      // Ghi lại giá trị sắp gửi: mất phản hồi thì lần sau vẫn biết giá trị đó là của Tawny, không phải của người dùng
      const going = Object.entries<any>(cells).map(([n, v]) => { const { id, type } = p.json.properties[n]; return [id, { ...(cols[id] || { s: '', g: '' }), p: hash(columnText(type, v)) }]; });
      await onLink({ ...link, cols: { ...cols, ...Object.fromEntries(going) }, ...(prop && patch[prop[0]] ? { naming: title } : {}) });
      const r = await a('PATCH', `/pages/${link.page}`, { properties: patch }, true); if ('kind' in r) return r; Object.assign(cols, sentColumns(cells, r.json?.properties));
    }
    if (Object.keys(cols).length) link.cols = cols; else delete link.cols;
    if (!renamed) link.title = title;
    if (Object.keys(patch).length) await onLink(link);
    const kids = await children(a, link.page); if ('kind' in kids) return kids; remote = kids.list.filter(b => b && isId(b.id) && b.in_trash !== true);
    // Khối của lô lần trước mất phản hồi: nhận lại theo băm, chỉ khối do chính tích hợp tạo
    const known = new Set(link.blocks.map(b => b.id)); const waiting = [...(link.pending || [])]; bots.add(p.json?.created_by?.id);
    for (const b of remote) { const k = blockKey(b); const at = waiting.findIndex(w => w.split(' ')[0] === k); if (at < 0 || known.has(b.id) || !bots.has(b.created_by?.id)) continue; const t = waiting.splice(at, 1)[0].split(' ')[1]; link.blocks.push({ id: b.id, k, ...(t ? { t } : {}), ...(b.to_do?.checked ? { d: true as const } : {}) }); }
    delete link.pending;
  }

  const l = link; const plan = layout(doc); const next = plan.map(x => x.b); const keys = next.map(b => blockKey(b));
  const at = new Map(remote.map((b, i) => [b.id as string, i])); const mine = l.blocks.filter(b => at.has(b.id)).sort((x, y) => at.get(x.id)! - at.get(y.id)!);
  const pairs = keep(mine.map(b => b.k), keys); const stay = new Map(pairs.map(([i, j]) => [j, mine[i]])); const kept = new Set(pairs.map(([i]) => mine[i].id));
  const old = mine.filter(b => !kept.has(b.id));
  // Khối không còn ở cấp đầu của trang: đã xoá, hoặc người dùng đã dời vào toggle hay cột. Đã dời thì để nguyên tại đó.
  const moved: NotionBlock[] = [];
  for (const b of l.blocks.filter(x => !at.has(x.id))) {
    const g = await a('GET', `/blocks/${b.id}`); if ('kind' in g) { if (g.kind === 'missing') continue; return g; }
    if (g.json?.in_trash === true) continue; const j = keys.findIndex((k, i) => k === b.k && !stay.has(i)); if (j < 0) { edited++; continue; }
    stay.set(j, b); moved.push(b);
  }
  l.blocks = [...mine, ...moved];
  const replaces = heirs(l.blocks, old, plan, i => !stay.has(i));
  const fail = async (r: SendFail): Promise<SendFail> => { await job.onLink(l); return { ...r, ...(l.blocks.length ? { partial: true as const } : {}) }; };

  // Chỗ chèn: sau khối ngay trước khối đầu tiên của Tawny; Tawny chưa có khối nào thì cuối trang
  const first = mine.length ? at.get(mine[0].id)! : -1; let after = first > 0 ? remote[first - 1].id as string : first === 0 ? 'start' : 'end';
  for (let j = 0; j < next.length;) {
    const same = stay.get(j);
    if (same) {
      // Việc đổi trạng thái trong Tawny thì đổi theo; không đổi thì để nguyên dấu tick của người dùng
      if (next[j].type === 'to_do' && isDone(next[j]) !== !!same.d) { const r = await a('PATCH', `/blocks/${same.id}`, { to_do: { checked: isDone(next[j]) } }, true); if ('kind' in r) return fail(r); if (isDone(next[j])) same.d = true; else delete same.d; }
      if (at.has(same.id)) after = same.id; j++; continue;
    }
    let end = j; while (end < next.length && !stay.has(end)) end++;
    for (const batch of batches(next.slice(j, end))) {
      const ks = keys.slice(j, j + batch.length); l.pending = ks.map((k, i) => (plan[j + i].t ? `${k} ${plan[j + i].t}` : k)); await onLink(l);
      const position = after === 'start' || after === 'end' ? { type: after } : { type: 'after_block', after_block: { id: after } };
      const r = await a('PATCH', `/blocks/${l.page}/children`, { children: batch, position }); if ('kind' in r) return fail(r);
      const ids = (Array.isArray(r.json?.results) ? r.json.results : []).map((b: any) => b?.id);
      // Phản hồi không khớp lô: giữ pending để lần sau nhận lại theo băm
      if (ids.length !== batch.length || !ids.every(isId)) return fail({ ok: false, kind: 'unsure' });
      l.blocks.push(...batch.map((b, i) => ({ id: ids[i], k: ks[i], ...(plan[j + i].t ? { t: plan[j + i].t } : {}), ...(isDone(b) ? { d: true as const } : {}), ...(replaces.has(j + i) ? { r: replaces.get(j + i)! } : {}) }))); delete l.pending; await onLink(l);
      after = ids.at(-1); j += batch.length;
    }
  }
  /** Người sửa cuối không phải kết nối này, cũng không phải kết nối đã tạo khối (người dùng có thể đã nối lại bằng token khác) */
  const touched = (b: any) => !!b.last_edited_by?.id && !bots.has(b.last_edited_by.id) && b.last_edited_by.id !== b.created_by?.id;
  for (const b of old) {
    // Đọc lại ngay trước khi xoá: lần gửi dài có thể kéo dài cả phút, người dùng có thể vừa sửa khối
    const g = await a('GET', `/blocks/${b.id}`); if ('kind' in g && g.kind !== 'missing') return fail(g);
    const now = 'kind' in g || g.json?.in_trash === true ? null : g.json;
    if (now) {
      const ticked = now.type === 'to_do' && (now.to_do?.checked === true) !== !!b.d; const heir = l.blocks.find(x => x.r === b.id);
      if (now.has_children === true || blockKey(now) !== b.k || (ticked ? styled(now) || !heir : touched(now))) edited++;
      else {
        // Việc đổi trạng thái trong Tawny thì khối mới đã đúng trạng thái này
        if (ticked) { const r = await a('PATCH', `/blocks/${heir!.id}`, { to_do: { checked: !b.d } }, true); if ('kind' in r) return fail(r); }
        const r = await a('DELETE', `/blocks/${b.id}`); if ('kind' in r && r.kind !== 'missing') return fail(r);
      }
    }
    l.blocks = l.blocks.filter(x => x.id !== b.id);
  }
  for (const b of l.blocks) delete b.r;
  await onLink(l);
  return { ok: true, url: l.url, updated, kept: edited };
}

/** Gửi thử: tạo một trang ở nơi nhận rồi chuyển vào thùng rác. Thử đủ hai quyền mà lần gửi thật cần: thêm và sửa nội dung. */
export async function testNotion(token: string, target: NotionTarget, doc: SendDoc, fetchImpl: FetchImpl, o: CallOpts = {}): Promise<{ ok: true } | SendFail> {
  const a = api(token, fetchImpl, o); const r = await createPage(a, target, doc); if ('kind' in r) return r;
  const d = await a('PATCH', `/pages/${r.json.id}`, { in_trash: true }, true); return 'kind' in d ? d : { ok: true };
}
