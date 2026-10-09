import { aiCfg, LLM_PROVIDERS } from '../config/ai';
import { $, $$, esc, icon } from '../core/dom';
import { fmtDate, fmtTimer } from '../core/format';
import { ui } from '../core/state';
import { toast } from '../core/toast';
import { noteById, whoName } from '../data/query';
import { save } from '../data/save';
import { closeModal, openModal } from '../overlays/modal';
import { procEnd, procSet, procStart } from '../processing';
import { go, render, route } from '../router';
import { announceFirstRun, firstRunStep } from '../screens/first-run';
import { mascot } from '../shell/widgets';
import { attachTimes, lineTime, parseTimePrefix } from '../transcript/times';
import { CHARS_PER_TOKEN, llmChat, PROMPT_CHARS_MAX, REPLY_TOKENS } from './llm';
import { isLocalLLM, llmErrorHtml } from './providers';
import { buildEnhanced } from './sample';
import { addVersion, openCompare, pushVersion, versionsOf } from './versions';

/** Không có model mặc định: chưa chọn model tóm tắt thì mở hộp chỉ tới Model AI, không chạy kết quả mẫu.
    Trả true khi đã chặn (dùng cho Tóm tắt và Hỏi đáp). */
export function needLLMModel(): boolean {
  if (aiCfg().llm.model) return false;
  openModal({ title: 'Chưa chọn model tóm tắt', size: '', body: `<p>Vào Model AI, kết nối một nhà cung cấp rồi chọn model để tóm tắt và hỏi đáp về cuộc họp.</p>`,
    foot: `<button class="btn" data-action="close-modal">Đóng</button><a class="btn btn-primary" href="#/ai" data-action="close-modal">${icon('settings', 'icon icon-sm')}Mở Model AI</a>` });
  return true;
}

/* ---------- Tóm tắt mô phỏng (model trên mạng) hoặc chuyển sang model trên máy ---------- */
export function enhance(noteId, opts: Record<string, any> = {}) {
  const n = noteById(noteId); if (!n) return;
  if (!(n.raw.trim() || n.transcript.length)) { toast('Chưa có gì để tóm tắt. Gõ vài dòng hoặc ghi âm trước.', 'error'); return; }
  if (needLLMModel()) return;
  if (isLocalLLM()) { if (!opts.bg) closeModal(true); enhanceReal(n, null, opts); return; }
  const steps = ['Nghe lại lời thoại', 'Ghép với ghi chú của bạn', 'Viết tóm tắt, gom việc cần làm'];
  if (opts.bg) procStart(n, 'Đang tóm tắt', steps[0] + '…'); else openModal({ title: 'Đang tóm tắt cuộc họp', size: '', body: `<div class="process-card">${mascot('processing')}<div class="od-stack" style="--od-gap:4px"><strong id="process-title">Đang tóm tắt bằng ${esc(aiCfg().llm.model)}…</strong><span class="small muted">Mất vài giây. Đóng cửa sổ cũng được, xong mình sẽ báo.</span></div><div class="progress" aria-hidden="true"><span id="process-bar"></span></div><ol class="process-steps">${steps.map((s, i) => `<li class="process-step" id="pstep-${i}"><span class="step-icon">${icon('check')}</span><span>${s}</span></li>`).join('')}</ol></div>`, foot: `<button class="btn" data-action="close-modal">Ẩn cửa sổ</button>` });
  const prevEnhanced = n.enhanced;
  if (n.enhanced && !n.enhanced.generated && !n.enhancedSeed) n.enhancedSeed = JSON.parse(JSON.stringify(n.enhanced));
  steps.forEach((_, i) => setTimeout(() => { if (opts.bg) { procSet(steps[i] + '…'); return; } const el = $('#pstep-' + i); if (!el) return; $$('.process-step').forEach((x, j) => { x.classList.toggle('is-done', j < i); x.classList.toggle('is-active', j === i); }); const bar = $('#process-bar'); if (bar) bar.style.setProperty('--p', String((i + 1) / steps.length)); }, 200 + i * 1000));
  setTimeout(() => {
    { const seed = n.enhancedSeed || buildEnhanced(n); const e = JSON.parse(JSON.stringify(seed)); if (!(n.versions && n.versions.length) && !n.enhanced) { n.enhanced = e; versionsOf(n); } else pushVersion(n, e, { provider: aiCfg().llm.provider, model: aiCfg().llm.model, seconds: 3, sample: true }); }
    if (prevEnhanced && prevEnhanced.actions) { n.enhanced.actions.forEach(a => { const old = prevEnhanced.actions.find(o => o.text === a.text); if (old) a.done = old.done; }); }
    n.enhanced.generated = true; save(); firstRunStep('summary', n.id); announceFirstRun();
    const m = !opts.bg && $('.modal'); if (m) { $$('.process-step').forEach(x => { x.classList.add('is-done'); x.classList.remove('is-active'); }); const t = $('#process-title'); if (t) t.textContent = 'Xong rồi!'; const mc = $('.modal .mascot'); if (mc) { mc.classList.remove('mascot--processing'); mc.classList.add('mascot--done'); } }
    setTimeout(() => { if (opts.bg) { procEnd(); ui.noteTab = 'enhanced'; render(); } else { closeModal(); ui.noteTab = 'enhanced'; if (route().name !== 'note' || route().arg.split('?')[0] !== n.id) go('note/' + n.id); else render(); } toast(`Đã tóm tắt “${esc(n.title)}”: gom được ${n.enhanced.actions.length} việc cần làm.`, 'success', 4000); }, 700);
  }, 200 + steps.length * 1000 + 300);
}

