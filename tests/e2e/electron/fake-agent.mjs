#!/usr/bin/env node
/* Agent CLI giả cho test (#55): thay claude/codex thật, không mạng, không model. Test đặt một script sh tên `claude` (hay tên khác)
   gọi file này, kèm FAKE_AGENT_MODE và FAKE_AGENT_LOG trong script đó (agent chạy với env tối thiểu, không nhận env của test).
   - `--version`: in phiên bản.
   - Mặc định: in dòng stream-json như `claude -p … --output-format stream-json`, ghi agent-note.md vào thư mục làm việc, kết quả cuối.
   - FAKE_AGENT_MODE=slow: in một dòng mỗi 200 ms tới khi nhận SIGINT; nhận SIGINT thì in "interrupted" rồi thoát 130.
   - FAKE_AGENT_MODE=stubborn: bỏ qua SIGINT (test SIGKILL).
   - FAKE_AGENT_MODE=fail: in chữ thường rồi thoát mã 3.
   - FAKE_AGENT_MODE=plain: in chữ thường (không JSON), prompt lấy từ stdin nếu không có tham số.
   FAKE_AGENT_LOG: ghi argv (JSON), prompt nhận được, biến GEMINI_CLI_TRUST_WORKSPACE (trust), và mỗi lần --version ({ version: true }), để test kiểm. */
import { appendFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const MODE = process.env.FAKE_AGENT_MODE || '';
const args = process.argv.slice(2);
const out = obj => process.stdout.write(JSON.stringify(obj) + '\n');
const pause = ms => new Promise(r => setTimeout(r, ms));

if (args[0] === '--version') {
  if (process.env.FAKE_AGENT_LOG) appendFileSync(process.env.FAKE_AGENT_LOG, JSON.stringify({ version: true }) + '\n');
  process.stdout.write('1.2.3 (Fake Agent)\n'); process.exit(0);
}

async function readPrompt() {
  const i = args.indexOf('-p');
  if (i >= 0) return args[i + 1] || '';
  if (args.length) return args[args.length - 1];
  let s = ''; for await (const c of process.stdin) s += c;
  return s;
}

const prompt = await readPrompt();
if (process.env.FAKE_AGENT_LOG) appendFileSync(process.env.FAKE_AGENT_LOG, JSON.stringify({ args, prompt, cwd: process.cwd(), pid: process.pid, trust: process.env.GEMINI_CLI_TRUST_WORKSPACE ?? null }) + '\n');

if (MODE === 'slow' || MODE === 'stubborn') {
  process.on('SIGINT', () => { if (MODE === 'stubborn') return; process.stdout.write('interrupted\n'); process.exit(130); });
  for (let i = 1; ; i++) { process.stdout.write(`step ${i}\n`); await pause(200); }
}
if (MODE === 'fail') { process.stdout.write('partial answer\n'); process.stderr.write('something went wrong\n'); process.exit(3); }
if (MODE === 'plain') { process.stdout.write(`plain answer: ${prompt.split('\n')[0]}\n`); process.exit(0); }

out({ type: 'system', subtype: 'init', cwd: process.cwd() });
out({ type: 'assistant', message: { content: [{ type: 'text', text: `Working on: ${prompt.split('\n')[0]}` }] } });
await pause(150);
writeFileSync(path.join(process.cwd(), 'agent-note.md'), `# Draft\n\n${prompt}\n`);
out({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Write' }, { type: 'text', text: 'Wrote agent-note.md' }] } });
await pause(150);
out({ type: 'result', subtype: 'success', result: 'Done: wrote agent-note.md with the draft.' });
