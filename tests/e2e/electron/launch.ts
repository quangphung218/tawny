import { execFileSync, execSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';

/* Mở vỏ Electron (electron/main.ts) cho test e2e. dist/ do webServer trong playwright.config.ts build sẵn; ở đây chỉ biên dịch electron/. */
export const STORE_KEY = 'tawny-v1';
export const ROOT = path.resolve(import.meta.dirname, '../../..');

/** Ngôn ngữ của máy mà Chromium báo (--lang: app.getLocale(), navigator.language). Bản cài mới theo ngôn ngữ này (#318) nên luôn
    đặt rõ, không theo máy chạy test */
export const SYSTEM_LANG = 'en-US';

/** Phím đưa con trỏ tới cuối ô nhập trên máy đang chạy test */
export const TO_END = process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End';

/** Đổi tên từng file (không đổi tên cả thư mục: thư mục con như i18n/ đã có ở đích thì rename báo ENOTEMPTY) */
function moveFiles(from: string, to: string) {
  mkdirSync(to, { recursive: true });
  for (const e of readdirSync(from, { withFileTypes: true })) {
    if (e.isDirectory()) moveFiles(path.join(from, e.name), path.join(to, e.name));
    else renameSync(path.join(from, e.name), path.join(to, e.name));
  }
}

/** Biên dịch electron/ ra thư mục tạm rồi đổi tên từng file vào dist-electron/: các file spec chạy song song không đọc phải file đang ghi dở.
    Mỗi worker của Playwright biên dịch một lần: electron/ không đổi trong một lượt chạy. */
let compiled = false;
export function compileElectron() {
  if (compiled) return;
  const out = mkdtempSync(path.join(ROOT, 'dist-electron.tmp-'));
  try {
    execSync(`node node_modules/typescript/bin/tsc -p electron --outDir "${out}"`, { cwd: ROOT, stdio: 'inherit' });
    moveFiles(out, path.join(ROOT, 'dist-electron'));
    compiled = true;
  } finally { removeTempDir(out); }
}

/** Xoá thư mục tạm của test (userData, file mẫu). app.close() xong khi tiến trình chính thoát; tiến trình con của Chromium
    (GPU, network, crashpad) có thể còn ghi vào userData thêm vài trăm ms. rmSync đệ quy xoá hết file rồi gặp file mới tạo
    thì rmdir báo ENOTEMPTY (CI #195: storage-scrub.spec.ts). maxRetries: Node thử lại khi gặp ENOTEMPTY, EBUSY, EPERM,
    mỗi lần chờ lâu hơn retryDelay ms (tổng tối đa khoảng 5,5 giây). Spec trong tests/e2e/electron/ và tests/e2e/qa/ chỉ xoá thư mục qua hàm này
    (tests/unit/e2e-electron-hygiene.test.ts kiểm). */
export function removeTempDir(dir: string) {
  rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}

/** Chờ renderer khởi động xong: main.ts đọc kho (loadState, kể cả lần chuyển dữ liệu cũ sang userData/notes/) rồi mới vẽ màn đầu
    vào #view (hay #onboard-root khi chưa làm quen, router/index.ts). Chờ khoá tawny-v1 xuất hiện chỉ đúng với userData mới: mở lại userData có sẵn thì khoá đã có từ lần trước và lần chờ
    xong trước khi app đọc kho (CI #195: storage-scrub.spec.ts thấy notes/index.json chưa có). Trước khi tải lại trang, đặt
    window.__tawnyReloading = true để lần chờ không nhận trang cũ. */
export async function waitBooted(page: Page) {
  await page.waitForFunction(() => !(window as any).__tawnyReloading && !!(document.querySelector('#view')?.firstElementChild || document.querySelector('#onboard-root')?.firstElementChild));
}

/** Màn hình ảo của worker này (scripts/e2e-linux.sh đặt E2E_DISPLAYS, mỗi worker một màn hình). Hai app chung một màn hình X11 thì tranh
    nhau phím tắt toàn cục, focus và clipboard. */
export function workerDisplay(displays = process.env.E2E_DISPLAYS, index = Number(process.env.TEST_PARALLEL_INDEX || 0)): string | undefined {
  const all = displays?.split(' ').filter(Boolean) || [];
  return all[index % all.length];
}
const display = workerDisplay();
if (display) process.env.DISPLAY = display;

/** File nạp trước app bằng `-r` trên Linux. keyring-hook.cjs: safeStorage dùng keyring tạm của scripts/e2e-linux.sh (script đó đặt E2E_LINUX_INNER).
    mac-bridge-hook.cjs: spec dùng tawny-helper giả thì mở các API của helper mà preload.ts chỉ mở trên macOS. */
export function linuxHooks(env: Record<string, string> = {}, platform: string = process.platform, inner = process.env.E2E_LINUX_INNER): string[] {
  if (platform !== 'linux') return [];
  const hooks: string[] = [];
  if (inner) hooks.push('keyring-hook.cjs');
  if (env.TAWNY_HELPER && env.TAWNY_HELPER !== 'off') hooks.push('mac-bridge-hook.cjs');
  return hooks.flatMap(f => ['-r', path.join(import.meta.dirname, f)]);
}

/** Mở lại app với userData có sẵn (không onboarding lại như launchApp). electron/ đã được launchApp biên dịch. Chờ app khởi động
    xong (waitBooted). env: biến môi trường thêm hay đè lên mặc định. lang: ngôn ngữ của máy (SYSTEM_LANG). args: tham số Chromium thêm.
    userData mới thì app dừng ở màn chào, và màn chào tự tải model chép lời (#321): đặt TAWNY_WHISPER_CATALOG trỏ tới máy chủ giả. */
export async function relaunchApp(userData: string, env: Record<string, string> = {}, lang = SYSTEM_LANG, args: string[] = []): Promise<{ app: ElectronApplication; page: Page }> {
  const app = await electron.launch({ chromiumSandbox: true, args: [...linuxHooks(env), '--use-mock-keychain', `--lang=${lang}`, ...args, ROOT], cwd: ROOT, env: { ...process.env, TAWNY_USER_DATA: userData, VITE_DEV_SERVER_URL: '', TAWNY_WHISPER_BIN: 'off', TAWNY_LLAMA_BIN: 'off', TAWNY_HELPER: 'off', TAWNY_AGENT_PATH: '', ...env } as Record<string, string> });
  await assertTempUserData(app);
  const page = await app.firstWindow();
  acceptDialogs(page);
  await waitBooted(page);
  return { app, page };
}

/** Tắt ngang như Force Quit, hết pin: SIGKILL tiến trình chính, chờ nó thoát. userData còn nguyên để relaunchApp mở lại.
    Sự kiện close của Playwright chờ cả stdout, stderr của app đóng: các tiến trình con của Chromium đã thoát, không còn ghi vào userData.
    Trên Linux, server do app mở (whisper-server, llama-server) giữ bản sao của hai ống đó và chạy tiếp sau SIGKILL (left-servers.spec.ts), nên
    chỉ chờ close tối đa 3 giây. */
export async function killApp(app: ElectronApplication) {
  const proc = app.process();
  const exited = new Promise<void>(res => { proc.once('exit', () => res()); });
  const closed = new Promise<void>(res => { app.once('close', () => res()); });
  process.kill(proc.pid!, 'SIGKILL');
  await exited;
  await Promise.race([closed, new Promise(res => setTimeout(res, 3000))]);
}

/** true khi dir nằm trong thư mục tạm của máy (so đường dẫn thật: /var → /private/var trên macOS) */
export function insideTmp(dir: string, tmp = tmpdir()): boolean {
  const real = (p: string) => { try { return realpathSync(p); } catch { return path.resolve(p); } };
  const rel = path.relative(real(tmp), real(dir));
  return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel);
}

