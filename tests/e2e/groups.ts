import { readdirSync } from 'node:fs';
import path from 'node:path';

/* Chia spec cho CI (.github/workflows/ci.yml).
   1. Nhóm: MACOS liệt kê phần chỉ chạy được trên macOS. playwright.electron.config.ts dùng cùng một biểu thức cho grep (job macOS) và
      grepInvert (job Linux), nên mỗi test Electron thuộc đúng một nhóm.
   2. Shard: chia theo file, cân bằng theo số giây đo trên CI (durations.json), không theo số test như --shard của Playwright.
   tests/unit/e2e-groups.test.ts kiểm cả hai phần. */

export const DIR = import.meta.dirname;

/** Lý do một spec hay một số test phải chạy trên macOS. tests: đoạn đầu của tên test; bỏ trống là cả file.
    front: test cần cửa sổ chính ở trước các app khác; app do worker khác mở sẽ lấy focus, nên phần này chạy với 1 worker.
    Cũng dùng cho test chiếm CPU lâu, không chạy cùng lúc với test khác được. */
export interface MacOnly { spec: string; tests?: string[]; reason: string; front?: true }

const STAYS = 'closing the main window keeps the app running on macOS only; on Linux the app quits (main.ts window-all-closed)';

export const MACOS: MacOnly[] = [
  { spec: 'electron/busy-sound.spec.ts', reason: 'checks the recorded system audio against the macOS helper pipe and Core Audio timing. Each test keeps one or two cores busy for 5 s; two at once leave no CPU for the audio processes on a runner', front: true },
  { spec: 'electron/companion.spec.ts', tests: ['đang ghi: rời cửa sổ chính thì lời thoại hiện trong 1 giây', 'đang ghi: rời cửa sổ chính thì lời thoại hiện, không lấy focus', 'cửa sổ chính bị cửa sổ khác che kín'], reason: STAYS, front: true },
  { spec: 'electron/diarize-native.spec.ts', reason: 'needs the macOS diarization binary and model (npm run diarize:fetch); skips itself on CI' },
  { spec: 'electron/import-stream.spec.ts', reason: 'decodes the file in tawny-helper (AVFoundation); decode is available on macOS only' },
  { spec: 'electron/import-stream-real.spec.ts', reason: 'needs the real tawny-helper (node scripts/build-native.mjs); skips itself on CI' },
  { spec: 'electron/inbox.spec.ts', reason: 'the first test picks the folder next to the iCloud Drive button, which exists on macOS only; the other tests use that folder' },
  { spec: 'electron/locale.spec.ts', tests: ['chọn Tiếng Việt ở Cài đặt'], reason: 'checks the menu bar icon, which exists on macOS only' },
  { spec: 'electron/lost-sound.spec.ts', reason: 'suspends the Chromium audio process; checked against Core Audio timing' },
  { spec: 'electron/meeting-detect.spec.ts', reason: `the card appears while the main window is closed or another app is in front; ${STAYS}`, front: true },
  { spec: 'electron/menubar-popup.spec.ts', reason: `menu bar icon and Dock; ${STAYS}`, front: true },
  { spec: 'electron/mic-lost.spec.ts', reason: `closes the main window while recording and reads the companion window; ${STAYS}` },
  { spec: 'electron/mic-silence.spec.ts', reason: 'opens the microphone and sound panes of System Settings; Linux has no common pane' },
  { spec: 'electron/quit-deadline.spec.ts', tests: ['GPU process không trả lời: ⌘Q', 'GPU process không trả lời, trang chặn đóng', 'GPU process không trả lời khi có cửa sổ nổi'], reason: 'the wait for the GPU process while a window closes is in the macOS window code of Chromium' },
  { spec: 'electron/screen-text.spec.ts', tests: ['helper thật: ba ảnh', 'helper thật: đọc đúng'], reason: 'needs the real tawny-helper (Apple Vision); skips itself on CI' },
  { spec: 'electron/share-pdf.spec.ts', reason: 'reads the PDF back with PDFKit (osascript)' },
  { spec: 'electron/top-spacing.spec.ts', tests: ['Electron: thanh tiêu đề chuẩn'], reason: 'measures the macOS title bar' },
  { spec: 'electron/translate.spec.ts', reason: `closes the main window while recording and reads the companion window; ${STAYS}` },
  { spec: 'electron/two-tracks.spec.ts', tests: ['cài mới: nguồn micro và âm thanh máy', '#287 lời thoại trực tiếp', 'không có quyền: Chỉ ghi giọng tôi'], reason: `opens the screen recording pane of System Settings (macOS only), or closes the main window while recording; ${STAYS}` },
  { spec: 'electron/updates.spec.ts', reason: 'the macOS installer needs ditto, codesign and plutil' },
  { spec: 'electron/voices-native.spec.ts', reason: 'needs the macOS diarization binary and the voices of `say`; skips itself on CI' },
  { spec: 'electron/whisper-dev.spec.ts', reason: 'needs whisper.cpp with Metal (npm run whisper:dev); skips itself on CI' },
];

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Playwright so grep với "<project> <file> <describe> <tên test> <tag>" */
const grepOf = (list: MacOnly[]) => new RegExp(list.map(m => esc(m.spec) + (m.tests ? ` (?:.* )?(?:${m.tests.map(esc).join('|')})` : ' ')).join('|'));
export const MACOS_GREP = grepOf(MACOS);

/** Nhóm của playwright.electron.config.ts, chọn bằng E2E_GROUP. Không đặt: đủ bộ (máy dev, push lên main). Ba nhóm còn lại cộng lại là đủ bộ. */
export function electronGroup(group = process.env.E2E_GROUP || 'all'): { files: string[]; grep?: RegExp; grepInvert?: RegExp } {
  const mac = (front: boolean) => { const list = MACOS.filter(m => !!m.front === front); return { files: list.map(m => m.spec), grep: grepOf(list) }; };
  switch (group) {
    case 'all': return { files: specFiles('electron') };
    case 'linux': return { files: linuxSpecs(), grepInvert: MACOS_GREP };
    case 'macos-front': return mac(true);
    case 'macos-rest': return mac(false);
    default: throw new Error(`E2E_GROUP="${group}": expected linux, macos-front, macos-rest or nothing`);
  }
}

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
