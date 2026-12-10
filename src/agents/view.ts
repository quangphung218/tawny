import { privCfg } from '../config/privacy';
import { $, esc, icon } from '../core/dom';
import { state } from '../core/state';
import { toast } from '../core/toast';
import { noteById } from '../data/query';
import { save } from '../data/save';
import type { Note } from '../data/types';
import { t } from '../i18n';
import { closeModal, confirmModal, openModal } from '../overlays/modal';
import { bridge, type AgentInfo, type AgentList, type AgentRunResult } from '../platform/bridge';
import { aiPage, render, route } from '../router';
import { loadCli, setCliListed } from '../ai/cli';
import { AGENT_PRESETS, agentPrompt, appendAgentResult, type AgentPreset } from './prompt';

/* ---------- Agent CLI trên máy (#55) ----------
   Mục "Agent trên máy" trong Model AI và hộp "Gửi cho agent…" từ menu … của ghi chú. Chỉ bản desktop có bridge().agents;
   bản web không vẽ gì (ảnh parity giữ nguyên). Tiến trình chính (electron/agents.ts) quyết lệnh nào, thư mục nào được chạy. */

export interface AgentSettings { dirs: Record<string, string>; last: string; preset: AgentPreset; transcript: boolean }
export function agentCfg(): AgentSettings {
  const s = state.settings as any;
  if (!s.agents || typeof s.agents !== 'object') s.agents = {};
  const a = s.agents;
  if (!a.dirs || typeof a.dirs !== 'object') a.dirs = {};
  if (typeof a.last !== 'string') a.last = '';
  if (!AGENT_PRESETS.includes(a.preset)) a.preset = 'doc';
  if (typeof a.transcript !== 'boolean') a.transcript = false;
  return a;
}
/** Thư mục làm việc nhớ theo thư mục của ghi chú; ghi chú không thư mục dùng chung một chỗ */
const dirKey = (n: Note) => n.folder || '_';

export const agentsAvailable = () => !!bridge()?.agents;

/* ---------- Danh sách agent (dò ở tiến trình chính, một lần mỗi phiên) ---------- */
let listed: AgentList | null = null;
let listing: Promise<AgentList> | null = null;
export function loadAgents(refresh = false): Promise<AgentList> {
  const b = bridge(); if (!b?.agents) return Promise.resolve({ supported: false, warned: false, agents: [] });
  if (listing && !refresh) return listing;
  if (listed && !refresh) return Promise.resolve(listed);
  const p = b.agents.list(refresh).then(l => { listed = l; return l; }).finally(() => { if (listing === p) listing = null; });
  listing = p;
  return p;
}
const onAiScreen = () => aiPage();

