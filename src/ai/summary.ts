import { pickTab } from '../core/pane';
import { aiCfg, LLM_PROVIDERS } from '../config/ai';
import { $, esc, icon } from '../core/dom';
import { fmtDate, fmtTimer } from '../core/format';
import { ui } from '../core/state';
import { isTyping } from '../core/morph';
import { toast } from '../core/toast';
import { t } from '../i18n';
import { folders } from '../data/folders';
import type { Note } from '../data/types';
import { ownerFor } from '../data/people';
import { attendeesOf } from '../data/attendees';
import { noteById, whoName } from '../data/query';
import { save, saveResult } from '../data/save';
import { recSaving } from '../data/unsaved';
import { closeModal, openModal } from '../overlays/modal';
import { notifyDone } from '../desktop/notify';
import { procEnd, procSet, procStart } from '../processing';
import { go, render, route } from '../router';
import { announceFirstRun, firstRunStep } from '../screens/first-run';
import { patchSumState } from '../screens/editor';
import { folderSuggestAnnounce } from '../screens/folder-suggest';
import { mascot } from '../shell/widgets';
import type { Enhanced } from '../data/types';
import { attachTimes, lineTime, parseTimePrefix } from '../transcript/times';
import { CHARS_PER_TOKEN, llmChat, type LlmError, PROMPT_CHARS_MAX, REPLY_TOKENS } from './llm';
import { llmErrorHtml, streamErrorText } from './providers';
import { shotsReady } from '../media/ocr';
import { folderPromptRule, suggestionFrom } from './folder-suggest';
import { effectivePrompt, meetingLang, outputRule, p } from './prompts';
import { fitScreens, SCREEN_TOTAL_MAX, screenBlock, screensOf, sizeOf, type Sent } from './screen-text';
import type { Locale } from '../i18n';
import { findSources } from '../transcript/quotes';
import { addVersion, openCompare, pushVersion, versionsOf } from './versions';
import { parseDue } from './due';
import { canSummarizeLocally, isLocalSummary, LOCAL_PROVIDER, localSummary } from './local-summary';
import { autoProbe, probeLocal, quickHtml, refreshQuick } from './quick-setup';

/** Ký tự prompt tối đa khi chừa chỗ cho lần nhờ viết lại JSON (gửi kèm câu trả lời cũ). Hàm, không phải hằng: llm.ts và file này
    import vòng, lúc nạp module hằng của llm.ts có thể chưa có giá trị. */
const promptRoom = () => PROMPT_CHARS_MAX - REPLY_TOKENS * CHARS_PER_TOKEN;

/** Không có model mặc định: chưa chọn model tóm tắt thì mở hộp chỉ tới Model AI, không chạy kết quả mẫu.
    Trả true khi đã chặn (dùng cho Tóm tắt và Hỏi đáp). */
export function needLLMModel(): boolean {
  if (aiCfg().llm.model) return false;
  openModal({ title: t('ai.pickModel.title'), size: '', body: `<p>${t('ai.pickModel.body')}</p>`,
    foot: `<button class="btn" data-action="close-modal">${t('common.close')}</button><a class="btn btn-primary" href="#/settings/ai" data-action="close-modal">${icon('settings', 'icon icon-sm')}${t('common.openAiModels')}</a>` });
  return true;
}

/* ---------- Tóm tắt bằng model đang chọn: trên máy (Ollama, LM Studio) hay đám mây đều gọi thật, không có kết quả mẫu ----------
   opts.auto: tự tóm tắt sau khi ghi (autoEnhance), không phải người dùng bấm. Chưa chọn model thì:
   - tự tóm tắt, ghi chú chưa có bản AI nào: tóm tắt nhanh trên máy (#66), có nhãn "chưa dùng AI";
   - còn lại (bấm Tóm tắt, hay ghi chú đã có bản AI): hộp "Chưa có AI" cho chọn model tại chỗ hoặc tóm tắt nhanh (#65).
   Không bao giờ thay bản AI bằng tóm tắt nhanh mà người dùng không bấm.
   opts.quiet (#157, ghi chú từ thư mục nhập tự động): không mở hộp thoại, không đổi tab của ghi chú đang mở; lỗi báo bằng toast. */
