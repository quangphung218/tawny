// @vitest-environment node
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

/* electron/agents.ts, IPC tawny:cli-llm (#213) với electron giả và Claude Code giả (tests/e2e/electron/fake-claude-llm.mjs):
   chỉ trang app gọi được, Codex không có trên PATH thì missing, model lạ bị chặn trước khi chạy, hai lần chạy song song (khác id) đều xong và chữ tới
   đúng id, cùng id thì busy, Dừng và renderer mất dừng CLI, Windows không có CLI nào, log không chứa prompt hay câu trả lời. */

const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'tawny-cli-main-')));
const userData = path.join(root, 'userData'); mkdirSync(userData);
const temp = path.join(root, 'temp'); mkdirSync(temp);
const bin = path.join(root, 'bin'); mkdirSync(bin);
const FAKE = path.resolve(import.meta.dirname, '../e2e/electron/fake-claude-llm.mjs');
const LOG = path.join(root, 'fake.log');
const MODE = path.join(root, 'mode');
// Chế độ của CLI giả đọc từ file lúc chạy, để mỗi test đổi được mà không phải dò lại
writeFileSync(path.join(bin, 'claude'), `#!/bin/sh\nFAKE_LLM_MODE="$(cat '${MODE}' 2>/dev/null)" FAKE_LLM_LOG='${LOG}' exec '${process.execPath}' '${FAKE}' "$@"\n`);
chmodSync(path.join(bin, 'claude'), 0o755);
const setMode = (m: string) => writeFileSync(MODE, m);
process.env.TAWNY_AGENT_PATH = bin;

const h = vi.hoisted(() => ({ handlers: new Map<string, (...a: any[]) => any>(), appOn: new Map<string, (...a: any[]) => void>() }));
vi.mock('electron', () => ({
  app: { isPackaged: false, getPath: (k: string) => (k === 'temp' ? temp : userData), on: (ev: string, f: any) => h.appOn.set(ev, f) },
  ipcMain: { handle: (ch: string, f: any) => h.handlers.set(ch, f), on: vi.fn() },
  BrowserWindow: { fromWebContents: () => null },
  dialog: { showMessageBox: vi.fn(), showOpenDialog: vi.fn() },
  shell: { showItemInFolder: vi.fn() },
}));
const agents = await import('../../electron/agents');
agents.setupAgents(url => url.startsWith('app://'));
afterAll(() => { rmSync(root, { recursive: true, force: true }); delete process.env.TAWNY_AGENT_PATH; });

const sent: { sender: number; id: number; text: string }[] = [];
const ev = (url = 'app://tawny/index.html', sender = 1) => ({ senderFrame: { url }, sender: { id: sender, isDestroyed: () => false, send: (ch: string, id: number, text: string) => { if (ch === 'tawny:cli-llm-out') sent.push({ sender, id, text }); } } });
const call = (op: string, ...args: unknown[]) => h.handlers.get('tawny:cli-llm')!(ev(), op, ...args);
const req = (content = 'Câu hỏi về cuộc họp', model = '') => ({ provider: 'claude-cli', model, messages: [{ role: 'system', content: 'Ngữ cảnh: lời thoại bí mật' }, { role: 'user', content }] });
const runs = () => (existsSync(LOG) ? readFileSync(LOG, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)).filter(l => l.args) : []);
const textOf = (id: number) => sent.filter(s => s.id === id).map(s => s.text).join('');

beforeEach(() => { sent.length = 0; setMode(''); rmSync(LOG, { force: true }); });

