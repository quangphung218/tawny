import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mem, modalTitle, mountApp, toasts } from './helpers/env';
import { replaceState, state } from '../../src/core/state';
import { fresh } from '../../src/data/store';
import { makeBackup, readBackup, restoreBackup } from '../../src/data/backup';
import { closeModal } from '../../src/overlays/modal';
import { agentCfg, agentsSection, loadAgents, onAgentClick, openAgentModal } from '../../src/agents/view';
import { agentNoteMarkdown, agentPrompt, appendAgentResult } from '../../src/agents/prompt';
import type { AgentList, AgentRunResult } from '../../src/platform/bridge';

/* Agent trên máy (#55), phía renderer: prompt từ ghi chú, mục Model AI, hộp Gửi cho agent với bridge giả (không tiến trình con). */

const LIST: AgentList = { supported: true, warned: false, agents: [
  { id: 'claude', name: 'Claude Code', template: 'claude -p {prompt}', builtin: true, install: 'npm install -g @anthropic-ai/claude-code', found: { path: '/x/claude', version: '1.2.3' } },
  { id: 'codex', name: 'Codex CLI', template: 'codex exec {prompt}', builtin: true, install: 'npm install -g @openai/codex', found: null },
  { id: 'custom-1', name: 'Mine', template: 'mine {prompt}', found: null },
] };

function fakeBridge() {
  const calls: any[] = [];
  let finish: (r: AgentRunResult) => void = () => {};
  let out: (text: string, stream: 'out' | 'err') => void = () => {};
  const b = {
    platform: 'darwin',
    agents: {
      list: vi.fn(async () => JSON.parse(JSON.stringify(LIST))),
      save: vi.fn(async () => ({ ok: true, id: 'custom-2' })),
      remove: vi.fn(async () => true),
      pickDir: vi.fn(async () => '/Users/me/repo'),
      dirOk: vi.fn(async (d: string) => d === '/Users/me/repo'),
      warn: vi.fn(async () => true),
      run: vi.fn((id: number, req: any, onOut: any) => { calls.push({ id, req }); out = onOut; return new Promise<AgentRunResult>(r => { finish = r; }); }),
      stop: vi.fn(async () => true),
      reveal: vi.fn(async () => true),
    },
  };
  (window as any).tawny = b;
  return { b, calls, out: (t: string, s: 'out' | 'err' = 'out') => out(t, s), finish: (r: AgentRunResult) => finish(r) };
}
const btn = (action: string, data: Record<string, string> = {}) => { const el = document.createElement('button'); el.dataset.action = action; Object.assign(el.dataset, data); return el; };
const flush = () => new Promise(r => setTimeout(r, 0));
const pre = () => document.querySelector('#agent-out') as HTMLElement;

beforeEach(() => { mem.clear(); mountApp(); replaceState(fresh()); state.settings.onboarded = true; });
afterEach(() => { closeModal(true); delete (window as any).tawny; });

describe('prompt gửi agent', () => {
  it('preset doc/tasks: yêu cầu rồi ghi chú Markdown; mặc định không kèm lời thoại', () => {
    const n = state.notes.find(x => x.transcript.length && x.enhanced)!;
    const p = agentPrompt(n, 'doc');
    expect(p.startsWith('Write a draft document')).toBe(true);
    expect(p).toContain(`# ${n.title}`);
    expect(p).not.toContain(n.transcript[0][1]);
    expect(agentPrompt(n, 'tasks', { transcript: true })).toContain(n.transcript[0][1]);
    expect(agentPrompt(n, 'tasks')).toMatch(/Do not push, publish/);
    expect(agentNoteMarkdown(n, false)).not.toContain('## Transcript');
    // Không đổi ghi chú gốc
    expect(n.transcript.length).toBeGreaterThan(0);
  });
  it('free: chữ người dùng gõ; trống thì không có prompt', () => {
    const n = state.notes[0];
    expect(agentPrompt(n, 'free', { free: '  ' })).toBe('');
    expect(agentPrompt(n, 'free', { free: 'Reply email' }).startsWith('Reply email\n')).toBe(true);
  });
  it('appendAgentResult: thêm mục mới cuối ghi chú tay', () => {
    expect(appendAgentResult('', 'Agent: X', ' hi ')).toBe('## Agent: X\nhi\n');
    expect(appendAgentResult('a\n\n\n', 'Agent: X', 'hi')).toBe('a\n\n## Agent: X\nhi\n');
  });
});

