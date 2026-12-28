import { createHash, randomUUID } from 'node:crypto';
import { ipcMain, net, type WebContents } from 'electron';
import type { FetchImpl } from './cloud-models.js';
import { devEnv } from './launch-guard.js';
import type { StoredKey } from './secret-read.js';
import { parseSendDoc, type SendDoc } from './send-doc.js';
import type { CallOpts, SendFail } from './send-http.js';
import { notionSearch, notionToken, notionWorkspace, parseLink, parseTarget, sendNotion, testNotion, type NotionTarget } from './send-notion.js';
import { sendSlack, slackMessages, webhookUrl } from './send-slack.js';

/* Gửi biên bản tới Slack và Notion (#155). Chỉ gọi mạng khi renderer yêu cầu, tức là khi người dùng bấm.
   Webhook URL và token nằm trong secrets.json (safeStorage) với id có tiền tố SEND_PREFIX. Renderer chỉ biết tên nơi nhận:
   'tawny:secret' (main.ts) không trả gì về các id này, và không op nào ở đây trả lại URL hay token. */

export const SEND_PREFIX = 'send:';
export const isSendId = (id: unknown): boolean => typeof id === 'string' && id.startsWith(SEND_PREFIX);
const NOTION = `${SEND_PREFIX}notion`; const SLACK = `${SEND_PREFIX}slack:`;
const NAME_MAX = 60; const ACK_MS = 10_000;

/** confirmed: người dùng đã thấy sẽ gửi gì, tới đâu và đã bấm gửi */
interface SlackSecret { url: string; name: string; confirmed: boolean }
interface NotionSecret { token: string; workspace: string; target: NotionTarget | null; confirmed: boolean }
export interface SendPlace { id: string; kind: 'slack' | 'notion'; name: string; target?: NotionTarget | null; confirmed: boolean; unreadable?: true }
export interface SendState { available: boolean; places: SendPlace[] }

export interface SecretStore { available(): boolean; ids(): string[]; read(id: string): StoredKey; save(id: string, value: string): void; drop(id: string): void }
export interface SendDeps { isAppUrl(url: string): boolean; secrets: SecretStore; fetch?: FetchImpl; call?: CallOpts & { gapMs?: number } }

/** Bản dev và test e2e: gọi máy chủ giả trên localhost thay cho Slack, Notion. Bản đóng gói bỏ qua (launch-guard.ts). */
function defaultFetch(): FetchImpl {
  const fake = devEnv('TAWNY_SEND_SERVER');
  return (url, init) => net.fetch(fake ? String(url).replace(/^https:\/\/([\w.]+)/, `${fake}/$1`) : String(url), init);
}

