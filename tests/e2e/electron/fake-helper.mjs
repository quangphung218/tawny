#!/usr/bin/env node
/* tawny-helper giả cho test (TAWNY_HELPER trỏ tới file này): nhận lệnh con như native/tawny-helper.
   FAKE_HELPER_MODE=permission|prompt|unsupported|die-after-2s|nodata|silent|cal-denied để giả lỗi (nodata: không gửi mẫu nào, silent: gửi mẫu 0), mic-users để giả Zoom bật micro, other-after-2s để kênh máy im 2 giây đầu,
   steps để mỗi 100 ms là một nốt riêng (audioSteps);
   FAKE_SYSAUDIO_FILE: file chứa granted|prompt|permission|silent|tone, đọc lại mỗi lần chạy và trong lúc thu, để test đổi quyền hay tắt tiếng giữa chừng (#284);
   ghi pid vào $FAKE_HELPER_PIDS để test kiểm không còn tiến trình mồ côi.
   decode (#224): FAKE_DECODE_MODE (hoặc nội dung file $FAKE_DECODE_MODE_FILE)=slow|crash|unsupported|no-audio, FAKE_DECODE_SECONDS (mặc định 65), FAKE_DECODE_MS (slow: tổng thời gian). */
import './exit-with-parent.mjs';
import { appendFileSync, closeSync, openSync, readFileSync, statSync, writeFileSync, writeSync } from 'node:fs';

const MODE = process.env.FAKE_HELPER_MODE || '';
const sysMode = () => { try { return readFileSync(process.env.FAKE_SYSAUDIO_FILE || '', 'utf8').trim() || MODE; } catch { return MODE; } };
const RATE = 48000;
const PERMISSION_DETAIL = 'macOS chưa cho phép thu âm thanh hệ thống';
const UNSUPPORTED_DETAIL = 'Core Audio tap cần macOS 14.2 trở lên';

const line = obj => JSON.stringify(obj) + '\n';

/** Dừng như helper thật: SIGTERM/SIGINT hoặc stdin đóng */
function exitOnStop() {
  for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => process.exit(0));
  process.stdin.on('end', () => process.exit(0));
  process.stdin.on('error', () => process.exit(0));
  process.stdin.resume();
}

/** steps: mỗi 100 ms là hai nốt cùng lúc: 300 × 1,17^(hàng đơn vị của k) Hz và 1800 × 1,17^(hàng chục của k) Hz, nên file ghi cho biết mẩu nào mất và lệch giờ bao nhiêu.
    Hai nốt cạnh nhau cách 17%, nên đoạn app phát nhanh 5% để khớp giờ vẫn đọc đúng. Như helper thật: mẫu chạy theo đồng hồ,
    ghi ra stdout theo kiểu chờ. App không đọc thì lần ghi đứng lại và macOS bỏ qua các mẫu của lúc đó; số mẫu bị bỏ cộng dồn vào $FAKE_SKIPPED_FILE. */
function audioSteps() {
  const write = buf => { for (let o = 0; o < buf.length;) { try { o += writeSync(1, buf, o); } catch (e) { if (e.code !== 'EAGAIN') process.exit(0); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 2); } } };
  const due = () => Math.floor((performance.now() - t0) * RATE / 1000);
  const t0 = performance.now(); let n = 0; let skipped = 0; let a = 0; let b = 0;
  setInterval(() => {
    // Mỗi lần ghi 20 ms. Nhịp tới trễ vì máy bận thì ghi bù đủ; chỉ lúc đang chờ ghi mới mất mẫu
    while (due() - n >= RATE / 50) {
      const buf = Buffer.alloc(RATE / 50 * 4);
      for (let i = 0; i < RATE / 50; i++, n++) { const k = Math.floor(n / (RATE / 10)) % 100; a += 2 * Math.PI * 300 * 1.17 ** (k % 10) / RATE; b += 2 * Math.PI * 1800 * 1.17 ** Math.floor(k / 10) / RATE; buf.writeFloatLE(0.25 * (Math.sin(a) + Math.sin(b)), i * 4); }
      const from = performance.now(); write(buf); const waited = Math.floor((performance.now() - from) * RATE / 1000);
      if (waited > RATE * 0.06) { skipped += waited; n += waited; if (process.env.FAKE_SKIPPED_FILE) writeFileSync(process.env.FAKE_SKIPPED_FILE, String(skipped)); }
    }
  }, 20);
}

