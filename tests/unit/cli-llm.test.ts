import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  CLAUDE_ARGS, claudeParser, classifyFail, CLI_DEFAULT_MODEL, CLI_LLMS, cliDef, cliModelOk, cliPrompt, codexParser, parseMessages, runCliLlm, type CliLlmDef,
} from '../../electron/cli-llm';
import type { RunEnd, RunHandle } from '../../electron/agent-runner';

/* CLI agent làm model tóm tắt (#213): phần không cần Electron của electron/cli-llm.ts. Cờ từng CLI, phân tích output, và chạy thật
   với Claude Code giả (tests/e2e/electron/fake-claude-llm.mjs): prompt chỉ qua stdin, thư mục tạm rỗng rồi bị xoá, Huỷ ≤ 5 s cả
   tiến trình cháu, quá giờ. */

const FAKE = path.resolve(import.meta.dirname, '../e2e/electron/fake-claude-llm.mjs');
const tmp = mkdtempSync(path.join(tmpdir(), 'tawny-cli-llm-unit-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
let n = 0;
const dir = () => { const d = path.join(tmp, `d${++n}`); mkdirSync(d, { recursive: true }); return d; };
const claude = CLI_LLMS.find(d => d.id === 'claude-cli')!;
const codex = CLI_LLMS.find(d => d.id === 'codex-cli')!;
const end = (o: Partial<RunEnd> = {}): RunEnd => ({ code: 0, signal: null, ...o });

describe('cờ dòng lệnh', () => {
  it('Claude Code: không tool, safe mode, không MCP, không hook, không lưu phiên, stream-json; prompt không có trong argv', () => {
    const a = claude.args(CLI_DEFAULT_MODEL, '/x/out.txt');
    expect(a).toEqual(CLAUDE_ARGS);
    expect(a.slice(0, 1)).toEqual(['-p']);
    expect(a[a.indexOf('--tools') + 1]).toBe('');
    for (const f of ['--safe-mode', '--strict-mcp-config', '--no-session-persistence', '--include-partial-messages']) expect(a).toContain(f);
    expect(a[a.indexOf('--permission-mode') + 1]).toBe('dontAsk');
    expect(a[a.indexOf('--output-format') + 1]).toBe('stream-json');
    expect(JSON.parse(a[a.indexOf('--settings') + 1])).toEqual({ disableAllHooks: true });
    // Cờ cho phép tool hay bỏ qua quyền không bao giờ có
    expect(a.join(' ')).not.toMatch(/dangerously|bypassPermissions|acceptEdits|--allowedTools|--add-dir|--mcp-config/);
    expect(a).not.toContain('--model');
  });
  it('Claude Code: model đã chọn thành --model <tên>, "default" và rỗng thì không có cờ model', () => {
    expect(claude.args('opus', '').slice(-2)).toEqual(['--model', 'opus']);
    expect(claude.args('', '')).not.toContain('--model');
  });
  it('Codex (chưa bật): sandbox read-only, tắt shell, câu trả lời ra file ngoài thư mục làm việc, prompt từ stdin (-)', () => {
    const a = codex.args('gpt-x', '/root/last-message.txt');
    expect(a[0]).toBe('exec'); expect(a.at(-1)).toBe('-');
    expect(a[a.indexOf('-s') + 1]).toBe('read-only');
    for (const f of ['shell_tool', 'unified_exec', 'apps']) expect(a[a.indexOf(f) - 1]).toBe('--disable');
    expect(a[a.indexOf('-o') + 1]).toBe('/root/last-message.txt');
    expect(a.slice(-3, -1)).toEqual(['-m', 'gpt-x']);
    expect(a.join(' ')).not.toMatch(/dangerously|danger-full-access|workspace-write|--approve-for-me/);
  });
  it('chỉ Claude Code mở cho người dùng; Codex chưa chứng minh được không tool nên cliDef trả null', () => {
    expect(cliDef('claude-cli')).toBe(claude);
    expect(cliDef('codex-cli')).toBeNull();
    expect(cliDef('gemini-cli')).toBeNull();
    expect(cliDef(undefined)).toBeNull();
  });
});

describe('cliModelOk: tên model không thành cờ CLI', () => {
  it.each(['', 'default', 'sonnet', 'claude-opus-5-5', 'gpt-5.1:mini', 'a_b'])('nhận %j', m => { expect(cliModelOk(m)).toBe(true); });
  it.each(['-x', '--model', '--dangerously-skip-permissions', 'a b', 'a;b', 'a\nb', '$(id)', 'mô-hình', 'x'.repeat(65), 'a/b', 'a=b'])('từ chối %j', m => { expect(cliModelOk(m)).toBe(false); });
  it('không phải chuỗi: từ chối', () => { expect(cliModelOk(undefined)).toBe(false); expect(cliModelOk(1)).toBe(false); });
});

describe('cliPrompt, parseMessages', () => {
  it('system trước, một lượt user giữ nguyên văn', () => {
    expect(cliPrompt([{ role: 'system', content: 'S' }, { role: 'user', content: 'U' }])).toBe('S\n\nU');
  });
  it('nhiều lượt (hỏi đáp có lịch sử, lượt viết lại JSON): ghi vai từng lượt', () => {
    const p = cliPrompt([{ role: 'system', content: 'S' }, { role: 'user', content: 'Q1' }, { role: 'assistant', content: 'A1' }, { role: 'user', content: 'Q2' }]);
    expect(p).toBe('S\n\nUser:\nQ1\n\nAssistant:\nA1\n\nUser:\nQ2');
  });
  it('parseMessages: sai dạng thì null', () => {
    expect(parseMessages([{ role: 'user', content: 'x' }])).toEqual([{ role: 'user', content: 'x' }]);
    expect(parseMessages([])).toBeNull();
    expect(parseMessages([{ role: 'tool', content: 'x' }])).toBeNull();
    expect(parseMessages([{ role: 'user', content: 1 }])).toBeNull();
    expect(parseMessages('x')).toBeNull();
  });
});

describe('claudeParser', () => {
  const feed = (lines: string[], e = end(), stderr = '') => { const pieces: string[] = []; const p = claudeParser(t => pieces.push(t)); lines.forEach(l => p.line(l)); return { pieces, r: p.finish(e, null, stderr) }; };
  const delta = (text: string) => JSON.stringify({ type: 'stream_event', event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } } });
  it('chữ stream chỉ từ delta (tin assistant lặp lại bị bỏ qua), kết quả từ dòng result; dòng không phải JSON không làm hỏng', () => {
    const { pieces, r } = feed(['orca-agent-view: hooks module not loaded', '{"type":"system","subtype":"init","tools":[]}', delta('Hello '), delta('world'),
      JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'Hello world' }] } }), '{not json', JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: 'Hello world' })],
    end(), 'warning: something on stderr');
    expect(pieces).toEqual(['Hello ', 'world']);
    expect(r).toEqual({ ok: true, text: 'Hello world' });
  });
  it('chưa đăng nhập (result is_error): auth, chữ lỗi vào detail', () => {
    const { r } = feed([JSON.stringify({ type: 'result', subtype: 'success', is_error: true, result: 'Not logged in · Please run /login' })], end({ code: 1 }));
    expect(r).toMatchObject({ ok: false, kind: 'auth', detail: expect.stringContaining('Not logged in') });
  });
  it('result rỗng: empty', () => { expect(feed([JSON.stringify({ type: 'result', subtype: 'success', result: '  ' })]).r).toEqual({ ok: false, kind: 'empty' }); });
  it('thoát 0 mà không có gì: empty; có chữ stream mà không có result: error', () => {
    expect(feed([]).r).toEqual({ ok: false, kind: 'empty' });
    expect(feed([delta('half')]).r).toMatchObject({ ok: false, kind: 'error' });
  });
  it('cờ không còn (CLI quá cũ): version', () => {
    expect(feed([], end({ code: 1 }), "error: unknown option '--safe-mode'").r).toMatchObject({ ok: false, kind: 'version' });
  });
  it('subtype lỗi khác (error_max_turns…): error kèm detail, không phải ok', () => {
    expect(feed([JSON.stringify({ type: 'result', subtype: 'error_during_execution', is_error: false, result: 'boom' })], end({ code: 1 })).r).toMatchObject({ ok: false, kind: 'error', detail: expect.stringContaining('boom') });
  });
  it('bị dừng hay quá giờ: stopped/timeout dù đã có result', () => {
    const res = JSON.stringify({ type: 'result', subtype: 'success', result: 'x' });
    expect(feed([res], end({ kind: 'stopped' })).r).toEqual({ ok: false, kind: 'stopped' });
    expect(feed([res], end({ kind: 'timeout' })).r).toMatchObject({ ok: false, kind: 'timeout' });
  });
});