export function createSender(d: Omit<SendDeps, 'isAppUrl'>) {
  const fetchImpl = d.fetch || defaultFetch(); const { secrets } = d;
  /** Lần gửi đang chạy: khoá là nơi nhận + ghi chú */
  const running = new Map<string, { place: string; ctrl: AbortController }>();
  /** Slack: lần gửi trước dừng giữa chừng, đã nhận bao nhiêu tin của đúng nội dung đó */
  const partial = new Map<string, { hash: string; done: number }>();

  const load = <T>(id: string): T | null => { try { return JSON.parse(secrets.read(id).key) as T; } catch { return null; } };
  const store = (id: string, v: SlackSecret | NotionSecret) => secrets.save(id, JSON.stringify(v));
  const ids = () => secrets.ids().filter(isSendId);
  /** false khi không ghi được ổ đĩa: bí mật vẫn còn đó */
  const drop = (id: string) => { try { secrets.drop(id); return true; } catch { return false; } };
  function state(): SendState {
    const available = secrets.available();
    return { available, places: !available ? [] : ids().map((id): SendPlace => {
      const kind = id === NOTION ? 'notion' : 'slack'; const v = load<any>(id);
      if (!v) return { id, kind, name: '', confirmed: false, unreadable: true };
      return kind === 'notion' ? { id, kind, name: v.workspace, target: v.target, confirmed: v.confirmed } : { id, kind, name: v.name, confirmed: v.confirmed };
    }) };
  }
  function stop(place?: string) {
    for (const r of running.values()) if (!place || r.place === place) r.ctrl.abort();
    for (const k of partial.keys()) if (!place || k.startsWith(`${place} `)) partial.delete(k);
  }
  /** Chạy một việc gọi mạng, dừng được khi ngắt nơi nhận hay xoá toàn bộ */
  async function run<T>(place: string, key: string, job: (o: CallOpts) => Promise<T | SendFail>): Promise<T | SendFail> {
    if (running.has(key)) return { ok: false, kind: 'running' };
    const ctrl = new AbortController(); running.set(key, { place, ctrl });
    try { return await job({ ...d.call, signal: ctrl.signal }); } finally { running.delete(key); }
  }

  return {
    state, stop,
    /** Xoá toàn bộ dữ liệu: dừng mọi lần gửi, bỏ mọi webhook và token. Một mục lỗi thì vẫn xoá các mục sau; false khi còn mục trên đĩa */
    reset(): boolean { stop(); return ids().map(drop).every(Boolean); },
    addSlack(rawUrl: unknown, rawName: unknown): { ok: true; id: string } | { ok: false; kind: 'invalid' | 'duplicate' | 'nostore' } {
      const url = webhookUrl(rawUrl); const name = typeof rawName === 'string' ? rawName.replace(/\s+/g, ' ').trim().slice(0, NAME_MAX) : '';
      if (!url || !name) return { ok: false, kind: 'invalid' };
      if (!secrets.available()) return { ok: false, kind: 'nostore' };
      if (ids().some(id => load<SlackSecret>(id)?.url === url)) return { ok: false, kind: 'duplicate' };
      const id = SLACK + randomUUID(); store(id, { url, name, confirmed: false });
      return { ok: true, id };
    },
    /** Token chỉ được lưu khi Notion nhận token đó */
    async connectNotion(raw: unknown): Promise<{ ok: true } | SendFail | { ok: false; kind: 'invalid' | 'nostore' }> {
      const token = notionToken(raw); if (!token) return { ok: false, kind: 'invalid' };
      if (!secrets.available()) return { ok: false, kind: 'nostore' };
      return run(NOTION, 'connect', async o => {
        const r = await notionWorkspace(token, fetchImpl, o); if ('kind' in r) return r;
        if (o.signal!.aborted) return { ok: false, kind: 'stopped' };
        store(NOTION, { token, workspace: r.workspace, target: load<NotionSecret>(NOTION)?.target || null, confirmed: false }); return { ok: true };
      });
    },
    async searchNotion(query: unknown): Promise<{ ok: true; found: NotionTarget[] } | SendFail> {
      const s = load<NotionSecret>(NOTION); if (!s) return { ok: false, kind: 'nokey' };
      return notionSearch(s.token, typeof query === 'string' ? query.trim().slice(0, 200) : '', fetchImpl, d.call);
    },
    setTarget(raw: unknown): boolean {
      const s = load<NotionSecret>(NOTION); const target = parseTarget(raw); if (!s || !target) return false;
      store(NOTION, { ...s, target, confirmed: s.confirmed && s.target?.id === target.id }); return true;
    },
    remove(id: unknown): boolean { if (typeof id !== 'string' || !isSendId(id)) return false; stop(id); return drop(id); },
    async test(id: unknown, rawDoc: unknown): Promise<{ ok: true } | SendFail> {
      const doc = parseSendDoc(rawDoc); const s = typeof id === 'string' && isSendId(id) ? load<any>(id) : null;
      if (!doc) return { ok: false, kind: 'bad' }; if (!s) return { ok: false, kind: 'nokey' };
      return run<{ ok: true }>(id as string, `${id} test`, async o => {
        if (id === NOTION) return s.target ? testNotion(s.token, s.target, doc, fetchImpl, o) : { ok: false, kind: 'notarget' };
        const r = await sendSlack(s.url, slackMessages(doc), fetchImpl, o); return 'kind' in r ? r : { ok: true };
      });
    },
    /** confirm: người dùng vừa bấm gửi ở bước xác nhận. fresh: tạo trang Notion mới, bỏ link cũ. */
    async send(raw: unknown, onLink: (noteId: string, link: unknown) => Promise<boolean>) {
      const q = (raw || {}) as { id?: unknown; note?: unknown; doc?: unknown; link?: unknown; confirm?: unknown; fresh?: unknown };
      const doc: SendDoc | null = parseSendDoc(q.doc); const { id, note } = q;
      if (!doc || typeof note !== 'string' || !note || typeof id !== 'string' || !isSendId(id)) return { ok: false as const, kind: 'bad' as const };
      const s = load<any>(id); if (!s) return { ok: false as const, kind: 'nokey' as const };
      if (!s.confirmed && q.confirm !== true) return { ok: false as const, kind: 'confirm' as const };
      const key = `${id} ${note}`;
      return run(id, key, async o => {
        // Không ghi được ổ đĩa thì vẫn gửi; lần sau hỏi lại
        if (!s.confirmed) try { store(id, { ...s, confirmed: true }); } catch { /* chưa lưu */ }
        if (id === NOTION) return sendNotion(s.token, { target: s.target, doc, link: q.fresh === true ? null : parseLink(q.link), onLink: l => onLink(note, l) }, fetchImpl, o);
        const messages = slackMessages(doc); const hash = createHash('sha256').update(JSON.stringify(messages)).digest('hex'); const was = partial.get(key);
        const r = await sendSlack(s.url, messages, fetchImpl, { ...o, gapMs: d.call?.gapMs, from: was?.hash === hash ? was.done : 0 });
        if ('kind' in r && r.done && !o.signal!.aborted) partial.set(key, { hash, done: r.done }); else partial.delete(key);
        return r;
      });
    },
  };
}
export type Sender = ReturnType<typeof createSender>;