/* ---------- Model AI › Agent trên máy ---------- */
let editing: { id?: string; name: string; template: string } | null = null;
let saving = false;
function agentRow(a: AgentInfo) {
  const st = a.found
    ? `<span class="badge badge-done">${icon('check', 'icon icon-sm')}${a.found.version ? t('agents.found.version', { version: esc(a.found.version) }) : t('agents.found')}</span>`
    : `<span class="badge badge-later">${icon('alert', 'icon icon-sm')}${t('agents.notFound')}</span>`;
  const hint = !a.found && a.install ? `<span class="small muted">${t('agents.install', { command: `<code>${esc(a.install)}</code>` })}</span>` : '';
  const tools = a.builtin ? '' : `<span class="od-cluster" style="--od-gap:4px"><button type="button" class="btn btn-sm btn-ghost" data-action="agent-edit" data-id="${esc(a.id)}" aria-label="${t('agents.custom.editLabel', { name: esc(a.name) })}">${icon('edit', 'icon icon-sm')}${t('agents.custom.edit')}</button><button type="button" class="btn btn-sm btn-ghost" data-action="agent-remove" data-id="${esc(a.id)}" aria-label="${t('agents.custom.removeLabel', { name: esc(a.name) })}">${icon('trash', 'icon icon-sm')}${t('agents.custom.remove')}</button></span>`;
  return `<li class="settings-row agent-row" data-agent="${esc(a.id)}"><div class="od-field od-fill"><strong>${esc(a.name)}${a.builtin ? '' : ` <span class="badge badge-soon">${t('agents.custom.badge')}</span>`}</strong><code class="small muted agent-cmd">${esc(a.template)}</code>${hint}</div><span class="od-stack" style="--od-gap:4px;align-items:flex-end">${st}${tools}</span></li>`;
}
function customForm() {
  if (!editing) return `<div><button type="button" class="btn btn-sm" data-action="agent-add">${icon('plus', 'icon icon-sm')}${t('agents.custom.add')}</button></div>`;
  return `<div class="od-stack agent-form" style="--od-gap:8px" data-agent-form="${esc(editing.id || '')}">
    <div class="field"><label for="agent-name">${t('agents.custom.name')}</label><input class="input" id="agent-name" value="${esc(editing.name)}" maxlength="60" autocomplete="off"></div>
    <div class="field"><label for="agent-template">${t('agents.custom.template')}</label><input class="input mono" id="agent-template" value="${esc(editing.template)}" autocomplete="off" spellcheck="false" aria-describedby="agent-template-hint"><span class="hint" id="agent-template-hint">${esc(t('agents.custom.templateHint'))}</span></div>
    <div class="od-cluster" style="--od-gap:8px"><button type="button" class="btn btn-primary btn-sm" data-action="agent-save"${saving ? ' aria-busy="true" aria-disabled="true"' : ''}>${icon('check', 'icon icon-sm')}${t('agents.custom.save')}</button><button type="button" class="btn btn-ghost btn-sm" data-action="agent-form-cancel">${t('common.cancel')}</button></div>
  </div>`;
}
/** Thẻ "Agent trên máy" cuối màn Model AI; rỗng ở bản web */
export function agentsSection(): string {
  if (!agentsAvailable()) return '';
  if (!listed) {
    if (!listing) void loadAgents().then(() => { if (onAiScreen()) render(); });
  }
  const head = `<div class="ai-slot-head"><div class="od-stack" style="--od-gap:2px"><span class="eyebrow">${t('agents.section.eyebrow')}</span><h2 id="ai-agents-title">${t('agents.section.title')}</h2><span class="small muted">${t('agents.section.sub')}</span></div>${listed && listed.supported ? `<button type="button" class="btn btn-sm" data-action="agent-refresh"${listing ? ' aria-busy="true" aria-disabled="true"' : ''}>${icon('refresh', 'icon icon-sm')}${t('agents.section.refresh')}</button>` : ''}</div>`;
  const body = !listed ? `<p class="small muted" aria-live="polite">${t('agents.section.loading')}</p>`
    : !listed.supported ? `<p class="small muted">${t('agents.section.unsupported')}</p>`
    : `<ul class="agent-list od-stack" style="--od-gap:0;list-style:none;padding:0;margin:0">${listed.agents.map(agentRow).join('')}</ul>${customForm()}`;
  return `<section class="card ai-slot ai-agents" aria-labelledby="ai-agents-title" data-agents>${head}${body}</section>`;
}

async function saveCustom() {
  const b = bridge(); if (!b?.agents || !editing || saving) return;
  editing.name = ($('#agent-name') as HTMLInputElement)?.value ?? editing.name;
  editing.template = ($('#agent-template') as HTMLInputElement)?.value ?? editing.template;
  if (!editing.name.trim() || !editing.template.trim()) { toast(t('agents.custom.invalid'), 'error', 4000); return; }
  saving = true; render();
  try {
    const r = await b.agents.save({ ...(editing.id ? { id: editing.id } : {}), name: editing.name, template: editing.template });
    if (!r.ok) { toast(r.kind === 'cancel' ? t('agents.custom.cancelled') : t('agents.custom.invalid'), r.kind === 'cancel' ? 'info' : 'error', 4000); return; }
    editing = null;
    await loadAgents(true);
    toast(t('agents.custom.saved'), 'success');
  } finally { saving = false; if (onAiScreen()) render(); }
}

/* ---------- Gửi cho agent ---------- */
interface Draft { noteId: string; agent: string; cwd: string; preset: AgentPreset; free: string; transcript: boolean }
let draft: Draft | null = null;
interface Running { id: number; noteId: string; agent: string; cwd: string; out: string; stdout: string; stopping: boolean; closed: boolean; result?: AgentRunResult }
let running: Running | null = null;
let runSeq = 0;
const agentName = (id: string) => (listed?.agents.find(a => a.id === id)?.name) || id;

