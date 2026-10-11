#!/usr/bin/env node
/* cunot-helper giả cho test (CU_NOT_HELPER trỏ tới file này): nhận lệnh con như native/cunot-helper.
   FAKE_HELPER_MODE=permission|die-after-2s|silent để giả lỗi; ghi pid vào $FAKE_HELPER_PIDS để test kiểm không còn tiến trình mồ côi. */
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

const COMMANDS = { 'audio-tap': audioTap };

const [cmd, ...rest] = process.argv.slice(2);
if (!COMMANDS[cmd]) {
  process.stderr.write(`Cách dùng: cunot-helper ${Object.keys(COMMANDS).join('|')}\n`);
  process.exit(64);
}
COMMANDS[cmd](rest);
