import { execFileSync } from 'node:child_process';
import { accessSync, constants, existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { launchApp, removeTempDir, ROOT, type Launched } from './launch';

/* Nhận giọng bằng binary và model thật (#154) trong Electron: bộ tách, voice-embed và handler IPC như app chạy. Giọng do `say` đọc, không phải
   giọng của ai. Cuộc họp đầu có hai người được đặt tên; cuộc họp sau có hai người đó nói câu khác, và một người lạ.
   Bỏ qua khi chưa có binary và model (npm run diarize:fetch), như diarize-native.spec.ts. */
const DIR = path.join(ROOT, 'resources', 'diarize'); const RATE = 16000; const VOICES = ['Samantha', 'Daniel', 'Fred'];
const ready = (() => {
  try { for (const b of ['sherpa-onnx-offline-speaker-diarization', 'voice-embed']) accessSync(path.join(DIR, 'bin', b), constants.X_OK); if (!VOICES.every(v => new RegExp(`^${v}\\s`, 'm').test(execFileSync('say', ['-v', '?'], { encoding: 'utf8' })))) return false; } catch { return false; }
  return ['pyannote-segmentation-3-0.onnx', '3dspeaker_speech_campplus_sv_en_voxceleb_16k.onnx'].every(f => existsSync(path.join(DIR, f)));
})();
test.skip(process.platform !== 'darwin' || !ready, 'Chưa có binary, model tách người nói (npm run diarize:fetch) hay giọng của say');
const tmp = mkdtempSync(path.join(tmpdir(), 'tawny-voices-native-')); let run: Launched | null = null; let n = 0;
test.afterEach(async () => { await run?.close().catch(() => {}); run = null; });
test.afterAll(() => { removeTempDir(tmp); });

/** WAV các lượt nói nối tiếp, cách nhau 1 giây; giờ bắt đầu từng lượt */
function meeting(turns: [voice: string, text: string][]) {
  const at: { voice: string; mid: number }[] = []; const parts: Buffer[] = []; let t = 0;
  for (const [voice, text] of turns) {
    const f = path.join(tmp, `${n++}.wav`); execFileSync('say', ['-v', voice, '-o', f, '--file-format=WAVE', `--data-format=LEI16@${RATE}`, text]);
    const b = readFileSync(f); const i = b.indexOf('data'); const pcm = b.subarray(i + 8, i + 8 + b.readUInt32LE(i + 4)); const s = pcm.length / 2 / RATE;
    at.push({ voice, mid: t + s / 2 }); parts.push(pcm, Buffer.alloc(RATE * 2)); t += s + 1;
  }
  const pcm = Buffer.concat(parts); const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(RATE, 24); h.writeUInt32LE(RATE * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return { wav: Buffer.concat([h, pcm]).toString('base64'), seconds: t, at };
}
const LONG = [
  'Good morning everyone, thanks for joining the weekly planning meeting today. I would like to start with the release schedule, and then we can talk about the open questions from last week.',
  'Thanks. I finished the report yesterday and I will share it with the team this afternoon. There are two problems in the payment service that we need to discuss before the end of the month.',
  'Let us look at the budget for the next quarter. We spent less than we expected on travel, so there is some room for the new hardware that the support team asked for in October.',
  'I spoke with the customer on Tuesday and they are happy with the first version. They asked for a simpler export, and they want to see the new design before we start building it.',
  'My name is not in your list yet, because this is the first time that I join this meeting. I work on the website, and I am here to learn how the two teams plan their work together.',
];

test('giọng thật: cuộc họp sau điền đúng hai tên, người lạ để trống', async () => {
  test.setTimeout(180_000); run = await launchApp({ env: { TAWNY_DIARIZE_DIR: DIR } }); const { page, userData } = run;
  /** Tách, rồi báo cụm nào là người nào; trả tên app gợi ý theo giọng */
  const hold = async (id: number, note: string, m: ReturnType<typeof meeting>) => {
    const r = await page.evaluate(([id, b64, s]) => (window as any).tawny.diarize.run(id, Uint8Array.from(atob(b64 as string), c => c.charCodeAt(0)), s), [id, m.wav, m.seconds] as const); expect(r.ok).toBe(true);
    const who = Object.fromEntries(m.at.map(({ voice, mid }) => [voice, r.segments.find(([s, e]: number[]) => mid >= s && mid <= e)?.[2]])); expect(new Set(Object.values(who)).size).toBe(Object.keys(who).length);
    return page.evaluate(([id, note, who]) => (window as any).tawny.voices.bind(id, note, who, []), [id, note, who] as const);
  };
  await page.evaluate(() => (window as any).tawny.voices.enable(true));
  expect(await hold(1, 'n1', meeting([['Samantha', LONG[0]], ['Daniel', LONG[1]]]))).toEqual({ names: {}, kept: [] });
  expect(await page.evaluate(() => (window as any).tawny.voices.set('n1', [{ id: 'Samantha', name: 'Lan' }, { id: 'Daniel', name: 'Hùng' }]))).toEqual({ need: [] });
  expect(await hold(2, 'n2', meeting([['Daniel', LONG[2]], ['Fred', LONG[4]], ['Samantha', LONG[3]]]))).toEqual({ names: { Daniel: 'Hùng', Samantha: 'Lan' }, kept: [] });
  const saved = JSON.parse(readFileSync(path.join(userData, 'voices.json'), 'utf8')); expect(saved.profiles[0].samples[0].embedding).toHaveLength(512);
  expect(readFileSync(path.join(userData, 'logs', 'diarize.log'), 'utf8')).toMatch(/voices: 3 of 3 speakers heard in \d+ s/);
});
