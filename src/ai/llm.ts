import { aiCfg, LLM_PROVIDERS } from '../config/ai';
import { llmBase } from '../legacy/app.js';
import { chatRequest } from './http';

/* ---------- Gọi model trên máy: Ollama và API tương thích OpenAI ---------- */
export async function llmChat({ messages, json = false, onToken, signal, use }: { messages: any[]; json?: boolean; onToken?: (piece: string, all: string) => void; signal?: AbortSignal; use?: any }) {
  const c = use || aiCfg().llm; const base = use ? String(use.endpoint || (LLM_PROVIDERS.find(x => x.id === use.provider) || {} as any).endpoint || '').trim().replace(/\/+$/, '') : llmBase(); const isOllama = c.provider === 'ollama';
  const body = isOllama ? { model: c.model, messages, stream: true, options: { temperature: c.temperature }, ...(json ? { format: 'json' } : {}) }
    : { model: c.model, messages, stream: true, temperature: c.temperature };
  let res;
  try { res = await chatRequest(base, isOllama, body, signal); }
  catch (e) { if (signal && signal.aborted) throw e; throw Object.assign(new Error('net'), { kind: 'net' }); }
  if (!res.ok) { const t = (await res.text().catch(() => '')).slice(0, 240); throw Object.assign(new Error('http'), { kind: 'http', status: res.status, body: t }); }
  const reader = res.body.getReader(); const dec = new TextDecoder(); let buf = ''; let out = '';
  for (;;) {
    const { value, done } = await reader.read(); if (done) break;
    buf += dec.decode(value, { stream: true }); const parts = buf.split('\n'); buf = parts.pop();
    for (const raw of parts) {
      const line = raw.trim(); if (!line) continue;
      let piece = '';
      if (isOllama) { try { const j = JSON.parse(line); piece = (j.message && j.message.content) || ''; } catch (e) { /* dòng chưa đủ */ } }
      else if (line.startsWith('data:')) { const d = line.slice(5).trim(); if (d === '[DONE]') continue; try { const j = JSON.parse(d); piece = (j.choices && j.choices[0] && j.choices[0].delta && j.choices[0].delta.content) || ''; } catch (e) { /* bỏ qua */ } }
      if (piece) { out += piece; if (onToken) onToken(piece, out); }
    }
  }
  return out;
}
