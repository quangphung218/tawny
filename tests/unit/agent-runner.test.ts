// @vitest-environment node
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir, userInfo } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  agentText, baseEnv, BUILTIN_AGENTS, buildArgs, commandOk, diffSnapshots, findOnPath, loginArgv, loginPath, MAX_ARG_BYTES, posixShell, readVersion,
  snapshot, splitTemplate, startAgent, type RunEnd,
} from '../../electron/agent-runner';

/* Agent CLI trên máy (#55): phần không cần Electron của electron/agent-runner.ts, chạy với tiến trình con thật
   (tests/e2e/electron/fake-agent.mjs) và shell thật (/bin/zsh, /bin/bash). */

const FAKE = path.resolve(import.meta.dirname, '../e2e/electron/fake-agent.mjs');
const tmp = mkdtempSync(path.join(tmpdir(), 'tawny-agent-unit-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
let n = 0;
const dir = () => { const d = path.join(tmp, `d${++n}`); mkdirSync(d, { recursive: true }); return d; };
/** Script sh tên `name` gọi fake-agent.mjs với mode cho trước */
function fakeCli(binDir: string, name: string, mode = '', log = '') {
  const f = path.join(binDir, name);
  writeFileSync(f, `#!/bin/sh\nFAKE_AGENT_MODE='${mode}' FAKE_AGENT_LOG='${log}' exec '${process.execPath}' '${FAKE}' "$@"\n`);
  chmodSync(f, 0o755);
  return f;
}
const env = { PATH: '/usr/bin:/bin', HOME: tmp };
const collect = () => { const o = { out: '', err: '' }; return { o, onOut: (t: string, s: 'out' | 'err') => { o[s] += t; } }; };

describe('splitTemplate: tách lệnh mẫu như shell, không qua shell', () => {
  it.each([
    ['claude -p {prompt} --output-format stream-json', ['claude', '-p', '{prompt}', '--output-format', 'stream-json']],
    ['  codex   exec {prompt} ', ['codex', 'exec', '{prompt}']],
    [`a 'b c' "d e" f\\ g`, ['a', 'b c', 'd e', 'f g']],
    [`a "x\\"y" 'it''s'`, ['a', 'x"y', 'its']],
    [`a '' ""`, ['a', '', '']],
    [`a '$HOME' $(rm -rf /) ~ *`, ['a', '$HOME', '$(rm', '-rf', '/)', '~', '*']],
  ])('%s', (tpl, want) => { expect(splitTemplate(tpl)).toEqual(want); });
  it('nháy chưa đóng: null', () => { expect(splitTemplate(`a 'b`)).toBeNull(); expect(splitTemplate('a "b')).toBeNull(); });
});

describe('buildArgs', () => {
  it('{prompt} thành đúng một tham số, nguyên văn (nháy, $, xuống dòng); {cwd} thay bằng thư mục', () => {
    const p = `He said "hi" & $(whoami)\n'line 2'`;
    expect(buildArgs('claude -p {prompt} --dir={cwd}', p, '/w')).toEqual({ ok: true, cmd: 'claude', args: ['-p', p, '--dir=/w'], stdin: null });
  });
  it('mẫu không có {prompt}: prompt đi vào stdin', () => {
    expect(buildArgs('my-agent --stdin', 'hello', '/w')).toEqual({ ok: true, cmd: 'my-agent', args: ['--stdin'], stdin: 'hello' });
  });
  it('prompt quá dài cho một tham số (Linux 128 KB): too-long; qua stdin thì được', () => {
    const big = 'x'.repeat(MAX_ARG_BYTES + 1);
    expect(buildArgs('claude -p {prompt}', big, '/w')).toEqual({ ok: false, kind: 'too-long' });
    expect(buildArgs('my-agent', big, '/w')).toMatchObject({ ok: true, stdin: big });
  });
  it('lệnh hỏng: template', () => {
    for (const tpl of ['', '   ', `a 'b`, './rel/agent {prompt}', 'sh;rm {prompt}', '{prompt}']) expect(buildArgs(tpl, 'p', '/w'), tpl).toEqual({ ok: false, kind: 'template' });
  });
  it('mẫu có sẵn chạy được ở thư mục thường: Codex kèm --skip-git-repo-check, Gemini kèm biến trust; không cờ bỏ qua quyền', () => {
    const tpl = (id: string) => BUILTIN_AGENTS.find(a => a.id === id)!;
    // codex exec từ chối chạy ngoài git repo nếu thiếu cờ này
    expect(buildArgs(tpl('codex').template, 'p', '/w')).toEqual({ ok: true, cmd: 'codex', args: ['exec', '--skip-git-repo-check', 'p'], stdin: null });
    // Gemini ≥ 0.40 thoát lỗi ở thư mục chưa trust; --skip-trust làm bản < 0.40 báo tham số lạ nên đi qua biến môi trường
    expect(buildArgs(tpl('gemini').template, 'p', '/w')).toEqual({ ok: true, cmd: 'gemini', args: ['-p', 'p'], stdin: null });
    expect(tpl('gemini').env).toEqual({ GEMINI_CLI_TRUST_WORKSPACE: 'true' });
    for (const a of BUILTIN_AGENTS) {
      expect(a.template, a.id).not.toMatch(/dangerously|bypass|full-auto|yolo|--yes|approval-mode|--sandbox|skip-trust/);
      if (a.id !== 'gemini') expect(a.env, a.id).toBeUndefined();
    }
  });
  it('commandOk: tên trần hoặc đường dẫn tuyệt đối', () => {
    expect(commandOk('claude')).toBe(true); expect(commandOk('/opt/x/claude')).toBe(true);
    expect(commandOk('../claude')).toBe(false); expect(commandOk('a b')).toBe(false); expect(commandOk('a;b')).toBe(false);
  });
});

describe('findOnPath', () => {
  const bin = dir(); const cli = fakeCli(bin, 'claude');
  writeFileSync(path.join(bin, 'notexec'), 'x'); mkdirSync(path.join(bin, 'adir'));
  it('tìm theo thứ tự thư mục, bỏ file không chạy được và thư mục', () => {
    expect(findOnPath('claude', ['/khong-co', bin])).toBe(cli);
    expect(findOnPath('notexec', [bin])).toBeNull();
    expect(findOnPath('adir', [bin])).toBeNull();
    expect(findOnPath('codex', [bin])).toBeNull();
  });
  it('bỏ thư mục tương đối trong PATH (".", "", đường dẫn tương đối tới thư mục có CLI)', () => {
    expect(findOnPath('claude', ['.', '', path.relative(process.cwd(), bin)])).toBeNull();
  });
  it('đường dẫn tuyệt đối: chỉ kiểm chạy được', () => { expect(findOnPath(cli, [])).toBe(cli); expect(findOnPath(path.join(bin, 'notexec'), [])).toBeNull(); });
});

describe('login shell', () => {
  it('shell không POSIX (fish, nu) hay không có: dùng /bin/zsh, không có thì /bin/sh', () => {
    const has = (f: string) => ['/bin/zsh', '/usr/local/bin/fish', '/bin/bash'].includes(f);
    expect(posixShell('/usr/local/bin/fish', has)).toBe('/bin/zsh');
    expect(posixShell('/bin/bash', has)).toBe('/bin/bash');
    expect(posixShell(null, has)).toBe('/bin/zsh');
    expect(posixShell('bash', has)).toBe('/bin/zsh');
    expect(posixShell('/bin/bash', () => false)).toBe('/bin/sh');
  });
  it('loginArgv: tham số đi qua "$@", không ghép chuỗi', () => {
    expect(loginArgv('/bin/zsh', '/x/claude', ['-p', 'a b'])).toEqual(['/bin/zsh', ['-lc', 'exec "$0" "$@"', '/x/claude', '-p', 'a b']]);
  });
  it('baseEnv chỉ gồm biến tối thiểu', () => {
    expect(Object.keys(baseEnv({ username: 'u', homedir: '/h' }, '/bin/zsh')).sort()).toEqual(['HOME', 'LANG', 'LOGNAME', 'NO_COLOR', 'SHELL', 'TERM', 'USER']);
  });

  // Shell thật: PATH chỉ đặt trong hồ sơ đăng nhập của HOME tạm được thấy; prompt khó đi nguyên văn
  for (const [sh, profile] of [['/bin/zsh', '.zprofile'], ['/bin/bash', '.bash_profile']] as const) {
    it.skipIf(!existsSync(sh))(`${sh}: PATH từ ${profile}, tham số nguyên văn`, async () => {
      const home = dir(); const bin = dir(); const log = path.join(home, 'log.jsonl');
      const cli = fakeCli(bin, 'claude', 'plain', log);
      writeFileSync(path.join(home, profile), `echo "chào từ hồ sơ"\nexport PATH="${bin}:$PATH"\n`);
      const e = baseEnv({ username: userInfo().username, homedir: home }, sh);
      const dirs = await loginPath(sh, e);
      expect(dirs).toContain(bin);
      expect(findOnPath('claude', dirs)).toBe(cli);
      const prompt = `He said "hi" & $(echo pwned) \`id\` $HOME\n'line 2' \\ end`;
      const { o, onOut } = collect();
      const end = await startAgent({ argv: loginArgv(sh, cli, ['-p', prompt]), cwd: home, env: e, stdin: null, onOut }).done;
      expect(end.code).toBe(0);
      expect(JSON.parse(readFileSync(log, 'utf8').trim()).args).toEqual(['-p', prompt]);
      expect(o.out).toContain('plain answer: He said "hi" & $(echo pwned)');
      expect(await readVersion(loginArgv(sh, cli, ['--version']), e)).toBe('1.2.3 (Fake Agent)');
    });
  }
  it('shell không chạy được: PATH rỗng, không ném', async () => { expect(await loginPath('/khong-co/sh', {})).toEqual([]); });
});

describe('snapshot và diffSnapshots', () => {
  it('thêm, sửa, xoá; bỏ .git và node_modules', async () => {
    const d = dir();
    writeFileSync(path.join(d, 'a.md'), 'a'); writeFileSync(path.join(d, 'b.md'), 'b'); writeFileSync(path.join(d, 'gone.md'), 'g');
    mkdirSync(path.join(d, '.git')); mkdirSync(path.join(d, 'node_modules')); mkdirSync(path.join(d, 'sub'));
    const before = await snapshot(d);
    writeFileSync(path.join(d, 'a.md'), 'a changed');
    rmSync(path.join(d, 'gone.md'));
    writeFileSync(path.join(d, 'sub', 'new.md'), 'n');
    writeFileSync(path.join(d, '.git', 'index'), 'x'); writeFileSync(path.join(d, 'node_modules', 'x.js'), 'x');
    const r = diffSnapshots(before, await snapshot(d));
    expect(r).toEqual({ complete: true, changed: [{ path: 'a.md', kind: 'modified' }, { path: 'gone.md', kind: 'deleted' }, { path: path.join('sub', 'new.md'), kind: 'added' }] });
  });
  it('chạm giới hạn mục: complete=false, không báo file "đã xoá" giả', async () => {
    const d = dir();
    for (let i = 0; i < 30; i++) writeFileSync(path.join(d, `f${String(i).padStart(2, '0')}.txt`), 'x');
    const full = await snapshot(d); const part = await snapshot(d, { limit: 10 });
    expect(full.complete).toBe(true); expect(part.complete).toBe(false);
    const r = diffSnapshots(full, part);
    expect(r.complete).toBe(false);
    expect(r.changed.filter(c => c.kind === 'deleted')).toEqual([]);
  });
  it('quá độ sâu: complete=false', async () => {
    const d = dir(); mkdirSync(path.join(d, 'a/b/c'), { recursive: true }); writeFileSync(path.join(d, 'a/b/c/x'), 'x');
    expect((await snapshot(d, { depth: 1 })).complete).toBe(false);
  });
  it('quá max mục: cắt danh sách, complete=false', () => {
    const files = new Map(Array.from({ length: 5 }, (_, i) => [`f${i}`, '1:1'] as [string, string]));
    const r = diffSnapshots({ files: new Map(), complete: true }, { files, complete: true }, 3);
    expect(r.changed).toHaveLength(3); expect(r.complete).toBe(false);
  });
});

describe('agentText: đọc stream-json của Claude Code', () => {
  it('chữ của assistant, kết quả cuối riêng, dòng JSON khác bỏ, chữ thường giữ', () => {
    expect(agentText(JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'Hi' }, { type: 'tool_use' }] } }))).toEqual({ text: 'Hi' });
    expect(agentText(JSON.stringify({ type: 'result', result: 'Final' }))).toEqual({ text: '', result: 'Final' });
    expect(agentText(JSON.stringify({ type: 'system', subtype: 'init' }))).toEqual({ text: '' });
    expect(agentText('plain line')).toEqual({ text: 'plain line' });
    expect(agentText('{not json')).toEqual({ text: '{not json' });
    expect(agentText('{"a":1}')).toEqual({ text: '{"a":1}' });
  });
});

