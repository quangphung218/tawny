#!/usr/bin/env node
/* Bộ tách người nói và voice-embed giả (#154): cùng dòng lệnh, stdin và stdout với bản thật, không cần model. Gọi bằng tên nào thì đóng vai đó.
   File JSON $FAKE_VOICES (đọc lại mỗi lần chạy): { segments: [[bắt đầu, kết thúc, người nói]], voices: { người nói: số thứ tự giọng } }.
   Giọng khác nhau cho vector vuông góc với nhau. embed: 'fail' thì voice-embed thoát mã 1; 'hang' thì không trả lời. */
import { readFileSync } from 'node:fs';
import path from 'node:path';

const cfg = JSON.parse(readFileSync(process.env.FAKE_VOICES, 'utf8'));
if (path.basename(process.argv[1]).startsWith('voice-embed') || process.argv[2] === '--embed') {
  if (cfg.embed === 'fail') { console.error('fake failure'); process.exit(1); }
  if (cfg.embed === 'hang') setInterval(() => {}, 1000);
  else for (const line of readFileSync(0, 'utf8').trim().split('\n')) {
    const [s, e] = line.split(' ').map(Number); const mid = (s + e) / 2;
    const who = cfg.segments.find(x => mid >= x[0] && mid <= x[1])?.[2] ?? 0; const voice = cfg.voices[who] ?? who;
    console.log([s, e, ...Array.from({ length: 16 }, (_, i) => (i === voice ? 1 : 0.0137 * ((i + who) % 3 + 1)))].join(' '));
  }
} else {
  console.log(`Duration : ${Math.max(...cfg.segments.map(x => x[1])).toFixed(3)} s`);
  for (const [s, e, who] of cfg.segments) console.log(`${s.toFixed(3)} -- ${e.toFixed(3)} speaker_${String(who).padStart(2, '0')}`);
}