export function setupSend({ isAppUrl, ...d }: SendDeps): Sender {
  const s = createSender(d);
  // Renderer trả lời khi link trang Notion đã ghi xuống đĩa. Không trả lời (renderer vừa crash) thì coi như chưa ghi
  const acks = new Map<number, (ok: boolean) => void>(); let seq = 0;
  ipcMain.on('tawny:send-linked', (e, n: unknown, ok: unknown) => { if (isAppUrl(e.senderFrame?.url || '')) acks.get(n as number)?.(ok === true); });
  const linkTo = (wc: WebContents) => (note: string, link: unknown) => new Promise<boolean>(done => {
    const n = ++seq; const end = (ok: boolean) => { clearTimeout(timer); acks.delete(n); done(ok); }; const timer = setTimeout(end, ACK_MS, false);
    acks.set(n, end); if (wc.isDestroyed()) end(false); else wc.send('tawny:send-link', n, note, link);
  });
  ipcMain.handle('tawny:send', async (e, op: unknown, a?: unknown, b?: unknown) => {
    if (!isAppUrl(e.senderFrame?.url || '')) throw new Error('Not allowed');
    // Câu lỗi của ngoại lệ có thể mang URL hay token: không để nó tới renderer hay log
    try {
      if (op === 'state') return s.state();
      if (op === 'slack-add') return s.addSlack(a, b);
      if (op === 'notion-connect') return await s.connectNotion(a);
      if (op === 'notion-search') return await s.searchNotion(a);
      if (op === 'notion-target') return s.setTarget(a);
      if (op === 'reset') return s.reset();
      if (op === 'remove') return s.remove(a);
      if (op === 'test') return await s.test(a, b);
      if (op === 'send') return await s.send(a, linkTo(e.sender));
    } catch { return { ok: false, kind: op === 'send' || op === 'test' ? 'unsure' : 'nostore' }; }
    throw new Error('Invalid send request');
  });
  return s;
}
