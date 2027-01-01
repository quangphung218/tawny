/* Cập nhật tự động: phần quyết định, không import electron để unit test chạy được (tests/unit/update-policy.test.ts).
   electron/updater.ts nối phần này với electron-updater, IPC và cửa sổ chính.

   Hai cách cập nhật theo bản cài:
   - install: Windows (NSIS), Linux AppImage và macOS khi app tự thay được bundle của nó (#198). Có bản mới thì tải nền (báo %),
     kiểm, tải xong hỏi "Restart to update"; người dùng chọn lúc khởi động lại, không bấm thì cài lúc thoát. Đang ghi âm thì
     không khởi động lại.
     macOS không dùng Squirrel.Mac (quitAndInstall): Squirrel.Mac từ chối bản chỉ ký ad-hoc (identity '-' trong
     electron-builder.yml). electron/mac-update.ts tự tải zip, kiểm sha512, codesign, bundle id, phiên bản rồi thay bundle.
   - notify: Linux deb, và macOS khi chạy từ DMG, App Translocation hay thư mục không ghi được (canSelfUpdate). Chỉ báo có bản
     mới và mở trang release khi bấm Release page. deb: tự cài cần quyền root (pkexec dpkg -i), không làm thay người dùng. */

export type UpdateMode = 'install' | 'notify';
export type UpdateStatus = 'disabled' | 'idle' | 'checking' | 'none' | 'available' | 'downloading' | 'verifying' | 'ready' | 'error';
/** Lý do lỗi tải hay cài (status error có version). Không có: lỗi lúc kiểm (mạng, GitHub) */
/** signature: macOS, latest-mac.yml thiếu hay sai chữ ký (electron/update-key.ts). Không tự cài, chỉ báo và mở trang release */
export type UpdateErrorKind = 'network' | 'verify' | 'disk' | 'install' | 'signature';
export const UPDATE_ERROR_KINDS: readonly UpdateErrorKind[] = ['network', 'verify', 'disk', 'install', 'signature'];
/** Lỗi có lý do; lỗi khác (mạng của electron-updater, lỗi lạ) tính là network */
export class UpdateError extends Error {
  constructor(readonly kind: UpdateErrorKind, message: string) { super(message); this.name = 'UpdateError'; }
}
export function errorKind(e: unknown): UpdateErrorKind {
  const k = (e as { kind?: unknown } | null)?.kind;
  return UPDATE_ERROR_KINDS.includes(k as UpdateErrorKind) ? k as UpdateErrorKind : 'network';
}
export interface UpdateState {
  /** Công tắc "Check for updates automatically" */
  auto: boolean;
  mode: UpdateMode;
  status: UpdateStatus;
  /** Phiên bản đang chạy */
  current: string;
  /** Phiên bản mới tìm thấy (available, downloading, verifying, ready, error lúc tải hay cài) */
  version?: string;
  /** downloading: phần trăm nguyên 0–100 đã tải; chưa biết thì không có */
  progress?: number;
  /** error: lý do lỗi tải hay cài */
  error?: UpdateErrorKind;
}
/** Tiến trình tải báo về controller: percent 0–100, hoặc đã tải xong và đang kiểm */
export type DownloadReport = { percent: number } | { verifying: true };

/** Kiểm lần đầu sau khi mở app, rồi định kỳ */
export const FIRST_CHECK_MS = 30_000;
export const CHECK_EVERY_MS = 6 * 60 * 60_000;

/** Windows NSIS, AppImage (electron-builder đặt biến APPIMAGE khi chạy từ file .AppImage) và macOS khi app thay được bundle của
    nó (macSelfUpdate, electron/mac-update.ts canSelfUpdate) tự cài được; còn lại chỉ báo */
export function updateMode(platform: NodeJS.Platform, env: Record<string, string | undefined>, macSelfUpdate = false): UpdateMode {
  if (platform === 'win32') return 'install';
  if (platform === 'linux' && !!env.APPIMAGE) return 'install';
  if (platform === 'darwin' && macSelfUpdate) return 'install';
  return 'notify';
}

