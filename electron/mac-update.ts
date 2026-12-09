import { execFile, spawn } from 'node:child_process';
import { createHash, type KeyObject } from 'node:crypto';
import { accessSync, constants, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statfsSync, unlinkSync, writeFileSync } from 'node:fs';
import { open } from 'node:fs/promises';
import path from 'node:path';
import { JSON_SCHEMA, load } from 'js-yaml';
import { SIG_SUFFIX, verifyFeed } from './update-key.js';
import { UpdateError } from './update-policy.js';

/* Bộ cài riêng cho macOS (#198). Tawny ký ad-hoc nên Squirrel.Mac (electron-updater quitAndInstall) từ chối mọi bản mới:
   requirement của chữ ký ad-hoc là đúng mã băm của bản đang chạy. Ở đây electron-updater chỉ kiểm có bản mới (latest-mac.yml);
   tải, kiểm và thay bundle làm như sau:
   0. Tải latest-mac.yml và latest-mac.yml.sig từ thư mục release của đúng tag, kiểm chữ ký Ed25519 (electron/update-key.ts),
      version trong file đã ký phải là bản đang tải (fetchSignedFeed, updater.ts createMacInstaller). Chỉ dùng file đã ký,
      không dùng updateInfo.files của electron-updater. Thiếu hay sai chữ ký: lỗi signature, không tải zip.
   1. Tải file .zip trong latest-mac.yml đã ký từ https://github.com/<owner>/<repo>/releases/download/v<version>/ vào
      <userData>/tawny-updater/, băm sha512 trên đường, so size và sha512 với latest-mac.yml.
   2. ditto giải nén vào staged/, đúng một <X>.app; codesign --verify --deep --strict; CFBundleIdentifier là APP_ID;
      CFBundleShortVersionString là phiên bản đã báo. Sai một bước thì không cài, xoá file tải.
   3. Lúc thoát (Restart to update, hay thoát thường) chạy INSTALL_SCRIPT tách khỏi app: chờ app thoát, chuyển bản mới sang cạnh
      bundle, đổi tên bản cũ thành .<tên>.tawny-old, đổi tên bản mới vào chỗ cũ, codesign lại, mở bản mới (Restart). Hỏng bước nào
      thì trả bản cũ về chỗ cũ và ghi rollback vào file result. Bản cũ giữ tới khi bản mới chạy lên: app lúc mở ghi file started
      rồi mới xoá bản cũ (cleanupAfterInstall). Bản mới không mở lên trong LAUNCH_WAIT_S giây thì script trả bản cũ về.
   Chỉ cài khi app thay được bundle của nó (canSelfUpdate); không thì chỉ báo và mở trang release như trước. */

/** appId trong electron-builder.yml (tests/unit/mac-update.test.ts so hai giá trị): bản tải về phải cùng bundle id */
export const APP_ID = 'app.tawny.desktop';
/** Thư mục làm việc trong userData */
export const WORK_DIR = 'tawny-updater';
/** Tên bản mới và bản cũ cạnh bundle trong lúc cài (ẩn trong Finder, cùng thư mục nên mv là đổi tên) */
export const sideNames = (bundle: string) => {
  const dir = path.dirname(bundle), base = path.basename(bundle);
  return { fresh: path.join(dir, `.${base}.tawny-new`), old: path.join(dir, `.${base}.tawny-old`) };
};
/** Chờ app cũ thoát tối đa (giây); quá thì script bỏ, không đổi gì */
export const PID_WAIT_S = 120;
/** Chờ bản mới ghi file started sau khi mở (giây) */
export const LAUNCH_WAIT_S = 90;

/** Bundle .app chứa file chạy (<X>.app/Contents/MacOS/<bin>); không phải dạng đó (chạy từ mã nguồn vẫn có, Linux) thì null */
export function bundleOf(execPath: string): string | null {
  const m = /^(.+\.app)\/Contents\/MacOS\/[^/]+$/.exec(execPath);
  return m ? m[1] : null;
}