/** Spec Electron không bao giờ chạy trên dữ liệu thật của người dùng (~/Library/Application Support/Tawny): userData phải nằm
    trong thư mục tạm. Gọi ngay sau electron.launch, trước khi test bấm gì; sai thì đóng app và dừng spec. Thiếu hay gõ sai
    biến TAWNY_USER_DATA thì app dùng thư mục mặc định, spec như wipe.spec.ts sẽ xoá dữ liệu thật. */
export async function assertTempUserData(app: ElectronApplication): Promise<string> {
  const dir = await app.evaluate(({ app: a }) => a.getPath('userData'));
  if (!insideTmp(dir)) {
    await app.close().catch(() => {});
    throw new Error(`userData của app không nằm trong thư mục tạm: ${dir}. Đặt TAWNY_USER_DATA trỏ tới thư mục tạm.`);
  }
  return dir;
}

export interface Launched { app: ElectronApplication; page: Page; userData: string; close(): Promise<void> }

export interface LaunchOpts {
  /** Biến môi trường thêm cho tiến trình chính, ví dụ TAWNY_WHISPER_BIN trỏ tới whisper-server giả */
  env?: Record<string, string>;
  /** Tham số Chromium thêm, ví dụ micro giả */
  args?: string[];
  /** Ngôn ngữ của máy, mặc định SYSTEM_LANG */
  lang?: string;
  /** Đóng băng giờ của renderer từ lần tải lại sau onboarding: dữ liệu mẫu có lịch họp trong ngày nên thẻ Sắp họp hiện hay không tuỳ giờ chạy test */
  now?: Date;
  /** Giữ nguồn thu mặc định của app (micro và âm thanh máy, #284). Mặc định đặt Chỉ micro: spec không dùng helper giả thì không
      được chạm tới quyền thu màn hình hay âm thanh thật của máy đang chạy test */
  defaultSource?: boolean;
}

