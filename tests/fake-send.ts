import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

/* Slack và Notion giả cho #155: giữ trang, khối trong bộ nhớ và từ chối yêu cầu sai giới hạn như máy chủ thật.
   Unit test dùng `fetch`; e2e Electron dùng `listen()` rồi đặt TAWNY_SEND_SERVER. Không bao giờ gọi Slack hay Notion thật. */
export const TOKEN = 'ntn_fake-token-for-tests-only'; export const HOOK = 'https://hooks.slack.com/services/T000/B000/fakefakefake';
export const PAGE = '11111111-1111-4111-8111-111111111111'; export const SOURCE = '22222222-2222-4222-8222-222222222222'; const BOT = '33333333-3333-4333-8333-333333333333'; const USER = '44444444-4444-4444-8444-444444444444';

interface Block { id: string; type: string; body: any; by: string; /** người sửa cuối */ last?: string; kids: string[]; trash?: boolean }
interface Page { id: string; title: string; by: string; parent: any; props: any; kids: string[]; trash?: boolean }
export interface Req { method: string; host: string; path: string; body: any; auth: string }
/** lost: máy chủ làm xong nhưng phản hồi không về. down: chưa có kết nối. */
export interface Fault { method?: string; path?: RegExp; status?: number; headers?: Record<string, string>; lost?: boolean; down?: boolean; times?: number; skip?: number }

export class FakeSend {
  log: Req[] = []; faults: Fault[] = []; pages = new Map<string, Page>(); blocks = new Map<string, Block>(); slack: any[] = []; private n = 0; private server: Server | null = null;
  schema: any = { Name: { type: 'title' }, Date: { type: 'date' }, Due: { type: 'date' }, Attendees: { type: 'multi_select' } };
  /** Kết nối đang gọi: đổi để giả lập người dùng nối lại bằng token của kết nối khác */ bot = BOT;
  constructor() { this.pages.set(PAGE, { id: PAGE, by: USER, title: 'Team notes', parent: { type: 'workspace' }, props: {}, kids: [] }); }

  private id() { return `aaaaaaaa-0000-4000-8000-${String(++this.n).padStart(12, '0')}`; }
  /** Trang do Tawny tạo, còn dùng */
  get made() { return [...this.pages.values()].filter(p => p.id !== PAGE && !p.trash); }
  text(id: string) { const b = this.blocks.get(id)!; return (b.body.rich_text || []).map((r: any) => r.text.content).join(''); }
  lines(page = this.made[0]) { return page.kids.map(k => this.text(k)); }
  /** Người dùng gõ thêm một đoạn vào trang */
  write(page: Page, at: number, text: string) { const id = this.id(); this.blocks.set(id, { id, type: 'paragraph', body: { rich_text: [{ text: { content: text } }] }, by: USER, kids: [] }); page.kids.splice(at, 0, id); return id; }
  edit(id: string, text: string) { this.touch(id, { rich_text: [{ text: { content: text } }] }); }
  /** Người dùng tick, tô màu… một khối */
  touch(id: string, body: any) { const b = this.blocks.get(id)!; Object.assign(b.body, body); b.last = USER; }
  /** Khối đang ở trên trang có chữ bắt đầu bằng text */
  find(text: string, page = this.made[0]) { return this.blocks.get(page.kids.find(k => this.text(k).startsWith(text))!); }
  /** Người dùng tự tạo một trang con rỗng */
  own(title: string) { const p: Page = { id: this.id(), by: USER, title, parent: { type: 'page_id', page_id: PAGE }, props: {}, kids: [] }; this.pages.set(p.id, p); return p; }