export type SelfUpdate = { ok: true; bundle: string } | { ok: false; reason: 'not-bundle' | 'translocated' | 'read-only' };
/** App thay được chính nó: chạy từ một bundle, không bị App Translocation (macOS chạy app tải về từ bản sao chỉ đọc), thư mục
    chứa bundle ghi được (DMG đang mount là read-only, /Applications của tài khoản không phải admin không ghi được). */
export function canSelfUpdate(execPath: string, access: (p: string) => void = p => accessSync(p, constants.W_OK)): SelfUpdate {
  const bundle = bundleOf(execPath);
  if (!bundle) return { ok: false, reason: 'not-bundle' };
  if (bundle.includes('/AppTranslocation/')) return { ok: false, reason: 'translocated' };
  try { access(path.dirname(bundle)); access(bundle); } catch { return { ok: false, reason: 'read-only' }; }
  return { ok: true, bundle };
}

export interface FeedFile { url: string; sha512: string; size?: number }
const ZIP_NAME = /^[A-Za-z0-9._-]+\.zip$/;
/** File zip trong latest-mac.yml cho máy này. Tên phải là tên file trần (không đường dẫn, không URL): URL tải do app tự dựng
    từ repo của nó, latest-mac.yml không chỉ được sang chỗ khác. Nhiều zip thì chọn file có tên kiến trúc máy. */
export function pickZip(files: unknown, arch: string): FeedFile | null {
  if (!Array.isArray(files)) return null;
  const ok = files.filter((f): f is FeedFile => !!f && typeof f.url === 'string' && ZIP_NAME.test(f.url) && !f.url.startsWith('.')
    && typeof f.sha512 === 'string' && f.sha512.length > 0 && (f.size === undefined || (Number.isSafeInteger(f.size) && f.size > 0)));
  return ok.find(f => f.url.includes(arch)) || ok[0] || null;
}

/** URL tải: thư mục release của đúng tag v<version> trên GitHub, hay feed loopback của e2e (base kết thúc bằng /) */
export function zipUrl(base: string, file: string) { return base + encodeURIComponent(file); }
export function githubBase(owner: string, repo: string, version: string) {
  return `https://github.com/${owner}/${repo}/releases/download/v${encodeURIComponent(version.replace(/^v/, ''))}/`;
}

/** Lỗi ghi đĩa: hết chỗ, quá quota, không ghi được */
const diskCode = (e: unknown) => ['ENOSPC', 'EDQUOT', 'EROFS', 'EACCES', 'EPERM'].includes(String((e as { code?: unknown })?.code));

export interface DownloadOpts {
  url: string;
  dest: string;
  file: FeedFile;
  fetch: (url: string) => Promise<Response>;
  onPercent(p: number): void;
  /** Cho http:// (chỉ feed loopback của e2e) */
  allowHttp?: boolean;
  /** Byte trống ở thư mục tải; null nếu không đọc được */
  freeBytes?: (dir: string) => number | null;
  /** Mở file .part để ghi (test thay để giả lỗi ghi đĩa) */
  openFile?: (p: string) => Promise<{ write(b: Uint8Array): Promise<unknown>; close(): Promise<void> }>;
  /** Không nhận byte nào trong ngần này ms (chờ phản hồi hay giữa hai mẩu): lỗi network để hiện Retry. Mặc định 60 giây */
  stallMs?: number;
}
const STALL_MS = 60_000;
/** Chờ p, quá ms thì báo lỗi rồi mới gọi onStall (huỷ reader làm read() trả done, phải thua lỗi stalled) và báo lỗi network 'stalled' (net.fetch của Electron không tự hết giờ khi server ngừng gửi) */
function withStall<T>(p: Promise<T>, ms: number, onStall: () => void): Promise<T> {
  let t: ReturnType<typeof setTimeout> | undefined;
  const stall = new Promise<never>((_, rej) => { t = setTimeout(() => { rej(new UpdateError('network', 'stalled')); onStall(); }, ms); });
  return Promise.race([p, stall]).finally(() => clearTimeout(t));
}
const statfsFree = (dir: string) => { try { const s = statfsSync(dir); return Number(s.bavail) * Number(s.bsize); } catch { return null; } };

