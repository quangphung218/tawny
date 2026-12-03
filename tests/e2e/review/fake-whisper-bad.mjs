#!/usr/bin/env node
/* whisper-server giả hỏng cho spec thăm dò P28: nhận cùng tham số với whisper.cpp (-m, --host, --port, --request-path), GET / trả 200 như server thật.
   FAKE_WHISPER_MODE=error: POST /inference trả 500 kèm JSON lỗi. FAKE_WHISPER_MODE=slow: chờ FAKE_WHISPER_DELAY_MS (mặc định 120000) rồi mới trả. */
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';

const arg = name => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : ''; };
const model = arg('-m'); const host = arg('--host') || '127.0.0.1'; const port = Number(arg('--port') || 17821);
// --request-path như whisper.cpp: mọi route có tiền tố này, gọi thiếu tiền tố thì 404 (electron/whisper.ts đặt đường dẫn bí mật)
const prefix = arg('--request-path');
const route = url => (!prefix ? url : url.startsWith(prefix + '/') ? url.slice(prefix.length) : '');
if (!model || !existsSync(model)) { console.error(`error: failed to open model '${model}'`); process.exit(1); }
const MODE = process.env.FAKE_WHISPER_MODE || 'error';
const DELAY = Number(process.env.FAKE_WHISPER_DELAY_MS || 120000);

const server = createServer(async (req, res) => {
  const url = route(req.url);
  if (req.method === 'GET' && url === '/') { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('<html>whisper.cpp server</html>'); return; }
  if (req.method === 'POST' && url === '/inference') {
    for await (const _ of req) { /* đọc hết body */ }
    if (MODE === 'slow') await new Promise(r => setTimeout(r, DELAY));
    if (MODE === 'error') { res.writeHead(500, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: 'failed to decode audio' })); return; }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ language: 'vi', text: 'Xin chào.', segments: [{ start: 0, end: 1, text: 'Xin chào.' }] }));
    return;
  }
  res.writeHead(404); res.end();
});
server.listen(port, host, () => { console.log(`whisper server listening at http://${host}:${port}`); });
// Thoát ngay kể cả khi còn yêu cầu đang chờ (chế độ slow)
process.on('SIGTERM', () => process.exit(0));