/** audio-tap: sóng sin 440 Hz float32 LE mono 48 kHz, từng khối 20 ms như IOProc. other-after-2s: 2 giây đầu là im lặng (mẫu 0) */
function audioTap(args) {
  const mode = sysMode();
  const fail = mode === 'permission' ? { kind: 'permission', detail: PERMISSION_DETAIL }
    : mode === 'unsupported' ? { kind: 'unsupported', detail: UNSUPPORTED_DETAIL } : null;
  if (args.includes('--probe')) {
    process.stdout.write(line(fail ? { ok: false, ...fail } : { ok: true, permission: mode === 'prompt' ? 'prompt' : 'granted' }));
    return;
  }
  if (process.env.FAKE_HELPER_PIDS) appendFileSync(process.env.FAKE_HELPER_PIDS, process.pid + '\n');
  if (fail) {
    process.stderr.write(line({ event: 'error', ...fail }));
    process.exit(1);
  }
  exitOnStop();
  process.stdout.on('error', () => process.exit(0));
  process.stderr.write(line({ event: 'started', sampleRate: RATE }));
  if (mode === 'nodata') return;
  if (MODE === 'steps') { audioSteps(); return; }
  if (MODE === 'die-after-2s') setTimeout(() => process.exit(1), 2000);
  const block = RATE / 50;
  const quiet = MODE === 'other-after-2s' ? 2 * RATE : 0;
  let n = 0; let mute = mode === 'silent' || mode === 'prompt';
  // silent, prompt: macOS gửi mẫu 0
  if (process.env.FAKE_SYSAUDIO_FILE) setInterval(() => { mute = ['silent', 'prompt'].includes(sysMode()); }, 200);
  setInterval(() => {
    const buf = Buffer.alloc(block * 4);
    for (let i = 0; i < block; i++, n++) buf.writeFloatLE(mute || n < quiet ? 0 : 0.5 * Math.sin(2 * Math.PI * 440 * n / RATE), i * 4);
    process.stdout.write(buf);
  }, 20);
}

/** events: lịch giả. --status chỉ báo quyền; --from/--to trả 2 sự kiện hôm nay (một có giờ, một cả ngày) và 1 sự kiện ngày mai.
    FAKE_HELPER_MODE=cal-denied giả macOS chặn quyền lịch.
    Có FAKE_EVENTS_FILE thì trả sự kiện trong file (mảng JSON), đọc lại mỗi lần, để test đổi lịch giữa chừng. */
function events(args) {
  const denied = MODE === 'cal-denied';
  if (args.includes('--status')) {
    process.stdout.write(line(denied ? { ok: true, status: 'denied' } : { ok: true, status: 'granted', calendars: 2 }));
    return;
  }
  const at = flag => { const i = args.indexOf(flag); return i >= 0 ? new Date(args[i + 1]) : new Date(NaN); };
  const from = at('--from'), to = at('--to');
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from >= to) {
    process.stdout.write(line({ ok: false, kind: 'error', detail: 'Cần --from và --to dạng ISO 8601, --from trước --to' }));
    return;
  }
  if (denied) { process.stdout.write(line({ ok: false, kind: 'denied', detail: 'macOS chưa cho phép đọc lịch' })); return; }
  // Giờ tính từ 0h của ngày --from theo giờ máy
  const at0 = (day, h, m = 0) => { const d = new Date(from); d.setDate(d.getDate() + day); d.setHours(h, m, 0, 0); return d.toISOString(); };
  const list = [
    { id: 'fake-standup', title: 'Họp nhóm sáng', start: at0(0, 9, 30), end: at0(0, 10), allDay: false, calendar: 'Công việc', attendees: ['Văn Minh', 'Minh Thu'] },
    { id: 'fake-holiday', title: 'Nghỉ lễ', start: at0(0, 0), end: at0(1, 0), allDay: true, calendar: 'Ngày lễ', attendees: [] },
    { id: 'fake-review', title: 'Review thiết kế', start: at0(1, 14), end: at0(1, 15), allDay: false, calendar: 'Công việc', attendees: [] },
  ];
  const all = process.env.FAKE_EVENTS_FILE ? JSON.parse(readFileSync(process.env.FAKE_EVENTS_FILE, 'utf8')) : list;
  process.stdout.write(line({ ok: true, calendars: 2, events: all.filter(e => new Date(e.start) < to && new Date(e.end) > from) }));
}