/** Giới hạn cỡ latest-mac.yml và chữ ký: file thật vài trăm byte */
export const FEED_MAX_BYTES = 256 * 1024;
export const SIG_MAX_BYTES = 1024;

/** Tải một file nhỏ vào bộ nhớ: hết giờ như downloadZip, quá limit thì dừng. Trả mã HTTP và byte (body khi res.ok).
    Lỗi mạng, đứng: UpdateError network. Chuyển hướng sang http: verify. Quá limit: tooLarge. */
async function fetchSmall(o: { url: string; fetch: (url: string) => Promise<Response>; allowHttp?: boolean; stallMs: number; limit: number }): Promise<{ status: number; bytes?: Uint8Array; tooLarge?: true }> {
  const net = (e: unknown) => e instanceof UpdateError ? e : new UpdateError('network', String((e as Error)?.message || e));
  let res: Response;
  try { res = await withStall(o.fetch(o.url), o.stallMs, () => {}); } catch (e) { throw net(e); }
  if (!res.ok || !res.body) { await res.body?.cancel().catch(() => {}); return { status: res.status }; }
  const final = res.url || o.url;
  if (!final.startsWith('https:') && !(o.allowHttp && final.startsWith('http:'))) { await res.body.cancel().catch(() => {}); throw new UpdateError('verify', `insecure URL ${final}`); }
  const reader = res.body.getReader();
  const parts: Uint8Array[] = [];
  let got = 0;
  for (;;) {
    let chunk: { done: boolean; value?: Uint8Array };
    try { chunk = await withStall(reader.read(), o.stallMs, () => { reader.cancel().catch(() => {}); }); } catch (e) { throw net(e); }
    if (chunk.done) break;
    got += chunk.value!.length;
    if (got > o.limit) { await reader.cancel().catch(() => {}); return { status: res.status, tooLarge: true }; }
    parts.push(chunk.value!);
  }
  return { status: res.status, bytes: Buffer.concat(parts) };
}

export interface SignedFeed { version: string; files: unknown }
/** latest-mac.yml đã kiểm chữ ký, từ thư mục release base (kết thúc bằng /). Thứ tự: tải latest-mac.yml và latest-mac.yml.sig,
    kiểm chữ ký trên đúng byte đã tải, rồi mới đọc YAML. Lỗi:
    - signature: .sig 404, rỗng, quá cỡ, sai chữ ký hay khoá (key null: PEM dev hỏng). Không tự cài, chỉ báo và mở trang release.
    - network: lỗi mạng, đứng, mã HTTP khác (5xx, 403, yml 404): Retry.
    - verify: chuyển hướng sang http, yml quá cỡ hay không đọc được sau khi chữ ký đúng. */
