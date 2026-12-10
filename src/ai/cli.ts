import { LLM_PROVIDERS } from '../config/defaults';
import { bridge, type CliLlmInfo, type CliLlmResult } from '../platform/bridge';
import { t } from '../i18n';

/* =====================================================================
   CLI agent trên máy làm model tóm tắt và hỏi đáp (#213). Tiến trình chính chạy CLI (electron/agents.ts, electron/cli-llm.ts):
   prompt qua stdin, thư mục tạm rỗng, không tool. Renderer chỉ gửi tin nhắn, nhận chữ và loại lỗi.
   Bản web và Windows không có bridge().cliLlm (hoặc list rỗng): nhà cung cấp CLI không hiện ở đâu cả.
   ===================================================================== */

/* ---------- CLI tìm thấy (dò ở tiến trình chính, dùng chung kết quả với Agent trên máy #55) ---------- */
let listed: CliLlmInfo[] | null = null;
let listing: Promise<CliLlmInfo[]> | null = null;
export const cliBridge = () => bridge()?.cliLlm;
/** Danh sách đã dò (null: chưa dò xong lần nào) */
export const cliListed = () => listed;
export function loadCli(refresh = false): Promise<CliLlmInfo[]> {
  const b = cliBridge(); if (!b) return Promise.resolve([]);
  if (listing && !refresh) return listing;
  if (listed && !refresh) return Promise.resolve(listed);
  const p = b.list(refresh).then(l => { listed = Array.isArray(l) ? l : []; return listed; }, () => { listed = []; return listed; })
    .finally(() => { if (listing === p) listing = null; });
  listing = p;
  return p;
}
/** CLI này có trên máy không (theo lần dò gần nhất) */
export const cliFound = (id: string) => !!(listed && listed.some(c => c.id === id && c.found));
/** Gợi ý model của CLI theo lần dò gần nhất (rỗng nếu chưa dò hay không tìm thấy) */
export const cliModels = (id: string) => (listed && listed.find(c => c.id === id && c.found)?.models) || [];
export const cliVersion = (id: string) => (listed && listed.find(c => c.id === id)?.found?.version) || '';
/** Đặt lại kết quả dò ở renderer (Dò lại của Agent trên máy, test); lần loadCli sau hỏi lại tiến trình chính */
export function setCliListed(l: CliLlmInfo[] | null) { listed = l; listing = null; }

/* ---------- Lỗi ---------- */
const nameOf = (pid: string) => (LLM_PROVIDERS.find(p => p.id === pid) || { name: pid }).name;
export const loginOf = (pid: string) => (LLM_PROVIDERS.find(p => p.id === pid) as { login?: string } | undefined)?.login || '';
type CliKind = Extract<CliLlmResult, { ok: false }>['kind'] | 'web' | 'ipc';
/** Câu cho người dùng (chữ thường, người hiện tự esc như lỗi API: summary.ts, chat.ts, providers.ts llmErrorHtml) */
export function cliError(pid: string, kind: CliKind | string): string {
  const provider = nameOf(pid);
  switch (kind) {
    case 'auth': return t('ai.cli.auth', { provider, login: loginOf(pid) });
    case 'timeout': case 'empty': case 'missing': case 'version': case 'model': case 'busy': case 'unsupported': case 'web':
      return t(`ai.cli.${kind}`, { provider });
    default: return t('ai.cli.error', { provider });
  }
}
export type CliError = Error & { kind: string; cloud: true; cli: true; provider: string; detail?: string };
const abortError = () => new DOMException('The operation was aborted.', 'AbortError');

/* ---------- Gọi ---------- */
let seq = 0;
/** Gọi CLI qua tiến trình chính, trả văn bản đầy đủ; chữ tới dần báo qua onToken. Lỗi ném ra có cloud=true (để mọi chỗ hiện lỗi
    của model đám mây hiện được câu này), cli=true, kind, detail (chữ lỗi kỹ thuật cho "Chi tiết"). Huỷ bằng signal thì dừng cả nhóm
    tiến trình của CLI và ném AbortError như fetch. */
export async function chatCli(req: { provider: string; model: string; messages: { role: string; content: string }[] }, { signal, onToken }: { signal?: AbortSignal; onToken?: (piece: string, all: string) => void } = {}): Promise<string> {
  const fail = (kind: string, detail?: string): CliError => Object.assign(new Error(cliError(req.provider, kind)), { kind, cloud: true as const, cli: true as const, provider: req.provider, ...(detail ? { detail } : {}) });
  const b = cliBridge();
  if (!b) throw fail('web');
  if (signal?.aborted) throw abortError();
  // Mỗi lần gọi một id: tóm tắt hai model song song, Hỏi đáp trong lúc tóm tắt không chặn nhau
  const id = ++seq; let all = '';
  const onAbort = () => { void b.stop(id); };
  signal?.addEventListener('abort', onAbort, { once: true });
  let r: CliLlmResult;
  try {
    r = await b.run(id, { provider: req.provider, model: req.model, messages: req.messages.map(m => ({ role: m.role, content: String(m.content ?? '') })) }, piece => {
      if (signal?.aborted) return; all += piece; if (onToken) onToken(piece, all);
    });
  } catch {
    if (signal?.aborted) throw abortError();
    throw fail('ipc');
  } finally { signal?.removeEventListener('abort', onAbort); }
  if (signal?.aborted) throw abortError();
  // Thu hẹp bằng 'kind' in r: tsconfig không bật strict nên không thu hẹp theo ok
  if ('kind' in r) throw fail(r.kind, r.detail);
  return r.text;
}

/** Kết nối: CLI có trên máy không, rồi chạy một prompt nhỏ để biết đã đăng nhập và trả lời được. models: gợi ý của CLI. */
export async function connectCli(pid: string): Promise<{ ok: true; models: string[]; info: string } | { ok: false; kind: string; error: string; detail?: string }> {
  const b = cliBridge();
  if (!b) return { ok: false, kind: 'web', error: cliError(pid, 'web') };
  let list: CliLlmInfo[];
  try { list = await loadCli(true); } catch { list = []; }
  const info = list.find(c => c.id === pid);
  if (!info || !info.found) return { ok: false, kind: 'missing', error: cliError(pid, 'missing') };
  try {
    await chatCli({ provider: pid, model: '', messages: [{ role: 'user', content: t('ai.cli.ping') }] });
  } catch (e) {
    const err = e as CliError;
    return { ok: false, kind: err.kind || 'error', error: err.message, ...(err.detail ? { detail: err.detail } : {}) };
  }
  return { ok: true, models: info.models, info: t('ai.cli.connected', { provider: nameOf(pid), version: info.found.version.replace(/\s*\([^)]*\)\s*$/, '') }) };
}
