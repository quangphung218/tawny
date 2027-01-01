#!/usr/bin/env node
/* whisper-server giả cho e2e Electron: nhận cùng tham số với whisper.cpp (-m, --host, --port, --request-path), trả JSON như /inference của whisper.cpp.
   Ghi pid vào $FAKE_WHISPER_PIDS, model (-m) vào $FAKE_WHISPER_MODELS và mỗi lần gọi /inference vào $FAKE_WHISPER_CALLS để test kiểm tra.
   $FAKE_WHISPER_LOAD_MS: chờ chừng đó mili giây rồi mới mở cổng, như whisper.cpp nạp model (#88).
   $FAKE_WHISPER_SERIAL=1: xử lý một request một lúc như whisper.cpp thật (#61); $FAKE_WHISPER_MS_PER_S: thời gian xử lý theo
   độ dài âm thanh (mili giây cho mỗi giây, đọc từ header WAV) thay cho 1,5 giây cố định. Không đặt thì như cũ (song song, 1,5 giây).
   $FAKE_WHISPER_TIMES: ghi thời điểm của từng request để test đo độ trễ.
   $FAKE_WHISPER_SLOW=<tên file model>:<ms>: server chạy model đó mất chừng ấy mili giây cho mỗi request, và câu trả về kèm tên model (#330).
   $FAKE_WHISPER_TRACKS=1: mỗi request nghe một track (#287). Tiếng liền (sóng sin của fake-helper.mjs) là người khác: trả câu thứ hai; tiếng ngắt quãng
   (tiếng bíp của micro giả) là Bạn: trả câu đầu. File ghi lượt gọi có thêm track. Giá trị them: chỉ người khác nói, track của họ có cả hai câu, track của Bạn không có câu nào.
   $FAKE_WHISPER_VARY=1: mỗi request một câu tiếng Anh khác (#287). App bỏ câu lặp lại, nên test cần nhiều câu thì chữ phải khác hẳn nhau.
   $FAKE_WHISPER_SPAN=1: mỗi request một câu, dài bằng cả âm thanh của request. Lời thoại phủ đúng phần âm thanh app đã gửi, nên test thấy được chỗ app bỏ sót.
   $FAKE_WHISPER_HOLD=<file>: file đó còn thì request không được trả lời (#358: app tắt giữa lúc chép).
   $FAKE_WHISPER_HEARS=me=en,them=vi: tiếng nói thật của từng track. Phản hồi kèm language_probabilities theo âm thanh, không theo ngôn ngữ được gửi, như whisper.cpp (#363).
   $FAKE_WHISPER_CRASH_FRESH=1: như whisper.cpp v1.7.6 với --vad (#192): request verbose_json đầu tiên của tiến trình mới (chưa có
   request nào tính mel) làm tiến trình chết (SIGKILL thay cho SIGSEGV). $FAKE_WHISPER_CRASH_WARM=1: request làm nóng
   (tawny-warmup.wav) làm tiến trình chết; $FAKE_WHISPER_CRASH_WARM_ONCE: chỉ lần đầu. */
import './exit-with-parent.mjs';
import { appendFileSync, existsSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';

const arg = name => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : ''; };
const model = arg('-m'); const host = arg('--host') || '127.0.0.1'; const port = Number(arg('--port') || 17821);
// --request-path như whisper.cpp: mọi route có tiền tố này, gọi thiếu tiền tố thì 404 (electron/whisper.ts đặt đường dẫn bí mật)
const prefix = arg('--request-path');
const route = url => (!prefix ? url : url.startsWith(prefix + '/') ? url.slice(prefix.length) : '');
if (!model || !existsSync(model)) { console.error(`error: failed to open model '${model}'`); process.exit(1); }

const [slowModel, slowMs] = (process.env.FAKE_WHISPER_SLOW || '').split(':');
const isSlow = !!slowModel && model.endsWith(slowModel);
const tag = slowModel ? ` (${model.split('/').pop()})` : '';
const SEGMENTS = [
  { start: 0, end: 2, text: 'Xin chào mọi người, mình bắt đầu nhé.' },
  { start: 2, end: 4, text: 'Hôm nay mình chốt phương án hai.' },
];

/** WAV 16-bit mono 16 kHz trong form có 0,7 giây tiếng liền không */
function steady(body) {
  const at = body.indexOf('RIFF'); const wav = Buffer.from(body.slice(at + 44, at + 44 + Buffer.from(body.slice(at + 40, at + 44), 'latin1').readUInt32LE(0)), 'latin1');
  let run = 0; for (let i = 0; i + 1600 <= wav.length; i += 1600) { let e = 0; for (let k = i; k < i + 1600; k += 2) e += wav.readInt16LE(k) ** 2; run = Math.sqrt(e / 800) > 100 ? run + 1 : 0; if (run >= 14) return true; }
  return false;
}