export async function fetchSignedFeed(o: { base: string; fetch: (url: string) => Promise<Response>; key: KeyObject | null; allowHttp?: boolean; stallMs?: number }): Promise<SignedFeed> {
  const stallMs = o.stallMs ?? STALL_MS;
  const name = 'latest-mac.yml';
  const yml = await fetchSmall({ url: zipUrl(o.base, name), fetch: o.fetch, allowHttp: o.allowHttp, stallMs, limit: FEED_MAX_BYTES });
  if (yml.tooLarge) throw new UpdateError('verify', `${name} larger than ${FEED_MAX_BYTES} bytes`);
  if (!yml.bytes) throw new UpdateError('network', `${name}: HTTP ${yml.status}`);
  const sig = await fetchSmall({ url: zipUrl(o.base, name + SIG_SUFFIX), fetch: o.fetch, allowHttp: o.allowHttp, stallMs, limit: SIG_MAX_BYTES });
  if (sig.tooLarge) throw new UpdateError('signature', 'signature file too large');
  if (sig.status === 404) throw new UpdateError('signature', 'missing signature');
  if (!sig.bytes) throw new UpdateError('network', `${name}${SIG_SUFFIX}: HTTP ${sig.status}`);
  // Rỗng, rác hay sai chữ ký đều là signature
  if (!verifyFeed(yml.bytes, Buffer.from(sig.bytes).toString('latin1'), o.key)) throw new UpdateError('signature', 'bad signature');
  // Chữ ký đúng: đọc đúng các byte vừa kiểm
  let doc: unknown;
  try { doc = load(new TextDecoder('utf-8', { fatal: true }).decode(yml.bytes), { schema: JSON_SCHEMA }); } catch (e) { throw new UpdateError('verify', `${name}: ${String(e)}`); }
  const d = doc as { version?: unknown; files?: unknown } | null;
  if (!d || typeof d !== 'object' || typeof d.version !== 'string' || !d.version) throw new UpdateError('verify', `${name}: no version`);
  return { version: d.version, files: d.files };
}

/** Tải về dest (qua dest.part) và kiểm size, sha512 (base64, như latest-mac.yml). Lỗi: UpdateError network, disk, verify. */
export async function downloadZip(o: DownloadOpts): Promise<void> {
  const part = o.dest + '.part';
  const dir = path.dirname(o.dest);
  try { mkdirSync(dir, { recursive: true }); } catch (e) { throw new UpdateError('disk', String(e)); }
  rmSync(part, { force: true }); rmSync(o.dest, { force: true });
  // zip, bản giải nén và bản chép sang cạnh bundle: cần khoảng 3 lần cỡ zip
  const free = (o.freeBytes ?? statfsFree)(dir);
  if (o.file.size && free !== null && free < o.file.size * 3) throw new UpdateError('disk', `need ${o.file.size * 3} bytes, have ${free}`);
  const stallMs = o.stallMs ?? STALL_MS;
  let res: Response;
  try { res = await withStall(o.fetch(o.url), stallMs, () => {}); } catch (e) { throw e instanceof UpdateError ? e : new UpdateError('network', String((e as Error)?.message || e)); }
  if (!res.ok || !res.body) { await res.body?.cancel().catch(() => {}); throw new UpdateError('network', `HTTP ${res.status}`); }
  // Chuyển hướng (GitHub sang objects.githubusercontent.com) vẫn phải là https
  const final = res.url || o.url;
  if (!final.startsWith('https:') && !(o.allowHttp && final.startsWith('http:'))) { await res.body.cancel().catch(() => {}); throw new UpdateError('verify', `insecure URL ${final}`); }
  const total = o.file.size || Number(res.headers.get('content-length')) || 0;
  const hash = createHash('sha512');
  let got = 0;
  let fh: { write(b: Uint8Array): Promise<unknown>; close(): Promise<void> };
  try { fh = await (o.openFile ?? (p => open(p, 'wx')))(part); } catch (e) { throw new UpdateError('disk', String(e)); }
  try {
    const reader = res.body.getReader();
    for (;;) {
      let chunk: { done: boolean; value?: Uint8Array };
      try { chunk = await withStall(reader.read(), stallMs, () => { reader.cancel().catch(() => {}); }); } catch (e) { throw e instanceof UpdateError ? e : new UpdateError('network', String((e as Error)?.message || e)); }
      if (chunk.done) break;
      const buf = chunk.value!;
      got += buf.length;
      // Dài hơn size đã báo: không ghi tiếp
      if (o.file.size && got > o.file.size) { await reader.cancel().catch(() => {}); throw new UpdateError('verify', 'larger than announced'); }
      hash.update(buf);
      try { await fh.write(buf); } catch (e) { throw new UpdateError(diskCode(e) ? 'disk' : 'network', String(e)); }
      if (total) o.onPercent((got / total) * 100);
    }
    try { await fh.close(); } catch (e) { throw new UpdateError('disk', String(e)); }
  } catch (e) {
    await fh.close().catch(() => {});
    rmSync(part, { force: true });
    throw e;
  }
  // Ngắt sớm (ít byte hơn size) là lỗi mạng: Retry tải lại
  if (o.file.size && got < o.file.size) { rmSync(part, { force: true }); throw new UpdateError('network', 'connection closed early'); }
  if (hash.digest('base64') !== o.file.sha512) { rmSync(part, { force: true }); throw new UpdateError('verify', 'sha512 mismatch'); }
  renameSync(part, o.dest);
}