describe('classifyFail, codexParser', () => {
  it('chữ "login" của hồ sơ login shell không bị hiểu là chưa đăng nhập', () => {
    expect(classifyFail(end({ code: 2 }), 'zsh: last login shell profile loaded\nsegfault')).toMatchObject({ kind: 'error' });
  });
  it.each(['Not logged in · Please run /login', 'Please log out and sign in again.', '401 Unauthorized', 'Invalid API key · Fix external API key', 'OAuth token has expired'])('auth: %s', s => {
    expect(classifyFail(end({ code: 1 }), s)).toMatchObject({ kind: 'auth' });
  });
  it('detail cắt còn phần cuối', () => {
    const r = classifyFail(end({ code: 1 }), 'x'.repeat(5000) + 'TAIL');
    expect('detail' in r && r.detail!.length).toBeLessThan(900);
    expect('detail' in r && r.detail).toMatch(/TAIL$/);
  });
  it('Codex: câu trả lời đọc từ file -o; file rỗng là empty; lỗi đăng nhập ở stderr là auth', () => {
    expect(codexParser().finish(end(), 'Final answer\n', '')).toEqual({ ok: true, text: 'Final answer\n' });
    expect(codexParser().finish(end(), '  ', '')).toEqual({ ok: false, kind: 'empty' });
    expect(codexParser().finish(end({ code: 1 }), null, 'ERROR: Your access token could not be refreshed. Please log out and sign in again.')).toMatchObject({ kind: 'auth' });
    expect(codexParser().finish(end({ code: 1 }), null, 'Error: Unknown feature flag: shell_tool')).toMatchObject({ kind: 'version' });
  });
});