  private view(b: Block) { return { object: 'block', id: b.id, type: b.type, created_by: { id: b.by }, last_edited_by: { id: b.last || b.by }, has_children: b.kids.length > 0, in_trash: false, [b.type]: { ...b.body, ...(b.body.rich_text ? { rich_text: b.body.rich_text.map((r: any) => ({ ...r, plain_text: r.text.content })) } : {}) } }; }
  private pageView(p: Page) { return { object: 'page', id: p.id, url: `https://www.notion.so/${p.id.replace(/-/g, '')}`, parent: p.parent, created_by: { id: p.by }, in_trash: !!p.trash, properties: p.parent.type === 'data_source_id' ? Object.fromEntries(Object.entries<any>(this.schema).map(([name, s]) => [name, { id: s.id || `id-${name}`, type: s.type, [s.type]: this.cell(p, name, s) }])) : { title: { id: 'title', type: 'title', title: [{ plain_text: p.title }] } } }; }
  /** Như Notion: ngày trả về kèm mili giây và múi giờ, cột trống có giá trị rỗng */
  private cell(p: Page, name: string, s: any) {
    if (s.type === 'title') return [{ plain_text: p.title }]; const v = p.props[s.was || name]?.[s.type];
    if (s.type !== 'date') return (v || []).map((x: any) => (x.text ? { ...x, plain_text: x.text.content } : x));
    const full = (d?: string) => (d ? (d.length === 19 ? `${d}.000+07:00` : d) : null); return v ? { start: full(v.start), end: full(v.end), time_zone: null } : null;
  }
  private titleOf(props: any) { return (Object.values<any>(props || {}).find(v => v?.title)?.title || []).map((r: any) => r.text.content).join(''); }

  handle(q: Req): { status: number; json?: any; text?: string; headers?: Record<string, string>; lost?: boolean; down?: boolean } {
    this.log.push(q);
    const f = this.faults.find(x => (x.times ?? 1) > 0 && (!x.method || x.method === q.method) && (!x.path || x.path.test(q.path)));
    if (f) {
      if (f.skip) f.skip--;
      else { f.times = (f.times ?? 1) - 1; if (f.down) return { status: 0, down: true }; if (f.lost) { this.answer(q); return { status: 0, lost: true }; } return { status: f.status!, headers: f.headers, json: { message: `echo ${q.auth}` } }; }
    }
    return this.answer(q);
  }
  private answer(q: Req): { status: number; json?: any; text?: string } {
    const bad = (why: string) => ({ status: 400, json: { message: why } });
    if (q.host === 'hooks.slack.com') {
      const { blocks } = q.body; if (blocks.length > 50) return bad('blocks');
      for (const b of blocks) { if (b.type === 'header' && b.text.text.length > 150) return bad('header'); if (b.type === 'section' && b.text.text.length > 3000) return bad('section'); if (b.type === 'context' && b.elements.length > 10) return bad('context'); }
      this.slack.push(q.body); return { status: 200, text: 'ok' };
    }
    if (q.auth !== `Bearer ${TOKEN}`) return { status: 401, json: {} };
    if (JSON.stringify(q.body || '').length > 500_000) return bad('size');
    const [path, qs] = q.path.replace(/^\/v1/, '').split('?'); const [, kind, id, sub] = path.split('/'); const missing = { status: 404, json: { code: 'object_not_found' } };
    if (path === '/users/me') return { status: 200, json: { object: 'user', id: this.bot, bot: { workspace_name: 'Acme' } } };
    if (path === '/search') { const all = [this.pageView(this.pages.get(PAGE)!), { object: 'data_source', id: SOURCE, title: [{ plain_text: 'Meetings' }], in_trash: false }]; return { status: 200, json: { results: all.filter(x => JSON.stringify(x).toLowerCase().includes(String(q.body.query || '').toLowerCase())), has_more: false } }; }
    if (kind === 'data_sources') {
      if (id !== SOURCE) return missing; if (sub !== 'query') return { status: 200, json: { id: SOURCE, properties: this.schema } };
      return { status: 200, json: { results: this.made.filter(p => p.parent.data_source_id === SOURCE && p.title === q.body.filter.title.equals).map(p => this.pageView(p)), has_more: false } };
    }
    if (kind === 'pages' && q.method === 'POST') {
      const parent = q.body.parent; const target = parent.page_id || parent.data_source_id; if (!(target === SOURCE || this.pages.has(target))) return missing;
      const p: Page = { id: this.id(), by: this.bot, title: this.titleOf(q.body.properties), parent, props: q.body.properties, kids: [] }; this.pages.set(p.id, p); return { status: 200, json: this.pageView(p) };
    }
    if (kind === 'pages') { const p = this.pages.get(id); if (!p) return missing; if (q.method === 'PATCH') { if (q.body.in_trash) p.trash = true; if (q.body.properties) { const t = this.titleOf(q.body.properties); if (t) p.title = t; for (const [k, v] of Object.entries<any>(q.body.properties)) p.props[this.schema[k]?.was || k] = v; } } return { status: 200, json: this.pageView(p) }; }
    if (kind === 'blocks' && sub === 'children') {
      const p = this.pages.get(id); const own = p || this.blocks.get(id); if (!own) return missing;
      if (q.method === 'GET') {
        const kids = own.kids.map(k => this.view(this.blocks.get(k)!)); const pages = [...this.pages.values()].filter(x => x.parent.page_id === id && !x.trash).map(x => ({ object: 'block', id: x.id, type: 'child_page', created_by: { id: x.by }, child_page: { title: x.title } }));
        const all = [...kids, ...pages]; const from = Number(new URLSearchParams(qs).get('start_cursor') || 0); const more = from + 100 < all.length;
        return { status: 200, json: { results: all.slice(from, from + 100), has_more: more, next_cursor: more ? String(from + 100) : null } };
      }
      const { children, position } = q.body; if (children.length > 100) return bad('children');
      for (const c of children) { const rich = c[c.type].rich_text; if (rich.length > 100 || rich.some((r: any) => r.text.content.length > 2000)) return bad('text'); }
      const at = position.type === 'start' ? 0 : position.type === 'end' ? own.kids.length : own.kids.indexOf(position.after_block.id) + 1; if (position.type === 'after_block' && !at) return bad('position');
      const made = children.map((c: any): Block => ({ id: this.id(), type: c.type, body: structuredClone(c[c.type]), by: this.bot, kids: [] })); made.forEach((b: Block) => this.blocks.set(b.id, b)); own.kids.splice(at, 0, ...made.map((b: Block) => b.id));
      return { status: 200, json: { results: made.map((b: Block) => this.view(b)) } };
    }
    if (kind === 'blocks') {
      const b = this.blocks.get(id); if (!b || b.trash) return missing;
      if (q.method === 'DELETE') { b.trash = true; for (const p of this.pages.values()) p.kids = p.kids.filter(k => k !== id); }
      if (q.method === 'PATCH') { Object.assign(b.body, q.body[b.type]); b.last = this.bot; }
      return { status: 200, json: this.view(b) };
    }
    return missing;
  }