export function enhance(noteId, opts: Record<string, any> = {}): boolean {
  const n = noteById(noteId); if (!n) return false;
  if (recSaving(noteId)) { toast(t('recording.savingWait'), 'info', 4000); return false; } // lời thoại chưa đủ
  if (!(n.raw.trim() || n.transcript.length)) { toast(t('ai.sum.nothing'), 'error'); return false; }
  if (!aiCfg().llm.model) {
    if (opts.auto && !hasAiSummary(n)) return enhanceLocal(n, opts);
    if (!opts.quiet) noAiModal(n);
    return false;
  }
  if (!opts.bg) closeModal(true);
  void enhanceReal(n, null, opts);
  return true;
}
/** Ghi chú đã có bản tóm tắt không phải tóm tắt nhanh (bản AI, hay bản có sẵn của dữ liệu mẫu) */
export function hasAiSummary(n) { return !!(n.enhanced && !isLocalSummary(n.enhanced)) || versionsOf(n).some(v => v.provider !== LOCAL_PROVIDER && !(v.id === n.vActive && isLocalSummary(n.enhanced))); }

/** Hộp khi chưa chọn model tóm tắt: chọn model trên máy tại chỗ (quick-setup.ts) hoặc tóm tắt nhanh. */
export function noAiModal(n) {
  const local = canSummarizeLocally(n);
  openModal({ title: t('ai.noAi.title'), size: '', body: `<p>${t('ai.noAi.body')}</p><div class="ai-quick" id="ai-quick">${quickHtml(true)}</div>`,
    foot: `${local ? `<button class="btn" data-action="sum-local" data-note="${esc(n.id)}">${icon('notes', 'icon icon-sm')}${t('ai.local.use')}</button>` : ''}<button class="btn btn-primary" data-action="sum-after-pick" data-note="${esc(n.id)}"${aiCfg().llm.model ? '' : ' aria-disabled="true"'}>${icon('sparkles', 'icon icon-sm')}${t('ai.noAi.summarize')}</button>` });
  const after = () => { refreshQuick(); const b = $('[data-action="sum-after-pick"]'); if (b) { if (aiCfg().llm.model) b.removeAttribute('aria-disabled'); else b.setAttribute('aria-disabled', 'true'); } };
  if (autoProbe()) void probeLocal(after);
}

/** Đang gõ ở khung ghi chú, hay ở khung Lời thoại (sửa một dòng, ô tìm, Hỏi đáp): khung đó ẩn khi mở Biên bản (#394). Bản tóm tắt chạy nền xong lúc này thì không đổi tab: ô đang gõ bị gỡ, phím sau thành phím tắt (#358). Thông báo và chấm ở tab Bản tóm tắt là đủ. */
const typingInNotes = () => { const el = document.activeElement; return !!el?.closest('.pane-notes, #side-pane') && isTyping(el); };
/** Có biên bản mới, gọi trước khi vẽ lại. Đang gõ thì giữ đúng khung và tab đang gõ: lúc chưa có biên bản hai khung đứng cạnh nhau nên khung đã chọn
    có thể là khung kia, còn từ lúc này chỉ một khung hiện (#394). data-tab là tab đang hiện, ui.noteTab có thể còn của ghi chú khác */
function showMinutes(n: Note, opts: Record<string, any>) {
  // Chạy nền mà người dùng đang mở ghi chú khác: tab và khung của ghi chú đó giữ nguyên
  if (opts.bg && route().name === 'note' && route().arg.split('?')[0] !== n.id) return;
  if (opts.bg && typingInNotes()) pickTab(document.activeElement!.closest('#side-pane') ? 'side' : $('.editor-grid')?.dataset.tab); else if (!opts.quiet) pickTab('enhanced');
}
/** Tóm tắt nhanh trên máy (#66): không gọi model nào. Lưu thành phiên bản mới như bản AI. */
export function enhanceLocal(n, opts: Record<string, any> = {}): boolean {
  if (!canSummarizeLocally(n)) { if (!opts.bg) closeModal(true); toast(t('ai.local.nothing'), 'error'); return false; }
  const e = localSummary(n); delete n.sumFail;
  pushVersion(n, e, { provider: LOCAL_PROVIDER, model: '', seconds: 0, sample: false }); save();
  firstRunStep('summary', n.id);
  notifyDone(n, 'summary'); if (!opts.bg) closeModal(true);
  showMinutes(n, opts); if (opts.bg || (route().name === 'note' && route().arg.split('?')[0] === n.id)) render(); else go('note/' + n.id);
  announceFirstRun();
  toast(t('ai.local.done', { count: e.actions.length }), 'success', 5000);
  return true;
}