/* ---------- Chạy thật với Claude Code giả ---------- */
function fakeClaude(mode = '', log = '') {
  const bin = dir(); const f = path.join(bin, 'claude');
  writeFileSync(f, `#!/bin/sh\nFAKE_LLM_MODE='${mode}' FAKE_LLM_LOG='${log}' exec '${process.execPath}' '${FAKE}' "$@"\n`);
  chmodSync(f, 0o755);
  return f;
}
const logOf = (f: string) => (existsSync(f) ? readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)) : []);
const env = { PATH: '/usr/bin:/bin', HOME: tmp };
const SECRET = 'Lời thoại bí mật: doanh thu quý 3 là 42 tỷ';
async function runFake(mode: string, extra: Partial<Parameters<typeof runCliLlm>[0]> = {}, def: CliLlmDef = claude) {
  const log = path.join(dir(), 'log.jsonl'); const cli = fakeClaude(mode, log); const tempRoot = dir(); const pieces: string[] = [];
  const r = await runCliLlm({ def, model: '', prompt: `System\n\n${SECRET}`, tempRoot, argv: a => [cli, a], env, onText: p => pieces.push(p), ...extra });
  return { r, log: logOf(log), tempRoot, pieces };
}

describe('runCliLlm với CLI giả', () => {
  it('prompt chỉ qua stdin (không có trong argv); chạy trong thư mục tạm rỗng; thư mục tạm bị xoá sau đó, kể cả file CLI ghi', async () => {
    const { r, log, tempRoot, pieces } = await runFake('');
    expect(r).toMatchObject({ ok: true, text: `Fake answer: ${SECRET}` });
    expect(pieces.join('')).toBe(`Fake answer: ${SECRET}`);
    const run = log[0];
    expect(run.prompt).toBe(`System\n\n${SECRET}`);
    expect(JSON.stringify(run.args)).not.toContain('bí mật');
    expect(run.args).toEqual(CLAUDE_ARGS);
    expect(run.cwdEntries).toEqual([]);
    expect(run.cwd).toMatch(new RegExp(`/${path.basename(tempRoot)}/tawny-cli-[^/]+/work$`));
    expect(existsSync(run.cwd)).toBe(false);
    expect(readdirSync(tempRoot)).toEqual([]);
  });
  it('model đã chọn tới CLI qua --model; model có ký tự lạ thì không chạy CLI', async () => {
    const ok = await runFake('', { model: 'haiku' });
    expect(ok.log[0].args.slice(-2)).toEqual(['--model', 'haiku']);
    const bad = await runFake('', { model: '--dangerously-skip-permissions' });
    expect(bad.r).toEqual({ ok: false, kind: 'model' });
    expect(bad.log).toEqual([]);
  });
  it('chưa đăng nhập: auth; result rỗng: empty; cờ lạ: version', async () => {
    expect((await runFake('auth')).r).toMatchObject({ ok: false, kind: 'auth' });
    expect((await runFake('empty')).r).toMatchObject({ ok: false, kind: 'empty' });
    expect((await runFake('badflag')).r).toMatchObject({ ok: false, kind: 'version' });
  });
  it('Huỷ: CLI và tiến trình cháu đều bỏ qua SIGINT; cả nhóm dừng trong 5 giây, thư mục tạm bị xoá', async () => {
    const log = path.join(dir(), 'log.jsonl'); const cli = fakeClaude('stubborn', log); const tempRoot = dir();
    let h: RunHandle | null = null;
    const p = runCliLlm({ def: claude, model: '', prompt: 'x', tempRoot, argv: a => [cli, a], env, onText: () => {}, onStart: x => { h = x; } });
    let grand = 0;
    for (let i = 0; i < 100 && !grand; i++) { await new Promise(r => setTimeout(r, 50)); grand = logOf(log).find(l => l.grandchild)?.grandchild || 0; }
    expect(grand).toBeGreaterThan(0);
    const t0 = Date.now(); h!.stop();
    const r = await p;
    expect(r).toEqual({ ok: false, kind: 'stopped', cwd: expect.any(String) });
    for (let i = 0; i < 30; i++) { try { process.kill(grand, 0); } catch { break; } await new Promise(res => setTimeout(res, 100)); }
    expect(() => process.kill(grand, 0)).toThrow();
    expect(Date.now() - t0).toBeLessThan(5000);
    expect(readdirSync(tempRoot)).toEqual([]);
  }, 15000);
  it('im lặng quá ngưỡng: timeout', async () => {
    const { r } = await runFake('silent', { idleMs: 400, killAfterMs: 300 });
    expect(r).toMatchObject({ ok: false, kind: 'timeout' });
  });
  it('vẫn in đều nhưng quá trần tổng: timeout', async () => {
    const { r } = await runFake('stubborn', { idleMs: 60_000, maxMs: 600, killAfterMs: 300 });
    expect(r).toMatchObject({ ok: false, kind: 'timeout' });
  }, 15000);
  it('lệnh không còn: missing', async () => {
    const r = await runCliLlm({ def: claude, model: '', prompt: 'x', tempRoot: dir(), argv: a => [path.join(tmp, 'khong-co'), a], env, onText: () => {} });
    expect(r).toMatchObject({ ok: false, kind: 'missing' });
  });
});