  fetch = async (url: any, init: any = {}): Promise<Response> => {
    const u = new URL(String(url)); const h = new Headers(init.headers);
    if (u.host === 'api.notion.com' && h.get('Notion-Version') !== '2026-12-01') return new Response('{}', { status: 400 });
    const r = this.handle({ method: init.method, host: u.host, path: u.pathname + u.search, body: init.body ? JSON.parse(init.body) : null, auth: h.get('Authorization') || '' });
    if (r.down) throw new Error(`net::ERR_INTERNET_DISCONNECTED ${url}`); if (r.lost) throw new Error(`net::ERR_CONNECTION_RESET ${url}`);
    return new Response(r.text ?? JSON.stringify(r.json ?? {}), { status: r.status, headers: r.headers });
  };
  async listen(): Promise<string> {
    this.server = createServer((req, res) => {
      let raw = ''; req.on('data', c => { raw += c; }); req.on('end', () => {
        const [, host, ...rest] = (req.url || '').split('/');
        const r = this.handle({ method: req.method || '', host, path: `/${rest.join('/')}`, body: raw ? JSON.parse(raw) : null, auth: req.headers.authorization || '' });
        if (r.down || r.lost) { req.socket.destroy(); return; }
        res.writeHead(r.status, r.headers || {}); res.end(r.text ?? JSON.stringify(r.json ?? {}));
      });
    });
    await new Promise<void>(done => { this.server!.listen(0, '127.0.0.1', done); }); return `http://127.0.0.1:${(this.server!.address() as AddressInfo).port}`;
  }
  async close() { this.server?.closeAllConnections(); await new Promise(done => { this.server ? this.server.close(done) : done(null); }); }
}
