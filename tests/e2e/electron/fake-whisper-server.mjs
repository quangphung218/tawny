#!/usr/bin/env node
/* whisper-server giả cho e2e Electron: nhận cùng tham số với whisper.cpp (-m, --host, --port, --request-path), trả JSON như /inference của whisper.cpp.
   Ghi pid vào $FAKE_WHISPER_PIDS, model (-m) vào $FAKE_WHISPER_MODELS và mỗi lần gọi /inference vào $FAKE_WHISPER_CALLS để test kiểm tra.
   $FAKE_WHISPER_LOAD_MS: chờ chừng đó mili giây rồi mới mở cổng, như whisper.cpp nạp model (#88).
   $FAKE_WHISPER_SERIAL=1: xử lý một request một lúc như whisper.cpp thật (#61); $FAKE_WHISPER_MS_PER_S: thời gian xử lý theo
   độ dài âm thanh (mili giây cho mỗi giây, đọc từ header WAV) thay cho 1,5 giây cố định. Không đặt thì như cũ (song song, 1,5 giây).
   $FAKE_WHISPER_TIMES: ghi thời điểm của từng request để test đo độ trễ. */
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

// Hàng xử lý lần lượt khi FAKE_WHISPER_SERIAL=1
let queue = Promise.resolve();
const server = createServer(async (req, res) => {
  const url = route(req.url);
  if (req.method === 'GET' && url === '/') { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('<html>whisper.cpp server</html>'); return; }
  if (req.method === 'POST' && url === '/inference') {
    const chunks = []; for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks).toString('latin1');
    const lang = (/name="language"\r\n\r\n([^\r]*)/.exec(body) || [])[1] || '';
    if (process.env.FAKE_WHISPER_CALLS) appendFileSync(process.env.FAKE_WHISPER_CALLS, JSON.stringify({ wav: body.includes('RIFF') && body.includes('WAVE'), lang, format: (/name="response_format"\r\n\r\n([^\r]*)/.exec(body) || [])[1] || '' }) + '\n');
    // Số giây âm thanh: trường data size của WAV PCM 16-bit mono 16 kHz trong form
    const riff = body.indexOf('RIFF'); const seconds = riff >= 0 ? Buffer.from(body.slice(riff + 40, riff + 44), 'latin1').readUInt32LE(0) / 2 / 16000 : 0;
    const msPerS = Number(process.env.FAKE_WHISPER_MS_PER_S) || 0;
    const work = () => new Promise(r => setTimeout(r, msPerS ? seconds * msPerS : 1500));
    const timing = { seconds: Math.round(seconds * 100) / 100, arrived: Date.now(), started: 0, done: 0 };
    if (process.env.FAKE_WHISPER_SERIAL === '1') { const mine = queue.then(async () => { timing.started = Date.now(); await work(); }); queue = mine.catch(() => {}); await mine; }
    else { timing.started = Date.now(); await work(); }
    timing.done = Date.now();
    // $FAKE_WHISPER_TIMES: mỗi request xong ghi một dòng (giây âm thanh, lúc tới, lúc bắt đầu xử lý, lúc xong)
    if (process.env.FAKE_WHISPER_TIMES) appendFileSync(process.env.FAKE_WHISPER_TIMES, JSON.stringify(timing) + '\n');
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
  // whisper.cpp 1.7.6 không in --request-path; server giả in ra cả stdout và stderr để test kiểm log của app vẫn che nó (#178)
  if (prefix) { console.log(`request path: ${prefix}`); console.error(`routes: ${prefix}/inference ${prefix}/load`); }
}), Number(process.env.FAKE_WHISPER_LOAD_MS) || 0);
process.on('SIGTERM', () => server.close(() => process.exit(0)));
