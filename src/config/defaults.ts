import type { AiSettings, DetectSettings, RecordingSettings, Settings } from '../data/types';
import { WEB_WHISPER_ENDPOINT } from './platform';

/* Giá trị mặc định thuần, không đụng tới state: data/migrate.ts dùng lúc load() khi state chưa tạo xong. */

/* ---------- Ghi âm ---------- */
export const DEFAULT_CONSENT = 'Mình xin phép ghi âm cuộc họp này để ghi chú cho chính xác. File chỉ lưu trên máy mình. Ai không đồng ý cứ báo nhé.';
export function defaultRecCfg(): RecordingSettings { return { micId: 'default', source: 'mic', quality: 'standard', noise: true, echo: true, agc: true, precheck: true, countdown: true, silenceMin: 10, maxMin: 180, consentAsk: true, consentText: DEFAULT_CONSENT, keepDays: 0, diarize: true, vocab: '' }; }

/* ---------- Model AI ---------- */
export const STT_PROVIDERS = [
  { id: 'browser', name: 'Trình duyệt', desc: 'Chrome, Edge. Chạy thật, miễn phí', models: [], key: false, flow: 'mixed' },
  { id: 'local-stt', name: 'whisper.cpp', desc: 'Chạy thật trên máy, offline', models: [], key: false, endpoint: WEB_WHISPER_ENDPOINT, flow: 'local' },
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
/** Bổ sung trường của bản cấu hình AI cũ: hồ sơ theo nhà cung cấp, trạng thái kiểm tra */
export function completeAI(a: AiSettings) {
  if (!a.profiles) { a.profiles = {}; ['stt', 'llm'].forEach(k => { const c = a[k]; a.profiles[c.provider] = { model: c.model, key: c.key, endpoint: c.endpoint }; }); }
  if (!a.pstatus) a.pstatus = {};
  if (!a.status) a.status = { stt: null, llm: null };
  return a;
}
export function isCloud(slot: string, id: string) { const p = (slot === 'stt' ? STT_PROVIDERS : LLM_PROVIDERS).find(x => x.id === id); return !!(p && p.flow === 'cloud'); }

/* ---------- Chỉ trên máy ---------- */
/** Tạo nhóm privacy nếu chưa có (bật Chỉ trên máy, chuyển model đám mây về chạy trên máy). Trả true khi có thay đổi. */
export function ensurePrivacy(s: Settings): boolean {
  if (s.privacy) return false;
  s.privacy = { localOnly: true, cloudSpeech: 'ask', persistAsked: false };
  if (!s.ai) s.ai = defaultAI();
  const ai = completeAI(s.ai);
  if (isCloud('stt', ai.stt.provider)) { ai.stt.provider = 'browser'; ai.stt.model = 'Mặc định'; }
  if (isCloud('llm', ai.llm.provider)) { ai.llm.provider = 'ollama'; ai.llm.model = 'llama3.1:8b'; ai.llm.endpoint = 'http://localhost:11434'; }
  return true;
}

/* ---------- Tự phát hiện cuộc họp ---------- */
export function defaultDetect(): DetectSettings { return { calendar: true, lead: 15, apps: true, micSwitch: true, muted: [] }; }