/** Hôm nay theo giờ máy, lúc hh:mm: dữ liệu mẫu tạo theo ngày thật lúc mở app nên chỉ đổi giờ, giữ ngày */
export function todayAt(hh: number, mm: number): Date { const d = new Date(); d.setHours(hh, mm, 0, 0); return d; }

/** Worklet so giờ của lệnh ghi (trang gửi) với giờ của từng mẩu âm thanh (electron/pcm-relay, tiến trình khác, luôn là giờ thật). Spec đặt giờ của trang thì
    hai giờ lệch nhau: chạy trước giờ đã đặt, mọi tiếng của người khác bị coi là thu trước lúc ghi và bị bỏ. Lệnh gửi worklet vì vậy luôn mang giờ thật.
    Chạy trước clock.setFixedTime, clock.install: lúc này Date còn là của trình duyệt. */
function realSoundClock() {
  const real = Date; const post = MessagePort.prototype.postMessage as (this: MessagePort, ...a: any[]) => void;
  MessagePort.prototype.postMessage = function (this: MessagePort, m: any, ...rest: any[]) { post.call(this, m && typeof m.do === 'string' && typeof m.at === 'number' ? { ...m, at: real.now() } : m, ...rest); } as typeof MessagePort.prototype.postMessage;
}

/** Mở app với thư mục dữ liệu riêng, bỏ qua onboarding. Dùng Keychain giả của Chromium để không đụng Keychain thật.
    Mặc định không chạy whisper-server (TAWNY_WHISPER_BIN=off), kể cả khi máy đã có resources/whisper từ fetch-whisper.sh. Với llama-server cũng vậy (TAWNY_LLAMA_BIN=off).
    Mặc định không chạy tawny-helper thật (TAWNY_HELPER=off): helper thật chạm tới quyền thu âm thanh, lịch, Lời nhắc của máy đang chạy test (#284).
    Mặc định không thấy agent CLI nào (TAWNY_AGENT_PATH rỗng): mục Agent trên máy không chạy `claude --version` thật của máy dev. */
export async function launchApp(opts: LaunchOpts = {}): Promise<Launched> {
  compileElectron();
  const userData = mkdtempSync(path.join(tmpdir(), 'tawny-e2e-'));
  const env = { ...process.env, TAWNY_USER_DATA: userData, VITE_DEV_SERVER_URL: '', TAWNY_WHISPER_BIN: 'off', TAWNY_LLAMA_BIN: 'off', TAWNY_HELPER: 'off', TAWNY_AGENT_PATH: '', ...opts.env };
  const app = await electron.launch({ chromiumSandbox: true, args: [...linuxHooks(opts.env), '--use-mock-keychain', `--lang=${opts.lang || SYSTEM_LANG}`, ...(opts.args || []), ROOT], cwd: ROOT, env });
  await assertTempUserData(app);
  const page = await app.firstWindow();
  acceptDialogs(page);
  await waitBooted(page);
  const welcome = await page.evaluate(() => !!document.querySelector('#onboard-root')?.firstElementChild);
  await page.evaluate(([k, keep]) => {
    const s = JSON.parse(localStorage.getItem(k as string) as string);
    s.settings.onboarded = true;
    if (!keep) s.settings.recording = { ...(s.settings.recording || {}), source: 'mic' };
    localStorage.setItem(k as string, JSON.stringify(s));
  }, [STORE_KEY, !!opts.defaultSource] as const);
  await app.context().addInitScript(realSoundClock);
  if (opts.now) await app.context().clock.setFixedTime(opts.now);
  await page.reload();
  // Màn chào vừa hiện thì đã tự tải model (#321, chỉ khi có whisper-server mà chưa có model): huỷ, spec bắt đầu từ lúc chưa tải gì
  if (welcome) await page.evaluate(async () => {
    const api = (window as any).tawny.whisperModels;
    for (const m of (await api.list()).models) if (m.state === 'downloading' || m.state === 'partial') await api.cancel(m.id);
  });
  return { app, page, userData, async close() { await closeApp(app, { userData }); removeTempDir(userData); } };
}

