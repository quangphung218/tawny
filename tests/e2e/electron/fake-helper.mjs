#!/usr/bin/env node
/* cunot-helper giả cho test (CU_NOT_HELPER trỏ tới file này): nhận lệnh con như native/cunot-helper.
   FAKE_HELPER_MODE=permission|unsupported|die-after-2s|silent|cal-denied để giả lỗi, mic-users để giả Zoom bật micro, other-after-2s để kênh máy im 2 giây đầu;
   ghi pid vào $FAKE_HELPER_PIDS để test kiểm không còn tiến trình mồ côi. */
import { appendFileSync, readFileSync } from 'node:fs';

const MODE = process.env.FAKE_HELPER_MODE || '';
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

/** audio-tap: sóng sin 440 Hz float32 LE mono 48 kHz, từng khối 20 ms như IOProc. other-after-2s: 2 giây đầu là im lặng (mẫu 0) */
function audioTap(args) {
  const fail = MODE === 'permission' ? { kind: 'permission', detail: PERMISSION_DETAIL }
    : MODE === 'unsupported' ? { kind: 'unsupported', detail: UNSUPPORTED_DETAIL } : null;
  if (args.includes('--probe')) {
    process.stdout.write(line(fail ? { ok: false, ...fail } : { ok: true }));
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
  if (MODE === 'silent') return;
  if (MODE === 'die-after-2s') setTimeout(() => process.exit(1), 2000);
  const block = RATE / 50;
  const quiet = MODE === 'other-after-2s' ? 2 * RATE : 0;
  let n = 0;
  setInterval(() => {
    const buf = Buffer.alloc(block * 4);
    for (let i = 0; i < block; i++, n++) buf.writeFloatLE(n < quiet ? 0 : 0.5 * Math.sin(2 * Math.PI * 440 * n / RATE), i * 4);
    process.stdout.write(buf);
  }, 20);
}

/** events: lịch giả. --status chỉ báo quyền; --from/--to trả 2 sự kiện hôm nay (một có giờ, một cả ngày) và 1 sự kiện ngày mai.
    FAKE_HELPER_MODE=cal-denied giả macOS chặn quyền lịch. */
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
  ].filter(e => new Date(e.start) < to && new Date(e.end) > from);
  process.stdout.write(line({ ok: true, calendars: 2, events: list }));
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

const COMMANDS = { 'audio-tap': audioTap, events, 'mic-users': micUsers };

const [cmd, ...rest] = process.argv.slice(2);
if (!COMMANDS[cmd]) {
  process.stderr.write(`Cách dùng: cunot-helper ${Object.keys(COMMANDS).join('|')}\n`);
  process.exit(64);
}
COMMANDS[cmd](rest);