export type Run = (cmd: string, args: string[]) => Promise<string>;
export const execRun: Run = (cmd, args) => new Promise((resolve, reject) => {
  execFile(cmd, args, { maxBuffer: 1 << 20 }, (err, stdout) => err ? reject(err) : resolve(String(stdout)));
});

/** Giải nén zip vào stagedDir và kiểm bundle; trả đường dẫn <X>.app trong stagedDir. Lỗi: UpdateError verify (disk nếu hết chỗ). */
export async function extractAndCheck(o: { zip: string; stagedDir: string; version: string; run?: Run; freeBytes?: (dir: string) => number | null }): Promise<string> {
  const run = o.run ?? execRun;
  rmSync(o.stagedDir, { recursive: true, force: true });
  try { mkdirSync(o.stagedDir, { recursive: true }); } catch (e) { throw new UpdateError('disk', String(e)); }
  try { await run('/usr/bin/ditto', ['-x', '-k', o.zip, o.stagedDir]); } catch (e) {
    const free = (o.freeBytes ?? statfsFree)(o.stagedDir);
    throw new UpdateError(free !== null && free < 64 * 1024 * 1024 ? 'disk' : 'verify', `ditto: ${String(e)}`);
  }
  const apps = readdirSync(o.stagedDir).filter(n => !n.startsWith('.') && n !== '__MACOSX');
  if (apps.length !== 1 || !apps[0].endsWith('.app')) throw new UpdateError('verify', `expected one .app, got ${apps.join(', ')}`);
  const app = path.join(o.stagedDir, apps[0]);
  // Symlink đặt trong zip: không theo
  if (!lstatSync(app).isDirectory()) throw new UpdateError('verify', 'bundle is not a directory');
  try { await run('/usr/bin/codesign', ['--verify', '--deep', '--strict', app]); } catch (e) { throw new UpdateError('verify', `codesign: ${String(e)}`); }
  const plist = path.join(app, 'Contents', 'Info.plist');
  const key = async (k: string) => {
    try { return (await run('/usr/bin/plutil', ['-extract', k, 'raw', '-o', '-', plist])).trim(); } catch { return ''; }
  };
  const id = await key('CFBundleIdentifier');
  if (id !== APP_ID) throw new UpdateError('verify', `bundle id ${id}`);
  const v = await key('CFBundleShortVersionString');
  if (v !== o.version.replace(/^v/, '')) throw new UpdateError('verify', `bundle version ${v}, expected ${o.version}`);
  return app;
}

/* Script cài, chạy bằng /bin/sh -c, tách khỏi app (detached). Chỉ dùng lệnh POSIX (chạy được trên Linux trong unit test);
   codesign và lệnh mở app là tham số để test thay. Tham số:
   $1 pid app cũ  $2 bundle đích  $3 bản mới đã kiểm (staged)  $4 thư mục làm việc  $5 1 = mở lại sau khi cài
   $6 phiên bản  $7 lệnh codesign  $8 lệnh mở app  $9 giây chờ bản mới mở  ${10} giây chờ app cũ thoát
   Ghi kết quả vào $4/result: ok:<v>, rollback:<bước>:<v>, skip:<lý do>. Mỗi lúc chỉ một bản script chạy (khoá install.lock):
   will-quit của Electron có thể phát hai lần. Nhận TERM/HUP/INT (tắt máy, đăng xuất) trước bước đổi tên thì thoát, không đổi gì;
   hai lần đổi tên liền nhau thì làm xong rồi mới xử lý tín hiệu. */
