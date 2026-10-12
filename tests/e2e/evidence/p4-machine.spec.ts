import { execSync, spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { _electron as electron, expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test';
import { INTERVIEW_ID, noteOf, passPrecheck } from '../recording/helpers';
import { launchApp, ROOT, STORE_KEY } from '../electron/launch';

/* Thử trên máy thật P4 (docs/p4-evidence/README.md): âm thanh của máy, whisper và Ollama thật, không có server giả hay micro giả.
   Âm thanh của máy thử theo đúng thứ tự của app: cunot-helper (audio-tap qua window.cuNot.sysAudio) trước, rồi getDisplayMedia.
   Mỗi bước giới hạn 60 giây; lỗi, hết giờ hay bị quyền macOS chặn thì ghi kết quả rồi đi tiếp, không thử lại.
   Kết quả ghi vào docs/p4-evidence/results.json, ảnh có khung đỏ như p3-before.spec.ts.
   Chỉ chạy khi gọi đích danh: P4_MACHINE=1 npx playwright test tests/e2e/evidence/p4-machine.spec.ts */

test.skip(!process.env.P4_MACHINE, 'Chỉ chạy khi đặt P4_MACHINE=1');
test.describe.configure({ mode: 'serial' });

const OUT = path.join(ROOT, 'docs', 'p4-evidence');
const APP = path.join(ROOT, 'release', 'mac-arm64', 'CuNot.app');
const STEP_MS = 60_000;
const SAY_TEXT = 'Xin chào, đây là thử thu âm thanh của máy';
const OLLAMA = 'http://127.0.0.1:11434';
/** RMS (biên độ -1..1) trên ngưỡng này coi như có tiếng: khoảng -40 dBFS, trên mức nhiễu của luồng loopback im lặng */
const RMS_PASS = 0.01;

type Verdict = 'Đạt' | 'Không đạt' | 'Chưa thử';
interface StepResult { result: Verdict; measure: string; reason: string; shots: string[] }
const results: Record<string, StepResult> = {};

/** Chữ toast của src/recording/capture.ts trên desktop */
const B_STARTED = 'Đã bắt đầu ghi micro và âm thanh của máy';
const B_FAILED = ['Không thu được âm thanh của máy', 'Không trộn được âm thanh của máy'];
/** Chấm bước (b) chỉ qua toast: 'Đạt' khi có toast bắt đầu ghi kèm âm thanh của máy và không có toast thất bại.
    Toast gợi ý 'Cú Nốt thu thêm âm thanh của máy (Zoom, Meet…).' hiện trước khi thu nên không tính.
    Ví dụ: ['Cú Nốt thu thêm âm thanh của máy (Zoom, Meet…).', 'Không thu được âm thanh của máy. Mình chỉ ghi từ micro.']
    → 'Không đạt' (có toast thất bại, không có toast bắt đầu ghi kèm âm thanh của máy). */
function judgeB(toasts: string[]): { result: Verdict; reason: string } {
  const failed = toasts.filter(t => B_FAILED.some(f => t.includes(f)));
  if (failed.length) return { result: 'Không đạt', reason: `Có toast thất bại: ${failed.map(t => `"${t}"`).join(', ')}` };
  if (!toasts.some(t => t.includes(B_STARTED))) return { result: 'Không đạt', reason: `Không thấy toast "${B_STARTED}."` };
  return { result: 'Đạt', reason: '' };
}
const env: Record<string, string> = {};

let app: ElectronApplication;
let page: Page;
let userData = '';
let noteId = '';
let say: ChildProcess | undefined;
const voice = (() => { try { return /^Linh\s/m.test(execSync('say -v "?"', { encoding: 'utf8' })) ? 'Linh' : ''; } catch { return ''; } })();

/** Phát SAY_TEXT qua loa `times` lần liên tiếp, không chờ */
function speak(times = 1) {
  const args = [...(voice ? ['-v', voice] : []), SAY_TEXT];
  const once = (left: number) => { if (left <= 0) return; say = spawn('say', args, { stdio: 'ignore' }); say.on('exit', () => once(left - 1)); say.on('error', () => {}); };
  once(times);
}
function hush() { say?.removeAllListeners('exit'); say?.kill(); say = undefined; }

/** Ném lỗi khi bước đã hết giờ, để phần còn lại của bước không chạy ngầm song song với bước sau */
function alive(signal: AbortSignal) { if (signal.aborted) throw new Error('Bước đã hết giờ, dừng sớm'); }
/** Chờ `ms` theo từng nhịp 250 ms, dừng ngay khi bước hết giờ */
async function wait(ms: number, signal: AbortSignal) {
  for (const end = Date.now() + ms; Date.now() < end;) { alive(signal); await page.waitForTimeout(Math.min(250, end - Date.now())); }
  alive(signal);
}

/** Chạy một bước có giới hạn 60 giây; lỗi thì ghi 'Không đạt' kèm thông báo lỗi, không ném tiếp.
    Hết giờ thì bật cờ huỷ: các chỗ chờ dài trong bước kiểm cờ qua alive()/wait() và dừng sớm. */
async function step(key: string, fn: (r: StepResult, signal: AbortSignal) => Promise<void>) {
  const r: StepResult = { result: 'Không đạt', measure: '', reason: '', shots: [] };
  results[key] = r;
  const ac = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([fn(r, ac.signal), new Promise((_, rej) => { timer = setTimeout(() => { ac.abort(); rej(new Error(`Hết ${STEP_MS / 1000} giây`)); }, STEP_MS); })]);
  } catch (e) {
    r.result = 'Không đạt';
    // Lỗi của expect có mã màu ANSI và dòng đầu chỉ là tên matcher: bỏ màu, giữ thêm dòng Locator
    const msg = (e as Error).message.replace(/\x1b\[[0-9;]*m/g, '').split('\n').map(l => l.trim()).filter(Boolean);
    r.reason = [r.reason, msg[0], msg.find(l => l.startsWith('Locator:'))].filter(Boolean).join('; ');
  } finally {
    clearTimeout(timer); ac.abort(); hush();
    await page.evaluate(() => document.querySelectorAll('.p4-evidence-box').forEach(b => b.remove())).catch(() => {});
  }
}

/** Vẽ khung đỏ đè lên phần tử (lớp phủ position:fixed như p3-before.spec.ts) rồi chụp ảnh */
async function shoot(r: StepResult, targets: Locator[], file: string) {
  for (const t of targets) await expect(t).toBeVisible();
  await targets[0].scrollIntoViewIfNeeded();
  await page.evaluate(() => document.querySelectorAll('.p4-evidence-box').forEach(b => b.remove()));
  for (const t of targets) {
    await t.evaluate(el => {
      const rc = el.getBoundingClientRect(); const pad = 4;
      const box = document.createElement('div');
      box.className = 'p4-evidence-box';
      Object.assign(box.style, {
        position: 'fixed', left: `${rc.left - pad}px`, top: `${rc.top - pad}px`, width: `${rc.width + pad * 2}px`, height: `${rc.height + pad * 2}px`,
        border: '4px solid #e00', borderRadius: '8px', boxSizing: 'border-box', pointerEvents: 'none', zIndex: '2147483647',
      });
      document.body.appendChild(box);
    });
  }
  await page.screenshot({ path: path.join(OUT, file) });
  await page.evaluate(() => document.querySelectorAll('.p4-evidence-box').forEach(b => b.remove()));
  r.shots.push(file);
}

async function closeModals() {
  for (let i = 0; i < 3 && await page.locator('#modal-root .modal').count(); i++) {
    await page.locator('#modal-root [data-action="close-modal"]').first().click().catch(() => {});
    await page.waitForTimeout(300);
  }
}
async function go(hash: string) { await page.evaluate(h => { location.hash = h; }, hash); }

/** Bản đóng gói nếu có (có NSAudioCaptureUsageDescription trong Info.plist), không thì chạy từ mã nguồn như các test Electron khác */
async function open() {
  const whisperBin = process.env.CU_NOT_WHISPER_BIN || (existsSync(path.join(ROOT, 'resources', 'whisper', 'bin', 'whisper-server')) ? path.join(ROOT, 'resources', 'whisper', 'bin', 'whisper-server') : '');
  if (existsSync(APP)) {
    env.build = `Đã đóng gói (${path.relative(ROOT, APP)})`;
    userData = mkdtempSync(path.join(tmpdir(), 'cu-not-p4-'));
    const e = { ...process.env, CU_NOT_USER_DATA: userData } as Record<string, string>;
    app = await electron.launch({ executablePath: path.join(APP, 'Contents', 'MacOS', 'CuNot'), args: ['--use-mock-keychain'], env: e });
    page = await app.firstWindow();
    // Bỏ qua onboarding như launchApp
    await page.waitForFunction(k => !!localStorage.getItem(k), STORE_KEY);
    await page.evaluate(k => { const s = JSON.parse(localStorage.getItem(k) as string); s.settings.onboarded = true; localStorage.setItem(k, JSON.stringify(s)); }, STORE_KEY);
    await page.reload();
  } else {
    env.build = 'Chưa đóng gói (launchApp, chạy Electron từ mã nguồn): thiếu NSAudioCaptureUsageDescription trong Info.plist nên kết quả âm thanh của máy chưa đại diện cho bản phát hành';
    // Không có micro giả: dùng micro và quyền thật của macOS qua handler trong electron/main.ts
    const run = await launchApp({ env: { CU_NOT_WHISPER_BIN: whisperBin || 'off' } });
    ({ app, page, userData } = run);
  }
  await expect(page.locator('#view h1').first()).toBeVisible();
}

test.beforeAll(async () => {
  test.setTimeout(240_000);
  mkdirSync(OUT, { recursive: true });
  const sh = (cmd: string) => { try { return execSync(cmd, { encoding: 'utf8' }).trim(); } catch (e) { return `lỗi: ${(e as Error).message.split('\n')[0]}`; } };
  env.os = sh('sw_vers').replace(/\s*\n\s*/g, ' · ').replace(/:\s+/g, ': ');
  env.arch = process.arch;
  env.voice = voice || 'mặc định (không có giọng Linh)';
  await open();
  env.electron = await app.evaluate(() => process.versions.electron);
  // Phân biệt nguyên nhân khi getDisplayMedia bị từ chối: quyền macOS hay không có nguồn màn hình (electron/main.ts trả {})
  env.permissions = await app.evaluate(async ({ desktopCapturer, systemPreferences }) => {
    const sources = await desktopCapturer.getSources({ types: ['screen'] }).then(s => String(s.length), e => `lỗi ${(e as Error).message}`);
    return `micro: ${systemPreferences.getMediaAccessStatus('microphone')}, ghi màn hình: ${systemPreferences.getMediaAccessStatus('screen')}, desktopCapturer screen: ${sources}`;
  });
  env.whisper = (await page.evaluate(() => (window as any).cuNot?.whisper?.endpoint as string | undefined)) || 'không có (thiếu resources/whisper và CU_NOT_WHISPER_BIN)';
  env.helper = helperPath();
});

/** cunot-helper mà tiến trình chính sẽ chạy (findHelper trong electron/system-audio.ts) */
function helperPath() {
  const set = process.env.CU_NOT_HELPER;
  if (set === 'off') return 'tắt (CU_NOT_HELPER=off)';
  const file = set || (existsSync(APP) ? path.join(APP, 'Contents', 'Resources', 'native', 'cunot-helper') : path.join(ROOT, 'resources', 'native', 'cunot-helper'));
  return existsSync(file) ? path.relative(ROOT, file) : `không có ${path.relative(ROOT, file)} (npm run dist:mac hoặc node scripts/build-native.mjs)`;
}

const STEPS: [string, string][] = [
  ['a-helper', '(a) Âm thanh của máy qua cunot-helper: `audio-tap --probe`, đo RMS 5 giây khi phát `say`'],
  ['a', '(a) Âm thanh của máy qua getDisplayMedia (đường dự phòng), đo RMS 5 giây khi phát `say`'],
  ['b', '(b) Ghi qua giao diện: Micro và âm thanh của máy, 15 giây, Dừng'],
  ['b-whisper', '(b) Lời thoại bằng whisper thật'],
  ['c', '(c) Tóm tắt bằng Ollama thật'],
];
const cell = (s: string) => s.replace(/\|/g, '\\|').replace(/\n/g, ' ');
const NOTES_TITLE = '### Nhận xét (viết tay, spec giữ lại khi chạy lại)';
/** Ảnh của spec: [file, nội dung, chữ cũ (trước f1), chữ mới] */
const SHOTS: [string, string, string, string][] = [
  ['d1-badge-am-thanh-cua-may.png', 'badge hàng "Âm thanh của máy" ở Cài đặt › Quyền của app', '"Hỏi mỗi lần ghi"', '"Thu khi chọn nguồn này"'],
  ['d2-toast-bat-dau-ghi.png', 'thông báo khi bắt đầu ghi', '"Đã bắt đầu ghi micro và âm thanh tab."', '"Đã bắt đầu ghi micro và âm thanh của máy."'],
  ['d3-loi-thoai-whisper.png', 'đoạn lời thoại đầu tiên từ whisper thật', '—', '—'],
  ['d4-tom-tat-ollama.png', 'mục Tổng quan do Ollama thật tạo', '—', '—'],
];
/** Khối nhận xét viết tay của README cũ (từ dòng '### Nhận xét' tới trước '## Ảnh'), tiêu đề đổi thành NOTES_TITLE; không có thì rỗng */
function oldNotes(): string {
  const file = path.join(OUT, 'README.md');
  if (!existsSync(file)) return '';
  const lines = readFileSync(file, 'utf8').split('\n');
  const from = lines.findIndex(l => l.startsWith('### Nhận xét'));
  if (from < 0) return '';
  const to = lines.findIndex((l, i) => i > from && l.startsWith('## Ảnh'));
  const block = lines.slice(from, to < 0 ? undefined : to);
  block[0] = NOTES_TITLE;
  return block.join('\n').trimEnd();
}
/** Viết lại docs/p4-evidence/README.md từ kết quả lần chạy này, giữ khối nhận xét viết tay */
function report() {
  const rows = STEPS.map(([k, name]) => {
    const r = results[k] || { result: 'Chưa thử', measure: '', reason: 'Lần chạy dừng trước bước này', shots: [] };
    return `| ${name} | ${r.result} | ${cell(r.measure) || '—'} | ${cell(r.reason) || '—'} | ${r.shots.map(f => `[\`${f}\`](${f})`).join('<br>') || '—'} |`;
  });
  const notes = oldNotes();
  const shots = SHOTS.map(([f, what, before, after]) => `| ${existsSync(path.join(OUT, f)) ? `[\`${f}\`](${f})` : 'chưa có (bước chưa chạy tới)'} | ${what} | ${before} | ${after} |`);
  writeFileSync(path.join(OUT, 'README.md'), `# Thử trên máy thật P4: âm thanh của máy, whisper và Ollama

Kết quả chạy \`tests/e2e/evidence/p4-machine.spec.ts\` trên máy thật, không dùng micro giả, whisper giả hay Ollama giả. File này do spec tự viết lại sau mỗi lần chạy, giữ nguyên khối nhận xét viết tay; số đo thô nằm trong [\`results.json\`](results.json).

## Môi trường

- macOS: ${env.os}
- Kiến trúc: ${env.arch}
- Electron: ${env.electron || 'chưa đọc được'}
- Bản chạy: ${env.build}
- Quyền macOS lúc mở app: ${env.permissions || 'chưa đọc được'}
- cunot-helper: ${env.helper || 'chưa đọc được'}
- whisper: ${env.whisper || 'chưa đọc được'}
- Giọng \`say\`: ${env.voice}
- Thời điểm chạy: ${new Date().toISOString()}

## Kết quả

| Bước | Kết quả | Số đo | Lý do | Ảnh |
| --- | --- | --- | --- | --- |
${rows.join('\n')}

Mỗi bước giới hạn 60 giây. Bước lỗi, hết giờ hoặc bị quyền macOS chặn thì ghi Không đạt kèm lý do rồi đi tiếp, không thử lại.
${notes ? `\n${notes}\n` : ''}
## Ảnh (khung đỏ là phần cần nhìn)

| Ảnh | Nội dung | Chữ cũ (trước f1) | Chữ mới |
| --- | --- | --- | --- |
${shots.join('\n')}

Ảnh chỉ có khi bước tương ứng chạy tới chỗ chụp.

## Chụp lại

\`\`\`sh
P4_MACHINE=1 npx playwright test tests/e2e/evidence/p4-machine.spec.ts
\`\`\`

Cần loa bật tiếng (bước a, b phát \`say\`), quyền Micro và Ghi màn hình và âm thanh hệ thống cho app chạy test (bản đóng gói: \`CuNot.app\`; chạy từ mã nguồn: Electron và app Terminal) trong Cài đặt hệ thống › Quyền riêng tư và bảo mật. Bước (a) thử \`cunot-helper\` trước như app, rồi getDisplayMedia; helper lấy từ \`CU_NOT_HELPER\`, từ \`CuNot.app\`, hoặc từ \`resources/native\` (\`node scripts/build-native.mjs\`). Có \`release/mac-arm64/CuNot.app\` (\`npm run dist:mac\`) thì spec mở bản đóng gói, không thì chạy Electron từ mã nguồn như \`tests/e2e/electron/launch.ts\`. whisper thật lấy từ \`resources/whisper\` (\`bash scripts/fetch-whisper.sh\`) hoặc \`CU_NOT_WHISPER_BIN\`/\`CU_NOT_WHISPER_MODEL\`. Ollama thật ở \`${OLLAMA}\`, dùng model đầu tiên trong \`/api/tags\`. Các bước kiểm tay xem [docs/desktop.md](../desktop.md#kiểm-tra-âm-thanh-của-máy).
`);
}

test.afterAll(async () => {
  hush();
  writeFileSync(path.join(OUT, 'results.json'), JSON.stringify({ env, results }, null, 2) + '\n');
  report();
  await app?.close().catch(() => {});
  if (userData) rmSync(userData, { recursive: true, force: true });
});

test('(a) âm thanh của máy: cunot-helper rồi getDisplayMedia, RMS vượt ngưỡng khi phát say', async () => {
  test.setTimeout(STEP_MS * 2 + 30_000);
  // Đường chính: tiến trình chính chạy cunot-helper (con của app, nên macOS tính quyền cho app), PCM về qua MessagePort
  await step('a-helper', async r => {
    if (!(await page.evaluate(() => !!(window as any).cuNot?.sysAudio))) { r.result = 'Chưa thử'; r.reason = 'Bản chạy không có window.cuNot.sysAudio'; return; }
    const probe = await page.evaluate(() => (window as any).cuNot.sysAudio.probe() as Promise<{ ok: boolean; kind?: string }>);
    r.measure = `audio-tap --probe: ${JSON.stringify(probe)}`;
    if (!probe?.ok) { r.reason = `--probe báo ${probe?.kind || 'lỗi'}`; return; }
    speak(2);
    const got = await page.evaluate(async () => {
      const api = (window as any).cuNot.sysAudio;
      let max = 0, chunks = 0, ended = false, rate = 0;
      const res = await api.start((port: any) => {
        rate = port.sampleRate;
        port.onMessage((m: any) => {
          if ('ended' in m) { ended = true; return; }
          const f = new Float32Array(m.pcm); if (!f.length) return;
          let s = 0; for (const v of f) s += v * v;
          max = Math.max(max, Math.sqrt(s / f.length)); chunks++;
        });
      }).catch((e: Error) => ({ ok: false, kind: `lỗi ${e.message}` }));
      if (res?.ok) await new Promise(res2 => setTimeout(res2, 5000));
      await api.stop().catch(() => {});
      return { ok: !!res?.ok, kind: res?.ok ? '' : String(res?.kind || 'error'), rate: res?.sampleRate || rate, max, chunks, ended };
    });
    if (!got.ok) { r.measure += `; audio-tap: ${got.kind}`; r.reason = `Helper không thu được (${got.kind})`; return; }
    r.measure += `; ${got.rate} Hz, ${got.chunks} mẩu PCM, RMS lớn nhất: ${got.max.toFixed(4)} (ngưỡng ${RMS_PASS})${got.ended ? ', helper dừng giữa chừng' : ''}`;
    r.result = got.max > RMS_PASS && !got.ended ? 'Đạt' : 'Không đạt';
    if (r.result !== 'Đạt') r.reason = got.ended ? 'Helper dừng giữa chừng' : 'Helper chạy nhưng không nghe thấy tiếng say';
  });
  // Đường dự phòng khi không có helper: getDisplayMedia (loopback, electron/main.ts)
  await step('a', async r => {
    const got = await page.evaluate(async () => {
      try {
        const s = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
        (window as any).__p4 = s;
        return { audio: s.getAudioTracks().length, video: s.getVideoTracks().length, err: '' };
      } catch (e) { return { audio: 0, video: 0, err: `${(e as Error).name}: ${(e as Error).message}` }; }
    });
    r.measure = `audio track: ${got.audio}, video track: ${got.video}`;
    if (got.err) { r.reason = `getDisplayMedia lỗi (${got.err})`; return; }
    if (!got.audio) { r.reason = 'Không có audio track'; return; }
    speak();
    const rms = await page.evaluate(async () => {
      const s = (window as any).__p4 as MediaStream;
      const ctx = new AudioContext(); const an = ctx.createAnalyser(); an.fftSize = 2048;
      ctx.createMediaStreamSource(new MediaStream(s.getAudioTracks())).connect(an);
      const buf = new Float32Array(an.fftSize); let max = 0; const end = Date.now() + 5000;
      while (Date.now() < end) {
        an.getFloatTimeDomainData(buf);
        let sum = 0; for (const v of buf) sum += v * v;
        max = Math.max(max, Math.sqrt(sum / buf.length));
        await new Promise(res => setTimeout(res, 50));
      }
      await ctx.close(); s.getTracks().forEach(t => t.stop());
      return max;
    });
    r.measure += `, RMS lớn nhất: ${rms.toFixed(4)} (ngưỡng ${RMS_PASS})`;
    r.result = rms > RMS_PASS ? 'Đạt' : 'Không đạt';
    if (r.result !== 'Đạt') r.reason = 'Có audio track nhưng không nghe thấy tiếng say';
  });
});

test('(b) ghi qua giao diện: Micro và âm thanh của máy, 15 giây có say, Dừng thì có file ghi âm', async () => {
  test.setTimeout(STEP_MS * 2 + 30_000);
  await step('b', async (r, signal) => {
    await go('#/settings');
    await page.locator('#source-select-cb').click();
    await page.locator('.sel-pop[role="listbox"]').getByRole('option', { name: 'Micro và âm thanh của máy' }).click();
    await expect(page.locator('#source-select-cb .sel-val')).toHaveText('Micro và âm thanh của máy');
    // (d) badge hàng Âm thanh của máy ở Quyền của app, nằm trong khối Nâng cao đang đóng
    if ((await page.locator('#s-advanced').getAttribute('open')) === null) await page.locator('#s-advanced > summary').click();
    await shoot(r, [page.locator('#cap-tab')], 'd1-badge-am-thanh-cua-may.png');
    r.measure = `badge: "${(await page.locator('#cap-tab').innerText()).trim()}"`;

    await go('#/home');
    await page.locator('[data-action="new-rec"]').first().click();
    await expect(page).toHaveURL(/#\/note\/n-/);
    noteId = await page.evaluate(() => location.hash.replace(/^#\/note\//, '').split('?')[0]);
    // Lần đầu: hộp giải thích quyền micro (khi macOS chưa cấp) rồi hộp Kiểm tra trước khi ghi
    const stopBtn = page.locator('[data-action="rec-stop"]').first();
    const title = page.locator('#modal-root #modal-title');
    await expect(stopBtn.or(title)).toBeVisible({ timeout: 30_000 });
    alive(signal);
    if (await title.isVisible() && (await title.innerText()) === 'Cho phép Cú Nốt dùng micro') await page.locator('[data-action="perm-continue"]').click();
    await expect(stopBtn.or(title)).toBeVisible({ timeout: 30_000 });
    alive(signal);
    if (await title.isVisible() && (await title.innerText()) === 'Kiểm tra trước khi ghi') await passPrecheck(page);
    else if (await title.isVisible()) throw new Error(`Hộp "${await title.innerText()}" thay vì bắt đầu ghi`);
    await expect(stopBtn).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.countdown')).toHaveCount(0);
    alive(signal);
    speak(4);
    // Toast bắt đầu ghi có thể hiện sau nút Dừng một chút: đợi rồi mới đọc
    const started = page.locator('#toast-root .toast', { hasText: 'Đã bắt đầu ghi' });
    await started.first().waitFor({ timeout: 5000 }).catch(() => {});
    const toasts = (await page.locator('#toast-root .toast').allInnerTexts()).map(t => t.trim()).filter(Boolean);
    r.measure += `; toast: ${toasts.map(t => `"${t}"`).join(', ') || 'không thấy'}`;
    if (await started.count()) await shoot(r, [started.first()], 'd2-toast-bat-dau-ghi.png');

    // media.analyser (src/recording/capture.ts) nhận cả micro lẫn âm thanh của máy; bản build không gắn media lên window nên thường không đọc được
    const canMeasure = await page.evaluate(() => {
      const an = (window as any).media?.analyser as AnalyserNode | undefined;
      if (!an) return false;
      const w = window as any; w.__p4rms = 0;
      const buf = new Float32Array(an.fftSize);
      w.__p4timer = setInterval(() => { an.getFloatTimeDomainData(buf); let s = 0; for (const v of buf) s += v * v; w.__p4rms = Math.max(w.__p4rms, Math.sqrt(s / buf.length)); }, 50);
      return true;
    });
    await wait(15_000, signal);
    const rms = canMeasure ? await page.evaluate(() => { const w = window as any; clearInterval(w.__p4timer); return w.__p4rms as number; }) : -1;
    r.measure += rms >= 0 ? `; RMS lớn nhất của media.analyser (micro + âm thanh của máy): ${rms.toFixed(4)} (ngưỡng ${RMS_PASS})` : '; chưa đo tiếng trong file, chỉ kiểm qua toast';
    alive(signal);
    await stopBtn.click();
    await expect.poll(async () => { alive(signal); return (await noteOf(page, noteId))?.audio?.size || 0; }, { timeout: 15_000 }).toBeGreaterThan(0);
    const n = await noteOf(page, noteId);
    r.measure += `; audio: ${n.audio.size} byte, ${n.audio.mime}`;
    const v = judgeB(toasts);
    r.result = v.result; r.reason = v.reason;
    if (r.result === 'Đạt' && rms >= 0 && rms <= RMS_PASS) { r.result = 'Không đạt'; r.reason = 'Toast báo thu được âm thanh của máy nhưng RMS không vượt ngưỡng khi phát say'; }
    else if (r.result === 'Đạt' && rms < 0) r.reason = 'Đạt theo toast; chưa xác nhận có tiếng từ loa trong file';
  });

  await step('b-whisper', async r => {
    if (!noteId || !results.b?.measure.includes('audio:')) { r.result = 'Chưa thử'; r.reason = 'Bước (b) chưa tạo được file ghi âm'; return; }
    if (!(await page.evaluate(() => (window as any).cuNot?.whisper?.endpoint))) { r.result = 'Chưa thử'; r.reason = 'Không có whisper thật (resources/whisper hoặc CU_NOT_WHISPER_BIN/CU_NOT_WHISPER_MODEL)'; return; }
    await expect.poll(async () => { const n = await noteOf(page, noteId); return n.tsource === 'whisper-local' && n.transcript.length > 0; }, { timeout: STEP_MS - 5000 }).toBe(true);
    const n = await noteOf(page, noteId);
    r.measure = `${n.transcript.length} đoạn; đoạn đầu: "${n.transcript[0][1]}"`;
    r.result = 'Đạt';
    await closeModals();
    await go('#/note/' + noteId);
    const list = page.locator('#transcript-list');
    if (!(await list.isVisible())) await page.locator('[data-action="editor-pane"][data-value="side"]').click();
    await shoot(r, [page.locator('#transcript-list .t-line[data-t]').first()], 'd3-loi-thoai-whisper.png');
  });
});

test('(c) Ollama thật: bấm Tóm tắt cuộc họp', async () => {
  test.setTimeout(STEP_MS + 30_000);
  await step('c', async r => {
    const tags = await fetch(`${OLLAMA}/api/tags`).then(async res => ({ status: res.status, models: res.ok ? ((await res.json()).models || []).map((m: any) => m.name as string) : [] }), () => ({ status: 0, models: [] as string[] }));
    if (tags.status !== 200) { r.result = 'Chưa thử'; r.reason = `GET ${OLLAMA}/api/tags ${tags.status ? `trả ${tags.status}` : 'không kết nối được'}`; return; }
    if (!tags.models.length) { r.result = 'Chưa thử'; r.reason = 'Ollama chạy nhưng chưa có model nào'; return; }
    await closeModals();
    await page.evaluate(([k, base, model]) => {
      const s = JSON.parse(localStorage.getItem(k) as string);
      s.settings.ai.llm = { ...s.settings.ai.llm, provider: 'ollama', model, endpoint: base };
      s.settings.ai.profiles = { ...s.settings.ai.profiles, ollama: { ...(s.settings.ai.profiles || {}).ollama, endpoint: base, model } };
      localStorage.setItem(k, JSON.stringify(s));
    }, [STORE_KEY, OLLAMA, tags.models[0]]);
    await page.reload();
    await expect(page.locator('#view h1').first()).toBeVisible();
    // Ghi chú của bước (b) nếu đã có lời thoại thật, không thì cuộc phỏng vấn mẫu có sẵn lời thoại
    const target = noteId && (await noteOf(page, noteId))?.transcript?.length ? noteId : INTERVIEW_ID;
    await go('#/note/' + target);
    const before = JSON.stringify((await noteOf(page, target)).enhanced);
    await page.locator('[data-action="enhance"]').first().click();
    const err = page.locator('#modal-root #modal-title', { hasText: 'Chưa tóm tắt được' });
    // Ghi chú đã có bản tóm tắt thì có thể hỏi xác nhận trước khi tạo bản mới
    await page.waitForTimeout(500);
    if (!(await err.count()) && await page.locator('#modal-root .modal .btn-primary').count()) await page.locator('#modal-root .modal .btn-primary').first().click();
    const done = async () => { const e = (await noteOf(page, target)).enhanced; return !!e?.by && JSON.stringify(e) !== before; };
    await expect.poll(async () => (await err.count()) ? 'err' : (await done()) ? 'ok' : '', { timeout: STEP_MS - 10_000 }).not.toBe('');
    r.measure = `model ${tags.models[0]}, ghi chú ${target === noteId ? 'vừa ghi' : 'mẫu ' + target}`;
    if (await err.count()) { r.reason = (await page.locator('#modal-root .modal-body').innerText()).trim().split('\n')[0]; return; }
    const n = await noteOf(page, target);
    r.measure += `; tổng quan: "${n.enhanced.summary.slice(0, 160)}"`;
    r.result = 'Đạt';
    await shoot(r, [page.locator('.enhanced .enh-section').first()], 'd4-tom-tat-ollama.png');
  });
});