/** mic-users --watch: lần lượt [] → [Zoom] → [] (mỗi bước FAKE_MIC_STEP_MS, mặc định 1500 ms), rồi chờ tới khi bị dừng.
    Có FAKE_MIC_FILE thì thay vào đó in nội dung file (mảng apps dạng JSON) mỗi khi file đổi, để test e2e tự quyết lúc nào Zoom bật micro.
    Không có --watch thì in [] một lần. Zoom chỉ xuất hiện khi FAKE_HELPER_MODE=mic-users, để các spec khác không bị thẻ chen vào. */
function micUsers(args) {
  const out = apps => process.stdout.write(line({ apps }));
  if (!args.includes('--watch')) { out([]); return; }
  exitOnStop();
  process.stdout.on('error', () => process.exit(0));
  out([]);
  if (MODE !== 'mic-users') return;
  const file = process.env.FAKE_MIC_FILE;
  if (file) {
    let last = '[]';
    setInterval(() => {
      let s; try { s = readFileSync(file, 'utf8').trim() || '[]'; } catch { return; }
      if (s === last) return;
      try { out(JSON.parse(s)); last = s; } catch { /* test đang ghi dở */ }
    }, 100);
    return;
  }
  const step = Number(process.env.FAKE_MIC_STEP_MS) || 1500;
  const zoom = [{ pid: 4242, bundleId: 'us.zoom.xos', name: 'zoom.us' }];
  setTimeout(() => out(zoom), step);
  setTimeout(() => out([]), 2 * step);
}

/** WAV 16-bit mono 16 kHz biết trước của decode: sin 0,3 với 0,5 giây im ở mỗi giây thứ 20–20,5 (chỗ cắt đoạn cố định).
    Mẫu thứ i chỉ phụ thuộc i, để test so từng đoạn. */
const fakeDecodeSample = i => ((i / 16000) % 20 >= 19.5 ? 0 : Math.round(0.3 * Math.sin(i / 5) * 0x7fff));
function wavHeader(n) {
  const b = Buffer.alloc(44);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVE', 8); b.write('fmt ', 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(16000, 24); b.writeUInt32LE(32000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  return b;
}
/** decode <vào> <ra>: như tawny-helper decode. Ghi pid; dừng khi SIGTERM hay stdin đóng. */
async function decode(args) {
  if (args[0] === '--probe') { process.stdout.write(line({ ok: true })); return; }
  if (process.env.FAKE_HELPER_PIDS) appendFileSync(process.env.FAKE_HELPER_PIDS, process.pid + '\n');
  // FAKE_DECODE_MODE_FILE: test đổi chế độ giữa các ca mà không mở lại app
  let mode = process.env.FAKE_DECODE_MODE || '';
  try { if (process.env.FAKE_DECODE_MODE_FILE) mode = readFileSync(process.env.FAKE_DECODE_MODE_FILE, 'utf8').trim(); } catch { /* không có file: chế độ thường */ }
  const [src, out] = args;
  try { statSync(src); } catch { process.stdout.write(line({ ok: false, kind: 'error', detail: 'không có file vào' })); process.exit(1); }
  if (mode === 'unsupported' || mode === 'no-audio') { process.stdout.write(line({ ok: false, kind: mode, detail: 'giả' })); process.exit(1); }
  exitOnStop();
  const n = Math.round((Number(process.env.FAKE_DECODE_SECONDS) || 65) * 16000);
  const fd = openSync(out, 'wx', 0o600);
  writeSync(fd, wavHeader(n));
  const step = 16000 * 5; const pause = mode === 'slow' ? (Number(process.env.FAKE_DECODE_MS) || 4000) / Math.ceil(n / step) : 0;
  for (let at = 0; at < n; at += step) {
    const k = Math.min(step, n - at); const b = Buffer.alloc(k * 2);
    for (let i = 0; i < k; i++) b.writeInt16LE(fakeDecodeSample(at + i), i * 2);
    writeSync(fd, b);
    process.stderr.write(line({ event: 'progress', seconds: Math.floor((at + k) / 16000), duration: Math.round(n / 16000) }));
    if (mode === 'crash' && at + k >= n / 2) { closeSync(fd); process.exit(3); }
    if (pause) await new Promise(r => setTimeout(r, pause));
  }
  closeSync(fd);
  process.stdout.write(line({ ok: true, samples: n, channels: 2 }));
  process.exit(0);
}