export const INSTALL_SCRIPT = String.raw`
PID=$1; T=$2; S=$3; W=$4; RELAUNCH=$5; V=$6; CODESIGN=$7; OPENER=$8; LAUNCH_WAIT=$9; shift 9; PID_WAIT=$1
R="$W/result"; LOCK="$W/install.lock"
DIR=$(dirname "$T"); BASE=$(basename "$T")
NEW="$DIR/.$BASE.tawny-new"; OLD="$DIR/.$BASE.tawny-old"
STOP=
log() { printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >> "$W/install.log" 2>/dev/null; }
result() { printf '%s\n' "$1" > "$R.tmp" && mv -f "$R.tmp" "$R"; log "$1"; }
trap 'STOP=1' TERM HUP INT
if ! mkdir "$LOCK" 2>/dev/null; then
  HOLDER=$(cat "$LOCK/pid" 2>/dev/null)
  if [ -n "$HOLDER" ] && kill -0 "$HOLDER" 2>/dev/null; then log "another install is running ($HOLDER)"; exit 0; fi
  rm -rf "$LOCK"; mkdir "$LOCK" 2>/dev/null || { log "cannot take lock"; exit 0; }
fi
echo $$ > "$LOCK/pid"
trap 'rm -rf "$LOCK"' EXIT
n=0
while kill -0 "$PID" 2>/dev/null; do
  [ -n "$STOP" ] && { result "skip:signal"; exit 0; }
  n=$((n + 1)); [ "$n" -gt $((PID_WAIT * 5)) ] && { result "skip:still-running"; exit 0; }
  sleep 0.2
done
[ -n "$STOP" ] && { result "skip:signal"; exit 0; }
[ -d "$S" ] && [ ! -L "$S" ] || { result "skip:no-staged"; exit 0; }
[ -d "$T" ] && [ ! -L "$T" ] || { result "skip:no-target"; exit 0; }
# Leftovers or planted symlinks: rm -rf removes the link itself. If one is still there, stop: mv into an existing folder
# would move the bundle inside it.
rm -rf "$NEW" "$OLD"
if [ -e "$NEW" ] || [ -L "$NEW" ] || [ -e "$OLD" ] || [ -L "$OLD" ]; then result "skip:side-path"; exit 0; fi
# Slow step first (may copy across volumes); the old bundle is not touched yet
if ! mv "$S" "$NEW"; then rm -rf "$NEW"; result "rollback:stage:$V"; exit 0; fi
if [ -n "$STOP" ]; then rm -rf "$NEW"; result "skip:signal"; exit 0; fi
# Put the old bundle back. Delete $T only while the old bundle is at $OLD: never delete the only copy
back() {
  if [ -d "$OLD" ]; then rm -rf "$T"; mv "$OLD" "$T"; fi
  rm -rf "$NEW"
  result "rollback:$1:$V"
}
trap '' TERM HUP INT
if ! mv "$T" "$OLD"; then rm -rf "$NEW"; result "rollback:move-old:$V"; exit 0; fi
if [ -e "$T" ] || [ -L "$T" ] || ! mv "$NEW" "$T"; then back move-new; [ "$RELAUNCH" = 1 ] && "$OPENER" "$T"; exit 0; fi
if ! "$CODESIGN" --verify --deep --strict "$T" 2>/dev/null; then back codesign; [ "$RELAUNCH" = 1 ] && "$OPENER" "$T"; exit 0; fi
command -v xattr >/dev/null 2>&1 && xattr -dr com.apple.quarantine "$T" 2>/dev/null
trap 'STOP=1' TERM HUP INT
result "ok:$V"
[ "$RELAUNCH" = 1 ] || exit 0
rm -f "$W/started"
if ! "$OPENER" "$T"; then back launch; "$OPENER" "$T"; exit 0; fi
n=0
while [ "$n" -lt $((LAUNCH_WAIT * 5)) ]; do
  # The new version is running: drop the old bundle
  [ -f "$W/started" ] && { rm -rf "$OLD"; exit 0; }
  n=$((n + 1)); sleep 0.2
done
# No started file: if the new version still runs (slow start), keep it; if it is gone (quit at launch), put the old one back
P=$(ps -A -o command= 2>/dev/null)
case "$P" in *"$T/Contents/MacOS/"*) log "new version still starting"; exit 0;; esac
back launch; "$OPENER" "$T"
`;

