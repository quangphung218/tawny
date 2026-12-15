import type { AiSettings, DetectSettings, NotePaper, PrivacySettings, RecordingSettings, Settings } from '../data/types';
import { allLocales, t } from '../i18n';
import { WEB_WHISPER_ENDPOINT } from './platform';

/* Giá trị mặc định thuần, không đụng tới state: data/migrate.ts dùng lúc load() khi state chưa tạo xong. */

/* ---------- Giấy ghi chú (#211) ---------- */
/** Thứ tự hiện trong Cài đặt: mặc định lên đầu */
export const NOTE_PAPERS: readonly NotePaper[] = ['dotted', 'ruled', 'grid', 'plain'];
/** Kiểu giấy đang dùng. Thiếu (bản cài mới, nâng cấp từ 0.3.0) hay giá trị lạ đều là Dòng chấm, nên không cần migration */
export function notePaper(v: string | undefined | null): NotePaper { return (NOTE_PAPERS as readonly string[]).includes(String(v)) ? v as NotePaper : 'dotted'; }

/* ---------- Ghi âm ---------- */
/* Câu thông báo ghi âm: lưu '' nghĩa là dùng câu mặc định theo ngôn ngữ giao diện (config.consent.default).
   Dữ liệu cũ lưu nguyên câu mặc định tiếng Việt: câu nào đúng bằng câu mặc định của một ngôn ngữ cũng coi là mặc định. */
export const DEFAULT_CONSENT = '';
export function isDefaultConsent(v: string | undefined | null) { const s = String(v ?? '').trim(); return !s || allLocales('config.consent.default').includes(s); }
/** Câu thông báo sẽ hiện, sao chép và đọc ở màn Kiểm tra trước khi ghi */
export function consentShown(v: string | undefined | null) { return isDefaultConsent(v) ? t('config.consent.default') : String(v).trim(); }
export function defaultRecCfg(): RecordingSettings { return { micId: 'default', source: 'mic', quality: 'standard', noise: true, echo: true, agc: true, precheck: true, countdown: true, silenceMin: 15, maxMin: 180, consentAsk: true, consentText: DEFAULT_CONSENT, keepDays: 0, diarize: true, diarizeLocal: false, autoShot: false, vocab: '' }; }

/* ---------- Model AI ----------
   Không viết sẵn model nào: danh sách model chỉ có sau khi kết nối thật (pstatus[id].models, xem ai/providers.ts).
   name/desc có chữ giao diện là getter: tính theo ngôn ngữ lúc đọc, file khác vẫn đọc p.name, p.desc như cũ. */
export const STT_PROVIDERS = [
  { id: 'browser', get name() { return t('config.stt.browserName'); }, get desc() { return t('config.stt.browserDesc'); }, models: [], key: false, flow: 'mixed' },
  { id: 'local-stt', name: 'whisper.cpp', get desc() { return t('config.localDesc'); }, models: [], key: false, endpoint: WEB_WHISPER_ENDPOINT, flow: 'local' },
  // Ẩn: lời thoại qua OpenAI, Deepgram chưa nối. Giữ lại cho isCloud (migration key) và liệt kê model (electron/cloud-models.ts)
  { id: 'openai-stt', name: 'OpenAI', desc: 'Whisper', models: [], key: true, flow: 'cloud', hidden: true },
  { id: 'deepgram', name: 'Deepgram', get desc() { return t('config.stt.deepgramDesc'); }, models: [], key: true, flow: 'cloud', hidden: true },
];
export const LLM_PROVIDERS = [
  { id: 'ollama', name: 'Ollama', get desc() { return t('config.localDesc'); }, models: [], key: false, endpoint: 'http://localhost:11434', flow: 'local' },
  { id: 'oai-local', name: 'LM Studio', get desc() { return t('config.llm.oaiLocalDesc'); }, models: [], key: false, endpoint: 'http://localhost:1234/v1', flow: 'local' },
  { id: 'anthropic', name: 'Anthropic', desc: 'Claude', models: [], key: true, flow: 'cloud' },
  { id: 'openai', name: 'OpenAI', desc: 'GPT', models: [], key: true, flow: 'cloud' },
  { id: 'gemini', name: 'Google', desc: 'Gemini', models: [], key: true, flow: 'cloud' },
  /* CLI agent đã đăng nhập trên máy (#213, electron/cli-llm.ts): không cần API key, nhưng gửi lời thoại lên máy chủ của nhà CLI nên
     flow 'cloud' (Chỉ trên máy chặn như API). Chỉ hiện khi bản desktop tìm thấy CLI trên PATH (ai/providers.ts provList).
     Cờ chạy không tool của từng CLI: electron/cli-llm.ts. */
  { id: 'claude-cli', name: 'Claude Code', get desc() { return t('config.llm.cliDesc'); }, models: [], key: false, flow: 'cloud', login: 'claude auth login', vendor: 'Anthropic' },
  { id: 'codex-cli', name: 'Codex', get desc() { return t('config.llm.cliDesc'); }, models: [], key: false, flow: 'cloud', login: 'codex login', vendor: 'OpenAI' },
];
/** Nhà cung cấp là CLI agent trên máy (#213) */
export const CLI_PROVIDERS = ['claude-cli', 'codex-cli'];
export const isCli = (id: unknown) => CLI_PROVIDERS.includes(id as string);
/** Model "mặc định của CLI" (không truyền cờ model), cùng giá trị với electron/cli-llm.ts CLI_DEFAULT_MODEL */
export const CLI_DEFAULT_MODEL = 'default';
/* Prompt tóm tắt: lưu '' nghĩa là dùng prompt mặc định theo ngôn ngữ cuộc họp (ai/prompts.ts effectivePrompt). */
export const DEFAULT_PROMPT = '';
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

