#!/usr/bin/env node
/* Claude Code giả cho #213 (CLI làm model tóm tắt): thay `claude -p --output-format stream-json …`, không mạng, không model.
   Test đặt một script sh tên `claude` gọi file này, kèm FAKE_LLM_MODE và FAKE_LLM_LOG trong script đó (CLI chạy với env tối thiểu).
   - `--version`: in phiên bản.
   - Mặc định: đọc prompt từ stdin, in dòng rác (như plugin in ra), sự kiện init, chữ từng mẩu qua stream_event, tin assistant
     lặp lại cả câu (parser phải bỏ qua), rồi dòng result. Prompt có khuôn JSON tóm tắt thì trả JSON tóm tắt; không thì trả câu
     "Fake answer: <dòng cuối của prompt>".
   - FAKE_LLM_MODE=auth: dòng result is_error "Not logged in · Please run /login", thoát 1.
   - FAKE_LLM_MODE=empty: result rỗng.
   - FAKE_LLM_MODE=stubborn: bỏ qua SIGINT, chạy một tiến trình cháu cũng bỏ qua SIGINT và không giữ pipe (ghi pid vào FAKE_LLM_LOG
     dạng {grandchild}), in một dòng trạng thái mỗi 200 ms mãi mãi.
   - FAKE_LLM_MODE=silent: không in gì, chờ mãi.
   - FAKE_LLM_MODE=badflag: in lỗi "error: unknown option '--safe-mode'" ra stderr, thoát 1.
   FAKE_LLM_LOG: mỗi lần chạy ghi một dòng JSON { args, prompt, cwd, cwdEntries } để test kiểm argv, stdin, thư mục làm việc.
   Codex giả (FAKE_LLM_CLI=codex, thay `codex exec … -o <file> -`): `--version` in "codex-cli 0.174.0"; câu trả lời ghi vào file
   của -o, stdout chỉ có dòng tiến trình; auth: stderr "401 Unauthorized", thoát 1; empty: file -o rỗng; badflag: "Unknown feature
   flag"; stubborn, silent như trên. */
import { spawn } from 'node:child_process';
import { appendFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const MODE = process.env.FAKE_LLM_MODE || '';
const LOG = process.env.FAKE_LLM_LOG || '';
const args = process.argv.slice(2);
const CODEX = process.env.FAKE_LLM_CLI === 'codex';
const out = obj => process.stdout.write(JSON.stringify(obj) + '\n');
const pause = ms => new Promise(r => setTimeout(r, ms));
const log = obj => { if (LOG) appendFileSync(LOG, JSON.stringify(obj) + '\n'); };

if (args[0] === '--version') { process.stdout.write(CODEX ? 'codex-cli 0.174.0\n' : '2.1.341 (Claude Code)\n'); process.exit(0); }

let prompt = ''; for await (const c of process.stdin) prompt += c;
log({ args, prompt, cwd: process.cwd(), cwdEntries: readdirSync(process.cwd()) });
// CLI thật không có tool nên không ghi được gì; bản giả ghi một file để test kiểm thư mục tạm bị xoá cả khi có file
writeFileSync(path.join(process.cwd(), 'scratch.txt'), 'x');

if (MODE === 'badflag') { process.stderr.write(CODEX ? 'Error: Unknown feature flag: shell_tool\n' : "error: unknown option '--safe-mode'\n"); process.exit(1); }
if (MODE === 'silent') { process.on('SIGINT', () => process.exit(130)); setInterval(() => {}, 1000); await new Promise(() => {}); }
if (MODE === 'stubborn') {
  process.on('SIGINT', () => {});
  const g = spawn('/bin/sh', ['-c', "trap '' INT; exec sleep 30"], { stdio: 'ignore' });
  log({ grandchild: g.pid });
  for (;;) { out({ type: 'system', subtype: 'status', status: 'requesting' }); await pause(200); }
}

const lastLine = prompt.trim().split('\n').pop() || '';
const answer = /tong_quan|"summary"|diem_chinh/.test(prompt)
  ? JSON.stringify({ tong_quan: `Tổng quan từ ${CODEX ? 'Codex' : 'Claude Code'} giả.`, diem_chinh: ['[00:05] Điểm chính CLI'], quyet_dinh: ['Quyết định CLI'], viec_can_lam: [{ viec: 'Việc từ CLI', nguoi: '', han: '' }], cau_hoi: [] })
  : `Fake answer: ${lastLine}`;

if (CODEX) {
  process.stdout.write('codex\nthinking\n');
  if (MODE === 'auth') { process.stderr.write('ERROR: unexpected status 401 Unauthorized: Missing bearer or basic authentication in header\n'); process.exit(1); }
  const o = args[args.indexOf('-o') + 1];
  writeFileSync(o, MODE === 'empty' ? '' : answer);
  process.stdout.write(answer + '\ntokens used\n1234\n');
  process.exit(0);
}

process.stdout.write('orca-agent-view: hooks module not loaded (plugin text that is not JSON)\n');
out({ type: 'system', subtype: 'init', cwd: process.cwd(), tools: [], mcp_servers: [] });
if (MODE === 'auth') { out({ type: 'result', subtype: 'success', is_error: true, result: 'Not logged in · Please run /login' }); process.exit(1); }
if (MODE === 'empty') { out({ type: 'result', subtype: 'success', is_error: false, result: '' }); process.exit(0); }

for (let i = 0; i < answer.length; i += 12) {
  out({ type: 'stream_event', event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: answer.slice(i, i + 12) } } });
  await pause(20);
}
out({ type: 'assistant', message: { content: [{ type: 'text', text: answer }] } });
out({ type: 'result', subtype: 'success', is_error: false, result: answer });