export interface InstallArgs {
  pid: number; bundle: string; staged: string; work: string; relaunch: boolean; version: string;
  codesign?: string; opener?: string; launchWait?: number; pidWait?: number;
}
export function installArgv(a: InstallArgs): string[] {
  return ['-c', INSTALL_SCRIPT, 'tawny-update', String(a.pid), a.bundle, a.staged, a.work, a.relaunch ? '1' : '0', a.version,
    a.codesign ?? '/usr/bin/codesign', a.opener ?? '/usr/bin/open', String(a.launchWait ?? LAUNCH_WAIT_S), String(a.pidWait ?? PID_WAIT_S)];
}
/** Chạy script tách khỏi app: app thoát thì script vẫn chạy */
export function spawnInstall(a: InstallArgs, sp: typeof spawn = spawn) {
  const child = sp('/bin/sh', installArgv(a), { detached: true, stdio: 'ignore' });
  child.on('error', () => { /* không chạy được sh: bản cũ còn nguyên */ });
  child.unref();
}

/** Script cài còn chạy (khoá install.lock có pid còn sống) */
export function installRunning(work: string, alive: (pid: number) => boolean = pid => { try { process.kill(pid, 0); return true; } catch { return false; } }) {
  try { const pid = Number(readFileSync(path.join(work, 'install.lock', 'pid'), 'utf8').trim()); return pid > 0 && alive(pid); } catch { return false; }
}

/** Lúc mở app (macOS): báo script là bản này đã chạy lên (file started), đọc kết quả lần cài trước, dọn bản cũ và file tạm.
    Trả phiên bản vừa bị quay lại (rollback) nếu có. Script cài còn chạy thì chỉ ghi started, không dọn gì. */
export function cleanupAfterInstall(o: { work: string; bundle: string | null; version: string; alive?: (pid: number) => boolean }): { rolledBack?: string } {
  if (!existsSync(o.work)) return {};
  try { writeFileSync(path.join(o.work, 'started'), o.version + '\n'); } catch { /* không ghi được: script chờ hết hạn rồi kiểm tiến trình */ }
  if (installRunning(o.work, o.alive)) return {};
  let rolledBack: string | undefined;
  try {
    const r = readFileSync(path.join(o.work, 'result'), 'utf8').trim();
    const m = /^rollback:[a-z-]+:(.+)$/.exec(r);
    if (m) rolledBack = m[1];
  } catch { /* chưa cài lần nào */ }
  const drop = (p: string) => {
    try {
      const st = lstatSync(p);
      if (st.isSymbolicLink() || !st.isDirectory()) unlinkSync(p); else rmSync(p, { recursive: true, force: true });
    } catch { /* không có */ }
  };
  // Bản cũ và bản mới dở cạnh bundle đang chạy (tên theo bundle thật, kể cả khi người dùng đổi tên app)
  if (o.bundle) { const s = sideNames(o.bundle); drop(s.old); drop(s.fresh); }
  for (const n of ['result', 'started', 'staged']) drop(path.join(o.work, n));
  try { for (const n of readdirSync(o.work)) if (n.endsWith('.zip') || n.endsWith('.zip.part')) drop(path.join(o.work, n)); } catch { /* đã xoá */ }
  return rolledBack ? { rolledBack } : {};
}
