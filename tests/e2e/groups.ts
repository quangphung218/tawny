import { readdirSync } from 'node:fs';
import path from 'node:path';

/* Chia spec cho CI (.github/workflows/ci.yml).
   1. Nhóm: MACOS liệt kê phần chỉ chạy được trên macOS. playwright.electron.config.ts dùng cùng một biểu thức cho grep (job macOS) và
      grepInvert (job Linux), nên mỗi test Electron thuộc đúng một nhóm.
   2. Shard: chia theo file, cân bằng theo số giây đo trên CI (durations.json), không theo số test như --shard của Playwright.
   tests/unit/e2e-groups.test.ts kiểm cả hai phần. */

export const DIR = import.meta.dirname;

/** Lý do một spec hay một số test phải chạy trên macOS. tests: đoạn đầu của tên test; bỏ trống là cả file. */
export interface MacOnly { spec: string; tests?: string[]; reason: string }

const HELPER = 'records the sound of the computer through tawny-helper (Core Audio tap); preload.ts exposes sysAudio on macOS only';
const STAYS = 'closing the main window keeps the app running on macOS only; on Linux the app quits (main.ts window-all-closed)';
const DETECT = 'meeting detection reads which app uses the microphone through tawny-helper; preload.ts exposes meetingDetect on macOS only';

export const MACOS: MacOnly[] = [
  { spec: 'electron/auto-shot.spec.ts', tests: ['AS-01 '], reason: HELPER },
  { spec: 'electron/calendar.spec.ts', reason: 'macOS Calendar (EventKit); preload.ts exposes calendar on macOS only' },
  { spec: 'electron/companion.spec.ts', tests: ['đang ghi: rời cửa sổ chính', 'cửa sổ chính bị cửa sổ khác che kín'], reason: STAYS },
  { spec: 'electron/diarize.spec.ts', reason: HELPER },
  { spec: 'electron/diarize-native.spec.ts', reason: 'needs the macOS diarization binary and model (npm run diarize:fetch); skips itself on CI' },
  { spec: 'electron/import-stream.spec.ts', reason: 'decodes the file in tawny-helper (AVFoundation); decode is available on macOS only' },
  { spec: 'electron/import-stream-real.spec.ts', reason: 'needs the real tawny-helper (node scripts/build-native.mjs); skips itself on CI' },
  { spec: 'electron/inbox.spec.ts', reason: 'the first test picks the folder next to the iCloud Drive button, which exists on macOS only; the other tests use that folder' },
  { spec: 'electron/locale.spec.ts', tests: ['chọn Tiếng Việt ở Cài đặt'], reason: 'checks the menu bar icon, which exists on macOS only' },
  { spec: 'electron/lost-sound.spec.ts', reason: 'suspends the Chromium audio process; checked against Core Audio timing' },
  { spec: 'electron/meeting-detect.spec.ts', reason: DETECT },
  { spec: 'electron/menubar-popup.spec.ts', reason: `menu bar icon and Dock; ${STAYS}` },
  { spec: 'electron/mic-lost.spec.ts', reason: HELPER },
  { spec: 'electron/mic-silence.spec.ts', reason: 'opens the microphone and sound panes of System Settings; Linux has no common pane' },
  { spec: 'electron/reminders.spec.ts', reason: 'Apple Reminders (EventKit); preload.ts exposes reminders on macOS only' },
  { spec: 'electron/screen-text.spec.ts', reason: 'reads text with Apple Vision in tawny-helper; preload.ts exposes ocr on macOS only' },
  { spec: 'electron/share-pdf.spec.ts', reason: 'reads the PDF back with PDFKit (osascript)' },
  { spec: 'electron/speakers.spec.ts', reason: HELPER },
  { spec: 'electron/system-audio.spec.ts', reason: HELPER },
  { spec: 'electron/top-spacing.spec.ts', tests: ['Electron: thanh tiêu đề chuẩn'], reason: 'measures the macOS title bar' },
  { spec: 'electron/translate.spec.ts', reason: HELPER },
  { spec: 'electron/two-tracks.spec.ts', reason: HELPER },
  { spec: 'electron/updates.spec.ts', reason: 'the macOS installer needs ditto, codesign and plutil' },
  { spec: 'electron/voices.spec.ts', reason: HELPER },
  { spec: 'electron/voices-native.spec.ts', reason: 'needs the macOS diarization binary and the voices of `say`; skips itself on CI' },
  { spec: 'electron/whisper-dev.spec.ts', reason: 'needs whisper.cpp with Metal (npm run whisper:dev); skips itself on CI' },
];

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Playwright so grep với "<project> <file> <describe> <tên test> <tag>" */
export const MACOS_GREP = new RegExp(MACOS.map(m => esc(m.spec) + (m.tests ? ` (?:.* )?(?:${m.tests.map(esc).join('|')})` : ' ')).join('|'));

/** Mọi spec của `npm run test:e2e`, đường dẫn tính từ tests/e2e. qa/ có config riêng. */
export function specFiles(suite: 'web' | 'electron', dir = DIR): string[] {
  return readdirSync(dir, { recursive: true }).map(f => String(f).split(path.sep).join('/'))
    .filter(f => f.endsWith('.spec.ts') && !f.startsWith('qa/') && f.startsWith('electron/') === (suite === 'electron')).sort();
}

/** Spec có ít nhất một test chạy trên Linux */
export const linuxSpecs = () => specFiles('electron').filter(f => !MACOS.some(m => m.spec === f && !m.tests));

/** Spec dài nhất trước, mỗi lần đặt vào shard đang ngắn nhất. Spec chưa có số đo tính bằng trung bình. */
export function planShards(files: string[], seconds: Record<string, number>, total: number): string[][] {
  const known = files.filter(f => f in seconds).map(f => seconds[f]);
  const mean = known.length ? known.reduce((a, b) => a + b, 0) / known.length : 1;
  const cost = (f: string) => seconds[f] ?? mean;
  const shards = Array.from({ length: total }, () => ({ sum: 0, files: [] as string[] }));
  for (const f of [...files].sort((a, b) => cost(b) - cost(a) || (a < b ? -1 : 1))) {
    const s = shards.reduce((a, b) => (b.sum < a.sum ? b : a));
    s.sum += cost(f); s.files.push(f);
  }
  return shards.map(s => s.files);
}

/** testMatch cho E2E_SHARD="2/3"; không đặt biến thì mọi spec. Giá trị sai thì báo lỗi, không chạy nhầm cả bộ hay không test nào. */
export function shardMatch(files: string[], seconds: Record<string, number>, shard = process.env.E2E_SHARD): string[] {
  if (!shard) return files.map(f => `**/tests/e2e/${f}`);
  const m = /^([1-9]\d*)\/([1-9]\d*)$/.exec(shard);
  if (!m || +m[1] > +m[2]) throw new Error(`E2E_SHARD="${shard}": expected "current/total", for example "2/3"`);
  const mine = planShards(files, seconds, +m[2])[+m[1] - 1];
  if (!mine.length) throw new Error(`E2E_SHARD="${shard}": this shard has no spec, use fewer shards`);
  return mine.map(f => `**/tests/e2e/${f}`);
}