/** Tách "1.2.3-beta.1" thành số và phần prerelease; sai định dạng thì null */
function parse(v: string) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(String(v).trim());
  return m ? { nums: [Number(m[1]), Number(m[2]), Number(m[3])], pre: m[4] ? m[4].split('.') : [] } : null;
}
/** remote mới hơn current theo semver. Bằng, thấp hơn hay sai định dạng thì false: không nhận bản cũ hay bản lạ */
export function isNewer(remote: string, current: string): boolean {
  const a = parse(remote), b = parse(current);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) if (a.nums[i] !== b.nums[i]) return a.nums[i] > b.nums[i];
  // Cùng số: bản chính thức mới hơn bản prerelease (1.0.0 > 1.0.0-beta)
  if (!a.pre.length || !b.pre.length) return !a.pre.length && b.pre.length > 0;
  for (let i = 0; i < Math.max(a.pre.length, b.pre.length); i++) {
    const x = a.pre[i], y = b.pre[i];
    if (x === undefined) return false;
    if (y === undefined) return true;
    if (x === y) continue;
    const nx = /^\d+$/.test(x), ny = /^\d+$/.test(y);
    if (nx && ny) return Number(x) > Number(y);
    if (nx !== ny) return !nx;
    return x > y;
  }
  return false;
}

/** Trang release của một phiên bản trên GitHub (nút Release page ở chế độ notify và khi tải hay cài lỗi) */
export function releaseUrl(owner: string, repo: string, version: string) {
  return `https://github.com/${owner}/${repo}/releases/tag/v${encodeURIComponent(version.replace(/^v/, ''))}`;
}

export type RestartResult = 'restarting' | 'recording' | 'saving' | 'unsaved' | 'not-ready';

export interface UpdateDeps {
  mode: UpdateMode;
  current: string;
  /** Hỏi nguồn cập nhật; trả phiên bản mới nhất đã phát hành, null nếu không có. Lỗi mạng thì ném */
  check(): Promise<{ version: string } | null>;
  /** Tải bản mới (chế độ install) và kiểm: sha512 theo latest*.yml (electron-updater, hay mac-update.ts trên macOS, sau khi
      kiểm chữ ký latest-mac.yml). report
      báo % và lúc bắt đầu kiểm. Lỗi có lý do thì ném UpdateError */
  download(version: string, report: (r: DownloadReport) => void): Promise<void>;
  /** Thoát và cài bản đã tải */
  install(): void;
  /** Lần cài trước bị quay lại (macOS, script cài ghi rollback): hiện lỗi cài với phiên bản đó, tự kiểm không tải lại nó */
  rolledBack?: string;
  openUrl(url: string): void;
  releaseUrl(version: string): string;
  /** Renderer đang ghi âm (trạng thái cuối cùng renderer báo) */
  recording(): boolean;
  /** Còn ghi chú hay file ghi âm chưa lưu được (#405) */
  unsaved?(): boolean;
  /** Bản ghi vừa dừng đang được lưu */
  saving?(): boolean;
  readAuto(): boolean;
  writeAuto(on: boolean): void;
  emit(state: UpdateState): void;
  timers?: {
    setTimeout(fn: () => void, ms: number): unknown;
    clearTimeout(t: unknown): void;
    setInterval(fn: () => void, ms: number): unknown;
    clearInterval(t: unknown): void;
  };
}

const realTimers = {
  setTimeout: (fn: () => void, ms: number) => { const t = setTimeout(fn, ms); t.unref?.(); return t; },
  clearTimeout: (t: unknown) => clearTimeout(t as NodeJS.Timeout),
  setInterval: (fn: () => void, ms: number) => { const t = setInterval(fn, ms); t.unref?.(); return t; },
  clearInterval: (t: unknown) => clearInterval(t as NodeJS.Timeout),
};