/** Mọi ghi chú trên đĩa, lời thoại đã parse: tawny.notes.load() trả lời thoại là chữ JSON của file (#290) */
export function readNotes(page: Page): Promise<any[]> {
  return page.evaluate(() => {
    const r = (window as any).tawny.notes.load();
    return r.kind === 'ok' ? r.notes.map((n: any) => ({ ...n, transcript: JSON.parse(n.transcript) })) : [];
  });
}
/** tawny-v1 kèm ghi chú. Bản desktop giữ ghi chú thành file trong userData/notes/ (#160, electron/notes-store.ts); tawny-v1 chỉ còn
    cài đặt, mẫu, thư mục. Đọc kho qua cầu nối của preload như lúc app mở. */
export function readStore(page: Page): Promise<any> {
  return page.evaluate(k => {
    const s = JSON.parse(localStorage.getItem(k) as string);
    const r = (window as any).tawny.notes.load();
    s.notes = r.kind === 'ok' ? r.notes.map((n: any) => ({ ...n, transcript: JSON.parse(n.transcript) })) : (s.notes || []);
    delete s.notesStore;
    return s;
  }, STORE_KEY);
}
/** Ghi cả kho (ghi chú vào file, phần còn lại vào tawny-v1 rút gọn) như app lưu; gọi page.reload() sau đó để app đọc lại */
export function writeStore(page: Page, s: any): Promise<void> {
  return page.evaluate(([k, st]) => {
    const nb = (window as any).tawny.notes;
    const cur = nb.load();
    const keep = new Set(st.notes.map((n: any) => n.id));
    const ok = nb.writeSync({
      put: st.notes.map((n: any) => { const { transcript, ...meta } = n; return { id: n.id, meta, transcript: transcript || [] }; }),
      del: cur.kind === 'ok' ? cur.notes.map((n: any) => n.id).filter((id: string) => !keep.has(id)) : [],
      order: st.notes.map((n: any) => n.id),
    });
    if (!ok) throw new Error('writeStore: ghi kho ghi chú lỗi');
    localStorage.setItem(k, JSON.stringify({ ...st, notes: undefined, notesStore: 'files' }));
  }, [STORE_KEY, s] as const);
}
/** Đọc, sửa trong tiến trình test, ghi lại. Không reload */
export async function editStore(page: Page, fn: (s: any) => void): Promise<any> {
  const s = await readStore(page); fn(s); await writeStore(page, s); return s;
}

/** Đóng app khi đang ghi: trang chặn beforeunload, tiến trình chính hỏi bằng hộp của hệ điều hành (will-prevent-unload) rồi
    quyết định. Playwright vẫn nhận sự kiện hộp beforeunload; không có listener thì nó tự dismiss hộp đã không còn và báo
    "Page.handleJavaScriptDialog: No dialog is showing" (#137, khi test đỏ giữa lúc ghi). Renderer không dùng alert/confirm. */
export function acceptDialogs(page: Page) {
  page.on('dialog', d => { d.accept().catch(() => {}); });
}

/** Nội dung userData/logs/quit.log: app ghi khi lần thoát vượt hạn chót và bị buộc thoát (#137, #147: electron/main.ts QUIT_LIMIT_MS),
    hay script ngoài app ghi khi luồng chính đứng (electron/quit-guard.ts) */