/* ---------- Model Ollama chạy trên máy chủ khác (#92) ----------
   Ollama liệt kê model cloud (ví dụ gpt-oss:120b-cloud) trong /api/tags cạnh model trên máy và chuyển mọi request
   của chúng tới ollama.com. Nhận ra bằng tên (hậu tố -cloud, tag :cloud) hoặc trường remote_host/remote_model của /api/tags.
   Danh sách remote lưu ở profiles.ollama.remote (chỉ Kết nối thành công mới ghi): pstatus bị ghi đè khi tóm tắt hay kết nối lỗi. */
export const REMOTE_HOST_LABEL = 'ollama.com';
const CLOUD_NAME = /[-:]cloud\b/i;
/** Tên model Ollama báo là chạy ở máy khác trong một mục /api/tags */
export function remoteTagNames(models: any[]): string[] { return (models || []).filter(m => m && m.name && (m.remote_host || m.remote_model || CLOUD_NAME.test(m.name))).map(m => m.name); }
/** Model này có gửi dữ liệu ra khỏi máy dù nhà cung cấp chạy trên máy không */
export function isRemoteModel(ai: AiSettings | undefined, provider: string, model: string): boolean {
  if (!model || isCloud('llm', provider)) return false;
  // Thẻ LM Studio/OpenAI-compatible có thể trỏ vào Ollama /v1: tên -cloud vẫn đi ra ollama.com
  if (CLOUD_NAME.test(model)) return true;
  if (provider !== 'ollama') return false;
  const pr = ai && ai.profiles && ai.profiles.ollama;
  return !!(pr && Array.isArray(pr.remote) && pr.remote.includes(model));
}
/** Chỉ trên máy: bỏ chọn model Ollama remote ở Tóm tắt, Hỏi đáp và hồ sơ Ollama; ghi tên model vào privacy.blockedModel
    để báo người dùng vì sao phải chọn lại. Trả tên model đã bỏ (rỗng nếu không có gì đổi). Người gọi tự save(). */
export function dropRemoteModels(s: Settings): string {
  const ai = s.ai; if (!ai || !ai.llm) return '';
  let dropped = '';
  if (isRemoteModel(ai, ai.llm.provider, ai.llm.model)) { dropped = ai.llm.model; ai.llm.model = ''; if (ai.status) ai.status.llm = null; }
  const chat = ai.llm.chat;
  if (chat && isRemoteModel(ai, ai.llm.provider, chat.model)) { dropped = dropped || chat.model; chat.model = ''; chat.on = false; }
  const pr = ai.profiles && ai.profiles.ollama;
  if (pr && isRemoteModel(ai, 'ollama', pr.model)) { dropped = dropped || pr.model; pr.model = ''; }
  if (dropped && s.privacy) s.privacy.blockedModel = dropped;
  return dropped;
}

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
  addPrivacy(s); return true;
}
/** Phần việc của ensurePrivacy khi chưa có nhóm privacy; trả về nhóm vừa tạo. */
export function addPrivacy(s: Settings): PrivacySettings {
  const p: PrivacySettings = { localOnly: true, cloudSpeech: 'ask', persistAsked: false };
  s.privacy = p;
  if (!s.ai) s.ai = defaultAI();
  const ai = completeAI(s.ai);
  if (isCloud('stt', ai.stt.provider)) { ai.stt.provider = 'browser'; ai.stt.model = 'Mặc định'; }
  if (isCloud('llm', ai.llm.provider)) { ai.llm.provider = 'ollama'; ai.llm.model = ''; ai.llm.endpoint = 'http://localhost:11434'; }
  return p;
}

/* ---------- Lịch ---------- */
/** Đã có lịch nối vào app chưa. Bản desktop chỉ có Lịch trên máy Mac (Google/Outlook mô phỏng bị ẩn, giá trị đã lưu bỏ qua). */
export function calendarLinked(c: Record<string, boolean> | undefined, desktop: boolean) {
  if (!c) return false;
  return desktop ? !!c.macos : !!(c.google || c.outlook || c.macos);
}

/* ---------- Tự phát hiện cuộc họp ---------- */
export function defaultDetect(): DetectSettings { return { calendar: true, lead: 15, apps: true, micSwitch: true, muted: [], popup: true }; }