// FAKE_WHISPER_VARY
const VARY = ['Good morning everyone, please sit down.', 'Last week the team finished the login page.', 'Our customer wants a demo on Friday.', 'Payments still have two open bugs.', 'Helen will send that list this afternoon.', 'Server costs went up a lot.', 'Testing needs three more days.', 'Michael should call the partner again.', 'My computer gets slow after lunch.', 'Does anybody have another question?', 'We agreed on the blue design yesterday.', 'Thank you all for joining today.'];
let count = 0;
// Đã có request tính mel (FAKE_WHISPER_CRASH_FRESH)
let mel = false;
// Hàng xử lý lần lượt khi FAKE_WHISPER_SERIAL=1
let queue = Promise.resolve();
const server = createServer(async (req, res) => {
  const url = route(req.url);
  if (req.method === 'GET' && url === '/') { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('<html>whisper.cpp server</html>'); return; }
  if (req.method === 'POST' && url === '/inference') {
    const chunks = []; for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks).toString('latin1');
    const field = name => (new RegExp(`name="${name}"\r\n\r\n([^\r]*)`).exec(body) || [])[1] || '';
    const lang = field('language'); const format = field('response_format');
    const file = (/name="file"; filename="([^"]*)"/.exec(body) || [])[1] || '';
    const mode = process.env.FAKE_WHISPER_TRACKS; const track = mode ? (steady(body) ? 'them' : 'me') : undefined;
    const all = !track ? SEGMENTS : mode === 'them' ? (track === 'them' ? SEGMENTS : []) : [SEGMENTS[track === 'them' ? 1 : 0]];
    // Số giây âm thanh: trường data size của WAV PCM 16-bit mono 16 kHz trong form
    const riff = body.indexOf('RIFF'); const seconds = riff >= 0 ? Buffer.from(body.slice(riff + 40, riff + 44), 'latin1').readUInt32LE(0) / 2 / 16000 : 0;
    const spoken = process.env.FAKE_WHISPER_SPAN === '1' ? all.slice(0, 1).map(s => ({ ...s, start: 0, end: seconds })) : all;
    const said = process.env.FAKE_WHISPER_VARY === '1' ? spoken.map(s => ({ ...s, text: VARY[count++ % VARY.length] })) : spoken;
    if (process.env.FAKE_WHISPER_CALLS) appendFileSync(process.env.FAKE_WHISPER_CALLS, JSON.stringify({ wav: body.includes('RIFF') && body.includes('WAVE'), lang, format, vad: field('vad'), file, track }) + '\n');
    if (process.env.FAKE_WHISPER_CRASH_WARM === '1' && file === 'tawny-warmup.wav') process.kill(process.pid, 'SIGKILL');
    // $FAKE_WHISPER_CRASH_WARM_ONCE=<file>: chỉ request làm nóng đầu tiên (chưa có file đánh dấu) làm tiến trình chết
    const once = process.env.FAKE_WHISPER_CRASH_WARM_ONCE;
    if (once && file === 'tawny-warmup.wav' && !existsSync(once)) { writeFileSync(once, ''); process.kill(process.pid, 'SIGKILL'); }
    if (process.env.FAKE_WHISPER_CRASH_FRESH === '1' && !mel && format === 'verbose_json') process.kill(process.pid, 'SIGKILL');
    mel = true;
    const msPerS = Number(process.env.FAKE_WHISPER_MS_PER_S) || 0;
    const work = () => new Promise(r => setTimeout(r, isSlow ? Number(slowMs) : msPerS ? seconds * msPerS : 1500));
    const timing = { seconds: Math.round(seconds * 100) / 100, arrived: Date.now(), started: 0, done: 0 };
    if (process.env.FAKE_WHISPER_SERIAL === '1') { const mine = queue.then(async () => { timing.started = Date.now(); await work(); }); queue = mine.catch(() => {}); await mine; }
    else { timing.started = Date.now(); await work(); }
    while (process.env.FAKE_WHISPER_HOLD && existsSync(process.env.FAKE_WHISPER_HOLD)) await new Promise(r => setTimeout(r, 100));
    timing.done = Date.now();
    // $FAKE_WHISPER_TIMES: mỗi request xong ghi một dòng (giây âm thanh, lúc tới, lúc bắt đầu xử lý, lúc xong)
    if (process.env.FAKE_WHISPER_TIMES) appendFileSync(process.env.FAKE_WHISPER_TIMES, JSON.stringify(timing) + '\n');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    const real = new RegExp(`${track}=(\\w+)`).exec(process.env.FAKE_WHISPER_HEARS || '')?.[1];
    res.end(JSON.stringify({ ...(real ? { language_probabilities: { [real]: 0.95 } } : {}), language: real && lang === 'auto' ? real : lang || 'vi', text: said.map(s => s.text).join(' '), segments: said.map(s => ({ ...s, text: s.text + tag })) }));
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