/** max: ký tự tối đa của lời thoại, gồm cả chữ trên ảnh chụp nếu có.
    reserve: có thì kèm chữ trên ảnh chụp (#265; Tóm tắt, Hỏi đáp), là số ký tự mà phần còn lại của prompt cần. Chữ ảnh chỉ dùng chỗ còn
    trống: không cắt lời thoại đang vừa, không làm prompt đang vừa thành quá dài. Lời thoại đã dài hơn max thì chữ ảnh lấy tối đa một phần tư. */
export function meetingContext(n, max = 24000, reserve?: number) {
  const t = n.transcript.map((l, i) => `[${fmtTimer(lineTime(l, i))}] ${whoName(n, l[0])}: ${l[1]}`).join('\n');
  let body = t; let cut = false;
  const l = meetingLang(n); const head = meetingHead(n, l);
  const free = t.length > max ? max / 4 : Math.min(max / 4, max - t.length);
  const screens = reserve === undefined ? '' : screenBlock(screensOf(n), Math.min(free, promptRoom() - reserve - head.length - Math.min(t.length, max)), l);
  if (screens) max -= screens.length;
  if (t.length > max) { body = t.slice(0, max / 2) + `\n${p(l, 'prompts.cut')}\n` + t.slice(-max / 2); cut = true; }
  const ctx = `${head}\n\n${p(l, 'prompts.transcript', { body: body || p(l, 'prompts.none') })}${screens && `\n\n${screens}`}`;
  return { ctx, cut };
}
export function parseJSONLoose(s) { if (!s) return null; try { return JSON.parse(s); } catch (e) { /* thử tìm khối JSON */ } const a = s.indexOf('{'); const b = s.lastIndexOf('}'); if (a >= 0 && b > a) { try { return JSON.parse(s.slice(a, b + 1)); } catch (e) { return null; } } return null; }
/** Phần đầu ngữ cảnh gửi model: tên cuộc họp, ngày, người dự, ghi chú tay; nhãn theo ngôn ngữ cuộc họp */
export function meetingHead(n, l: Locale) {
  return p(l, 'prompts.context', { title: n.title, date: fmtDate(n.date) + (n.start ? ' ' + n.start : ''), people: attendeesOf(n).map(id => whoName(n, id)).join(', '), raw: n.raw.trim() || p(l, 'prompts.empty') });
}
/** Cấu trúc JSON model phải trả, mô tả trường theo ngôn ngữ cuộc họp (khoá giữ nguyên, toEnhanced đọc) */
export const sumSchema = (l: Locale) => p(l, 'prompts.schema');
export function toEnhanced(j, n) {
  const arr = v => Array.isArray(v) ? v.map(x => String(x || '').trim()).filter(Boolean) : [];
  // Tên không khớp đúng một người dự: owner là 'me' kèm otherOwner, nên việc không tự sang Lời nhắc (#156)
  const l = meetingLang(n); const extra = a => { const due = parseDue(a.han, n.date, l); return { ...(due ? { due } : {}), ...ownerFor(n, a.nguoi) }; };
  const acts = Array.isArray(j.viec_can_lam) ? j.viec_can_lam : [];
  // Câu gốc (#394) tìm theo giờ AI ghi trong [mm:ss], trước khi attachTimes bỏ phần đó và đoán giờ cho mục không ghi
  const decisions = arr(j.quyet_dinh); const given = decisions.map(d => parseTimePrefix(d).t);
  const e: Enhanced = attachTimes(n, { summary: parseTimePrefix(String(j.tong_quan || '').trim()).text, points: arr(j.diem_chinh), decisions,
    actions: acts.map(a => typeof a === 'string' ? { text: a, owner: 'me', noOwner: true, done: false } : { text: a.han ? p(l, 'prompts.due', { task: String(a.viec || '').trim(), due: String(a.han).trim() }) : String(a.viec || '').trim(), done: false, ...extra(a) }).filter(a => a.text),
    questions: arr(j.cau_hoi) });
  e.sources = findSources(n, e.decisions, given); return e;
}
export const CHUNK_CHARS = 6000;
/** Các phần của lời thoại, from: giây của dòng đầu phần */
function splitTranscript(n): { text: string; from: number }[] {
  const out: { text: string; from: number }[] = [];
  n.transcript.forEach((l, i) => {
    const at = lineTime(l, i); const line = `[${fmtTimer(at)}] ${whoName(n, l[0])}: ${l[1]}`; const cur = out[out.length - 1];
    if (!cur || cur.text.length + line.length + 1 > CHUNK_CHARS) out.push({ text: line, from: at }); else cur.text += '\n' + line;
  });
  return out;
}
export function transcriptChunks(n): string[] { return splitTranscript(n).map(c => c.text); }
/** Chữ trên ảnh chụp cho từng phần lời thoại (#265): ảnh đi với phần đang nói lúc chụp. Số phần chỉ theo lời thoại, vì hộp tiến trình
    đã vẽ các bước trước khi đọc xong ảnh. room: ký tự còn trống trong prompt của một phần, chưa trừ lời thoại. */
