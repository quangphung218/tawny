#!/usr/bin/env node
/* whisper-server giả cho bộ QA: nhận tham số như whisper.cpp (-m, --host, --port, --request-path), trả JSON như /inference.
   FAKE_WHISPER_MODE: ok (1 giây) | fail (HTTP 500) | slow (20 giây, để bấm Huỷ). */
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';

const arg = name => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : ''; };
const model = arg('-m'); const host = arg('--host') || '127.0.0.1'; const port = Number(arg('--port') || 17821);
// --request-path như whisper.cpp: mọi route có tiền tố này, gọi thiếu tiền tố thì 404 (electron/whisper.ts đặt đường dẫn bí mật)
const prefix = arg('--request-path');
const route = url => (!prefix ? url : url.startsWith(prefix + '/') ? url.slice(prefix.length) : '');
if (!model || !existsSync(model)) { console.error(`error: failed to open model '${model}'`); process.exit(1); }
const MODE = process.env.FAKE_WHISPER_MODE || 'ok';
const SEGMENTS = [
  { start: 0, end: 2, text: 'Xin chào mọi người, hôm nay mình chốt ngân sách quý IV.' },
  { start: 2, end: 4, text: 'Chị Hương gửi báo cáo trước thứ Sáu nhé.' },
];

const server = createServer(async (req, res) => {
  const url = route(req.url);
  if (req.method === 'GET' && url === '/') { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('<html>whisper.cpp server</html>'); return; }
  if (req.method === 'POST' && url === '/inference') {
    for await (const _ of req) { /* đọc hết body */ }
    if (MODE === 'fail') { res.writeHead(500, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: 'failed to process audio' })); return; }
    await new Promise(r => setTimeout(r, MODE === 'slow' ? 20_000 : 1000));
    if (res.destroyed) return;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ language: 'vi', text: SEGMENTS.map(s => s.text).join(' '), segments: SEGMENTS }));
    return;
  }
  res.writeHead(404); res.end();
});
server.listen(port, host, () => console.log(`whisper server listening at http://${host}:${port}`));
process.on('SIGTERM', () => server.close(() => process.exit(0)));