export function meetingContext(n, max = 24000) {
  const t = n.transcript.map((l, i) => `[${fmtTimer(lineTime(l, i))}] ${whoName(n, l[0])}: ${l[1]}`).join('\n');
  let body = t; let cut = false;
  if (t.length > max) { body = t.slice(0, max / 2) + '\n[… lược bớt phần giữa vì quá dài …]\n' + t.slice(-max / 2); cut = true; }
  const ctx = `Cuộc họp: ${n.title}\nNgày: ${fmtDate(n.date)}${n.start ? ' ' + n.start : ''}\nNgười dự: ${n.attendees.map(id => whoName(n, id)).join(', ')}\n\nGhi chú tay:\n${n.raw.trim() || '(trống)'}\n\nLời thoại:\n${body || '(chưa có)'}`;
  return { ctx, cut };
}
export function parseJSONLoose(s) { if (!s) return null; try { return JSON.parse(s); } catch (e) { /* thử tìm khối JSON */ } const a = s.indexOf('{'); const b = s.lastIndexOf('}'); if (a >= 0 && b > a) { try { return JSON.parse(s.slice(a, b + 1)); } catch (e) { return null; } } return null; }
export const SUM_SCHEMA = '{"tong_quan":"3 câu","diem_chinh":["..."],"quyet_dinh":["..."],"viec_can_lam":[{"viec":"...","nguoi":"tên hoặc rỗng","han":"hạn hoặc rỗng"}],"cau_hoi":["..."]}';
export function toEnhanced(j, n) {
  const arr = v => Array.isArray(v) ? v.map(x => String(x || '').trim()).filter(Boolean) : [];
  const owner = name => { const nm = String(name || '').toLowerCase().trim(); if (!nm) return 'me'; return n.attendees.find(id => whoName(n, id).toLowerCase().includes(nm) || nm.includes(whoName(n, id).toLowerCase().split(' ').pop())) || 'me'; };
  const acts = Array.isArray(j.viec_can_lam) ? j.viec_can_lam : [];
  return attachTimes(n, { summary: parseTimePrefix(String(j.tong_quan || '').trim()).text, points: arr(j.diem_chinh), decisions: arr(j.quyet_dinh),
    actions: acts.map(a => typeof a === 'string' ? { text: a, owner: 'me', done: false } : { text: `${String(a.viec || '').trim()}${a.han ? ` (hạn: ${String(a.han).trim()})` : ''}`, owner: owner(a.nguoi), done: false }).filter(a => a.text),
    questions: arr(j.cau_hoi) });
}
export const CHUNK_CHARS = 6000;
export function transcriptChunks(n) {
  const lines = n.transcript.map((l, i) => `[${fmtTimer(lineTime(l, i))}] ${whoName(n, l[0])}: ${l[1]}`);
  const chunks = []; let cur = '';
  lines.forEach(l => { if (cur && cur.length + l.length + 1 > CHUNK_CHARS) { chunks.push(cur); cur = ''; } cur += (cur ? '\n' : '') + l; });
  if (cur) chunks.push(cur); return chunks;
}
const MERGE_GROUP_SYS = 'Gộp các bản tóm tắt phần lời thoại cuộc họp dưới đây thành một bản gạch đầu dòng bằng tiếng Việt: ý chính, quyết định, việc cần làm (ai làm, hạn nếu có), câu hỏi còn mở. Giữ mốc thời gian [mm:ss] của từng gạch đầu dòng. Không bịa thông tin.';
const joinParts = (ps: string[]) => ps.map((p, i) => `--- Phần ${i + 1} ---\n${p}`).join('\n');
/** Chia bản tóm tắt các phần thành nhóm liền nhau, mỗi nhóm ghép lại không quá max ký tự (một phần dài hơn max thì đứng riêng). */
export function groupParts(ps: string[], max: number) {
  const groups: string[][] = []; let cur: string[] = [];
  ps.forEach(p => { const next = [...cur, p]; if (cur.length && joinParts(next).length > max) { groups.push(cur); cur = [p]; } else cur = next; });
  if (cur.length) groups.push(cur);
  return groups;
}
const TIME_RULE ='Mỗi mục trong diem_chinh, quyet_dinh, cau_hoi và trường viec bắt đầu bằng mốc thời gian [mm:ss] của dòng lời thoại tương ứng, ví dụ "[12:40] Chốt dùng phương án hai". Không rõ mốc thì bỏ phần [mm:ss].';
export async function runSummary(n, use, { signal, onProgress = (_t: string) => {}, onChunk = (_i: number, _st: string) => {} }: { signal?: AbortSignal; onProgress?: (t: string) => void; onChunk?: (i: number, st: string) => void } = {}) {
  const t0 = Date.now();
  const chunks = transcriptChunks(n); const multi = chunks.join('\n').length > CHUNK_CHARS * 1.5 && chunks.length > 1;
  const key = `${use.provider}|${use.model}|${n.transcript.length}|${chunks.length}`;
  if (!n.chunkCache || typeof n.chunkCache.key === 'string') n.chunkCache = {};
  const parts = n.chunkCache[key] || (n.chunkCache[key] = []);
  if (multi) parts.forEach((p, i) => { if (p) onChunk(i, 'done'); });
  const head = `Cuộc họp: ${n.title}\nNgày: ${fmtDate(n.date)}${n.start ? ' ' + n.start : ''}\nNgười dự: ${n.attendees.map(id => whoName(n, id)).join(', ')}\n\nGhi chú tay:\n${n.raw.trim() || '(trống)'}`;
  const sys = `${use.prompt || aiCfg().llm.prompt}\n${TIME_RULE}\nChỉ trả lời bằng một đối tượng JSON hợp lệ theo đúng cấu trúc sau, không thêm chữ nào khác:\n${SUM_SCHEMA}`;
  let text = '';
  try {
    let userMsg;
    if (multi) {
      for (let i = 0; i < chunks.length; i++) {
        if (parts[i]) continue;
        onChunk(i, 'active'); onProgress(`Đang tóm tắt phần ${i + 1}/${chunks.length}…`);
        const part = await llmChat({ use, signal, messages: [{ role: 'system', content: 'Tóm tắt phần lời thoại cuộc họp dưới đây bằng tiếng Việt, dạng gạch đầu dòng: ý chính, quyết định, việc cần làm (ai làm, hạn nếu có), câu hỏi còn mở. Mỗi gạch đầu dòng giữ mốc thời gian [mm:ss] của dòng lời thoại tương ứng. Không bịa thông tin.' }, { role: 'user', content: `${head}\n\nLời thoại phần ${i + 1}/${chunks.length}:\n${chunks[i]}` }],
          onToken: (_, all) => onProgress(`Phần ${i + 1}/${chunks.length}: đã nhận ${all.length} ký tự…`) });
        parts[i] = part.trim(); save(); onChunk(i, 'done');
      }
      onChunk(chunks.length, 'active'); onProgress('Đang gộp các phần thành một bản tóm tắt…');
      // Lần gộp cuối phải vừa ngữ cảnh tối đa (llm.ts), chừa chỗ cho lần nhờ viết lại JSON.
      // Cuộc họp rất dài thì gộp từng nhóm phần liền nhau thành gạch đầu dòng trước, lặp tới khi vừa.
      const room = PROMPT_CHARS_MAX - REPLY_TOKENS * CHARS_PER_TOKEN - sys.length - head.length - 200;
      let merged: string[] = parts.slice(0, chunks.length);
      while (merged.length > 1 && joinParts(merged).length > room) {
        const groups = groupParts(merged, room);
        // Mỗi phần đã dài quá chỗ trống: không gom được nữa, llmChat sẽ báo lỗi ctx thay vì để model cắt prompt
        if (groups.length >= merged.length) break;
        const next: string[] = [];
        for (let g = 0; g < groups.length; g++) {
          onProgress(`Lời thoại rất dài: đang gộp nhóm ${g + 1}/${groups.length}…`);
          next.push((await llmChat({ use, signal, messages: [{ role: 'system', content: MERGE_GROUP_SYS }, { role: 'user', content: `${head}\n\nTóm tắt từng phần của lời thoại:\n${joinParts(groups[g])}` }] })).trim());
        }
        merged = next;
      }
      userMsg = `${head}\n\nTóm tắt từng phần của lời thoại:\n${joinParts(merged)}`;
    } else userMsg = meetingContext(n).ctx;
    const messages = [{ role: 'system', content: sys }, { role: 'user', content: userMsg }];
    text = await llmChat({ use, messages, json: true, signal, onToken: (_, all) => onProgress(`${multi ? 'Đang gộp: ' : ''}đã nhận ${all.length} ký tự…`) });
    let j = parseJSONLoose(text);
    if (!j) { onProgress('Kết quả chưa đúng định dạng, đang nhờ model viết lại…'); text = await llmChat({ use, messages: [...messages, { role: 'assistant', content: text }, { role: 'user', content: `Viết lại CHỈ bằng JSON hợp lệ theo cấu trúc ${SUM_SCHEMA}` }], json: true, signal }); j = parseJSONLoose(text); }
    if (!j) throw Object.assign(new Error('json'), { kind: 'json' });
    const e = toEnhanced(j, n);
    if (!e.summary && !e.points.length && !e.actions.length) throw Object.assign(new Error('json'), { kind: 'json' });
    e.generated = true; e.by = { provider: use.provider, model: use.model, at: Date.now() };
    delete n.chunkCache[key];
    return { e, meta: { provider: use.provider, model: use.model, seconds: Math.round((Date.now() - t0) / 1000), sample: false, chunks: multi ? chunks.length : 0 }, multi, chunks: chunks.length };
  } catch (err) {
    err.text = text; err.kept = multi ? parts.filter(Boolean).length : 0; err.chunks = chunks.length; throw err;
  }
}
/* Ghi kết quả tóm tắt vào pstatus như Thử kết nối, để thẻ Bắt đầu và màn Model AI biết model đang lỗi.
   Thành công thì giữ danh sách models đã có để hộp Thử model khác vẫn đủ lựa chọn. */
