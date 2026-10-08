/* Liệt kê model của nhà cung cấp đám mây, chạy ở tiến trình chính (key không qua renderer).
   Module thuần, không import 'electron': fetch truyền vào để test bằng mock, không gọi mạng thật.
   Kết quả chỉ có danh sách id hoặc loại lỗi + mã HTTP, không bao giờ chứa key hay body thô. */

export type ListFail = { ok: false; kind: 'auth' | 'quota' | 'net' | 'server' | 'unsupported'; status?: number };
export type ListResult = { ok: true; models: string[] } | ListFail;
export type FetchImpl = (url: string, init: RequestInit) => Promise<Response>;
export interface ListOpts { timeoutMs?: number }

const DEFAULT_TIMEOUT_MS = 10_000;
// Chặn vòng lặp khi API trả mãi con trỏ trang
const MAX_PAGES = 50;

// Thu hẹp bằng 'kind' in r: tsconfig gốc (typecheck cả tests) không bật strict nên không thu hẹp theo ok
type Page = { ok: true; json: any } | ListFail;

async function getJson(fetchImpl: FetchImpl, url: string, headers: Record<string, string>, timeoutMs: number): Promise<Page> {
  let res: Response;
  try {
    res = await fetchImpl(url, { method: 'GET', headers, signal: AbortSignal.timeout(timeoutMs) });
  } catch {
    return { ok: false, kind: 'net' };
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

async function openai(fetchImpl: FetchImpl, key: string, timeoutMs: number, keep: (id: string) => boolean): Promise<ListResult> {
  const r = await getJson(fetchImpl, 'https://api.openai.com/v1/models', { Authorization: `Bearer ${key}` }, timeoutMs);
  if ('kind' in r) return r;
  const ids: string[] = (Array.isArray(r.json?.data) ? r.json.data : []).map((m: any) => m?.id);
  return { ok: true, models: uniqSorted(ids.filter(id => typeof id === 'string' && keep(id))) };
}

async function anthropic(fetchImpl: FetchImpl, key: string, timeoutMs: number): Promise<ListResult> {
  const headers = { 'x-api-key': key, 'anthropic-version': '2023-06-01' };
  const ids: string[] = [];
  let after = '';
  for (let i = 0; i < MAX_PAGES; i++) {
    const url = 'https://api.anthropic.com/v1/models?limit=1000' + (after ? `&after_id=${encodeURIComponent(after)}` : '');
    const r = await getJson(fetchImpl, url, headers, timeoutMs);
    if ('kind' in r) return r;
    const data = Array.isArray(r.json?.data) ? r.json.data : [];
    ids.push(...data.map((m: any) => m?.id));
    after = r.json?.has_more && typeof r.json?.last_id === 'string' ? r.json.last_id : '';
    if (!after) break;
  }
  return { ok: true, models: uniqSorted(ids) };
}

async function gemini(fetchImpl: FetchImpl, key: string, timeoutMs: number): Promise<ListResult> {
  // Key chỉ đặt trong header, không để trong URL (URL dễ lọt vào log)
  const headers = { 'x-goog-api-key': key };
  const ids: string[] = [];
  let token = '';
  for (let i = 0; i < MAX_PAGES; i++) {
    const url = 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000' + (token ? `&pageToken=${encodeURIComponent(token)}` : '');
    const r = await getJson(fetchImpl, url, headers, timeoutMs);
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

async function deepgram(fetchImpl: FetchImpl, key: string, timeoutMs: number): Promise<ListResult> {
  const r = await getJson(fetchImpl, 'https://api.deepgram.com/v1/models', { Authorization: `Token ${key}` }, timeoutMs);
  if ('kind' in r) return r;
  const stt = Array.isArray(r.json?.stt) ? r.json.stt : [];
  return { ok: true, models: uniqSorted(stt.filter((m: any) => m?.batch === true).map((m: any) => m?.canonical_name)) };
}

/** provider: id trong src/config/defaults.ts (STT_PROVIDERS, LLM_PROVIDERS). */
export async function listModels(provider: string, key: string, fetchImpl: FetchImpl, opts: ListOpts = {}): Promise<ListResult> {
  const t = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  switch (provider) {
    case 'openai': return openai(fetchImpl, key, t, isOpenAIChat);
    case 'openai-stt': return openai(fetchImpl, key, t, isOpenAISTT);
    case 'anthropic': return anthropic(fetchImpl, key, t);
    case 'gemini': return gemini(fetchImpl, key, t);
    case 'deepgram': return deepgram(fetchImpl, key, t);
    default: return { ok: false, kind: 'unsupported' };
  }
}
