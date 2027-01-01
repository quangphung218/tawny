#!/usr/bin/env node
/* llama-server giả cho test dịch (#287): nhận cùng tham số với electron/translate.ts, trả JSON như /v1/chat/completions của llama.cpp.
   Bản dịch giả của "Hello Lan." là "VI: Hello Lan."; dịch sang tiếng Anh thì là "EN: " kèm chữ không dấu. Chữ Nhật được thay bằng tên trong đề bài, phần còn lại bỏ. Câu "Too long." trả finish_reason 'length'. Key đọc từ LLAMA_API_KEY như bản thật; sai key thì 401.
   $FAKE_LLAMA_LOG=<file>: mỗi dòng một JSON: {ev:'start',pid,args}, {ev:'ask',pid,prompt,text}, {ev:'abort',text}.
   $FAKE_LLAMA_LOAD_MS: /health trả 503 chừng ấy mili giây đầu. $FAKE_LLAMA_MS: thời gian dịch một câu.
   $FAKE_LLAMA_HOLD=<file>: file đó còn thì chưa trả lời. $FAKE_LLAMA_DIE=<file>: có file đó thì tiến trình thoát ngay khi nhận câu, và xoá file. */
import './exit-with-parent.mjs';
import { appendFileSync, existsSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';

const arg = name => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : ''; };
const env = process.env; const log = o => { if (env.FAKE_LLAMA_LOG) appendFileSync(env.FAKE_LLAMA_LOG, JSON.stringify({ pid: process.pid, ...o }) + '\n'); };
if (!existsSync(arg('-m'))) { console.error('error: failed to load model'); process.exit(1); }
const born = Date.now(); const loading = () => Date.now() - born < (Number(env.FAKE_LLAMA_LOAD_MS) || 0);
const json = (res, code, o) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
const plain = s => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').normalize('NFC');
const fake = (prompt, text) => {
  const pairs = [...prompt.matchAll(/^(.+) translates to (.+)$/gm)].map(m => [m[1], m[2]]); const names = pairs.map(p => p[1]); const en = /into English/.test(prompt); let s = text;
  for (const [from, to] of pairs) if (from !== to) s = s.split(from).join(` ${to} `);
  if (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(s)) s = s.replace(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー。、？！]+/gu, ' ja ').replace(/ +/g, ' ').trim();
  if (en) s = s.split(' ').map(w => (names.some(n => w.includes(n)) ? w : plain(w))).join(' ');
  return `${en ? 'EN' : 'VI'}: ${s}`;
};
const server = createServer(async (req, res) => {
  if (req.url === '/health') { json(res, loading() ? 503 : 200, { status: loading() ? 'loading' : 'ok' }); return; }
  if (req.headers.authorization !== `Bearer ${env.LLAMA_API_KEY}`) { json(res, 401, { error: 'Invalid API Key' }); return; }
  if (req.method !== 'POST' || req.url !== '/v1/chat/completions') { json(res, 404, {}); return; }
  const chunks = []; for await (const c of req) chunks.push(c);
  const prompt = JSON.parse(Buffer.concat(chunks).toString('utf8')).messages[0].content; const text = prompt.split(/\n\n|\[Source Text\]\n/).pop();
  log({ ev: 'ask', prompt, text });
  if (env.FAKE_LLAMA_DIE && existsSync(env.FAKE_LLAMA_DIE)) { rmSync(env.FAKE_LLAMA_DIE, { force: true }); process.kill(process.pid, 'SIGKILL'); }
  let gone = false; res.on('close', () => { if (!res.writableEnded) { gone = true; log({ ev: 'abort', text }); } });
  await new Promise(r => setTimeout(r, Number(env.FAKE_LLAMA_MS) || 0));
  while (!gone && env.FAKE_LLAMA_HOLD && existsSync(env.FAKE_LLAMA_HOLD)) await new Promise(r => setTimeout(r, 30));
  if (!gone) json(res, 200, { choices: [{ finish_reason: text === 'Too long.' ? 'length' : 'stop', message: { role: 'assistant', content: fake(prompt, text) } }] });
});
server.listen(Number(arg('--port')), arg('--host'), () => { log({ ev: 'start', args: process.argv.slice(2) }); console.log('server is listening'); });
process.on('SIGTERM', () => process.exit(0));
