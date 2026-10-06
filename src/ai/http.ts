/* =====================================================================
   Mọi lời gọi HTTP tới server chạy trên máy (Ollama, LM Studio và API tương thích OpenAI, whisper.cpp) đi qua đây.
   Bản desktop sẽ thay httpFetch (ví dụ gọi qua tiến trình chính) mà không phải sửa nơi khác.
   ===================================================================== */
export function httpFetch(url: string, init?: RequestInit): Promise<Response> { return fetch(url, init); }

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