function chunkScreens(n, parts: { text: string; from: number }[], room: number, l: Locale): string[] {
  const split = (list: ReturnType<typeof screensOf>) => {
    const lists = parts.map(() => [] as typeof list);
    for (const s of list) lists[Math.max(0, parts.findLastIndex(c => c.from <= s.t))].push(s);
    return lists;
  };
  // Trần cả cuộc họp chia cho các phần theo lượng chữ; cắt trong từng phần từ chữ đầy đủ, để dòng chỉ bị coi là lặp khi đã gửi thật
  const all = screensOf(n); const caps = split(fitScreens(all, SCREEN_TOTAL_MAX)).map(sizeOf); const sent: Sent = { keys: new Set() };
  return split(all).map((list, i) => screenBlock(list, room - parts[i].text.length, l, caps[i], sent));
}
/** Dấu ngắn của một chuỗi (FNV-1a), cho khoá chunkCache */
function sigOf(s: string): string { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193); return (h >>> 0).toString(36); }
const joinParts = (ps: string[], l: Locale = 'vi') => ps.map((x, i) => `${p(l, 'prompts.partHeader', { i: i + 1 })}\n${x}`).join('\n');
/** Chia bản tóm tắt các phần thành nhóm liền nhau, mỗi nhóm ghép lại không quá max ký tự (một phần dài hơn max thì đứng riêng). */
export function groupParts(ps: string[], max: number) {
  const groups: string[][] = []; let cur: string[] = [];
  ps.forEach(p => { const next = [...cur, p]; if (cur.length && joinParts(next).length > max) { groups.push(cur); cur = [p]; } else cur = next; });
  if (cur.length) groups.push(cur);
  return groups;
}
export async function runSummary(n, use, { signal, onProgress = (_t: string) => {}, onChunk = (_i: number, _st: string) => {} }: { signal?: AbortSignal; onProgress?: (t: string) => void; onChunk?: (i: number, st: string) => void } = {}) {
  const t0 = Date.now();
  // Chia phần trước khi chờ đọc ảnh: hộp tiến trình đã vẽ đúng số phần này
  const split = splitTranscript(n); const chunks = split.map(c => c.text); const multi = chunks.join('\n').length > CHUNK_CHARS * 1.5 && chunks.length > 1;
  const key = `${use.provider}|${use.model}|${n.transcript.length}|${chunks.length}`;
  // Giữ kho phần dở từ trước khi chờ: lời thoại bị sửa trong lúc chờ thì kho này đã bị gỡ khỏi ghi chú, Chạy tiếp không dùng lại
  if (!n.chunkCache || typeof n.chunkCache.key === 'string') n.chunkCache = {};
  const cache = n.chunkCache; const parts = cache[key] || (cache[key] = []);
  // Ảnh chụp chưa đọc chữ (#265): chờ có giới hạn, hết giờ thì tóm tắt với các ảnh đã đọc xong
  const reading = shotsReady(n, signal);
  if (reading) { onProgress(t('ai.sum.readingShots')); await reading; signal?.throwIfAborted(); }
  // Prompt theo ngôn ngữ cuộc họp (ai/prompts.ts): prompt mặc định đã lưu ở ngôn ngữ nào cũng đổi theo cuộc họp, prompt tự viết giữ nguyên
  const l = meetingLang(n);
  const head = meetingHead(n, l);
  const screens = multi ? chunkScreens(n, split, PROMPT_CHARS_MAX - p(l, 'prompts.chunkSystem').length - head.length - 300, l) : [];
  // Phần có chữ ảnh khác lần trước (ảnh bị xoá, vừa đọc thêm) thì tóm tắt lại; các phần khác giữ
  const sigs = screens.map(s => (s ? sigOf(s) : '')); const was = cache[`${key}|shots`] || [];
  parts.forEach((_, i) => { if ((was[i] || '') !== (sigs[i] || '')) parts[i] = ''; });
  if (sigs.some(Boolean)) cache[`${key}|shots`] = sigs; else delete cache[`${key}|shots`];
  if (multi) parts.forEach((p, i) => { if (p) onChunk(i, 'done'); });
  const sys = `${effectivePrompt(use.prompt || aiCfg().llm.prompt, l)}\n${outputRule(l)}\n${p(l, 'prompts.timeRule')}\n${folderPromptRule(folders(), l)}\n${p(l, 'prompts.jsonOnly')}\n${sumSchema(l)}`;
  // Nhà cung cấp đám mây quá tải: tiến trình chính tự gọi lại, dòng trạng thái của hộp tiến trình báo đang thử lại
  const pname = (LLM_PROVIDERS.find(x => x.id === use.provider) || { name: use.provider }).name;
  const onRetry = (attempt: number, max: number) => onProgress(t('ai.sum.retrying', { provider: pname, attempt, max }));
  let text = '';
  try {
    let userMsg;
    if (multi) {
      for (let i = 0; i < chunks.length; i++) {
        if (parts[i]) continue;
        onChunk(i, 'active'); onProgress(t('ai.sum.partProgress', { i: i + 1, total: chunks.length }));
        // #281: không đếm ký tự đã nhận; câu "Đang tóm tắt phần i/n…" ở trên đủ cho người dùng
        const part = await llmChat({ use, signal, onRetry, messages: [{ role: 'system', content: p(l, 'prompts.chunkSystem') }, { role: 'user', content: `${head}\n\n${p(l, 'prompts.chunkUser', { i: i + 1, n: chunks.length, text: chunks[i] })}${screens[i] && `\n\n${screens[i]}`}` }] });
        parts[i] = part.trim(); save(); onChunk(i, 'done');
      }
      onChunk(chunks.length, 'active'); onProgress(t('ai.sum.merging'));
      // Lần gộp cuối phải vừa ngữ cảnh tối đa (llm.ts), chừa chỗ cho lần nhờ viết lại JSON.
      // Cuộc họp rất dài thì gộp từng nhóm phần liền nhau thành gạch đầu dòng trước, lặp tới khi vừa.
      const room = promptRoom() - sys.length - head.length - 200;
      let merged: string[] = parts.slice(0, chunks.length);
      while (merged.length > 1 && joinParts(merged).length > room) {
        const groups = groupParts(merged, room);
        // Mỗi phần đã dài quá chỗ trống: không gom được nữa, llmChat sẽ báo lỗi ctx thay vì để model cắt prompt
        if (groups.length >= merged.length) break;
        const next: string[] = [];
        for (let g = 0; g < groups.length; g++) {
          onProgress(t('ai.sum.mergingGroup', { i: g + 1, total: groups.length }));
          next.push((await llmChat({ use, signal, onRetry, messages: [{ role: 'system', content: p(l, 'prompts.mergeSystem') }, { role: 'user', content: `${head}\n\n${p(l, 'prompts.partSummaries', { parts: joinParts(groups[g], l) })}` }] })).trim());
        }
        merged = next;
      }
      userMsg = `${head}\n\n${p(l, 'prompts.partSummaries', { parts: joinParts(merged, l) })}`;
      // Gộp nhóm (mergingGroup) đã đổi câu tiến độ: lần gộp cuối ghi lại "Đang gộp các phần…"
      onProgress(t('ai.sum.merging'));
    } else userMsg = meetingContext(n, undefined, sys.length + 200).ctx;
    const messages = [{ role: 'system', content: sys }, { role: 'user', content: userMsg }];
    text = await llmChat({ use, messages, json: true, signal, onRetry });
    let j = parseJSONLoose(text);
    if (!j) { onProgress(t('ai.sum.rewrite')); text = await llmChat({ use, messages: [...messages, { role: 'assistant', content: text }, { role: 'user', content: p(l, 'prompts.rewriteJson', { schema: sumSchema(l) }) }], json: true, signal, onRetry }); j = parseJSONLoose(text); }
    if (!j) throw Object.assign(new Error('json'), { kind: 'json' });
    const e = toEnhanced(j, n);
    if (!e.summary && !e.points.length && !e.actions.length) throw Object.assign(new Error('json'), { kind: 'json' });
    e.generated = true; e.by = { provider: use.provider, model: use.model, at: Date.now() };
    // Sửa lời thoại, đổi tên người nói hay xoá ảnh trong lúc model đang viết đã bỏ cả chunkCache
    if (n.chunkCache) { delete n.chunkCache[key]; delete n.chunkCache[`${key}|shots`]; }
    return { e, suggestion: suggestionFrom(j, n, use), meta: { provider: use.provider, model: use.model, seconds: Math.round((Date.now() - t0) / 1000), sample: false, chunks: multi ? chunks.length : 0 }, multi, chunks: chunks.length };
  } catch (e) {
    const err = e as LlmError; err.text = text; err.kept = multi ? parts.filter(Boolean).length : 0; err.chunks = chunks.length; throw err;
  }
}
/* Ghi kết quả tóm tắt vào pstatus như Kết nối, để thẻ Bắt đầu và màn Model AI biết model đang lỗi.
   Thành công thì giữ danh sách models đã có để hộp Thử model khác vẫn đủ lựa chọn. */
