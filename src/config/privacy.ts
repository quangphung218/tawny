import { state } from '../core/state';
import { save } from '../data/save';
import { aiCfg, LLM_PROVIDERS, STT_PROVIDERS } from './ai';

/* ---------- Chỉ trên máy: luồng dữ liệu và đồng ý ---------- */
export function privCfg() {
  const s = state.settings;
  if (!s.privacy) {
    s.privacy = { localOnly: true, cloudSpeech: 'ask', persistAsked: false };
    const ai = aiCfg();
    if (isCloud('stt', ai.stt.provider)) { ai.stt.provider = 'browser'; ai.stt.model = 'Mặc định'; }
    if (isCloud('llm', ai.llm.provider)) { ai.llm.provider = 'ollama'; ai.llm.model = 'llama3.1:8b'; ai.llm.endpoint = 'http://localhost:11434'; }
    save();
  }
  return s.privacy;
}
export function isCloud(slot: string, id: string) { const p = (slot === 'stt' ? STT_PROVIDERS : LLM_PROVIDERS).find(x => x.id === id); return !!(p && p.flow === 'cloud'); }
