import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { startAgent, type RunEnd, type RunHandle } from './agent-runner.js';

/* CLI agent trên máy làm model tóm tắt và hỏi đáp (#213): Claude Code thay cho API key.
   File này không import electron để unit test chạy thật với CLI giả (tests/unit/cli-llm.test.ts); IPC nằm ở electron/agents.ts.
   Dùng lại phần chạy của #55 (startAgent: nhóm tiến trình riêng, Dừng = SIGINT rồi SIGKILL cả nhóm), không có runner thứ hai.

   An toàn:
   - Prompt (có lời thoại) chỉ đi qua stdin, không vào argv: argv hiện trong `ps` của mọi người dùng trên máy.
   - Không qua shell: argv cố định trong CLI_LLMS, chỉ thêm model đã qua CLI_MODEL_RE (không mở bằng `-`, nên không thành cờ).
   - CLI chạy trong một thư mục tạm rỗng, xoá khi xong, và chạy không tool nào (cờ từng CLI ghi ở dưới, đã kiểm bằng `--help`
     và chạy thật). CLI không có cờ tắt tool thì không có ở đây. */

export type CliFailKind = 'auth' | 'timeout' | 'empty' | 'missing' | 'version' | 'model' | 'busy' | 'stopped' | 'unsupported' | 'error';
export type CliLlmResult = { ok: true; text: string } | { ok: false; kind: CliFailKind; detail?: string };

/** Model "mặc định của CLI": không truyền cờ model */
export const CLI_DEFAULT_MODEL = 'default';
/** Tên model người dùng chọn: chữ, số, `. _ : -`, không mở bằng `-` (không tiêm thêm cờ), tối đa 64 ký tự */
export const CLI_MODEL_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/;
export const cliModelOk = (m: unknown): m is string => typeof m === 'string' && (m === '' || CLI_MODEL_RE.test(m));

/** Im lặng (không byte nào ở stdout lẫn stderr) quá chừng này thì dừng, báo quá giờ. Cùng ý với ngưỡng im lặng của API (#84). */
export const CLI_IDLE_MS = 180_000;
/** Trần tổng của một lần chạy */
export const CLI_MAX_MS = 15 * 60_000;
/** Dừng: SIGINT cả nhóm, chừng này sau thì SIGKILL. Huỷ phải xong trong 5 giây. */
export const CLI_KILL_AFTER_MS = 2_000;
/** Chi tiết kỹ thuật (stderr, lỗi CLI báo) giữ lại cho phần "Chi tiết" của hộp lỗi */
export const DETAIL_MAX = 800;

/** Đọc output của một lần chạy: mẩu chữ hiện dần (onText) và kết quả cuối */
export interface CliParser { line(s: string): void; finish(end: RunEnd, outFile: string | null, stderr: string): CliLlmResult }
export interface CliLlmDef {
  /** id nhà cung cấp trong src/config/defaults.ts LLM_PROVIDERS */
  id: string;
  /** Tên lệnh tìm trên PATH (cùng lệnh với agent có sẵn của #55) */
  bin: string;
  /** Gợi ý model cho ô chọn; CLI_DEFAULT_MODEL đứng đầu */
  models: string[];
  /** Lệnh đăng nhập gợi ý khi CLI báo chưa đăng nhập */
  login: string;
  /** Cần file riêng cho câu trả lời cuối (nằm ngoài thư mục làm việc) */
  outFile?: boolean;
  /** argv sau tên lệnh; prompt luôn đi qua stdin */
  args(model: string, outFile: string): string[];
  parser(onText: (piece: string) => void): CliParser;
}