describe('khôi phục sao lưu giữ settings.agents của máy này', () => {
  it('thư mục làm việc trong file sao lưu của máy khác không vào state', () => {
    agentCfg().dirs._ = '/other/machine/repo';
    const text = makeBackup();
    agentCfg().dirs._ = '/this/machine/repo';
    restoreBackup((readBackup(text) as any).data);
    expect(agentCfg().dirs._).toBe('/this/machine/repo');
  });
  it('máy này chưa có: bỏ settings.agents của file', () => {
    agentCfg().dirs._ = '/other/machine/repo';
    const text = makeBackup();
    delete (state.settings as any).agents;
    restoreBackup((readBackup(text) as any).data);
    expect((state.settings as any).agents).toBeUndefined();
  });
});

describe('Model AI › Agent trên máy', () => {
  it('bản web: không vẽ gì', () => { expect(agentsSection()).toBe(''); });
  it('desktop: agent tìm thấy kèm version, không tìm thấy kèm lệnh cài; lệnh tự thêm có Sửa/Xoá', async () => {
    fakeBridge();
    expect(agentsSection()).toContain('Looking for agents');
    await loadAgents(true);
    document.body.insertAdjacentHTML('beforeend', `<div id="t">${agentsSection()}</div>`);
    const row = (id: string) => document.querySelector(`#t [data-agent="${id}"]`)!;
    expect(row('claude').textContent).toContain('Found · 1.2.3');
    expect(row('codex').textContent).toContain('Not found');
    expect(row('codex').textContent).toContain('npm install -g @openai/codex');
    expect(row('claude').querySelector('[data-action="agent-edit"]')).toBeNull();
    expect(row('custom-1').querySelector('[data-action="agent-edit"]')).not.toBeNull();
    expect(row('custom-1').querySelector('[data-action="agent-remove"]')).not.toBeNull();
  });
});