function markLLM(use, r: { ok: boolean; error?: string }) {
  const ps = aiCfg().pstatus; const old = ps[use.provider];
  ps[use.provider] = r.ok ? { ok: true, ...(old && Array.isArray(old.models) ? { models: old.models } : {}), at: Date.now() } : { ...r, at: Date.now() };
}
function useBase(use) { return (use.endpoint || (LLM_PROVIDERS.find(x => x.id === use.provider) || {} as any).endpoint || '').trim().replace(/\/+$/, ''); }
export async function enhanceReal(n, use, opts: Record<string, any> = {}) {
  use = use || aiCfg().llm; const pname = (LLM_PROVIDERS.find(x => x.id === use.provider) || {} as any).name; const label = `${pname} · ${use.model}`;
  const ctrl = new AbortController(); let done = false; delete n.sumFail;
  const chunks = transcriptChunks(n); const multi = chunks.join('\n').length > CHUNK_CHARS * 1.5 && chunks.length > 1;
  const steps = multi ? chunks.map((_, i) => t('ai.sum.step', { i: i + 1, total: chunks.length })).concat([t('ai.sum.stepMerge')]) : [];
  if (opts.bg) procStart(n, t('ai.sum.stage'), multi ? `${steps[0]}…` : label, ctrl, 'sum'); else openModal({ title: t('ai.sum.title'), body: `<div class="process-card">${mascot('processing')}<div class="od-stack" style="--od-gap:4px"><strong id="process-title">${t('ai.sum.writing', { model: esc(label) })}</strong><span class="small muted" id="llm-progress" hidden></span></div>
      ${multi ? `<ol class="chunk-steps" aria-label="${t('ai.sum.progress')}">${steps.map((st, i) => `<li id="cs-${esc(i)}">${st}</li>`).join('')}</ol>` : ''}</div>`,
    foot: `<button class="btn" data-action="close-modal">${t('common.cancel')}</button>`, onClose() { if (!done) ctrl.abort(); } });
  // Dòng tiến độ trống (và ẩn) cho tới câu đầu tiên: #281 bỏ câu "Đang gửi nội dung tới…" lúc mở hộp
  // Ghi chú vào thùng rác trong lúc chạy (#316): bỏ kết quả, không báo
  const gone = () => noteById(n.id) !== n;
  const setP = txt => { if (gone()) return; if (opts.bg) { procSet(txt); return; } const el = $('#llm-progress'); if (el) { el.textContent = txt; el.hidden = !txt; } };
  const setC = (i, st) => { if (opts.bg) { if (st === 'active') procSet(steps[i] + '…'); return; } const el = $('#cs-' + i); if (!el) return; el.classList.toggle('is-active', st === 'active'); if (st === 'done') { el.classList.remove('is-active'); el.classList.add('is-done'); } };
  try {
    const r = await runSummary(n, use, { signal: ctrl.signal, onProgress: setP, onChunk: setC });
    if (gone()) { ctrl.abort(); throw new Error('gone'); }
    pushVersion(n, r.e, r.meta); if (r.suggestion) n.folderSuggest = r.suggestion; markLLM(use, { ok: true }); saveResult(); firstRunStep('summary', n.id); done = true; if (opts.bg) procEnd(); else closeModal(true); notifyDone(n, 'summary');
    showMinutes(n, opts); if (opts.bg || (route().name === 'note' && route().arg.split('?')[0] === n.id)) render(); else go('note/' + n.id);
    // Dải gợi ý thư mục vừa hiện: đọc cùng câu tiến độ Bắt đầu (một lần announce, không đè nhau)
    announceFirstRun(r.suggestion ? folderSuggestAnnounce(n) : '');
    toast((r.multi ? t('ai.sum.doneParts', { model: esc(label), parts: r.chunks, count: r.e.actions.length }) : t('ai.sum.done', { model: esc(label), count: r.e.actions.length })) + (opts.bg && r.suggestion && !n.folder ? ' ' + t('ai.sum.folderSuggested') : ''), 'success', 5000);
  } catch (e) {
    const err = e as LlmError; done = true;
    if (gone()) { if (!opts.bg) closeModal(true); return; }
    if (opts.bg) procEnd(); if (ctrl.signal.aborted) { toast(err.kept ? t('ai.sum.cancelledKept') : t('ai.sum.cancelled'), 'info', 3000); return; }
    notifyDone(n, 'summaryFail');
    // Ghi chú cuộc họp chưa có biên bản: tờ biên bản báo chưa viết được, kèm Thử lại (#351)
    if (!n.enhanced) { n.sumFail = true; save(); } patchSumState();
    const kept = err.kept || 0;
    // Lỗi ctx chưa gửi request nào: model vẫn kết nối được
    if (err.kind !== 'json' && err.kind !== 'ctx') { markLLM(use, { ok: false, error: err.cloud ? t('ai.sum.fail', { reason: esc(err.message) }) : streamErrorText(err, pname) ? t('ai.sum.fail', { reason: streamErrorText(err, pname) }) : err.kind === 'http' ? t('ai.sum.failHttp', { status: err.status ?? '' }) : t('ai.sum.failNet', { url: esc(useBase(use)) }) }); save(); }
    // Chạy nền lúc hộp khác đang mở hay đang gõ ghi chú (#358): hộp lỗi sẽ thay hộp đó, cướp con trỏ; báo bằng toast
    if (opts.quiet || (opts.bg && ($('#modal-root')?.firstElementChild || typingInNotes()))) { toast(`${t('ai.sum.failTitle')} · ${esc(n.title)}`, 'error', 8000); return; }
    openModal({ title: t('ai.sum.failTitle'), body: `${kept ? `<p class="small">${t('ai.sum.keptParts', { kept, total: err.chunks ?? kept })}</p>` : ''}${err.kind === 'json' ? `<p>${t('ai.sum.badJson')}</p>${err.text ? `<pre class="w-err">${esc(err.text.slice(0, 300))}</pre>` : ''}` : llmErrorHtml(err)}`,
      foot: `<a class="btn" href="#/settings/ai" data-action="close-modal">${icon('settings', 'icon icon-sm')}${t('common.openAiModels')}</a>${canSummarizeLocally(n) ? `<button class="btn" data-action="sum-local" data-note="${esc(n.id)}">${icon('notes', 'icon icon-sm')}${t('ai.local.use')}</button>` : ''}<button class="btn btn-primary" data-action="ver-redo-run" data-note="${esc(n.id)}" data-provider="${esc(use.provider)}" data-model="${esc(use.model)}">${icon('refresh', 'icon icon-sm')}${kept ? t('ai.sum.continue') : t('common.retry')}</button>` });
  }
}