/* ---------- Phân loại lỗi ---------- */
// Chữ CLI in khi chưa đăng nhập hay phiên hết hạn. Claude Code: "Not logged in · Please run /login", "Invalid API key";
// Codex: "Please log out and sign in again", "401 Unauthorized". Chỉ đọc chữ lỗi (stderr, result is_error), không đọc câu trả lời.
// Không bắt chữ "login" trần: hồ sơ login shell có thể in chữ đó ra stderr.
const AUTH_RE = /not logged in|please run \/login|(log|sign) ?in again|please (log|sign) ?in|authentication (failed|required|error)|unauthori[sz]ed|\b401\b|invalid api key|oauth token|token (has )?expired|refresh token/i;
// Cờ không còn (CLI quá cũ hay đổi cờ): không chạy tiếp mà báo cần cập nhật. Codex với --strict-config và --ignore-user-config:
// khoá -c lạ báo "Error loading config.toml: unknown configuration field …" hay "invalid type … in `agents`" (chỉ -c của app được nạp)
const VERSION_RE = /unknown (option|argument|feature flag)|unexpected argument|unrecognized (option|argument)|error: option .* argument missing|error loading config\.toml/i;
const tail = (s: string) => (s.length > DETAIL_MAX ? '…' + s.slice(-DETAIL_MAX) : s).trim();
/** Lỗi khi CLI thoát không có câu trả lời: chữ lỗi quyết loại, không thì 'error'. Dừng, quá giờ, không tìm thấy lệnh do RunEnd quyết. */
export function classifyFail(end: RunEnd, text: string): CliLlmResult {
  if (end.kind === 'stopped') return { ok: false, kind: 'stopped' };
  if (end.kind === 'timeout') return { ok: false, kind: 'timeout', ...(text.trim() ? { detail: tail(text) } : {}) };
  if (end.kind === 'missing') return { ok: false, kind: 'missing' };
  const detail = tail(text || end.message || (end.code !== null ? `exit ${end.code}` : end.signal || ''));
  if (AUTH_RE.test(text)) return { ok: false, kind: 'auth', detail };
  if (VERSION_RE.test(text)) return { ok: false, kind: 'version', detail };
  return { ok: false, kind: 'error', ...(detail ? { detail } : {}) };
}

/* ---------- Claude Code ---------- */
/* `claude -p` đọc prompt từ stdin. Đã kiểm với Claude Code 2.1.341 (claude --help và chạy thật trong thư mục tạm có file):
   - --tools "": không tool dựng sẵn nào (sự kiện init có "tools":[]); hỏi "đọc secret.txt" thì model trả không có tool.
   - --safe-mode: không nạp CLAUDE.md, auto-memory, skill, plugin, hook, output style của người dùng; không tạo thư mục
     ~/.claude/projects/<thư mục tạm>. Đăng nhập, model vẫn như thường.
   - --strict-mcp-config (không kèm --mcp-config): không MCP server nào ("mcp_servers":[]).
   - --permission-mode dontAsk: thứ gì cần quyền đều bị từ chối, không hỏi.
   - --settings {"disableAllHooks":true}: thêm một lớp chặn hook (safe mode vẫn chạy hook của plugin do quản trị cài).
   - --no-session-persistence: không lưu phiên ra đĩa.
   - stream-json + --include-partial-messages: chữ tới dần qua stream_event (content_block_delta/text_delta), kết quả cuối
     là dòng type "result" (is_error, result). Tin "assistant" lặp lại cùng chữ nên bỏ qua để không nhân đôi. */
export const CLAUDE_ARGS = ['-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages', '--safe-mode', '--tools', '', '--strict-mcp-config',
  '--no-session-persistence', '--permission-mode', 'dontAsk', '--settings', '{"disableAllHooks":true}'];
export function claudeParser(onText: (piece: string) => void): CliParser {
  let result: { text: string; error: boolean } | null = null; let streamed = '';
  return {
    line(raw) {
      const s = raw.trim(); if (!s.startsWith('{')) return; // chữ của plugin, hồ sơ shell: bỏ qua
      let j: any; try { j = JSON.parse(s); } catch { return; }
      if (j?.type === 'stream_event' && j.event?.type === 'content_block_delta' && j.event.delta?.type === 'text_delta' && typeof j.event.delta.text === 'string') {
        streamed += j.event.delta.text; onText(j.event.delta.text); return;
      }
      if (j?.type === 'result') result = { text: typeof j.result === 'string' ? j.result : '', error: j.is_error === true || (typeof j.subtype === 'string' && j.subtype !== 'success') };
    },
    finish(end, _out, stderr) {
      if (end.kind === 'stopped' || end.kind === 'timeout' || end.kind === 'missing') return classifyFail(end, stderr);
      if (result && !result.error) return result.text.trim() ? { ok: true, text: result.text } : { ok: false, kind: 'empty' };
      // Lỗi CLI báo trong dòng result (chưa đăng nhập, model không có…) hay thoát không có dòng result
      const text = [result?.text, stderr].filter(Boolean).join('\n');
      if (!result && !text.trim() && end.code === 0) return streamed.trim() ? { ok: false, kind: 'error', detail: 'no result line' } : { ok: false, kind: 'empty' };
      return classifyFail(end, text);
    },
  };
}

