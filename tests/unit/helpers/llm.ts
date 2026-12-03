/* Server model giả, trả đúng định dạng stream của Ollama (/api/chat, NDJSON) và API tương thích OpenAI (/v1/chat/completions, SSE). */
import { vi } from 'vitest';

function split(text: string, n = 3) { const size = Math.max(1, Math.ceil(text.length / n)); const out: string[] = []; for (let i = 0; i < text.length; i += size) out.push(text.slice(i, i + size)); return out.length ? out : ['']; }

/** Ollama: mỗi dòng một JSON {"message":{"content":…},"done":false}, dòng cuối "done":true */
export function ollamaStream(text: string) {
  const body = split(text).map(p => JSON.stringify({ model: 'm', message: { role: 'assistant', content: p }, done: false })).join('\n') + '\n' + JSON.stringify({ model: 'm', message: { role: 'assistant', content: '' }, done: true }) + '\n';
  return new Response(body, { status: 200, headers: { 'Content-Type': 'application/x-ndjson' } });
}
/** API tương thích OpenAI: các dòng "data: {choices:[{delta:{content}}]}", mẩu cuối có finish_reason "stop", kết thúc bằng "data: [DONE]" */
export function openaiStream(text: string) {
  const body = split(text).map(p => `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: p }, finish_reason: null }] })}\n\n`).join('')
    + `data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`;
  return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
}
export function httpError(status: number, body = '') { return new Response(body, { status }); }

export interface ChatCall { url: string; body: any }
/** Bản tóm tắt JSON hợp lệ theo SUM_SCHEMA */
export function sumJSON(tag = 'A', actions: string[] = ['Gửi kế hoạch chi tiết']) {
  return JSON.stringify({ tong_quan: `Tổng quan ${tag}.`, diem_chinh: [`[00:05] Điểm chính ${tag}`], quyet_dinh: [`Quyết định ${tag}`], viec_can_lam: actions.map(v => ({ viec: v, nguoi: '', han: '' })), cau_hoi: [] });
}

/** Thay fetch toàn cục. reply(call, index) trả Response (hoặc ném lỗi để giả mất kết nối). */
export function stubChat(reply: (call: ChatCall, i: number) => Response | Promise<Response>) {
  const calls: ChatCall[] = [];
  const f = vi.fn(async (url: string, init: any = {}) => {
    const call = { url: String(url), body: init.body ? JSON.parse(init.body) : null };
    calls.push(call);
    return reply(call, calls.length - 1);
  });
  vi.stubGlobal('fetch', f);
  return { calls, fetch: f };
}
export const netError = () => { throw new TypeError('Failed to fetch'); };