export async function openAgentModal(noteId: string) {
  const n = noteById(noteId); const b = bridge(); if (!n || !b?.agents) return;
  if (running && !running.result) { renderRunning(); return; }
  const cfg = agentCfg();
  const list = await loadAgents();
  const found = list.agents.filter(a => a.found);
  const agent = found.find(a => a.id === cfg.last) || found[0];
  let cwd = cfg.dirs[dirKey(n)] || '';
  if (cwd && !(await b.agents.dirOk(cwd))) cwd = '';
  draft = { noteId, agent: agent ? agent.id : '', cwd, preset: cfg.preset, free: '', transcript: cfg.transcript };
  running = null;
  renderSetup();
}
/** Chép chữ đang gõ trong hộp vào draft trước khi vẽ lại */
function readSetup() {
  if (!draft) return;
  const ag = $('#agent-pick') as HTMLSelectElement | null; if (ag) draft.agent = ag.value;
  const pr = document.querySelector('input[name="agent-preset"]:checked') as HTMLInputElement | null; if (pr) draft.preset = pr.value as AgentPreset;
  const fr = $('#agent-free') as HTMLTextAreaElement | null; if (fr) draft.free = fr.value;
  const tr = $('#agent-transcript') as HTMLInputElement | null; if (tr) draft.transcript = tr.checked;
}
function renderSetup() {
  if (!draft || !listed) return;
  const d = draft; const n = noteById(d.noteId); if (!n) return;
  if (privCfg().localOnly) {
    openModal({ title: t('agents.run.title'), body: `<div class="ai-err" role="alert">${icon('lock-open', 'icon icon-sm')}<div>${t('agents.run.localOnly')}</div></div>`, foot: `<a class="btn" href="#/settings/ai" data-action="close-modal">${icon('settings', 'icon icon-sm')}${t('agents.run.openAi')}</a><button class="btn btn-primary" data-action="close-modal">${t('common.close')}</button>` });
    return;
  }
  const found = listed.agents.filter(a => a.found);
  if (!found.length) {
    openModal({ title: t('agents.run.title'), body: `<p>${t('agents.run.noAgents')}</p>`, foot: `<a class="btn" href="#/settings/ai" data-action="close-modal">${icon('settings', 'icon icon-sm')}${t('agents.run.openAi')}</a><button class="btn btn-primary" data-action="close-modal">${t('common.close')}</button>` });
    return;
  }
  const presetLabel = (p: AgentPreset) => t(`agents.preset.${p}` as 'agents.preset.doc');
  const body = `<div class="od-stack agent-setup" style="--od-gap:14px">
    <div class="field"><label for="agent-pick">${t('agents.run.agent')}</label><select class="input" id="agent-pick">${listed.agents.map(a => `<option value="${esc(a.id)}"${a.id === d.agent ? ' selected' : ''}${a.found ? '' : ' disabled'}>${esc(a.name)}${a.found ? '' : ` (${t('agents.notFound')})`}</option>`).join('')}</select></div>
    <div class="field"><span class="label" id="agent-dir-label">${t('agents.run.dir')}</span><div class="od-row" style="--od-gap:8px"><code class="od-fill od-truncate agent-dir" id="agent-dir" aria-labelledby="agent-dir-label"${d.cwd ? ` title="${esc(d.cwd)}"` : ''}>${d.cwd ? esc(d.cwd) : `<span class="muted">${t('agents.run.dirNone')}</span>`}</code><button type="button" class="btn btn-sm" data-action="agent-pick-dir">${icon('folder', 'icon icon-sm')}${t('agents.run.dirPick')}</button></div><span class="hint">${t('agents.run.dirHint')}</span></div>
    <fieldset class="field agent-presets"><legend class="label">${t('agents.run.preset')}</legend>${AGENT_PRESETS.map(p => `<label class="od-row" style="--od-gap:6px"><input type="radio" name="agent-preset" value="${esc(p)}"${p === d.preset ? ' checked' : ''} data-action="agent-preset">${presetLabel(p)}</label>`).join('')}</fieldset>
    <div class="field" id="agent-free-wrap"${d.preset === 'free' ? '' : ' hidden'}><label for="agent-free">${t('agents.run.free')}</label><textarea class="input" id="agent-free" rows="3" placeholder="${esc(t('agents.run.freePlaceholder'))}">${esc(d.free)}</textarea></div>
    ${n.transcript.length ? `<label class="switch"><input type="checkbox" id="agent-transcript"${d.transcript ? ' checked' : ''}><span class="track"></span><span class="sw-text"><strong>${t('agents.run.transcript')}</strong><span>${t('agents.run.transcriptHint')}</span></span></label>` : ''}
  </div>`;
  openModal({ title: t('agents.run.title'), body, foot: `<button class="btn" data-action="close-modal">${t('common.cancel')}</button><button class="btn btn-primary" data-action="agent-run">${icon('send', 'icon icon-sm')}${t('agents.run.start')}</button>` });
}

async function pickDir() {
  const b = bridge(); if (!b?.agents || !draft) return;
  readSetup();
  const dir = await b.agents.pickDir();
  if (!dir || !draft) return;
  draft.cwd = dir; renderSetup();
}

