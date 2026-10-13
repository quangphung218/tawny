import type { AiSettings, DetectSettings, RecordingSettings, Settings } from '../data/types';
import { WEB_WHISPER_ENDPOINT } from './platform';

/* Giá trị mặc định thuần, không đụng tới state: data/migrate.ts dùng lúc load() khi state chưa tạo xong. */

/* ---------- Ghi âm ---------- */
export const DEFAULT_CONSENT = 'Mình xin phép ghi âm cuộc họp này để ghi chú cho chính xác. File chỉ lưu trên máy mình. Ai không đồng ý cứ báo nhé.';
export function defaultRecCfg(): RecordingSettings { return { micId: 'default', source: 'mic', quality: 'standard', noise: true, echo: true, agc: true, precheck: true, countdown: true, silenceMin: 15, maxMin: 180, consentAsk: true, consentText: DEFAULT_CONSENT, keepDays: 0, diarize: true, diarizeLocal: false, vocab: '' }; }

/* ---------- Model AI ----------
   Không viết sẵn model nào: danh sách model chỉ có sau khi kết nối thật (pstatus[id].models, xem ai/providers.ts). */
export const STT_PROVIDERS = [
  { id: 'browser', name: 'Trình duyệt', desc: 'Chrome, Edge. Chạy thật, miễn phí', models: [], key: false, flow: 'mixed' },
  { id: 'local-stt', name: 'whisper.cpp', desc: 'Chạy thật trên máy, offline', models: [], key: false, endpoint: WEB_WHISPER_ENDPOINT, flow: 'local' },
  // Ẩn: lời thoại qua OpenAI, Deepgram chưa nối. Giữ lại cho isCloud (migration key) và liệt kê model (electron/cloud-models.ts)
  { id: 'openai-stt', name: 'OpenAI', desc: 'Whisper', models: [], key: true, flow: 'cloud', hidden: true },
  { id: 'deepgram', name: 'Deepgram', desc: 'Tách người nói', models: [], key: true, flow: 'cloud', hidden: true },
];
export const LLM_PROVIDERS = [
  { id: 'ollama', name: 'Ollama', desc: 'Chạy thật trên máy, offline', models: [], key: false, endpoint: 'http://localhost:11434', flow: 'local' },
  { id: 'oai-local', name: 'LM Studio', desc: 'Hoặc llama.cpp, Jan. API tương thích OpenAI', models: [], key: false, endpoint: 'http://localhost:1234/v1', flow: 'local' },
  { id: 'anthropic', name: 'Anthropic', desc: 'Claude', models: [], key: true, flow: 'cloud' },
  { id: 'openai', name: 'OpenAI', desc: 'GPT', models: [], key: true, flow: 'cloud' },
  { id: 'gemini', name: 'Google', desc: 'Gemini', models: [], key: true, flow: 'cloud' },
];
export const DEFAULT_PROMPT = 'Bạn là trợ lý ghi chú cuộc họp. Dựa trên ghi chú tay và lời thoại, viết bằng tiếng Việt: tổng quan 3 câu, các điểm chính, quyết định, việc cần làm kèm hạn chót, câu hỏi còn mở. Ngắn gọn, không bịa thông tin.';
export function defaultAI(): AiSettings { return { stt: { provider: 'browser', model: '', key: '', endpoint: '' }, llm: { provider: 'ollama', model: '', key: '', endpoint: 'http://localhost:11434', temperature: 0.3, prompt: DEFAULT_PROMPT }, status: { stt: null, llm: null }, profiles: {}, pstatus: {} }; }
/** Bổ sung trường của bản cấu hình AI cũ: hồ sơ theo nhà cung cấp, trạng thái kiểm tra */
export function completeAI(a: AiSettings) {
  if (!a.profiles) { a.profiles = {}; ['stt', 'llm'].forEach(k => { const c = a[k]; a.profiles[c.provider] = { model: c.model, key: c.key, endpoint: c.endpoint }; }); }
  if (!a.pstatus) a.pstatus = {};
  if (!a.status) a.status = { stt: null, llm: null };
  return a;
}
/** Đổi lời thoại đang dùng nhà cung cấp ẩn sang whisper.cpp. Giữ key và hồ sơ. Trả true khi có thay đổi. */
export function dropHiddenStt(ai: AiSettings) {
  const p = STT_PROVIDERS.find(x => x.id === ai.stt.provider);
  if (!p || !p.hidden) return false;
  const pr = ai.profiles['local-stt'] || {};
  ai.stt = { ...ai.stt, provider: 'local-stt', model: '', endpoint: pr.endpoint || '' };
  ai.status.stt = null;
  return true;
}
export function isCloud(slot: string, id: string) { const p = (slot === 'stt' ? STT_PROVIDERS : LLM_PROVIDERS).find(x => x.id === id); return !!(p && p.flow === 'cloud'); }