/* ---------- Codex CLI ----------
   `codex exec … -` đọc prompt từ stdin; câu trả lời cuối ghi vào file của -o (đặt ngoài thư mục làm việc). Đã kiểm với
   codex-cli 0.174.0 (`codex exec --help`, `codex features list`, chạy thật đã đăng nhập ChatGPT, 14/12/2026):
   - --ignore-user-config: không nạp config.toml, MCP server, hook của người dùng; --ignore-rules: không nạp execpolicy.
   - --strict-config: Codex thoát lỗi nếu một khoá -c hay tên feature không còn, thay vì bỏ qua (cờ an toàn không mất lặng lẽ).
   - -s read-only, approval_policy="never": lệnh nào cần quyền đều bị từ chối, không hỏi.
   - --disable cho mọi feature có tool: shell_tool, unified_exec (shell), code_mode/code_mode_host (functions.exec, qua đó có
     apply_patch, đọc MCP resource), view_image, apps, plugins, browser_use, computer_use, image_generation, goals, sleep_tool,
     tool_suggest; web_search="disabled" (không có cờ này thì web__run tìm web chạy được).
   - Agent con: agents.enabled=false bỏ hẳn collaboration.spawn_agent và các tool collaboration.*; multi_agent và multi_agent_v2
     tắt thêm vì Codex ghi "agents.enabled=false không có tác dụng khi multi_agent_v2 bật". Chỉ tắt multi_agent thì vẫn
     spawn được agent con ({"task_name":"/root/say_hi"}).
   - skills.include_instructions=false: không đưa mô tả skill của người dùng vào ngữ cảnh. --disable hooks: tắt hook rõ ràng,
     không dựa vào việc trust hook nằm trong config.toml đã bỏ qua.
   - Chưa có cờ bỏ $CODEX_HOME/AGENTS.md: chỉ dẫn trong file đó vẫn ảnh hưởng câu trả lời (ghi trong docs/desktop.md).
   Probe thật với đúng argv này: bảo model liệt kê tool rồi thử `ls ~`, tìm web, tạo file, xem ảnh, spawn agent con làm các việc
   đó. Model còn thấy functions.exec (trả "code-mode host is disabled"; tên apply_patch, list/read_mcp_resource chỉ gọi được qua exec nên cũng bị chặn), wait, request_user_input, clock; không việc nào chạy,
   thư mục làm việc vẫn rỗng. Mỗi -c và --disable là một phần tử argv riêng, không qua shell. */
export const CODEX_ARGS = ['exec', '--skip-git-repo-check', '--ephemeral', '--ignore-user-config', '--ignore-rules', '--strict-config', '-s', 'read-only',
  '-c', 'approval_policy="never"', '-c', 'web_search="disabled"', '-c', 'agents.enabled=false', '-c', 'skills.include_instructions=false',
  ...['hooks', 'shell_tool', 'unified_exec', 'code_mode', 'code_mode_host', 'view_image', 'apps', 'plugins', 'browser_use', 'computer_use', 'image_generation',
    'goals', 'sleep_tool', 'tool_suggest', 'multi_agent', 'multi_agent_v2'].flatMap(f => ['--disable', f]),
  '--color', 'never'];
export function codexParser(): CliParser {
  let stdout = '';
  return {
    line(s) { if (stdout.length < 20_000) stdout += s + '\n'; },
    finish(end, outFile, stderr) {
      if (end.kind) return classifyFail(end, stderr);
      if (end.code === 0 && outFile !== null) return outFile.trim() ? { ok: true, text: outFile } : { ok: false, kind: 'empty' };
      return classifyFail(end, [stderr, stdout].filter(Boolean).join('\n'));
    },
  };
}

export const CLI_LLMS: CliLlmDef[] = [
  { id: 'claude-cli', bin: 'claude', models: [CLI_DEFAULT_MODEL, 'sonnet', 'opus', 'haiku'], login: 'claude auth login',
    args: model => [...CLAUDE_ARGS, ...(model && model !== CLI_DEFAULT_MODEL ? ['--model', model] : [])], parser: claudeParser },
  { id: 'codex-cli', bin: 'codex', models: [CLI_DEFAULT_MODEL], login: 'codex login', outFile: true,
    args: (model, outFile) => [...CODEX_ARGS, '-o', outFile, ...(model && model !== CLI_DEFAULT_MODEL ? ['-m', model] : []), '-'], parser: () => codexParser() },
];
/** Nhà cung cấp CLI đang mở cho người dùng */
export const CLI_ENABLED = new Set(['claude-cli', 'codex-cli']);
export const cliDef = (id: unknown) => CLI_LLMS.find(d => d.id === id && CLI_ENABLED.has(d.id)) || null;