/* ---------- Chạy 2 model song song rồi mở màn so sánh ---------- */
export async function enhancePair(n, uses) {
  const ctrl = new AbortController(); let done = false;
  const labelOf = u => `${(LLM_PROVIDERS.find(x => x.id === u.provider) || {} as any).name} · ${u.model}`;
  const chunks = transcriptChunks(n); const multi = chunks.join('\n').length > CHUNK_CHARS * 1.5 && chunks.length > 1;
  const steps = multi ? chunks.map((_, i) => t('ai.sum.step', { i: i + 1, total: chunks.length })).concat([t('ai.sum.stepMerge')]) : [];
  const col = (u, k) => `<div class="pair-col" id="pair-${esc(k)}"><strong class="od-truncate">${esc(labelOf(u))}</strong><span class="small muted pair-status" id="pair-status-${esc(k)}">${t('ai.pair.sending')}</span>${multi ? `<ol class="chunk-steps" aria-label="${t('ai.sum.progress')}">${steps.map((st, i) => `<li id="cs-${esc(k)}-${esc(i)}">${st}</li>`).join('')}</ol>` : ''}</div>`;
  openModal({ title: t('ai.pair.title'), body: `<div class="process-card">${mascot('processing')}<div class="od-stack" style="--od-gap:4px"><strong id="process-title">${t('ai.pair.heading')}</strong>${multi ? '' : `<span class="small muted">${t('ai.pair.compareNext')}</span>`}</div><div class="pair-grid">${col(uses[0], 0)}${col(uses[1], 1)}</div></div>`,
    foot: `<button class="btn" data-action="close-modal">${t('common.cancel')}</button>`, onClose() { if (!done) ctrl.abort(); } });
  const setS = (k, txt) => { const el = $('#pair-status-' + k); if (el) el.textContent = txt; };
  const setC = (k, i, st) => { const el = $(`#cs-${k}-${i}`); if (!el) return; el.classList.toggle('is-active', st === 'active'); if (st === 'done') { el.classList.remove('is-active'); el.classList.add('is-done'); } };
  const results = await Promise.allSettled(uses.map((u, k) => runSummary(n, u, { signal: ctrl.signal, onProgress: txt => setS(k, txt), onChunk: (i, st) => setC(k, i, st) })));
  done = true;
  if (noteById(n.id) !== n) { closeModal(true); return; } // đã vào thùng rác (#316)
  if (ctrl.signal.aborted) { toast(t('ai.pair.cancelled'), 'info', 3000); return; }
  const ok = results.map((r, k) => r.status === 'fulfilled' ? r.value : null);
  // Cửa sổ ẩn hay không focus thì báo (#173): một bên xong là đã có bản tóm tắt mới
  notifyDone(n, ok[0] || ok[1] ? 'summary' : 'summaryFail');
  const ids = ok.map(r => r ? addVersion(n, r.e, r.meta) : null);
  // Gợi ý thư mục lấy theo bên xong đầu tiên có gợi ý (Bản 1 trước), không bên nào có thì giữ gợi ý cũ
  const sug = ok.find(r => r?.suggestion)?.suggestion; if (sug) n.folderSuggest = sug;
  save();
  if (ok[0] && ok[1]) {
    // Không đóng hộp tiến trình: openCompare đổi nó thành hộp So sánh tại chỗ, không nháy, không chạy lại hiệu ứng mở
    pickTab('enhanced'); ui.viewVer = { ...(ui.viewVer || {}), [n.id]: ids[0] };
    if (route().name !== 'note' || route().arg.split('?')[0] !== n.id) go('note/' + n.id); else render();
    openCompare(n, ids[0], ids[1]);
    if (sug) announcePairSuggest(n);
    toast(t('ai.pair.bothDone'), 'success', 4500);
    return;
  }
  uses.forEach((u, k) => {
    const el = $('#pair-' + k); if (!el) return;
    const r = results[k];
    if (r.status === 'fulfilled') el.innerHTML = `<strong class="od-truncate">${esc(labelOf(u))}</strong><span class="small pair-ok">${icon('check', 'icon icon-sm')}${t('ai.pair.ok', { count: r.value.e.actions.length })}</span>`;
    else { const err = r.reason || {}; const why = err.kind === 'json' ? t('ai.pair.badJson') : err.cloud ? esc(err.message) : err.kind === 'ctx' ? t('ai.pair.ctx') : streamErrorText(err, labelOf(u)) ? streamErrorText(err, labelOf(u)) : err.kind === 'http' ? t('ai.pair.http', { status: err.status }) : t('ai.pair.net'); el.innerHTML = `<strong class="od-truncate">${esc(labelOf(u))}</strong><span class="small pair-err">${icon('alert', 'icon icon-sm')}${why}${err.kept ? ' ' + t('ai.pair.kept', { kept: err.kept, total: err.chunks }) : ''}</span><button class="btn btn-sm" data-action="ver-redo-run" data-note="${esc(n.id)}" data-provider="${esc(u.provider)}" data-model="${esc(u.model)}">${icon('refresh', 'icon icon-sm')}${err.kept ? t('ai.sum.continue') : t('ai.sum.rerun')}</button>`; }
  });
  const ttl = $('#process-title'); if (ttl) ttl.textContent = ok[0] || ok[1] ? t('ai.pair.oneDone') : t('ai.pair.noneDone');
  const mc = $('.modal .mascot'); if (mc) { mc.classList.remove('mascot--processing'); mc.classList.add(ok[0] || ok[1] ? 'mascot--done' : 'mascot--idle'); }
  const foot = $('.modal-foot'); if (foot) foot.innerHTML = `<a class="btn" href="#/settings/ai" data-action="close-modal">${icon('settings', 'icon icon-sm')}${t('common.openAiModels')}</a><button class="btn btn-primary" data-action="close-modal">${t('common.close')}</button>`;
  const okId = ids[0] || ids[1]; if (okId) { pickTab('enhanced'); ui.viewVer = { ...(ui.viewVer || {}), [n.id]: okId }; if (route().name === 'note' && route().arg.split('?')[0] === n.id) render(); }
  if (sug) announcePairSuggest(n);
}
/* Gợi ý thư mục sau khi chạy 2 model: đọc như enhanceReal. Dải nằm dưới hộp So sánh / hộp kết quả và go() vẽ màn ghi chú
   ở lượt sự kiện sau (hashchange), nên chờ một nhịp rồi mới hỏi câu đọc; dải không hiện thì không đọc. */
function announcePairSuggest(n) { setTimeout(() => announceFirstRun(folderSuggestAnnounce(n))); }
