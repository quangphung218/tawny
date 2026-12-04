#!/usr/bin/env node
/* whisper-server giả cho e2e Electron: nhận cùng tham số với whisper.cpp (-m, --host, --port, --request-path), trả JSON như /inference của whisper.cpp.
   Ghi pid vào $FAKE_WHISPER_PIDS, model (-m) vào $FAKE_WHISPER_MODELS và mỗi lần gọi /inference vào $FAKE_WHISPER_CALLS để test kiểm tra.
   $FAKE_WHISPER_LOAD_MS: chờ chừng đó mili giây rồi mới mở cổng, như whisper.cpp nạp model (#88). */
import { appendFileSync, existsSync } from 'node:fs';
import { createServer } from 'node:http';

const arg = name => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : ''; };
const model = arg('-m'); const host = arg('--host') || '127.0.0.1'; const port = Number(arg('--port') || 17821);
// --request-path như whisper.cpp: mọi route có tiền tố này, gọi thiếu tiền tố thì 404 (electron/whisper.ts đặt đường dẫn bí mật)
const prefix = arg('--request-path');
const route = url => (!prefix ? url : url.startsWith(prefix + '/') ? url.slice(prefix.length) : '');
if (!model || !existsSync(model)) { console.error(`error: failed to open model '${model}'`); process.exit(1); }

const SEGMENTS = [
  { start: 0, end: 2, text: 'Xin chào mọi người, mình bắt đầu nhé.' },
  { start: 2, end: 4, text: 'Hôm nay mình chốt phương án hai.' },
];

const server = createServer(async (req, res) => {
  const url = route(req.url);
  if (req.method === 'GET' && url === '/') { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('<html>whisper.cpp server</html>'); return; }
  if (req.method === 'POST' && url === '/inference') {
    const chunks = []; for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks).toString('latin1');
    const lang = (/name="language"\r\n\r\n([^\r]*)/.exec(body) || [])[1] || '';
    if (process.env.FAKE_WHISPER_CALLS) appendFileSync(process.env.FAKE_WHISPER_CALLS, JSON.stringify({ wav: body.includes('RIFF') && body.includes('WAVE'), lang, format: (/name="response_format"\r\n\r\n([^\r]*)/.exec(body) || [])[1] || '' }) + '\n');
    await new Promise(r => setTimeout(r, 1500));
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ language: lang || 'vi', text: SEGMENTS.map(s => s.text).join(' '), segments: SEGMENTS }));
    return;
  }
  res.writeHead(404); res.end();
});
setTimeout(() => server.listen(port, host, () => {
  if (process.env.FAKE_WHISPER_PIDS) appendFileSync(process.env.FAKE_WHISPER_PIDS, process.pid + '\n');
  // Model của từng lần chạy (#56: đổi model thì chạy lại với -m mới)
  if (process.env.FAKE_WHISPER_MODELS) appendFileSync(process.env.FAKE_WHISPER_MODELS, model + '\n');
  console.log(`whisper server listening at http://${host}:${port}`);
}), Number(process.env.FAKE_WHISPER_LOAD_MS) || 0);
process.on('SIGTERM', () => server.close(() => process.exit(0)));