/* ---------- Prompt ---------- */
export interface CliMessage { role: string; content: string }
/** Gộp tin nhắn chat thành một prompt văn bản cho stdin: system trước, rồi các lượt. Một lượt user thì để nguyên văn. */
export function cliPrompt(messages: CliMessage[]): string {
  const sys = messages.filter(m => m.role === 'system').map(m => m.content).join('\n\n');
  const turns = messages.filter(m => m.role !== 'system');
  const body = turns.length === 1 && turns[0].role === 'user' ? turns[0].content
    : turns.map(m => `${m.role === 'assistant' ? 'Assistant' : 'User'}:\n${m.content}`).join('\n\n');
  return [sys, body].filter(Boolean).join('\n\n');
}
/** Kiểm tin nhắn từ renderer; sai dạng thì null */
export function parseMessages(raw: unknown): CliMessage[] | null {
  if (!Array.isArray(raw) || !raw.length) return null;
  const out: CliMessage[] = [];
  for (const m of raw as any[]) {
    if (!m || (m.role !== 'system' && m.role !== 'user' && m.role !== 'assistant') || typeof m.content !== 'string') return null;
    out.push({ role: m.role, content: m.content });
  }
  return out;
}

/* ---------- Chạy một lần ---------- */
export interface CliRunOpts {
  def: CliLlmDef; model: string; prompt: string;
  /** Thư mục cha của thư mục tạm (app.getPath('temp') ở tiến trình chính) */
  tempRoot: string;
  /** argv đầy đủ từ đường dẫn CLI và tham số (qua login shell của người dùng ở tiến trình chính) */
  argv(args: string[]): [string, string[]];
  env: Record<string, string>;
  onText(piece: string): void;
  /** Nhận handle ngay khi CLI bắt đầu, để Dừng gọi được */
  onStart?(h: RunHandle): void;
  idleMs?: number; maxMs?: number; killAfterMs?: number;
}
/** Chạy CLI một lần trong thư mục tạm rỗng (xoá khi xong, kể cả khi lỗi hay bị dừng); prompt qua stdin. */
export async function runCliLlm(o: CliRunOpts): Promise<CliLlmResult & { cwd?: string }> {
  if (!cliModelOk(o.model)) return { ok: false, kind: 'model' };
  const root = await mkdtemp(path.join(o.tempRoot, 'tawny-cli-'));
  try {
    const cwd = path.join(root, 'work'); await mkdir(cwd);
    const outPath = path.join(root, 'last-message.txt');
    const parser = o.def.parser(o.onText);
    let buf = ''; let stderr = ''; let idle: NodeJS.Timeout | undefined; let idleHit = false;
    const handle = startAgent({
      argv: o.argv(o.def.args(o.model, outPath)), cwd, env: o.env, stdin: o.prompt, timeoutMs: o.maxMs ?? CLI_MAX_MS, killAfterMs: o.killAfterMs ?? CLI_KILL_AFTER_MS,
      onOut(text, stream) {
        poke();
        if (stream === 'err') { stderr = (stderr + text).slice(-4 * DETAIL_MAX); return; }
        buf += text; const lines = buf.split('\n'); buf = lines.pop() || '';
        lines.forEach(l => parser.line(l));
      },
    });
    function poke() { clearTimeout(idle); idle = setTimeout(() => { idleHit = true; handle.stop(); }, o.idleMs ?? CLI_IDLE_MS); }
    poke();
    o.onStart?.(handle);
    let end: RunEnd;
    try { end = await handle.done; } finally { clearTimeout(idle); }
    if (buf) parser.line(buf);
    if (idleHit) end = { ...end, kind: 'timeout' };
    let out: string | null = null;
    if (o.def.outFile) { try { out = await readFile(outPath, 'utf8'); } catch { out = null; } }
    return { ...parser.finish(end, out, stderr), cwd };
  } finally {
    await rm(root, { recursive: true, force: true }).catch(() => {});
  }
}