/** ocr (#265): đọc hết stdin rồi trả FAKE_OCR_TEXT (mặc định 'ảnh <số byte>'). --serve (#292): in dòng sẵn sàng rồi đọc từng ảnh
    (4 byte độ dài + ảnh) tới khi stdin đóng. Lỗi giả: FAKE_OCR_MODE=hang|error|crash cho mọi ảnh, hoặc byte đầu của ảnh:
    1 error, 2 crash, 3 hang, 4 crash chỉ khi --serve. FAKE_OCR_MODE=old: helper trước #292, bỏ qua --serve và chờ hết stdin.
    $FAKE_OCR_LOG nhận "start", "end" để test kiểm không có hai ảnh đọc cùng lúc; $FAKE_HELPER_PIDS nhận "<pid>" của mỗi tiến trình,
    $FAKE_OCR_ARGS nhận "serve" hay "one" của mỗi tiến trình. */
async function ocr(args) {
  if (args[0] === '--probe') { process.stdout.write(line({ ok: true, languages: 'vi-VT,en-US' })); return; }
  const env = process.env.FAKE_OCR_MODE || ''; const serve = args[0] === '--serve' && env !== 'old';
  const log = s => { if (process.env.FAKE_OCR_LOG) appendFileSync(process.env.FAKE_OCR_LOG, s + '\n'); };
  if (process.env.FAKE_HELPER_PIDS) appendFileSync(process.env.FAKE_HELPER_PIDS, process.pid + '\n');
  if (process.env.FAKE_OCR_ARGS) appendFileSync(process.env.FAKE_OCR_ARGS, (args[0] === '--serve' ? 'serve' : 'one') + '\n');
  /** Trả true khi ảnh đọc được */
  const readOne = async image => {
    const mode = { 1: 'error', 2: 'crash', 3: 'hang', 4: serve ? 'crash' : '' }[image[0]] || env;
    if (mode === 'hang') await new Promise(() => { setInterval(() => {}, 1000); });
    if (mode === 'crash') process.exit(3);
    if (mode === 'error') { process.stdout.write(line({ ok: false, kind: 'error', detail: 'giả' })); return false; }
    await new Promise(r => setTimeout(r, 60));
    log('end');
    process.stdout.write(line({ ok: true, text: process.env.FAKE_OCR_TEXT || `ảnh ${image.length}` }));
    return true;
  };
  if (!serve) {
    log('start');
    const parts = []; for await (const c of process.stdin) parts.push(c);
    if (!(await readOne(Buffer.concat(parts)))) process.exit(1);
    return;
  }
  process.stdout.write(line({ ok: true, serve: true }));
  let buf = Buffer.alloc(0);
  for await (const c of process.stdin) {
    buf = Buffer.concat([buf, c]);
    while (buf.length >= 4 && buf.length >= 4 + buf.readUInt32BE(0)) {
      const end = 4 + buf.readUInt32BE(0); const image = buf.subarray(4, end); buf = buf.subarray(end);
      log('start'); await readOne(image);
    }
  }
}

