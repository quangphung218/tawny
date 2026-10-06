import { state } from '../core/state';
import { save } from '../data/save';
import type { AiSettings } from '../data/types';

/* =====================================================================
   MODEL AI — cấu hình (kết quả AI vẫn là dữ liệu mẫu)
   ===================================================================== */
export const STT_PROVIDERS = [
  { id: 'browser', name: 'Trình duyệt', desc: 'Chrome, Edge. Chạy thật, miễn phí', models: [], key: false, flow: 'mixed' },
  { id: 'local-stt', name: 'whisper.cpp', desc: 'Chạy thật trên máy, offline', models: [], key: false, endpoint: 'http://localhost:8080', flow: 'local' },
  { id: 'openai-stt', name: 'OpenAI', desc: 'Whisper · mô phỏng', models: ['gpt-4o-transcribe', 'gpt-4o-mini-transcribe', 'whisper-1'], key: true, flow: 'cloud' },
  { id: 'deepgram', name: 'Deepgram', desc: 'Tách người nói · mô phỏng', models: ['nova-3', 'nova-2'], key: true, flow: 'cloud' },
  { id: 'google-stt', name: 'Google Cloud', desc: 'Speech-to-Text · mô phỏng', models: ['chirp_2', 'latest_long'], key: true, flow: 'cloud' },
];
export const LLM_PROVIDERS = [
  { id: 'ollama', name: 'Ollama', desc: 'Chạy thật trên máy, offline', models: ['qwen2.5:7b', 'llama3.1:8b', 'gemma2:9b'], key: false, endpoint: 'http://localhost:11434', flow: 'local' },
  { id: 'oai-local', name: 'LM Studio', desc: 'Hoặc llama.cpp, Jan. API tương thích OpenAI', models: [], key: false, endpoint: 'http://localhost:1234/v1', flow: 'local' },
  { id: 'anthropic', name: 'Anthropic', desc: 'Claude · mô phỏng', models: ['claude-sonnet-5-5', 'claude-opus-5-5', 'claude-haiku-4-5-20251001'], key: true, flow: 'cloud' },
  { id: 'openai', name: 'OpenAI', desc: 'GPT · mô phỏng', models: ['gpt-4.1', 'gpt-4o-mini'], key: true, flow: 'cloud' },
  { id: 'gemini', name: 'Google', desc: 'Gemini · mô phỏng', models: ['gemini-2.5-pro', 'gemini-2.5-flash'], key: true, flow: 'cloud' },
];
export const DEFAULT_PROMPT = 'Bạn là trợ lý ghi chú cuộc họp. Dựa trên ghi chú tay và lời thoại, viết bằng tiếng Việt: tổng quan 3 câu, các điểm chính, quyết định, việc cần làm kèm hạn chót, câu hỏi còn mở. Ngắn gọn, không bịa thông tin.';
export function defaultAI(): AiSettings { return { stt: { provider: 'browser', model: '', key: '', endpoint: '' }, llm: { provider: 'ollama', model: 'qwen2.5:7b', key: '', endpoint: 'http://localhost:11434', temperature: 0.3, prompt: DEFAULT_PROMPT }, status: { stt: null, llm: null }, profiles: {}, pstatus: {} }; }
export function aiCfg() {
  const s = state.settings;
  if (!s.ai) { s.ai = defaultAI(); save(); }
  const a = s.ai;
  if (!a.profiles) { a.profiles = {}; ['stt', 'llm'].forEach(k => { const c = a[k]; a.profiles[c.provider] = { model: c.model, key: c.key, endpoint: c.endpoint }; }); }
  if (!a.pstatus) a.pstatus = {};
  if (!a.status) a.status = { stt: null, llm: null };
  return a;
}