function runningBody(r: Running) {
  return `<p class="small" aria-live="polite" id="agent-status">${r.stopping ? t('agents.run.stopping') : t('agents.run.running', { agent: esc(agentName(r.agent)), dir: `<code>${esc(r.cwd)}</code>` })}</p>
    <pre class="agent-out" id="agent-out" tabindex="0" aria-label="${t('agents.run.output')}">${esc(r.out)}</pre>`;
}
function renderRunning() {
  const r = running; if (!r) return;
  openModal({ title: t('agents.run.title'), size: 'modal-lg', body: runningBody(r),
    foot: `<button class="btn btn-danger" data-action="agent-stop"${r.stopping ? ' aria-disabled="true"' : ''}>${icon('stop', 'icon icon-sm')}${t('agents.run.stop')}</button>`,
    // Đóng hộp khi đang chạy là Dừng, như Viết tài liệu
    onClose() { if (running === r && !r.result) { r.closed = true; stopRun(); } } });
}
function stopRun() {
  const r = running; const b = bridge(); if (!r || r.result || !b?.agents) return;
  r.stopping = true;
  void b.agents.stop(r.id);
  const st = $('#agent-status'); if (st) st.textContent = t('agents.run.stopping');
}
/** Output tới dần: nối vào đúng node <pre>, không vẽ lại hộp */
function onOut(r: Running, text: string, stream: 'out' | 'err') {
  r.out += text; if (stream === 'out') r.stdout += text;
  const pre = $('#agent-out'); if (!pre || r.closed) return;
  const atEnd = pre.scrollTop + pre.clientHeight >= pre.scrollHeight - 8;
  pre.appendChild(document.createTextNode(text));
  if (atEnd) pre.scrollTop = pre.scrollHeight;
}

async function startRun() {
  const b = bridge(); if (!b?.agents || !draft || !listed) return;
  readSetup();
  const d = draft; const n = noteById(d.noteId); if (!n) return;
  if (!listed.agents.some(a => a.id === d.agent && a.found)) { toast(t('agents.run.needAgent'), 'error'); return; }
  if (!d.cwd) { toast(t('agents.run.needDir'), 'error'); return; }
  const prompt = agentPrompt(n, d.preset, { free: d.free, transcript: d.transcript });
  if (!prompt) { toast(t('agents.run.needPrompt'), 'error'); $('#agent-free')?.focus(); return; }
  if (!listed.warned) {
    if (!(await b.agents.warn())) { toast(t('agents.err.warn'), 'info'); return; }
    listed.warned = true;
  }
  const cfg = agentCfg(); cfg.dirs[dirKey(n)] = d.cwd; cfg.last = d.agent; cfg.preset = d.preset; cfg.transcript = d.transcript; save();
  const r: Running = { id: ++runSeq, noteId: n.id, agent: d.agent, cwd: d.cwd, out: '', stdout: '', stopping: false, closed: false };
  running = r;
  renderRunning();
  let res: AgentRunResult;
  try { res = await b.agents.run(r.id, { agent: d.agent, cwd: d.cwd, prompt }, (text, stream) => onOut(r, text, stream)); }
  catch { res = { ok: false, kind: 'error' }; }
  r.result = res;
  if (running !== r) return;
  if (r.closed) { toast(t('agents.run.stoppedToast'), 'info'); return; }
  renderDone(r);
}