function markLLM(use, r: { ok: boolean; error?: string }) {
  const ps = aiCfg().pstatus; const old = ps[use.provider];
  ps[use.provider] = r.ok ? { ok: true, ...(old && Array.isArray(old.models) ? { models: old.models } : {}), at: Date.now() } : { ...r, at: Date.now() };
}
function useBase(use) { return (use.endpoint || (LLM_PROVIDERS.find(x => x.id === use.provider) || {} as any).endpoint || '').trim().replace(/\/+$/, ''); }
export async function enhanceReal(n, use, opts: Record<string, any> = {}) {
  use = use || aiCfg().llm; const label = `${(LLM_PROVIDERS.find(x => x.id === use.provider) || {} as any).name} · ${use.model}`;
  const ctrl = new AbortController(); let done = false;
  const chunks = transcriptChunks(n); const multi = chunks.join('\n').length > CHUNK_CHARS * 1.5 && chunks.length > 1;
  const steps = multi ? chunks.map((_, i) => `Phần ${i + 1}/${chunks.length}`).concat(['Gộp các phần']) : [];
  if (opts.bg) procStart(n, 'Đang tóm tắt', multi ? `${steps[0]}…` : label, ctrl); else openModal({ title: 'Đang tóm tắt cuộc họp', body: `<div class="process-card">${mascot('processing')}<div class="od-stack" style="--od-gap:4px"><strong id="process-title">${esc(label)} đang viết…</strong><span class="small muted" id="llm-progress">${multi ? `Lời thoại dài nên mình chia thành ${chunks.length} phần, tóm tắt từng phần rồi gộp lại.` : 'Đang gửi ghi chú và lời thoại tới model trên máy.'}</span></div>
      ${multi ? `<ol class="chunk-steps" aria-label="Tiến độ">${steps.map((st, i) => `<li id="cs-${i}">${st}</li>`).join('')}</ol>` : ''}</div>`,
    foot: `<button class="btn" data-action="close-modal">Huỷ</button>`, onClose() { if (!done) ctrl.abort(); } });
  const setP = txt => { if (opts.bg) { procSet(txt); return; } const el = $('#llm-progress'); if (el) el.textContent = txt; };
  const setC = (i, st) => { if (opts.bg) { if (st === 'active') procSet(steps[i] + '…'); return; } const el = $('#cs-' + i); if (!el) return; el.classList.toggle('is-active', st === 'active'); if (st === 'done') { el.classList.remove('is-active'); el.classList.add('is-done'); } };
  try {
    const r = await runSummary(n, use, { signal: ctrl.signal, onProgress: setP, onChunk: setC });
    pushVersion(n, r.e, r.meta); markLLM(use, { ok: true }); save(); firstRunStep('summary', n.id); announceFirstRun(); done = true; if (opts.bg) procEnd(); else closeModal(true);
    ui.noteTab = 'enhanced'; if (opts.bg || (route().name === 'note' && route().arg.split('?')[0] === n.id)) render(); else go('note/' + n.id);
    toast(`${label} đã tóm tắt xong${r.multi ? ` (${r.chunks} phần)` : ''}, gom được ${r.e.actions.length} việc cần làm. Đã lưu thành phiên bản mới.`, 'success', 5000);
  } catch (err) {
    done = true; if (opts.bg) procEnd(); if (ctrl.signal.aborted) { toast(err.kept ? 'Đã huỷ. Các phần đã xong được giữ lại để chạy tiếp.' : 'Đã huỷ tóm tắt. Bản tóm tắt cũ vẫn giữ nguyên.', 'info', 3000); return; }
    const kept = err.kept || 0;
    // Lỗi ctx chưa gửi request nào: model vẫn kết nối được
    if (err.kind !== 'json' && err.kind !== 'ctx') { markLLM(use, { ok: false, error: err.kind === 'http' ? `Tóm tắt lỗi: server trả về lỗi ${err.status}.` : `Tóm tắt lỗi: không gọi được ${esc(useBase(use))}.` }); save(); }
    openModal({ title: 'Chưa tóm tắt được', body: `${kept ? `<p class="small"><strong>Đã xong ${kept}/${err.chunks} phần.</strong> Bấm Chạy tiếp sẽ chạy từ phần còn thiếu.</p>` : ''}${err.kind === 'json' ? `<p>Model trả về nội dung không đúng định dạng nên mình chưa ghi đè bản tóm tắt cũ. Thử model lớn hơn, hoặc giảm Độ sáng tạo.</p>${err.text ? `<pre class="w-err">${esc(err.text.slice(0, 300))}</pre>` : ''}` : llmErrorHtml(err)}`,
      foot: `<a class="btn" href="#/ai" data-action="close-modal">${icon('settings', 'icon icon-sm')}Mở Model AI</a><button class="btn btn-primary" data-action="ver-redo-run" data-note="${n.id}" data-provider="${use.provider}" data-model="${esc(use.model)}">${icon('refresh', 'icon icon-sm')}${kept ? 'Chạy tiếp' : 'Thử lại'}</button>` });
  }
}

