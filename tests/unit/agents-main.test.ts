// @vitest-environment node
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

/* electron/agents.ts (#55): IPC tawny:agents với electron giả. Kiểm các chốt chặn của tiến trình chính: chỉ trang app gọi được,
   lệnh tự thêm cần hộp xác nhận native, thư mục phải chọn qua hộp native, chạy cần đồng ý cảnh báo, Mở trong Finder chỉ cho file
   trong danh sách file đổi, renderer crash thì dừng agent của nó, log không chứa prompt. Agent là tests/e2e/electron/fake-agent.mjs. */

const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'tawny-agents-main-')));
const userData = path.join(root, 'userData'); mkdirSync(userData);
const bin = path.join(root, 'bin'); mkdirSync(bin);
const FAKE = path.resolve(import.meta.dirname, '../e2e/electron/fake-agent.mjs');
const LOG = path.join(root, 'fake.log');
function fakeCli(name: string, mode = '') {
  const f = path.join(bin, name);
  writeFileSync(f, `#!/bin/sh\nFAKE_AGENT_MODE='${mode}' FAKE_AGENT_LOG='${LOG}' exec '${process.execPath}' '${FAKE}' "$@"\n`);
  chmodSync(f, 0o755);
}
fakeCli('claude');
process.env.TAWNY_AGENT_PATH = bin;

const h = vi.hoisted(() => ({
  handlers: new Map<string, (...a: any[]) => any>(),
  appOn: new Map<string, (...a: any[]) => void>(),
  box: [] as any[], boxAnswer: 1, openDir: '' as string, revealed: [] as string[],
  /** Đặt thì snapshot (liệt kê file trước khi chạy) chờ promise này; snaps đếm số lần gọi */
  snapGate: null as Promise<void> | null, snaps: 0,
}));
// Bản thật của agent-runner, chỉ bọc snapshot (để làm chậm) và startAgent (để đếm)
vi.mock('../../electron/agent-runner', async orig => {
  const real = await orig<typeof import('../../electron/agent-runner')>();
  return {
    ...real,
    snapshot: vi.fn(async (...a: Parameters<typeof real.snapshot>) => { h.snaps++; if (h.snapGate) await h.snapGate; return real.snapshot(...a); }),
    startAgent: vi.fn(real.startAgent),
  };
});
vi.mock('electron', () => ({
  app: { isPackaged: false, getPath: () => userData, on: (ev: string, f: any) => h.appOn.set(ev, f) },
  ipcMain: { handle: (ch: string, f: any) => h.handlers.set(ch, f), on: vi.fn() },
  BrowserWindow: { fromWebContents: () => null },
  dialog: {
    showMessageBox: async (o: any) => { h.box.push(o); return { response: h.boxAnswer }; },
    showOpenDialog: async () => (h.openDir ? { canceled: false, filePaths: [h.openDir] } : { canceled: true, filePaths: [] }),
  },
  shell: { showItemInFolder: (f: string) => h.revealed.push(f) },
}));
const agents = await import('../../electron/agents');
agents.setupAgents(url => url.startsWith('app://'));
afterAll(() => { rmSync(root, { recursive: true, force: true }); delete process.env.TAWNY_AGENT_PATH; });

const sent: { id: number; text: string; stream: string }[] = [];
const ev = (url = 'app://tawny/index.html', id = 1) => ({ senderFrame: { url }, sender: { id, isDestroyed: () => false, send: (_c: string, rid: number, text: string, stream: string) => sent.push({ id: rid, text, stream }) } });
const call = (op: string, ...args: unknown[]) => h.handlers.get('tawny:agents')!(ev(), op, ...args);
const work = (name: string) => { const d = path.join(root, name); mkdirSync(d, { recursive: true }); return d; };
async function pick(d: string) { h.openDir = d; const r = await call('pick-dir'); h.openDir = ''; return r; }
async function warnOk() { h.boxAnswer = 1; return call('warn'); }