/** reminders (#156): app Lời nhắc giả trong file JSON $FAKE_REMINDERS_FILE:
    { status?, mode?, lists: [{id,title}], items: [{ url, title, due, done, notes, list }] }. Cùng luật với RemindersRules.swift: chỉ thấy
    lời nhắc có url tawny://note/<ghi chú>?task=<khoá>. mode: error (không đọc được), old (helper chưa có lệnh này, thoát 64),
    crash-after-add (tạo xong thì thoát, không trả lời). $FAKE_REMINDERS_LOG nhận tên từng lệnh, $FAKE_REMINDERS_MS làm lệnh chậm lại. */
async function reminders(args) {
  const file = process.env.FAKE_REMINDERS_FILE;
  const db = { status: 'granted', mode: '', lists: [{ id: 'L1', title: 'Nhắc việc' }], items: [] };
  try { if (file) Object.assign(db, JSON.parse(readFileSync(file, 'utf8'))); } catch { /* chưa có file: kho trống */ }
  const store = () => { if (file) writeFileSync(file, JSON.stringify(db, null, 1)); };
  if (db.mode === 'old') { process.stderr.write('Cách dùng: …\n'); process.exit(64); }
  if (process.env.FAKE_REMINDERS_LOG) appendFileSync(process.env.FAKE_REMINDERS_LOG, args[0] + '\n');
  const out = obj => process.stdout.write(line(obj));
  if (args[0] === '--probe') { out({ ok: true }); return; }
  if (args[0] === '--status') { out({ ok: true, status: db.status }); return; }
  if (args[0] === '--ask') { if (db.status === 'prompt') { db.status = db.answer || 'granted'; store(); } out({ ok: true, status: db.status }); return; }
  let input = ''; if (args[0] === '--apply') for await (const c of process.stdin) input += c;
  if (process.env.FAKE_REMINDERS_MS) await new Promise(r => setTimeout(r, Number(process.env.FAKE_REMINDERS_MS)));
  if (db.status !== 'granted') { out({ ok: false, kind: 'denied', detail: 'giả' }); return; }
  if (db.mode === 'error') { out({ ok: false, kind: 'error', detail: 'giả' }); return; }
  const markOf = i => /^tawny:\/\/note\/([\w-]{1,64})\?task=(r[0-9a-f]{32})$/.exec(i.url || '');
  const find = key => db.items.find(i => markOf(i)?.[2] === key);
  if (args[0] === '--read') {
    out({ ok: true, lists: db.lists, items: db.items.filter(markOf).map(i => ({ key: markOf(i)[2], note: markOf(i)[1], title: i.title, due: i.due || '', done: !!i.done })) });
    return;
  }
  const req = JSON.parse(input);
  const results = req.ops.map(o => {
    const cur = find(o.key);
    if (o.op === 'add') {
      if (cur) return { key: o.key, ok: true, existed: true };
      if (req.list && !db.lists.some(l => l.id === req.list)) return { key: o.key, ok: false, kind: 'list' };
      if (!req.list && !db.lists.some(l => l.title === 'Tawny')) db.lists.push({ id: 'tawny-list', title: 'Tawny' });
      db.items.push({ url: `tawny://note/${o.note}?task=${o.key}`, title: o.title, due: o.due, done: o.done, notes: o.notes, list: req.list || db.lists.find(l => l.title === 'Tawny').id });
      return { key: o.key, ok: true };
    }
    if (!cur) return { key: o.key, ok: false, kind: 'missing' };
    if (o.op === 'remove') db.items.splice(db.items.indexOf(cur), 1);
    else for (const k of ['title', 'due', 'done']) if (o[k] !== undefined) cur[k] = o[k];
    return { key: o.key, ok: true };
  });
  store();
  if (db.mode === 'crash-after-add') process.exit(3);
  out({ ok: true, results });
}

const COMMANDS = { 'audio-tap': audioTap, events, 'mic-users': micUsers, decode, ocr, reminders };

const [cmd, ...rest] = process.argv.slice(2);
if (!COMMANDS[cmd]) {
  process.stderr.write(`Cách dùng: tawny-helper ${Object.keys(COMMANDS).join('|')}\n`);
  process.exit(64);
}
COMMANDS[cmd](rest);
