/* Cập nhật tự động: phần quyết định, không import electron để unit test chạy được (tests/unit/update-policy.test.ts).
   electron/updater.ts nối phần này với electron-updater, IPC và cửa sổ chính.

   Hai cách cập nhật theo bản cài:
   - install: Windows (NSIS) và Linux AppImage. Có bản mới thì tải nền, tải xong hỏi "Restart to update"; người dùng chọn lúc
     khởi động lại. Đang ghi âm thì không khởi động lại.
   - notify: macOS và Linux deb. Chỉ báo có bản mới và mở trang release khi bấm Download.
     macOS: Squirrel.Mac (quitAndInstall) từ chối bản chỉ ký ad-hoc (identity '-' trong electron-builder.yml), nên không tải
     hay cài trên mac. Khi có Developer ID và notarize thì đổi updateMode cho darwin sang 'install' (cần thêm target zip).
     deb: tự cài cần quyền root (pkexec dpkg -i), không làm thay người dùng. */

export type UpdateMode = 'install' | 'notify';
export type UpdateStatus = 'disabled' | 'idle' | 'checking' | 'none' | 'available' | 'downloading' | 'ready' | 'error';
export interface UpdateState {
  /** Công tắc "Check for updates automatically" */
  auto: boolean;
  mode: UpdateMode;
  status: UpdateStatus;
  /** Phiên bản đang chạy */
  current: string;
  /** Phiên bản mới tìm thấy (available, downloading, ready) */
  version?: string;
}

/** Kiểm lần đầu sau khi mở app, rồi định kỳ */
export const FIRST_CHECK_MS = 30_000;
export const CHECK_EVERY_MS = 6 * 60 * 60_000;

/** Windows NSIS và AppImage (electron-builder đặt biến APPIMAGE khi chạy từ file .AppImage) tự cài được; còn lại chỉ báo */
export function updateMode(platform: NodeJS.Platform, env: Record<string, string | undefined>): UpdateMode {
  if (platform === 'win32') return 'install';
  if (platform === 'linux' && !!env.APPIMAGE) return 'install';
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

/** Trang release của một phiên bản trên GitHub (nút Download ở chế độ notify) */
export function releaseUrl(owner: string, repo: string, version: string) {
  return `https://github.com/${owner}/${repo}/releases/tag/v${encodeURIComponent(version.replace(/^v/, ''))}`;
}

export type RestartResult = 'restarting' | 'recording' | 'not-ready';

export interface UpdateDeps {
  mode: UpdateMode;
  current: string;
  /** Hỏi nguồn cập nhật; trả phiên bản mới nhất đã phát hành, null nếu không có. Lỗi mạng thì ném */
  check(): Promise<{ version: string } | null>;
  /** Tải bản mới (chế độ install); electron-updater kiểm sha512 theo latest*.yml */
  download(): Promise<void>;
  /** Thoát và cài bản đã tải */
  install(): void;
  openUrl(url: string): void;
  releaseUrl(version: string): string;
  /** Renderer đang ghi âm (trạng thái cuối cùng renderer báo) */
  recording(): boolean;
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
  let busy = false;
  let first: unknown = null, every: unknown = null;

  const state = (): UpdateState => ({ auto, mode: d.mode, status, current: d.current, ...(version ? { version } : {}) });
  const set = (s: UpdateStatus) => { status = s; d.emit(state()); };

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
      version = found.version;
      if (d.mode === 'notify') { set('available'); return; }
      set('downloading');
      // Tải lỗi (mạng, sha512 không khớp): lần kiểm sau tải lại
      try { await d.download(); set('ready'); }
      catch { version = undefined; set(manual ? 'error' : 'idle'); }
    } catch {
      // Lỗi mạng khi tự kiểm: im lặng, giữ trạng thái, lần sau thử lại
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
      d.install();
      return 'restarting';
    },
    /** Nút Download (chế độ notify): mở trang release của bản mới bằng trình duyệt */
    download() {
      if (status !== 'available' || !version) return false;
      d.openUrl(d.releaseUrl(version));
      return true;
    },
  };
}
export type UpdateController = ReturnType<typeof createUpdateController>;
