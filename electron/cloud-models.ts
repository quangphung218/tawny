/* Liệt kê model của nhà cung cấp đám mây, chạy ở tiến trình chính (key không qua renderer).
   Module thuần, không import 'electron': fetch truyền vào để test bằng mock, không gọi mạng thật.
   Kết quả chỉ có danh sách id hoặc loại lỗi + mã HTTP, không bao giờ chứa key hay body thô. */

import { backoffMs, ERROR_BODY_MAX, QUOTA_RE, retryAfterMs, wait } from './cloud-chat.js';

export type ListFail = { ok: false; kind: 'auth' | 'quota' | 'net' | 'server' | 'unsupported'; status?: number };
export type ListResult = { ok: true; models: string[] } | ListFail;
export type FetchImpl = (url: string, init: RequestInit) => Promise<Response>;
/** retry: mỗi request (mỗi trang) gọi tối đa `max` lần khi gặp 429/503, chờ luỹ thừa từ `baseMs` (có jitter) không quá `capMs` mỗi lần, tổng chờ không quá `totalMs`. */
export interface ListOpts { timeoutMs?: number; retry?: { max?: number; baseMs?: number; capMs?: number; totalMs?: number } }
type ListRetry = Required<NonNullable<ListOpts['retry']>>;
interface Cfg { timeoutMs: number; retry: ListRetry }

const DEFAULT_TIMEOUT_MS = 10_000;
// max là tổng số lần gọi (kể cả lần đầu)
const RETRY_DEFAULT: ListRetry = { max: 3, baseMs: 500, capMs: 4000, totalMs: 8000 };
// Gọi quá nhanh (429) hay máy chủ tạm quá tải (503); lỗi khác thử lại không giúp gì
const RETRY_STATUS = new Set([429, 503]);
// Chặn vòng lặp khi API trả mãi con trỏ trang
const MAX_PAGES = 50;

// Thu hẹp bằng 'kind' in r: tsconfig gốc (typecheck cả tests) không bật strict nên không thu hẹp theo ok
type Page = { ok: true; json: any } | ListFail;

async function getJson(fetchImpl: FetchImpl, url: string, headers: Record<string, string>, cfg: Cfg): Promise<Page> {
  const p = cfg.retry;
  let res: Response;
  let waited = 0;
  for (let call = 1; ; call++) {
    try {
      res = await fetchImpl(url, { method: 'GET', headers, signal: AbortSignal.timeout(cfg.timeoutMs) });
    } catch {
      return { ok: false, kind: 'net' };
    }
    if (res.ok || !RETRY_STATUS.has(res.status) || call >= p.max) break;
    if (res.status === 429) {
      // 429 vì hết hạn mức thì báo ngay; chỉ dò trên đoạn body đã cắt, không giữ body
      let body = '';
      try { body = (await res.text()).slice(0, ERROR_BODY_MAX); } catch { /* bỏ qua */ }
      if (QUOTA_RE.test(body)) break;
    }
    const after = retryAfterMs(res.headers);
    if (after !== undefined && after > p.capMs) break;
    const delayMs = after ?? backoffMs(call - 1, p);
    if (waited + delayMs > p.totalMs) break;
    waited += delayMs;
    // Bỏ phản hồi này: body chưa đọc thì huỷ để trả kết nối HTTP trước khi chờ
    if (!res.bodyUsed) await res.body?.cancel().catch(() => {});
    await wait(delayMs);
  }
  if (!res.ok) return { ok: false, kind: await classify(res), status: res.status };
  try {
    return { ok: true, json: await res.json() };
  } catch (e) {
    // Hết giờ khi đang đọc body là lỗi mạng, body không phải JSON là lỗi phía máy chủ
    const name = (e as { name?: string })?.name;
    return { ok: false, kind: name === 'TimeoutError' || name === 'AbortError' ? 'net' : 'server', status: res.status };
  }
}

async function classify(res: Response): Promise<ListFail['kind']> {
  const s = res.status;
  if (s === 401 || s === 403) return 'auth';
  if (s === 429) return 'quota';
  if (s === 400) {
    // Gemini trả 400 kèm reason API_KEY_INVALID khi key sai; chỉ dò chuỗi, không giữ body
    let body = '';
    try { body = await res.text(); } catch { /* bỏ qua */ }
    if (body.includes('API_KEY_INVALID')) return 'auth';
  }
  return 'server';
}