/** Lịch kiểm (30 giây sau khi mở, rồi mỗi 6 giờ), công tắc tự kiểm, tải nền và khởi động lại. */
export function createUpdateController(d: UpdateDeps) {
  const timers = d.timers || realTimers;
  let auto = d.readAuto();
  let status: UpdateStatus = 'idle';
  let version: string | undefined;
  let progress: number | undefined;
  let error: UpdateErrorKind | undefined;
  /** Phiên bản vừa cài hỏng và đã quay lại: tự kiểm không tải lại, chỉ Check now / Retry của người dùng */
  let blocked = d.rolledBack && isNewer(d.rolledBack, d.current) ? d.rolledBack : undefined;
  if (blocked) { status = 'error'; version = blocked; error = 'install'; }
  let busy = false;
  let first: unknown = null, every: unknown = null;

  const state = (): UpdateState => ({
    auto, mode: d.mode, status, current: d.current,
    ...(version ? { version } : {}),
    ...(status === 'downloading' && progress !== undefined ? { progress } : {}),
    ...(status === 'error' && error ? { error } : {}),
  });
  const set = (s: UpdateStatus, kind?: UpdateErrorKind) => {
    status = s; error = s === 'error' ? kind : undefined;
    if (s !== 'downloading') progress = undefined;
    d.emit(state());
  };
  /** Chỉ báo khi % nguyên đổi: tải 300 MB không gửi hàng nghìn IPC */
  const report = (r: DownloadReport) => {
    if ('verifying' in r) { if (status === 'downloading') set('verifying'); return; }
    if (status !== 'downloading' || !Number.isFinite(r.percent)) return;
    const p = Math.max(0, Math.min(100, Math.floor(r.percent)));
    if (p === progress) return;
    progress = p; d.emit(state());
  };

  function unschedule() {
    if (first !== null) timers.clearTimeout(first);
    if (every !== null) timers.clearInterval(every);
    first = every = null;
  }
  /** Tắt công tắc thì gỡ hẹn giờ ngay (setAuto gọi lại hàm này): không lần tự kiểm nào chạy nữa */
  function schedule() {
    unschedule();
    if (!auto) return;
    first = timers.setTimeout(() => { first = null; void run(false); }, FIRST_CHECK_MS);
    every = timers.setInterval(() => { void run(false); }, CHECK_EVERY_MS);
  }

  /** Một lần kiểm. manual: người dùng bấm Check now (báo "không có bản mới" và lỗi); tự kiểm thì lỗi im lặng, lần sau thử lại */
  async function run(manual: boolean) {
    if (busy) return;
    // Đã tải xong: không hỏi lại tới khi người dùng khởi động lại
    if (status === 'ready') return;
    // Đã báo bản mới (notify): tự kiểm vẫn hỏi, chỉ báo lại khi có bản mới hơn bản đã báo
    const shown = status === 'available' && !manual ? version : undefined;
    busy = true;
    if (manual) set('checking');
    try {
      const found = await d.check();
      if (!found || !isNewer(found.version, d.current)) {
        if (manual) set('none');
        return;
      }
      if (shown && !isNewer(found.version, shown)) return;
      // Bản vừa cài hỏng: tự kiểm giữ lỗi cài, không tải lại; Check now / Retry thì thử lại
      if (blocked && !manual && !isNewer(found.version, blocked)) return;
      // Bản này thiếu hay sai chữ ký: tự kiểm giữ trạng thái báo (Release page), không tải lại; Check now hay bản mới hơn thì thử
      if (status === 'error' && error === 'signature' && version && !manual && !isNewer(found.version, version)) return;
      blocked = undefined;
      version = found.version;
      if (d.mode === 'notify') { set('available'); return; }
      progress = undefined;
      set('downloading');
      // Tải hay kiểm lỗi (mạng, sha512, chữ ký, hết chỗ): báo lỗi kèm Retry và Release page; lần tự kiểm sau tải lại
      try { await d.download(version, report); set('ready'); }
      catch (e) { set('error', errorKind(e)); }
    } catch {
      // Lỗi mạng khi tự kiểm: im lặng, giữ trạng thái, lần sau thử lại. Check now lỗi: giữ phiên bản đã biết (Release page)
      if (manual) set('error');
    } finally { busy = false; }
  }

  return {
    state,
    start() { schedule(); d.emit(state()); },
    stop() { unschedule(); },
    setAuto(on: boolean) {
      auto = !!on;
      d.writeAuto(auto);
      schedule();
      d.emit(state());
    },
    check() { return run(true); },
    /** Nút Restart to update. Đang ghi âm thì không khởi động lại: renderer báo người dùng dừng ghi trước. */
    restart(): RestartResult {
      if (status !== 'ready') return 'not-ready';
      if (d.recording()) return 'recording';
      if (d.saving?.()) return 'saving';
      if (d.unsaved?.()) return 'unsaved';
      d.install();
      return 'restarting';
    },
    /** Nút Release page (chế độ notify, hay khi tải hoặc cài lỗi): mở trang release của bản mới bằng trình duyệt */
    download() {
      if ((status !== 'available' && status !== 'error') || !version) return false;
      d.openUrl(d.releaseUrl(version));
      return true;
    },
  };
}
export type UpdateController = ReturnType<typeof createUpdateController>;
