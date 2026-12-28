/* Gọi API của Slack, Notion (#155): phân loại lỗi, chờ khi máy chủ bảo gọi chậm lại. Module thuần, không import 'electron'.
   Kết quả chỉ có JSON trả về hoặc loại lỗi + mã HTTP. URL webhook và token là bí mật: không đưa body, URL hay câu lỗi của fetch ra ngoài. */
import { backoffMs, retryAfterMs, wait } from './cloud-chat.js';
import type { FetchImpl } from './cloud-models.js';

/** auth 401 · forbidden 403 · missing 404 · archived 410 (kênh Slack đã lưu trữ) · rate 429 · server 5xx · bad mã 4xx khác
    net: chắc chắn chưa gửi được gì. unsure: đã gửi mà không nhận được phản hồi, có thể máy chủ đã nhận.
    unsaved: chưa ghi được link trang Notion xuống đĩa nên không gửi tiếp. target: nơi nhận trên Notion không còn hay chưa chia sẻ. page: trang đã gửi lần trước không mở được. */
export const SEND_FAIL_KINDS = ['auth', 'forbidden', 'missing', 'archived', 'rate', 'server', 'bad', 'net', 'unsure', 'target', 'page', 'notarget', 'nokey', 'running', 'stopped', 'unsaved'] as const;
export type SendFailKind = typeof SEND_FAIL_KINDS[number];
export interface SendFail { ok: false; kind: SendFailKind; status?: number; /** nơi nhận đã có một phần nội dung */ partial?: true; /** Slack: số tin đã nhận trên tổng số */ done?: number; total?: number }

export interface CallOpts { signal?: AbortSignal; timeoutMs?: number; /** chờ tối đa mỗi lần, tổng cộng của một lời gọi */ capMs?: number; totalMs?: number; baseMs?: number }
const TIMEOUT_MS = 30_000; const CAP_MS = 60_000; const TOTAL_MS = 120_000; const BASE_MS = 1000;

// Lỗi trước khi có kết nối: chưa byte nào của yêu cầu tới máy chủ. Mọi lỗi khác thì không chắc.
const NOT_SENT = /ERR_(INTERNET_DISCONNECTED|NAME_NOT_RESOLVED|NAME_RESOLUTION_FAILED|CONNECTION_REFUSED|CONNECTION_FAILED|CONNECTION_TIMED_OUT|ADDRESS_UNREACHABLE|PROXY_CONNECTION_FAILED|CERT_|SSL_)|ENOTFOUND|EAI_AGAIN|ECONNREFUSED|EHOSTUNREACH|ENETUNREACH/;
const notSent = (e: unknown) => { const x = e as { message?: unknown; code?: unknown; cause?: { code?: unknown } } | null; return NOT_SENT.test(`${x?.message} ${x?.code} ${x?.cause?.code}`); };

function classify(status: number): SendFailKind {
  if (status === 401) return 'auth';
  if (status === 403) return 'forbidden';
  if (status === 404) return 'missing';
  if (status === 410) return 'archived';
  if (status === 429) return 'rate';
  return status >= 500 ? 'server' : 'bad';
}

/** Một lời gọi. 429, 529 (quá tải) và 409 (Notion: xung đột lúc ghi) là máy chủ chưa làm gì nên luôn thử lại được, theo Retry-After.
    5xx chỉ thử lại với yêu cầu gọi lại không sinh thêm gì (repeat). */
export async function call(fetchImpl: FetchImpl, url: string, init: RequestInit, o: CallOpts & { repeat?: boolean; json?: boolean } = {}): Promise<{ ok: true; json: any } | SendFail> {
  const p = { baseMs: o.baseMs ?? BASE_MS, capMs: o.capMs ?? CAP_MS }; let waited = 0;
  for (let n = 0; ; n++) {
    if (o.signal?.aborted) return { ok: false, kind: 'stopped' };
    const signal = AbortSignal.any([AbortSignal.timeout(o.timeoutMs ?? TIMEOUT_MS), ...(o.signal ? [o.signal] : [])]);
    const lost = (sent: boolean): SendFail => ({ ok: false, kind: o.signal?.aborted ? 'stopped' : sent && !o.repeat ? 'unsure' : 'net' });
    let res: Response;
    // Không theo chuyển hướng (token không sang máy khác), không cookie, không ghi vào bộ nhớ đệm trên đĩa
    try { res = await fetchImpl(url, { ...init, signal, redirect: 'error', credentials: 'omit', cache: 'no-store' } as RequestInit); } catch (e) { return lost(!notSent(e)); }
    if (res.ok) {
      if (!o.json) { await res.body?.cancel().catch(() => {}); return { ok: true, json: null }; }
      try { return { ok: true, json: await res.json() }; } catch { return lost(true); }
    }
    await res.body?.cancel().catch(() => {});
    const { status } = res;
    if (status === 429 || status === 529 || status === 409 || (status >= 500 && o.repeat && n < 2)) {
      const ms = retryAfterMs(res.headers) ?? backoffMs(n, p);
      if (ms <= p.capMs && waited + ms <= (o.totalMs ?? TOTAL_MS)) { waited += ms; if (await wait(ms, o.signal)) continue; return { ok: false, kind: 'stopped' }; }
    }
    return { ok: false, kind: classify(status), status };
  }
}