/** Chữ lưu vào ghi chú: câu trả lời cuối của agent, không có thì toàn bộ stdout */
const answerOf = (r: Running) => (r.result && r.result.ok && r.result.result.trim() ? r.result.result : r.stdout).trim();
function renderDone(r: Running) {
  const res = r.result!;
  if (!res.ok) {
    const msg = t(`agents.err.${res.kind}` as 'agents.err.error', { prompt: '{prompt}' });
    openModal({ title: t('agents.err.title'), body: `<div class="ai-err" role="alert">${icon('alert', 'icon icon-sm')}<div>${msg}</div></div>${r.out ? `<pre class="agent-out" id="agent-out" tabindex="0" aria-label="${t('agents.run.output')}">${esc(r.out)}</pre>` : ''}`,
      foot: `<button class="btn btn-primary" data-action="close-modal">${t('common.close')}</button>` });
    return;
  }
  const status = res.kind === 'stopped' ? t('agents.run.stopped') : res.kind === 'timeout' ? t('agents.run.timeout') : res.code === 0 ? t('agents.run.done', { agent: esc(agentName(r.agent)) }) : t('agents.run.exitCode', { agent: esc(agentName(r.agent)), code: String(res.code) });
  const files = res.changed.length
    ? `<ul class="agent-files od-stack" style="--od-gap:4px;list-style:none;padding:0;margin:0">${res.changed.map(c => `<li class="od-row" style="--od-gap:8px" data-file="${esc(c.path)}"><code class="od-fill od-truncate" title="${esc(c.path)}">${esc(c.path)}</code><span class="small muted">${t(`agents.run.kind.${c.kind}` as 'agents.run.kind.added')}</span>${c.kind === 'deleted' ? '' : `<button type="button" class="btn btn-sm btn-ghost" data-action="agent-reveal" data-file="${esc(c.path)}" aria-label="${t('agents.run.revealLabel', { file: esc(c.path) })}">${icon('folder', 'icon icon-sm')}${t('agents.run.reveal')}</button>`}</li>`).join('')}</ul>`
    : `<p class="small muted">${t('agents.run.changedNone')}</p>`;
  const answer = answerOf(r);
  openModal({ title: t('agents.run.title'), size: 'modal-lg',
    body: `<p class="small" role="status" id="agent-status">${status}</p>
      <pre class="agent-out" id="agent-out" tabindex="0" aria-label="${t('agents.run.output')}">${r.out ? esc(r.out) : `<span class="muted">${t('agents.run.empty')}</span>`}</pre>
      <h3 class="small">${t('agents.run.changed')}</h3>${files}${res.complete ? '' : `<p class="small muted">${t('agents.run.changedPartial')}</p>`}`,
    foot: `<button class="btn" data-action="close-modal">${t('common.close')}</button>${answer ? `<button class="btn btn-primary" data-action="agent-save-note">${icon('check', 'icon icon-sm')}${t('agents.run.save')}</button>` : ''}` });
}

function saveToNote() {
  const r = running; if (!r || !r.result) return;
  const n = noteById(r.noteId); const text = answerOf(r); if (!n || !text) return;
  n.raw = appendAgentResult(n.raw, t('agents.heading', { agent: agentName(r.agent) }), text);
  // Vẽ lại ô ghi chú tay: ô đang hiện chữ cũ thì phím gõ tiếp theo ghi đè (events/forms.ts gán n.raw = el.value)
  save(); closeModal(); render();
  toast(t('agents.run.savedToast'), 'success');
}

/** Click trong mục Agent (Model AI) và hộp Gửi cho agent; trả true nếu đã xử lý */
export function onAgentClick(btn: HTMLElement): boolean {
  const a = btn.dataset.action; const b = bridge();
  switch (a) {
    case 'agent-open': if (btn.dataset.note) void openAgentModal(btn.dataset.note); return true;
    // Dò lại cũng làm mới thẻ CLI agent trong lưới model tóm tắt (#213): cùng một lượt dò ở tiến trình chính
    case 'agent-refresh': void loadAgents(true).then(() => { setCliListed(null); return loadCli(); }).then(() => { if (onAiScreen()) render(); }); render(); return true;
    case 'agent-add': editing = { name: '', template: '' }; render(); $('#agent-name')?.focus(); return true;
    case 'agent-edit': {
      const x = listed?.agents.find(y => y.id === btn.dataset.id); if (!x) return true;
      editing = { id: x.id, name: x.name, template: x.template }; render(); $('#agent-name')?.focus(); return true;
    }
    case 'agent-form-cancel': editing = null; render(); return true;
    case 'agent-save': void saveCustom(); return true;
    case 'agent-remove': {
      const x = listed?.agents.find(y => y.id === btn.dataset.id); if (!x || !b?.agents) return true;
      confirmModal({ title: t('agents.custom.removeTitle'), text: esc(x.name), okLabel: t('agents.custom.remove'), danger: true, onOk() {
        void b.agents!.remove(x.id).then(() => loadAgents(true)).then(() => { if (onAiScreen()) render(); toast(t('agents.custom.removed'), 'info'); });
      } });
      return true;
    }
    case 'agent-pick-dir': void pickDir(); return true;
    case 'agent-preset': { readSetup(); const w = $('#agent-free-wrap'); if (w && draft) { w.hidden = draft.preset !== 'free'; if (!w.hidden) $('#agent-free')?.focus(); } return true; }
    case 'agent-run': void startRun(); return true;
    case 'agent-stop': stopRun(); return true;
    case 'agent-reveal': if (running && b?.agents && btn.dataset.file) void b.agents.reveal(running.id, btn.dataset.file); return true;
    case 'agent-save-note': saveToNote(); return true;
  }
  return false;
}