const uniqSorted = (ids: string[]) => [...new Set(ids.filter(id => typeof id === 'string' && id))].sort();

const OPENAI_EXCLUDE = /embedding|tts|whisper|transcribe|dall-e|image|moderation/;
const isOpenAIChat = (id: string) => (/^(gpt-|chatgpt-)/.test(id) || /^o\d/.test(id)) && !OPENAI_EXCLUDE.test(id);
const isOpenAISTT = (id: string) => /transcribe|whisper/.test(id);

async function openai(fetchImpl: FetchImpl, key: string, cfg: Cfg, keep: (id: string) => boolean): Promise<ListResult> {
  const r = await getJson(fetchImpl, 'https://api.openai.com/v1/models', { Authorization: `Bearer ${key}` }, cfg);
  if ('kind' in r) return r;
  const ids: string[] = (Array.isArray(r.json?.data) ? r.json.data : []).map((m: any) => m?.id);
  return { ok: true, models: uniqSorted(ids.filter(id => typeof id === 'string' && keep(id))) };
}

async function anthropic(fetchImpl: FetchImpl, key: string, cfg: Cfg): Promise<ListResult> {
  const headers = { 'x-api-key': key, 'anthropic-version': '2023-06-01' };
  const ids: string[] = [];
  let after = '';
  for (let i = 0; i < MAX_PAGES; i++) {
    const url = 'https://api.anthropic.com/v1/models?limit=1000' + (after ? `&after_id=${encodeURIComponent(after)}` : '');
    const r = await getJson(fetchImpl, url, headers, cfg);
    if ('kind' in r) return r;
    const data = Array.isArray(r.json?.data) ? r.json.data : [];
    ids.push(...data.map((m: any) => m?.id));
    after = r.json?.has_more && typeof r.json?.last_id === 'string' ? r.json.last_id : '';
    if (!after) break;
  }
  return { ok: true, models: uniqSorted(ids) };
}

async function gemini(fetchImpl: FetchImpl, key: string, cfg: Cfg): Promise<ListResult> {
  // Key chỉ đặt trong header, không để trong URL (URL dễ lọt vào log)
  const headers = { 'x-goog-api-key': key };
  const ids: string[] = [];
  let token = '';
  for (let i = 0; i < MAX_PAGES; i++) {
    const url = 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000' + (token ? `&pageToken=${encodeURIComponent(token)}` : '');
    const r = await getJson(fetchImpl, url, headers, cfg);
    if ('kind' in r) return r;
    const data = Array.isArray(r.json?.models) ? r.json.models : [];
    for (const m of data) {
      if (!Array.isArray(m?.supportedGenerationMethods) || !m.supportedGenerationMethods.includes('generateContent')) continue;
      if (typeof m.name === 'string') ids.push(m.name.replace(/^models\//, ''));
    }
    token = typeof r.json?.nextPageToken === 'string' ? r.json.nextPageToken : '';
    if (!token) break;
  }
  return { ok: true, models: uniqSorted(ids) };
}

async function deepgram(fetchImpl: FetchImpl, key: string, cfg: Cfg): Promise<ListResult> {
  const r = await getJson(fetchImpl, 'https://api.deepgram.com/v1/models', { Authorization: `Token ${key}` }, cfg);
  if ('kind' in r) return r;
  const stt = Array.isArray(r.json?.stt) ? r.json.stt : [];
  return { ok: true, models: uniqSorted(stt.filter((m: any) => m?.batch === true).map((m: any) => m?.canonical_name)) };
}

/** provider: id trong src/config/defaults.ts (STT_PROVIDERS, LLM_PROVIDERS). */
export async function listModels(provider: string, key: string, fetchImpl: FetchImpl, opts: ListOpts = {}): Promise<ListResult> {
  const t: Cfg = { timeoutMs: opts.timeoutMs ?? DEFAULT_TIMEOUT_MS, retry: { ...RETRY_DEFAULT, ...opts.retry } };
  switch (provider) {
    case 'openai': return openai(fetchImpl, key, t, isOpenAIChat);
    case 'openai-stt': return openai(fetchImpl, key, t, isOpenAISTT);
    case 'anthropic': return anthropic(fetchImpl, key, t);
    case 'gemini': return gemini(fetchImpl, key, t);
    case 'deepgram': return deepgram(fetchImpl, key, t);
    default: return { ok: false, kind: 'unsupported' };
  }
}