describe('startAgent: chạy, dừng, quá giờ', () => {
  it('output tới dần, mã thoát 0', async () => {
    const bin = dir(); const cli = fakeCli(bin, 'claude'); const cwd = dir();
    const { o, onOut } = collect();
    const end = await startAgent({ argv: [cli, ['-p', 'Plan the launch']], cwd, env, stdin: null, onOut }).done;
    expect(end).toEqual({ code: 0, signal: null });
    expect(o.out).toContain('"result":"Done: wrote agent-note.md with the draft."');
    expect(readFileSync(path.join(cwd, 'agent-note.md'), 'utf8')).toContain('Plan the launch');
  });
  it('prompt qua stdin khi mẫu không có {prompt}', async () => {
    const bin = dir(); const cli = fakeCli(bin, 'agent', 'plain');
    const { o, onOut } = collect();
    await startAgent({ argv: [cli, []], cwd: dir(), env, stdin: 'from stdin\nmore', onOut }).done;
    expect(o.out).toContain('plain answer: from stdin');
  });
  it('mã thoát khác 0: giữ output dở và stderr', async () => {
    const bin = dir(); const cli = fakeCli(bin, 'agent', 'fail');
    const { o, onOut } = collect();
    const end = await startAgent({ argv: [cli, ['x']], cwd: dir(), env, stdin: null, onOut }).done;
    expect(end.code).toBe(3); expect(end.kind).toBeUndefined();
    expect(o.out).toContain('partial answer'); expect(o.err).toContain('something went wrong');
  });
  it('Dừng: SIGINT tới agent, kind stopped, output tới lúc dừng còn', async () => {
    const bin = dir(); const cli = fakeCli(bin, 'agent', 'slow');
    const { o, onOut } = collect();
    const h = startAgent({ argv: [cli, ['x']], cwd: dir(), env, stdin: null, onOut });
    for (let i = 0; i < 100 && !o.out.includes('step 2'); i++) await new Promise(r => setTimeout(r, 50));
    h.stop();
    const end = await h.done;
    expect(end.kind).toBe('stopped');
    expect(end.code).toBe(130);
    expect(o.out).toMatch(/step 1[\s\S]*interrupted/);
  });
  it('agent bỏ qua SIGINT: SIGKILL sau killAfterMs', async () => {
    const bin = dir(); const cli = fakeCli(bin, 'agent', 'stubborn');
    const sent: string[] = []; let seen = '';
    const h = startAgent({ argv: [cli, ['x']], cwd: dir(), env, stdin: null, onOut: t => { seen += t; }, killAfterMs: 300,
      kill: (pid, sig) => { sent.push(sig); try { process.kill(-pid, sig); } catch { /* đã thoát */ } } });
    // Chờ agent in dòng đầu: đã đăng ký bỏ qua SIGINT
    for (let i = 0; i < 100 && !seen.includes('step 1'); i++) await new Promise(r => setTimeout(r, 50));
    h.stop(); h.stop();
    const end = await h.done;
    expect(sent).toEqual(['SIGINT', 'SIGKILL']);
    expect(end).toMatchObject({ kind: 'stopped', signal: 'SIGKILL' });
  });
  it('quá giờ: dừng như bấm Dừng, kind timeout', async () => {
    const bin = dir(); const cli = fakeCli(bin, 'agent', 'slow');
    const end = await startAgent({ argv: [cli, ['x']], cwd: dir(), env, stdin: null, onOut: () => {}, timeoutMs: 500 }).done;
    expect(end.kind).toBe('timeout');
  });
  it('Dừng cả tiến trình con của agent (nhóm tiến trình)', async () => {
    const d = dir(); const pidFile = path.join(d, 'child.pid');
    const script = path.join(d, 'parent.sh');
    writeFileSync(script, `#!/bin/sh\nsleep 30 &\necho $! > '${pidFile}.tmp' && mv '${pidFile}.tmp' '${pidFile}'\nwait\n`); chmodSync(script, 0o755);
    const h = startAgent({ argv: [script, []], cwd: d, env, stdin: null, onOut: () => {}, killAfterMs: 500 });
    for (let i = 0; i < 200 && !existsSync(pidFile); i++) await new Promise(r => setTimeout(r, 50));
    const child = Number(readFileSync(pidFile, 'utf8'));
    h.stop(); await h.done;
    await new Promise(r => setTimeout(r, 200));
    expect(() => process.kill(child, 0)).toThrow();
  });
  it('#213: tiến trình cháu bỏ qua SIGINT, không giữ pipe: agent thoát trước, cháu vẫn bị SIGKILL sau killAfterMs (≤ 5 s)', async () => {
    // Cháu ghi PID sau khi đã trap SIGINT: có PID là chắc chắn nó bỏ qua SIGINT. Đẩy stdio sang /dev/null nên 'close' tới ngay khi sh thoát
    const d = dir(); const pidFile = path.join(d, 'child.pid');
    const script = path.join(d, 'parent.sh');
    writeFileSync(script, `#!/bin/sh\nsh -c 'trap "" INT; echo $$ > "$0.tmp" && mv "$0.tmp" "$0"; exec sleep 30' '${pidFile}' </dev/null >/dev/null 2>&1 &\nwait\n`); chmodSync(script, 0o755);
    const t0 = Date.now();
    // killAfterMs 1500: sh thoát ngay khi nhận SIGINT nên 'close' chắc chắn tới trước hẹn SIGKILL (máy tải cao vẫn vậy)
    const h = startAgent({ argv: [script, []], cwd: d, env, stdin: null, onOut: () => {}, killAfterMs: 1500 });
    for (let i = 0; i < 200 && !existsSync(pidFile); i++) await new Promise(r => setTimeout(r, 50));
    const child = Number(readFileSync(pidFile, 'utf8'));
    const stopAt = Date.now(); h.stop(); await h.done;
    // Lúc 'close' tới, cháu vẫn còn (chưa tới hẹn SIGKILL): đúng ca cần chốt
    expect(() => process.kill(child, 0)).not.toThrow();
    for (let i = 0; i < 40; i++) { try { process.kill(child, 0); } catch { break; } await new Promise(r => setTimeout(r, 100)); }
    expect(() => process.kill(child, 0)).toThrow();
    expect(Date.now() - stopAt).toBeLessThan(5000);
    expect(Date.now() - t0).toBeLessThan(15000);
  });
  it('lệnh không còn (bị gỡ sau lần dò): kind missing', async () => {
    const end: RunEnd = await startAgent({ argv: [path.join(tmp, 'khong-co'), []], cwd: tmp, env, stdin: null, onOut: () => {} }).done;
    expect(end.kind).toBe('missing');
  });
  it('thư mục làm việc không còn: kind missing hay error, không ném', async () => {
    const bin = dir(); const cli = fakeCli(bin, 'agent');
    const end = await startAgent({ argv: [cli, []], cwd: path.join(tmp, 'khong-co-dir'), env, stdin: null, onOut: () => {} }).done;
    expect(['missing', 'error']).toContain(end.kind);
  });
});