/* ---------- Chạy 2 model song song rồi mở màn so sánh ---------- */
export async function enhancePair(n, uses) {
  const ctrl = new AbortController(); let done = false;
  const labelOf = u => `${(LLM_PROVIDERS.find(x => x.id === u.provider) || {} as any).name} · ${u.model}`;
  const chunks = transcriptChunks(n); const multi = chunks.join('\n').length > CHUNK_CHARS * 1.5 && chunks.length > 1;
  const steps = multi ? chunks.map((_, i) => `Phần ${i + 1}/${chunks.length}`).concat(['Gộp các phần']) : [];
  const col = (u, k) => `<div class="pair-col" id="pair-${k}"><strong class="od-truncate">${esc(labelOf(u))}</strong><span class="small muted pair-status" id="pair-status-${k}">Đang gửi ghi chú và lời thoại…</span>${multi ? `<ol class="chunk-steps" aria-label="Tiến độ">${steps.map((st, i) => `<li id="cs-${k}-${i}">${st}</li>`).join('')}</ol>` : ''}</div>`;
  openModal({ title: 'Đang chạy 2 model', body: `<div class="process-card">${mascot('processing')}<div class="od-stack" style="--od-gap:4px"><strong id="process-title">Hai model cùng tóm tắt một lúc</strong><span class="small muted">${multi ? `Lời thoại dài nên mỗi model chia thành ${chunks.length} phần rồi gộp lại.` : 'Xong là mình mở màn so sánh ngay.'}</span></div><div class="pair-grid">${col(uses[0], 0)}${col(uses[1], 1)}</div></div>`,
    foot: `<button class="btn" data-action="close-modal">Huỷ</button>`, onClose() { if (!done) ctrl.abort(); } });
  const setS = (k, txt) => { const el = $('#pair-status-' + k); if (el) el.textContent = txt; };
  const setC = (k, i, st) => { const el = $(`#cs-${k}-${i}`); if (!el) return; el.classList.toggle('is-active', st === 'active'); if (st === 'done') { el.classList.remove('is-active'); el.classList.add('is-done'); } };
  const results = await Promise.allSettled(uses.map((u, k) => runSummary(n, u, { signal: ctrl.signal, onProgress: t => setS(k, t), onChunk: (i, st) => setC(k, i, st) })));
  done = true;
  if (ctrl.signal.aborted) { toast('Đã huỷ. Bản tóm tắt đang dùng vẫn giữ nguyên.', 'info', 3000); return; }
  const ok = results.map((r, k) => r.status === 'fulfilled' ? r.value : null);
  const ids = ok.map(r => r ? addVersion(n, r.e, r.meta) : null);
  save();
  if (ok[0] && ok[1]) {
    // Không đóng hộp tiến trình: openCompare đổi nó thành hộp So sánh tại chỗ, không nháy, không chạy lại hiệu ứng mở
    ui.noteTab = 'enhanced'; ui.viewVer = { ...(ui.viewVer || {}), [n.id]: ids[0] };
    if (route().name !== 'note' || route().arg.split('?')[0] !== n.id) go('note/' + n.id); else render();
    openCompare(n, ids[0], ids[1]);
    toast('Cả 2 model đã xong. Chọn bản bạn ưng rồi bấm Dùng bản này.', 'success', 4500);
    return;
  }
  uses.forEach((u, k) => {
    const el = $('#pair-' + k); if (!el) return;
    const r = results[k];
    if (r.status === 'fulfilled') el.innerHTML = `<strong class="od-truncate">${esc(labelOf(u))}</strong><span class="small pair-ok">${icon('check', 'icon icon-sm')}Xong · ${r.value.e.actions.length} việc · đã lưu thành phiên bản</span>`;
    else { const err = r.reason || {}; const why = err.kind === 'json' ? 'Model trả về sai định dạng.' : err.kind === 'ctx' ? 'Nội dung quá dài so với ngữ cảnh của model.' : err.kind === 'http' ? `Lỗi ${err.status} từ server.` : 'Không gọi được server.'; el.innerHTML = `<strong class="od-truncate">${esc(labelOf(u))}</strong><span class="small pair-err">${icon('alert', 'icon icon-sm')}${why}${err.kept ? ` Đã xong ${err.kept}/${err.chunks} phần.` : ''}</span><button class="btn btn-sm" data-action="ver-redo-run" data-note="${n.id}" data-provider="${u.provider}" data-model="${esc(u.model)}">${icon('refresh', 'icon icon-sm')}${err.kept ? 'Chạy tiếp' : 'Chạy lại'}</button>`; }
  });
  const t = $('#process-title'); if (t) t.textContent = ok[0] || ok[1] ? 'Xong 1 trong 2 model' : 'Cả 2 model chưa chạy được';
  const mc = $('.modal .mascot'); if (mc) { mc.classList.remove('mascot--processing'); mc.classList.add(ok[0] || ok[1] ? 'mascot--done' : 'mascot--idle'); }
  const foot = $('.modal-foot'); if (foot) foot.innerHTML = `<a class="btn" href="#/ai" data-action="close-modal">${icon('settings', 'icon icon-sm')}Mở Model AI</a><button class="btn btn-primary" data-action="close-modal">Đóng</button>`;
  const okId = ids[0] || ids[1]; if (okId) { ui.noteTab = 'enhanced'; ui.viewVer = { ...(ui.viewVer || {}), [n.id]: okId }; if (route().name === 'note' && route().arg.split('?')[0] === n.id) render(); }
}
