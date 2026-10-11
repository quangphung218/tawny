#!/usr/bin/env node
/* cunot-helper giả cho test (CU_NOT_HELPER trỏ tới file này): nhận lệnh con như native/cunot-helper.
   FAKE_HELPER_MODE=permission|die-after-2s|silent|cal-denied để giả lỗi; ghi pid vào $FAKE_HELPER_PIDS để test kiểm không còn tiến trình mồ côi. */
import { appendFileSync } from 'node:fs';

const MODE = process.env.FAKE_HELPER_MODE || '';
const RATE = 48000;
const PERMISSION_DETAIL = 'macOS chưa cho phép thu âm thanh hệ thống';

const line = obj => JSON.stringify(obj) + '\n';

/** Dừng như helper thật: SIGTERM/SIGINT hoặc stdin đóng */
function exitOnStop() {
  for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => process.exit(0));
  process.stdin.on('end', () => process.exit(0));
  process.stdin.on('error', () => process.exit(0));
  process.stdin.resume();
}

/** audio-tap: sóng sin 440 Hz float32 LE mono 48 kHz, từng khối 20 ms như IOProc */
function audioTap(args) {
  if (args.includes('--probe')) {
    process.stdout.write(line(MODE === 'permission' ? { ok: false, kind: 'permission', detail: PERMISSION_DETAIL } : { ok: true }));
    return;
  }
  if (process.env.FAKE_HELPER_PIDS) appendFileSync(process.env.FAKE_HELPER_PIDS, process.pid + '\n');
  if (MODE === 'permission') {
    process.stderr.write(line({ event: 'error', kind: 'permission', detail: PERMISSION_DETAIL }));
    process.exit(1);
  }
  exitOnStop();
  process.stdout.on('error', () => process.exit(0));
  process.stderr.write(line({ event: 'started', sampleRate: RATE }));
  if (MODE === 'silent') return;
  if (MODE === 'die-after-2s') setTimeout(() => process.exit(1), 2000);
  const block = RATE / 50;
  let n = 0;
  setInterval(() => {
    const buf = Buffer.alloc(block * 4);
    for (let i = 0; i < block; i++, n++) buf.writeFloatLE(0.5 * Math.sin(2 * Math.PI * 440 * n / RATE), i * 4);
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

const COMMANDS = { 'audio-tap': audioTap, events };

const [cmd, ...rest] = process.argv.slice(2);
if (!COMMANDS[cmd]) {
  process.stderr.write(`Cách dùng: cunot-helper ${Object.keys(COMMANDS).join('|')}\n`);
  process.exit(64);
}
COMMANDS[cmd](rest);