describe('tawny:cli-llm', () => {
  it('chỉ trang app gọi được', async () => {
    await expect(h.handlers.get('tawny:cli-llm')!(ev('https://evil.example/'), 'run', 1, req())).rejects.toThrow('Not allowed');
  });
  it('list: Claude Code và Codex, kèm kết quả dò và lệnh đăng nhập; Codex không có trên PATH thì found null', async () => {
    const l = await call('list');
    expect(l).toEqual([
      { id: 'claude-cli', found: { path: path.join(bin, 'claude'), version: '2.1.341 (Claude Code)' }, models: ['default', 'sonnet', 'opus', 'haiku'], login: 'claude auth login' },
      { id: 'codex-cli', found: null, models: ['default'], login: 'codex login' },
    ]);
  });
  it('run: câu trả lời đủ, chữ tới dần đúng id; prompt qua stdin, không có trong argv; thư mục tạm bị xoá', async () => {
    const r = await call('run', 7, req());
    expect(r).toEqual({ ok: true, text: 'Fake answer: Câu hỏi về cuộc họp' });
    expect(textOf(7)).toBe('Fake answer: Câu hỏi về cuộc họp');
    const [run] = runs();
    expect(run.prompt).toContain('lời thoại bí mật');
    expect(JSON.stringify(run.args)).not.toContain('bí mật');
    expect(run.cwdEntries).toEqual([]);
    expect(readdirSync(temp)).toEqual([]);
  });
  it('hai lần chạy song song cùng CLI (so sánh 2 model, Hỏi đáp trong lúc tóm tắt): khác id thì đều xong, chữ không lẫn', async () => {
    const [a, b] = await Promise.all([call('run', 11, req('Một', 'sonnet')), call('run', 12, req('Hai', 'haiku'))]);
    expect(a).toEqual({ ok: true, text: 'Fake answer: Một' });
    expect(b).toEqual({ ok: true, text: 'Fake answer: Hai' });
    expect(textOf(11)).toBe('Fake answer: Một'); expect(textOf(12)).toBe('Fake answer: Hai');
    expect(runs().map(r => r.args.slice(-1)[0]).sort()).toEqual(['haiku', 'sonnet']);
  });
  it('cùng id đang chạy: busy, không chạy CLI lần hai', async () => {
    setMode('stubborn');
    const p = call('run', 20, req());
    await vi.waitFor(() => expect(runs()).toHaveLength(1), { timeout: 5000 });
    expect(await call('run', 20, req())).toEqual({ ok: false, kind: 'busy' });
    await call('stop', 20);
    expect(await p).toEqual({ ok: false, kind: 'stopped' });
    expect(runs()).toHaveLength(1);
  }, 15000);
  it('model lạ, CLI chưa mở, Codex không có trên PATH: không chạy CLI', async () => {
    expect(await call('run', 30, req('x', '--dangerously-skip-permissions'))).toEqual({ ok: false, kind: 'model' });
    expect(await call('run', 31, { ...req(), provider: 'gemini-cli' })).toEqual({ ok: false, kind: 'unsupported' });
    expect(await call('run', 33, { ...req(), provider: 'codex-cli' })).toEqual({ ok: false, kind: 'missing' });
    expect(await call('run', 32, { provider: 'claude-cli', model: '', messages: 'x' })).toEqual({ ok: false, kind: 'error' });
    expect(await call('run', 'abc', req())).toEqual({ ok: false, kind: 'error' });
    expect(runs()).toEqual([]);
  });
  it('chưa đăng nhập: auth kèm chữ lỗi của CLI', async () => {
    setMode('auth');
    expect(await call('run', 40, req())).toEqual({ ok: false, kind: 'auth', detail: expect.stringContaining('Not logged in') });
  });
  it('renderer mất: CLI của renderer đó dừng', async () => {
    setMode('stubborn');
    const p = call('run', 50, req());
    await vi.waitFor(() => expect(runs()).toHaveLength(1), { timeout: 5000 });
    h.appOn.get('render-process-gone')!({}, { id: 1 });
    expect(await p).toEqual({ ok: false, kind: 'stopped' });
  }, 15000);
  it('log chỉ có loại kết quả, không có prompt hay câu trả lời', async () => {
    await call('run', 60, req('Câu hỏi riêng tư'));
    const log = readFileSync(path.join(userData, 'logs', 'agent.log'), 'utf8');
    expect(log).toMatch(/llm start claude-cli/); expect(log).toMatch(/llm end claude-cli: ok/);
    expect(log).not.toMatch(/riêng tư|bí mật|Fake answer/);
  });
  it('Windows: không có CLI nào, run báo unsupported', async () => {
    const real = process.platform;
    Object.defineProperty(process, 'platform', { value: 'win32' });
    try {
      expect(await call('list')).toEqual([]);
      expect(await call('run', 70, req())).toEqual({ ok: false, kind: 'unsupported' });
    } finally { Object.defineProperty(process, 'platform', { value: real }); }
    expect(runs()).toEqual([]);
  });
});