const cloudId = (id: string) => isCloud('stt', id) || isCloud('llm', id);

/** Dọn cấu hình AI của bản có kết nối mô phỏng. Bỏ mọi trạng thái có sim (không phải kết nối thật).
    Nhà cung cấp đám mây chưa từng kết nối thật: bỏ mọi model, kể cả model người dùng tự gõ (chưa kết nối thì không có model).
    Nhà cung cấp chạy trên máy chưa kết nối được: chỉ bỏ model app từng tự đặt sẵn (`oldDefaults`, ở data/migrate.ts),
    model khác có thể đúng là model người dùng đã cài. Bỏ hẳn google-stt (key xoá ở data/migrate.ts trước khi gọi). */
export function dropUntestedDefaultModel(ai: AiSettings, oldDefaults: string[]): AiSettings {
  const ps = ai.pstatus || (ai.pstatus = {});
  for (const id of Object.keys(ps)) if (ps[id] && ps[id].sim) delete ps[id];
  if (ai.status) for (const slot of ['stt', 'llm']) if (ai.status[slot] && ai.status[slot].sim) ai.status[slot] = null;
  const connected = (id: string) => !!(ps[id] && ps[id].ok && !ps[id].sim);
  const drop = (id: string, model: string) => !!model && !connected(id) && (cloudId(id) || oldDefaults.includes(model));
  for (const slot of ['stt', 'llm']) {
    const c = ai[slot];
    if (c && drop(c.provider, c.model)) c.model = '';
  }
  // Model Hỏi đáp đi cùng nhà cung cấp tóm tắt
  const chat = ai.llm && ai.llm.chat;
  if (chat && drop(ai.llm.provider, chat.model)) { chat.model = ''; chat.on = false; }
  for (const id of Object.keys(ai.profiles || {})) {
    const pr = ai.profiles[id];
    if (pr && drop(id, pr.model)) pr.model = '';
  }
  if (ai.stt && ai.stt.provider === 'google-stt') { ai.stt.provider = 'browser'; ai.stt.model = 'Mặc định'; if (ai.status) ai.status.stt = null; }
  if (ai.profiles) delete ai.profiles['google-stt'];
  delete ps['google-stt'];
  return ai;
}

/* ---------- Chỉ trên máy ---------- */
/** Tạo nhóm privacy nếu chưa có (bật Chỉ trên máy, chuyển model đám mây về chạy trên máy). Trả true khi có thay đổi. */
export function ensurePrivacy(s: Settings): boolean {
  if (s.privacy) return false;
  s.privacy = { localOnly: true, cloudSpeech: 'ask', persistAsked: false };
  if (!s.ai) s.ai = defaultAI();
  const ai = completeAI(s.ai);
  if (isCloud('stt', ai.stt.provider)) { ai.stt.provider = 'browser'; ai.stt.model = 'Mặc định'; }
  if (isCloud('llm', ai.llm.provider)) { ai.llm.provider = 'ollama'; ai.llm.model = ''; ai.llm.endpoint = 'http://localhost:11434'; }
  return true;
}

/* ---------- Lịch ---------- */
/** Đã có lịch nối vào app chưa. Bản desktop chỉ có Lịch trên máy Mac (Google/Outlook mô phỏng bị ẩn, giá trị đã lưu bỏ qua). */
export function calendarLinked(c: Record<string, boolean> | undefined, desktop: boolean) {
  if (!c) return false;
  return desktop ? !!c.macos : !!(c.google || c.outlook || c.macos);
}

/* ---------- Tự phát hiện cuộc họp ---------- */
export function defaultDetect(): DetectSettings { return { calendar: true, lead: 15, apps: true, micSwitch: true, muted: [], popup: true }; }
