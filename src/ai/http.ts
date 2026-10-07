import { bridge, type BridgeHttpBody, type CuNotBridge } from '../platform/bridge';

/* =====================================================================
   Mọi lời gọi HTTP tới server chạy trên máy (Ollama, LM Studio và API tương thích OpenAI, whisper.cpp) đi qua đây.
   Bản desktop (có window.cuNot) gọi qua tiến trình chính bằng net.fetch: không vướng CORS, không cần OLLAMA_ORIGINS.
   ===================================================================== */
export function httpFetch(url: string, init?: RequestInit): Promise<Response> {
  const http = bridge()?.http;
  return http ? ipcFetch(http, url, init) : fetch(url, init);
}

let ipcSeq = 0;
const abortError = () => new DOMException('The operation was aborted.', 'AbortError');
const NULL_BODY = [101, 204, 205, 304];

/** Như fetch(): trả Response có body dạng stream, huỷ bằng signal, lỗi mạng là TypeError. */
async function ipcFetch(http: NonNullable<CuNotBridge['http']>, url: string, init: RequestInit = {}): Promise<Response> {
  const { signal, ...rest } = init;
  if (signal?.aborted) throw abortError();
  // Request đọc body (chuỗi, FormData có file) thành byte và đặt Content-Type (kể cả boundary của form).
  const req = new Request(url, rest);
  const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : new Uint8Array(await req.arrayBuffer());
  if (signal?.aborted) throw abortError();

  const id = ++ipcSeq;
  let ended = false;
  let ctrl!: ReadableStreamDefaultController<Uint8Array>;
  // Tạo stream trước khi gửi: các mẩu thân có thể tới trước cả phần đầu (status, headers).
  const stream = new ReadableStream<Uint8Array>({
    start(c) { ctrl = c; },
    cancel() { if (!ended) { ended = true; http.abort(id); } },
  });
  const onBody = (ev: BridgeHttpBody) => {
    if (ended) return;
    if ('chunk' in ev) { ctrl.enqueue(new Uint8Array(ev.chunk)); return; }
    ended = true;
    if ('error' in ev) ctrl.error(new TypeError(ev.error)); else ctrl.close();
  };
  let onAbort = () => {};
  const aborted = new Promise<never>((_, reject) => {
    onAbort = () => { if (!ended) { ended = true; http.abort(id); ctrl.error(abortError()); } reject(abortError()); };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
  aborted.catch(() => {});

  let head;
  try {
    head = await Promise.race([http.fetch(id, { url: req.url, method: req.method, headers: [...req.headers], body }, onBody), aborted]);
  } catch (e) {
    if (signal?.aborted) throw abortError();
    ended = true;
    throw new TypeError('Failed to fetch', { cause: e });
  }
  if (NULL_BODY.includes(head.status)) { if (!ended) { ended = true; http.abort(id); } }
  return new Response(NULL_BODY.includes(head.status) ? null : stream, { status: head.status, statusText: head.statusText, headers: head.headers });
}

async function fetchJSON(url, opts = {}, ms = 4000) {
  const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), ms);
  try { const r = await httpFetch(url, { ...opts, signal: ctrl.signal }); if (!r.ok) throw Object.assign(new Error('http'), { status: r.status }); return await r.json(); }
  finally { clearTimeout(t); }
}

/* ---------- Danh sách model ---------- */
/** Ollama: GET /api/tags */
export function ollamaTags(base: string): Promise<any> { return fetchJSON(base + '/api/tags'); }
/** API tương thích OpenAI: GET /v1/models (base đã gồm /v1) */
export function openaiModels(base: string): Promise<any> { return fetchJSON(base + '/models'); }

/* ---------- Trò chuyện, trả về dạng stream ---------- */
/** Ollama: POST /api/chat · API tương thích OpenAI: POST /v1/chat/completions (base đã gồm /v1) */
export function chatRequest(base: string, isOllama: boolean, body: unknown, signal?: AbortSignal): Promise<Response> {
  const url = isOllama ? base + '/api/chat' : base + '/chat/completions';
  return httpFetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal });
}

/* ---------- whisper.cpp server ---------- */
/** whisper.cpp: GET / để xem server có chạy không */
export function whisperRoot(base: string, signal?: AbortSignal): Promise<Response> { return httpFetch(base + '/', { method: 'GET', signal }); }
/** whisper.cpp: POST /inference với file WAV trong form */
export function whisperInference(base: string, form: FormData, signal?: AbortSignal): Promise<Response> { return httpFetch(base + '/inference', { method: 'POST', body: form, signal }); }