export function quitLog(userData: string): string {
  const f = path.join(userData, 'logs', 'quit.log');
  return existsSync(f) ? readFileSync(f, 'utf8') : '';
}
/** Dòng quit.log báo luồng chính đứng trong Chromium: GPU process không trả lời lúc huỷ cửa sổ, hay bước dọn cuối sau sự kiện quit. null khi app đứng ở bước
    khác, kể cả "main window closed": lúc đó JavaScript của app (listener closed) đang chạy. Tên các bước: electron/main.ts */
export const chromiumStall = (log: string) => /^.*at: (?:destroying another window|main window closed \(listeners done\)|Chromium shutdown \(after quit\)); main thread blocked.*$/m.exec(log);
/** Mọi lần đóng app trong test thoát bình thường, không đi đường quá hạn chót. expect.soft: lỗi vẫn làm test đỏ (in nội dung
    quit.log, tức bước đang dừng) kể cả khi gọi trong `run?.close().catch(() => {})` của afterEach, afterAll.
    Luồng chính đứng trong Chromium sau khi cửa sổ chính đã đóng (chromiumStall; GPU process không trả lời, máy CI quá tải) thì chỉ ghi cảnh báo, như closeApp vẫn làm
    khi app không thoát: không bước nào của app gây ra nó. Đứng ở bước khác thì vẫn đỏ. Dòng sau dòng "main thread blocked" là do script đang dừng app. */
export function noForcedQuit(userData: string) {
  let log = quitLog(userData);
  const blocked = chromiumStall(log);
  if (blocked) {
    log = log.slice(0, blocked.index);
    console.warn(`${blocked[0]} (#137)`);
    try { test.info().annotations.push({ type: 'warning', description: blocked[0] }); } catch { /* gọi ngoài test */ }
  }
  expect.soft(log, 'app bị buộc thoát sau hạn chót: bước đang dừng ghi trong userData/logs/quit.log').toBe('');
}

/** Các tiến trình còn lại của app (cùng nhóm tiến trình) và trạng thái của chúng, để log CI nói được app đứng ở đâu (#137): còn đủ tiến trình con thì
    luồng chính đang chờ (ví dụ GPU process không trả lời lúc đóng cửa sổ), chỉ còn tiến trình chính thì hệ điều hành chưa dọn xong nó. */
function groupState(pid: number): string {
  try {
    return execFileSync('ps', ['-Ao', 'pid=,pgid=,stat=,command='], { encoding: 'utf8', maxBuffer: 1 << 26 }).split('\n').map(l => l.trim().split(/\s+/)).filter(x => Number(x[1]) === pid)
      .map(x => `${x[0]} ${x[2]} ${/--type=([\w-]+)/.exec(x.join(' '))?.[1] || 'main'}`).join(', ') || 'không còn tiến trình nào';
  } catch (e) { return String(e); }
}

/** app.close() của Playwright, giới hạn 30 giây, rồi kiểm app không bị buộc thoát (noForcedQuit). Trên máy CI macOS, tiến trình
    Electron thỉnh thoảng không thoát sau app.quit() (#137: wipe.spec, menubar-popup.spec chạy tới hết thời gian của test, lần
    chạy lại thì qua). Quá hạn thì kill tiến trình và ghi cảnh báo vào log, test không đợi tới hết giờ.
    userData: thư mục dữ liệu của app; bỏ trống thì hỏi app trước khi đóng (app đã thoát thì không kiểm được, bỏ qua). */
export async function closeApp(app: ElectronApplication, opts: { ms?: number; userData?: string } = {}) {
  const ms = opts.ms ?? 30_000;
  const userData = opts.userData ?? await app.evaluate(({ app: a }) => a.getPath('userData')).catch(() => '');
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<'late'>(res => { timer = setTimeout(() => res('late'), ms); });
  const r = await Promise.race([app.close().then(() => 'closed' as const), late]).finally(() => clearTimeout(timer));
  if (r !== 'closed') {
    const msg = `app.close() quá ${ms / 1000} giây: kill tiến trình Electron (pid ${app.process().pid}, exitCode ${app.process().exitCode}; ${groupState(app.process().pid!)}) (#137)`;
    console.warn(msg);
    try { test.info().annotations.push({ type: 'warning', description: msg }); } catch { /* gọi ngoài test */ }
    app.process().kill('SIGKILL');
  }
  if (userData) noForcedQuit(userData);
}