beforeEach(() => { h.box.length = 0; h.boxAnswer = 1; sent.length = 0; });

describe('tawny:agents', () => {
  it('chỉ trang app gọi được', async () => {
    await expect(h.handlers.get('tawny:agents')!(ev('https://evil.example/'), 'list')).rejects.toThrow('Not allowed');
  });

  it('list: agent có sẵn kèm kết quả dò (fake claude có version, codex không tìm thấy kèm lệnh cài)', async () => {
    const l = await call('list');
    expect(l.supported).toBe(true);
    const claude = l.agents.find((a: any) => a.id === 'claude'); const codex = l.agents.find((a: any) => a.id === 'codex');
    expect(claude.found).toEqual({ path: path.join(bin, 'claude'), version: '1.2.3 (Fake Agent)' });
    expect(codex.found).toBeNull(); expect(codex.install).toMatch(/npm install -g/);
    // Mẫu lệnh mặc định không có cờ bỏ qua quyền
    for (const a of l.agents) expect(a.template).not.toMatch(/dangerously|bypass|full-auto|yolo|--yes/);
  });

  it('lệnh tự thêm: hộp native hiện đúng lệnh; Huỷ thì không lưu; Lưu thì vào kho và được dò', async () => {
    h.boxAnswer = 0;
    expect(await call('save', { name: 'Mine', template: 'claude --model x {prompt}' })).toEqual({ ok: false, kind: 'cancel' });
    expect(h.box[0].detail).toContain('claude --model x {prompt}');
    expect((await call('list')).agents.some((a: any) => a.name === 'Mine')).toBe(false);
    h.boxAnswer = 1;
    const r = await call('save', { name: 'Mine', template: 'claude --model x {prompt}' });
    expect(r.ok).toBe(true);
    const mine = (await call('list')).agents.find((a: any) => a.id === r.id);
    expect(mine).toMatchObject({ name: 'Mine', found: { version: '1.2.3 (Fake Agent)' } });
    expect(JSON.parse(readFileSync(path.join(userData, 'agents.json'), 'utf8')).custom).toHaveLength(1);
    // Sửa: hỏi lại; xoá: không hỏi
    h.box.length = 0;
    expect((await call('save', { id: r.id, name: 'Mine 2', template: 'claude {prompt}' })).ok).toBe(true);
    expect(h.box).toHaveLength(1);
    expect((await call('list')).agents.find((a: any) => a.id === r.id).name).toBe('Mine 2');
    await call('remove', r.id);
    expect((await call('list')).agents.some((a: any) => a.id === r.id)).toBe(false);
  });

  it('lệnh hỏng: invalid, không hỏi', async () => {
    for (const template of ['', `a 'b`, './x {prompt}', 'a;b']) expect(await call('save', { name: 'X', template })).toEqual({ ok: false, kind: 'invalid' });
    expect(await call('save', { name: '', template: 'claude' })).toEqual({ ok: false, kind: 'invalid' });
    expect(h.box).toHaveLength(0);
  });

  it('run: chưa đồng ý cảnh báo thì không chạy; thư mục chưa chọn qua hộp native thì dir', async () => {
    const d = work('w-guard');
    expect(await call('run', 1, { agent: 'claude', cwd: d, prompt: 'p' })).toEqual({ ok: false, kind: 'warn' });
    h.boxAnswer = 0; expect(await call('warn')).toBe(false);
    expect(await warnOk()).toBe(true);
    // Đã đồng ý: lần sau không hỏi
    h.box.length = 0; expect(await call('warn')).toBe(true); expect(h.box).toHaveLength(0);
    expect(await call('run', 1, { agent: 'claude', cwd: d, prompt: 'p' })).toEqual({ ok: false, kind: 'dir' });
    expect(await call('dir-ok', d)).toBe(false);
    expect(await pick(d)).toBe(d);
    expect(await call('dir-ok', d)).toBe(true);
    expect(await call('run', 1, { agent: 'nope', cwd: d, prompt: 'p' })).toEqual({ ok: false, kind: 'template' });
  });

  it('run: output về renderer, câu trả lời cuối, file đổi; Mở trong Finder chỉ cho file trong danh sách; log không có prompt', async () => {
    await warnOk(); const d = work('w-run'); await pick(d);
    writeFileSync(path.join(d, 'old.md'), 'x');
    const r = await call('run', 7, { agent: 'claude', cwd: d, prompt: 'SECRET-MEETING-TEXT plan' });
    expect(r).toEqual({ ok: true, code: 0, result: 'Done: wrote agent-note.md with the draft.', changed: [{ path: 'agent-note.md', kind: 'added' }], complete: true });
    expect(sent.filter(s => s.id === 7).map(s => s.text).join('')).toContain('Working on: SECRET-MEETING-TEXT plan');
    // Prompt tới agent nguyên văn, đúng một tham số sau -p
    const last = readFileSync(LOG, 'utf8').trim().split('\n').pop()!;
    expect(JSON.parse(last).args).toEqual(['-p', 'SECRET-MEETING-TEXT plan', '--output-format', 'stream-json', '--verbose']);
    expect(await call('reveal', 7, 'agent-note.md')).toBe(true);
    expect(h.revealed.pop()).toBe(path.join(d, 'agent-note.md'));
    for (const bad of ['old.md', '../userData/agents.json', '/etc/passwd']) expect(await call('reveal', 7, bad), bad).toBe(false);
    expect(await call('reveal', 8, 'agent-note.md')).toBe(false);
    const log = readFileSync(path.join(userData, 'logs', 'agent.log'), 'utf8');
    expect(log).toMatch(/start claude/); expect(log).toMatch(/end claude: code 0/);
    expect(log).not.toContain('SECRET-MEETING-TEXT');
  });

  it('Codex, Gemini có sẵn trong thư mục thường (không git): argv có --skip-git-repo-check; Gemini nhận biến trust, agent khác không', async () => {
    fakeCli('codex'); fakeCli('gemini');
    await warnOk(); const d = work('w-plain'); await pick(d);
    expect(existsSync(path.join(d, '.git'))).toBe(false);
    const lastLog = () => JSON.parse(readFileSync(LOG, 'utf8').trim().split('\n').pop()!);
    expect((await call('run', 15, { agent: 'codex', cwd: d, prompt: 'plan' })).ok).toBe(true);
    expect(lastLog()).toMatchObject({ args: ['exec', '--skip-git-repo-check', 'plan'], trust: null });
    expect((await call('run', 16, { agent: 'gemini', cwd: d, prompt: 'plan' })).ok).toBe(true);
    expect(lastLog()).toMatchObject({ args: ['-p', 'plan'], trust: 'true' });
    expect((await call('run', 17, { agent: 'claude', cwd: d, prompt: 'plan' })).ok).toBe(true);
    expect(lastLog().trust).toBeNull();
    // Lệnh tự thêm gọi gemini không mang biến của agent có sẵn
    const s = await call('save', { name: 'My Gemini', template: 'gemini -p {prompt}', env: { GEMINI_CLI_TRUST_WORKSPACE: 'true' } });
    expect((await call('run', 18, { agent: s.id, cwd: d, prompt: 'plan' })).ok).toBe(true);
    expect(lastLog().trust).toBeNull();
    await call('remove', s.id);
  }, 20_000);

  it('Dừng giữa chừng: ok kèm kind stopped, output dở giữ', async () => {
    fakeCli('slowagent', 'slow');
    await warnOk(); const d = work('w-stop'); await pick(d);
    const s = await call('save', { name: 'Slow', template: 'slowagent {prompt}' });
    const p = call('run', 9, { agent: s.id, cwd: d, prompt: 'x' });
    for (let i = 0; i < 100 && !sent.some(x => x.id === 9 && x.text.includes('step 2')); i++) await new Promise(r => setTimeout(r, 50));
    // Cùng id đang chạy: busy
    expect(await call('run', 9, { agent: s.id, cwd: d, prompt: 'x' })).toEqual({ ok: false, kind: 'busy' });
    await call('stop', 9);
    const r = await p;
    expect(r).toMatchObject({ ok: true, kind: 'stopped', code: 130 });
    expect(sent.filter(x => x.id === 9).map(x => x.text).join('')).toContain('interrupted');
  });

  it('Dừng trong lúc đang liệt kê file (trước khi agent chạy): stopped, không chạy agent', async () => {
    const runner = await import('../../electron/agent-runner');
    await warnOk(); const d = work('w-stop-early'); await pick(d);
    let open!: () => void; h.snapGate = new Promise(r => { open = r; }); h.snaps = 0;
    vi.mocked(runner.startAgent).mockClear();
    try {
      const p = call('run', 10, { agent: 'claude', cwd: d, prompt: 'x' });
      for (let i = 0; i < 100 && h.snaps === 0; i++) await new Promise(r => setTimeout(r, 10));
      expect(h.snaps).toBe(1);
      await call('stop', 10);
      open();
      expect(await p).toEqual({ ok: false, kind: 'stopped' });
      expect(runner.startAgent).not.toHaveBeenCalled();
    } finally { h.snapGate = null; open(); }
  });

  it('renderer crash: dừng agent của webContents đó', async () => {
    await warnOk(); const d = work('w-crash'); await pick(d);
    const s = (await call('list')).agents.find((a: any) => a.name === 'Slow');
    const p = call('run', 11, { agent: s.id, cwd: d, prompt: 'x' });
    for (let i = 0; i < 100 && !sent.some(x => x.id === 11 && x.text.includes('step 1')); i++) await new Promise(r => setTimeout(r, 50));
    h.appOn.get('render-process-gone')!({}, { id: 2 });
    await new Promise(r => setTimeout(r, 300));
    // webContents khác: vẫn chạy
    expect(sent.filter(x => x.id === 11).map(x => x.text).join('')).not.toContain('interrupted');
    h.appOn.get('render-process-gone')!({}, { id: 1 });
    expect(await p).toMatchObject({ ok: true, kind: 'stopped' });
  });

  it('lệnh bị gỡ sau lần dò: missing', async () => {
    fakeCli('goneagent');
    await warnOk(); const d = work('w-gone'); await pick(d);
    const s = await call('save', { name: 'Gone', template: 'goneagent {prompt}' });
    rmSync(path.join(bin, 'goneagent'));
    expect(await call('run', 12, { agent: s.id, cwd: d, prompt: 'x' })).toEqual({ ok: false, kind: 'missing' });
  });

  it('prompt quá dài cho tham số: too-long, không chạy', async () => {
    await warnOk(); const d = work('w-long'); await pick(d);
    expect(await call('run', 13, { agent: 'claude', cwd: d, prompt: 'x'.repeat(200_000) })).toEqual({ ok: false, kind: 'too-long' });
  });

  it('thư mục đã chọn bị xoá: dir', async () => {
    await warnOk(); const d = work('w-removed'); await pick(d);
    rmSync(d, { recursive: true });
    expect(await call('run', 14, { agent: 'claude', cwd: d, prompt: 'x' })).toEqual({ ok: false, kind: 'dir' });
  });

  it('xoá toàn bộ dữ liệu: kho agent về trống (lệnh, thư mục, cờ cảnh báo)', async () => {
    agents.resetAgentStore();
    expect(existsSync(path.join(userData, 'agents.json'))).toBe(false);
    const l = await call('list');
    expect(l.warned).toBe(false); expect(l.agents.every((a: any) => a.builtin)).toBe(true);
  });
});
