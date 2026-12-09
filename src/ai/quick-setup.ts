import { aiCfg, LLM_PROVIDERS, peekAI } from '../config/ai';
import { isRemoteModel } from '../config/defaults';
import { isDesktop } from '../config/platform';
import { privCfg } from '../config/privacy';
import { bridge } from '../platform/bridge';
import { $, esc, icon } from '../core/dom';
import { save } from '../data/save';
import { t } from '../i18n';
import { applyConnect, profileOf, testProvider } from './providers';

/* =====================================================================
   CHỌN AI NHANH (#65): dò Ollama và LM Studio trên máy, liệt kê model, bấm một lần là dùng.
   Dùng ở bước AI của onboarding và ở hộp "Chưa có AI" khi tóm tắt. Chỉ gọi localhost (không gửi gì ra ngoài);
   nhà cung cấp trên mạng cần tắt Chỉ trên máy và nhập key ở Model AI, nên ở đây chỉ có link sang đó.
   ===================================================================== */
const LOCAL_IDS = ['ollama', 'oai-local'];
type Found = { id: string; name: string; ok: boolean; models: string[]; r?: any };
export const quick: { checking: boolean; found: Found[] | null; seq: number } = { checking: false, found: null, seq: 0 };

/** Model chọn được: Chỉ trên máy đang bật thì bỏ model Ollama chạy ở ollama.com (#92). */
function usable(id: string, models: string[]) { return privCfg().localOnly ? models.filter(m => !isRemoteModel(peekAI(), id, m)) : models; }

/** Dò hai nhà cung cấp trên máy. Chỉ giữ kết quả ở đây, không ghi cấu hình: chỉ khi người dùng chọn một model (pickQuick)
    thì kết quả của nhà cung cấp đó mới ghi vào pstatus như nút Kết nối (applyConnect). */
export async function probeLocal(onDone: () => void = refreshQuick) {
  const seq = ++quick.seq; quick.checking = true; onDone();
  const found = await Promise.all(LOCAL_IDS.map(async id => {
    const p = LLM_PROVIDERS.find(x => x.id === id)!;
    // Chỉ đọc cấu hình (peekAI): màn chào dò ngay lúc hiện, lần dò không được ghi kho
    const prof = profileOf(p, peekAI());
    let r: any;
    try { r = await testProvider('llm', p, prof); } catch { r = { ok: false }; }
    return { id, name: p.name, ok: !!r.ok, models: r.ok && Array.isArray(r.models) ? usable(id, r.models) : [], r: r.ok ? r : undefined };
  }));
  // Lần dò cũ về sau lần dò mới (bấm Thử lại liên tiếp): bỏ
  if (seq !== quick.seq) return;
  quick.checking = false; quick.found = found; onDone();
}

/** Dùng model vừa chọn cho tóm tắt: ghi như Lưu ở Model AI (provider, model, endpoint của hồ sơ, trạng thái kết nối). */
export function pickQuick(id: string, model: string) {
  const p = LLM_PROVIDERS.find(x => x.id === id); if (!p || !LOCAL_IDS.includes(id) || !model) return false;
  const f = (quick.found || []).find(x => x.id === id);
  if (!f || !f.models.includes(model)) return false;
  const a = aiCfg(); const prof = profileOf(p);
  if (f.r) applyConnect(p, f.r, model);
  a.profiles[id] = { ...(a.profiles[id] || {}), model };
  a.llm.provider = id; a.llm.model = model; a.llm.key = ''; a.llm.endpoint = prof.endpoint;
  a.status.llm = a.pstatus[id] || null;
  if (privCfg().blockedModel) delete privCfg().blockedModel;
  save(); return true;
}

/** Model tóm tắt đang dùng (đã chọn) */
export function quickInUse(a = aiCfg()) { const c = a.llm; return c.model ? `${(LLM_PROVIDERS.find(x => x.id === c.provider) || { name: c.provider }).name} · ${c.model}` : ''; }

/** Khối HTML: trạng thái dò, danh sách model (mỗi model một nút), nút Thử lại, link Model AI. */
export function quickHtml(inModal = !!$('.modal #ai-quick')) {
  const using = quickInUse(); const c = aiCfg().llm;
  const head = using ? `<p class="quick-using" role="status">${icon('check', 'icon icon-sm')}<span>${t('ai.quick.using', { model: esc(using) })}</span></p>` : '';
  let body = '';
  if (quick.checking) body = `<p class="small muted" role="status">${t('ai.quick.checking')}</p>`;
  else if (!quick.found) body = `<p class="small muted">${t('ai.quick.notChecked')}</p>`;
  else {
    const withModels = quick.found.filter(f => f.ok && f.models.length);
    body = withModels.length
      ? withModels.map(f => `<div class="quick-prov"><strong>${esc(f.name)}</strong><div class="od-cluster quick-models" style="--od-gap:8px" role="group" aria-label="${t('ai.quick.modelsOf', { provider: esc(f.name) })}">${f.models.map(m => {
        const on = c.provider === f.id && c.model === m;
        return `<button type="button" class="btn btn-sm${on ? ' btn-primary' : ''}" data-action="ai-quick-pick" data-provider="${esc(f.id)}" data-model="${esc(m)}" aria-pressed="${esc(on)}">${on ? icon('check', 'icon icon-sm') : ''}${esc(m)}</button>`;
      }).join('')}</div></div>`).join('')
      : `<p class="small">${quick.found.some(f => f.ok) ? t('ai.quick.noModels') : t('ai.quick.notFound')}</p>`;
  }
  const acts = `<div class="od-cluster" style="--od-gap:8px"><button type="button" class="btn btn-sm${quick.found ? ' btn-ghost' : ''}" data-action="ai-quick-retry"${quick.checking ? ' aria-disabled="true"' : ''}>${icon(quick.found ? 'refresh' : 'search', 'icon icon-sm')}${quick.found ? t('ai.quick.retry') : t('ai.quick.find')}</button>${inModal ? `<a class="btn btn-sm btn-ghost" href="#/settings/ai" data-action="close-modal">${icon('settings', 'icon icon-sm')}${t('common.openAiModels')}</a>` : ''}</div>`;
  return `${head}<div class="od-stack" style="--od-gap:8px">${body}</div><p class="small muted">${t(inModal ? 'ai.quick.cloudHint' : 'ai.quick.cloudLater')}</p>${acts}`;
}

/** Tự dò khi mở bước AI hay hộp "Chưa có AI": chỉ bản desktop (gọi qua tiến trình chính). Bản web gọi thẳng từ trang:
    không có Ollama thì trình duyệt ghi lỗi kết nối vào console, nên chờ người dùng bấm "Tìm AI trên máy". */
export const autoProbe = () => isDesktop() && !!bridge()?.http;

/** Vẽ lại khối đang hiện (hộp thoại hoặc bước onboarding) mà không vẽ lại cả trang. */
export function refreshQuick() { const el = $('#ai-quick'); if (el) el.innerHTML = quickHtml(); }