describe('Gửi cho agent', () => {
  it('chạy: cảnh báo lần đầu, output nối vào cùng một node, file đổi, Lưu vào ghi chú vẽ lại ô ghi chú tay', async () => {
    const f = fakeBridge(); await loadAgents(true);
    const n = state.notes[0]; const before = n.raw;
    await openAgentModal(n.id);
    expect(modalTitle()).toBe('Send to agent');
    // Thư mục chưa nhớ: Chạy báo cần chọn
    onAgentClick(btn('agent-run')); await flush();
    expect(toasts().pop()).toBe('Choose a working folder first.');
    onAgentClick(btn('agent-pick-dir')); await flush(); await flush();
    expect(document.querySelector('#agent-dir')!.textContent).toBe('/Users/me/repo');
    onAgentClick(btn('agent-run')); await flush(); await flush();
    expect(f.b.agents.warn).toHaveBeenCalledTimes(1);
    expect(f.calls[0].req).toMatchObject({ agent: 'claude', cwd: '/Users/me/repo' });
    expect(f.calls[0].req.prompt).toContain(`# ${n.title}`);
    const node = pre();
    f.out('line one\n'); f.out('warn\n', 'err'); f.out('line two\n');
    expect(pre()).toBe(node);
    expect(node.textContent).toBe('line one\nwarn\nline two\n');
    f.finish({ ok: true, code: 0, result: 'Final answer', changed: [{ path: 'docs/plan.md', kind: 'added' }, { path: 'old.md', kind: 'deleted' }], complete: true });
    await flush();
    expect(document.querySelector('#agent-status')!.textContent).toBe('Claude Code finished.');
    expect(document.querySelectorAll('[data-action="agent-reveal"]')).toHaveLength(1);
    onAgentClick(btn('agent-reveal', { file: 'docs/plan.md' }));
    expect(f.b.agents.reveal).toHaveBeenCalledWith(f.calls[0].id, 'docs/plan.md');
    onAgentClick(btn('agent-save-note'));
    expect(n.raw).toBe(appendAgentResult(before, 'Agent: Claude Code', 'Final answer'));
    // Lựa chọn được nhớ theo thư mục của ghi chú
    expect(agentCfg().dirs[n.folder || '_']).toBe('/Users/me/repo');
    expect(agentCfg().last).toBe('claude');
  });

  it('không có câu trả lời cuối: lưu stdout, không lưu stderr; mã thoát khác 0 vẫn lưu được', async () => {
    const f = fakeBridge(); await loadAgents(true); agentCfg().dirs._ = '/Users/me/repo';
    const n = state.notes[0]; n.folder = null as any; n.raw = '';
    await openAgentModal(n.id);
    onAgentClick(btn('agent-run')); await flush(); await flush();
    f.out('partial\n'); f.out('boom\n', 'err');
    f.finish({ ok: true, code: 3, result: '', changed: [], complete: true }); await flush();
    expect(document.querySelector('#agent-status')!.textContent).toBe('Claude Code exited with code 3. The output may be incomplete.');
    onAgentClick(btn('agent-save-note'));
    expect(n.raw).toBe('## Agent: Claude Code\npartial\n');
  });

  it('Dừng và đóng hộp khi đang chạy: gửi stop, không mở lại hộp khi agent thoát', async () => {
    const f = fakeBridge(); await loadAgents(true); agentCfg().dirs._ = '/Users/me/repo';
    const n = state.notes[0]; n.folder = null as any;
    await openAgentModal(n.id);
    onAgentClick(btn('agent-run')); await flush(); await flush();
    onAgentClick(btn('agent-stop'));
    expect(f.b.agents.stop).toHaveBeenCalledWith(f.calls[0].id);
    closeModal(true);
    f.finish({ ok: true, code: 130, kind: 'stopped', result: '', changed: [], complete: true }); await flush();
    expect(modalTitle()).toBeNull();
    expect(toasts().pop()).toBe('Agent stopped.');
  });

  it('không đồng ý cảnh báo: không chạy', async () => {
    const f = fakeBridge(); f.b.agents.warn.mockResolvedValue(false); await loadAgents(true); agentCfg().dirs._ = '/Users/me/repo';
    const n = state.notes[0]; n.folder = null as any;
    await openAgentModal(n.id);
    onAgentClick(btn('agent-run')); await flush(); await flush();
    expect(f.b.agents.run).not.toHaveBeenCalled();
  });

  it('thư mục đã nhớ không còn dùng được: bỏ, phải chọn lại', async () => {
    fakeBridge(); await loadAgents(true); agentCfg().dirs._ = '/gone';
    const n = state.notes[0]; n.folder = null as any;
    await openAgentModal(n.id);
    expect(document.querySelector('#agent-dir')!.textContent).toBe('No folder chosen');
  });

  it('free prompt: chữ đang gõ còn nguyên sau khi chọn lại thư mục', async () => {
    fakeBridge(); await loadAgents(true);
    await openAgentModal(state.notes[0].id);
    (document.querySelector('input[name="agent-preset"][value="free"]') as HTMLInputElement).checked = true;
    onAgentClick(btn('agent-preset'));
    (document.querySelector('#agent-free') as HTMLTextAreaElement).value = 'Draft a reply';
    onAgentClick(btn('agent-pick-dir')); await flush(); await flush();
    expect((document.querySelector('#agent-free') as HTMLTextAreaElement).value).toBe('Draft a reply');
    expect((document.querySelector('#agent-free-wrap') as HTMLElement).hidden).toBe(false);
  });

  it('lỗi chạy (prompt quá dài): hộp lỗi nói cách sửa', async () => {
    const f = fakeBridge(); await loadAgents(true); agentCfg().dirs._ = '/Users/me/repo';
    const n = state.notes[0]; n.folder = null as any;
    await openAgentModal(n.id);
    onAgentClick(btn('agent-run')); await flush(); await flush();
    f.finish({ ok: false, kind: 'too-long' }); await flush();
    expect(modalTitle()).toBe('The agent did not run');
    expect(document.querySelector('.ai-err')!.textContent).toContain('Include the transcript');
    // #281: không nói tới tham số dòng lệnh hay {prompt}
    expect(document.querySelector('.ai-err')!.textContent).not.toContain('{prompt}');
  });

  it('dữ liệu cũ còn privacy.localOnly: true: hộp gửi cho agent vẫn mở, có nút Gửi (#275)', async () => {
    fakeBridge(); await loadAgents(true); (state.settings as any).privacy = { cloudSpeech: 'ask', persistAsked: false, localOnly: true };
    await openAgentModal(state.notes[0].id);
    expect(document.querySelector('.modal-body')!.textContent).not.toContain('Local only');
    expect(document.querySelector('[data-action="agent-run"]')).not.toBeNull();
  });
});
