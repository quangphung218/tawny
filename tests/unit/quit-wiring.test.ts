// @vitest-environment node
import { spawn, type ChildProcess } from 'node:child_process';
import { EventEmitter, once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { chromiumStall } from '../e2e/electron/launch';

/* Chỗ nối của script buộc thoát (#137): nạp thật electron/main.ts và child-groups.ts, chạy các sự kiện thoát của Electron, đọc thứ startQuitGuard nhận.
   Bản thân script do quit-guard.test.ts kiểm, hạn chót do window-life.test.ts kiểm. */

const tmp = mkdtempSync(path.join(tmpdir(), 'tawny-quit-wiring-'));
const h = vi.hoisted(() => ({
  app: null as unknown as EventEmitter, win: null as unknown as EventEmitter,
  installing: false, groups: null as number[] | null,
  /** Mọi thứ script nhận, theo thứ tự */
  seen: [] as string[],
}));

vi.mock('electron', async () => {
  const { EventEmitter: Emitter } = await import('node:events'); // vi.mock chạy trước các import của file
  const noop = () => {};
  const stub = new Proxy({}, { get: () => noop });
  class Win extends Emitter {
    static getAllWindows = () => [];
    webContents = Object.assign(new Emitter(), { setWindowOpenHandler: noop, send: noop, isDestroyed: () => false });
    show = noop; isDestroyed = () => false; isVisible = () => true; isMinimized = () => false; isFocused = () => true;
    loadURL = async () => {};
    constructor() { super(); h.win = this; }
  }
  return {
    get app() { return h.app; },
    BrowserWindow: Win,
    protocol: { registerSchemesAsPrivileged: noop, handle: noop },
    ipcMain: { on: noop, handle: noop },
    session: { defaultSession: stub },
    Menu: { buildFromTemplate: noop, setApplicationMenu: noop },
    powerMonitor: { on: noop },
    systemPreferences: stub, desktopCapturer: stub, dialog: stub, net: stub, safeStorage: stub, shell: stub,
    globalShortcut: stub, nativeImage: { createFromPath: () => stub }, screen: stub, MessageChannelMain: class {},
  };
});
vi.mock('../../electron/quit-guard', () => ({
  startQuitGuard: (o: { stage: string; groups: number[] }) => {
    h.groups = o.groups; h.seen.push(`start: ${o.stage}`);
    return { stage: (s: string) => { h.seen.push(s); }, hold() {}, stop: () => { h.seen.push('stop'); } };
  },
}));
vi.mock('../../electron/updater', () => ({ setupUpdater() {}, installsAtQuit: () => h.installing }));
vi.mock('../../electron/tray', () => ({ createTray() {}, setTrayState() {}, trayRecording: () => false, trayPaused: () => false }));
vi.mock('../../electron/meeting-popup', () => ({ destroyPopup: (destroying?: () => void) => { destroying?.(); }, setupMeetingPopup() {} }));
vi.mock('../../electron/shortcut', () => ({ CARD_DISMISS_ACCELERATOR: 'X', setupShortcut() {}, createShotShortcut: () => ({ sync() {}, registered: () => false, dispose() {} }) }));
vi.mock('../../electron/calendar', () => ({ setupCalendar() {} }));
vi.mock('../../electron/meeting-detect', () => ({ setupMeetingDetect() {}, killMeetingDetectNow() {} }));

const exitListeners = process.listeners('exit');
const children: ChildProcess[] = [];
/** Tiến trình con im lặng, nhóm riêng, như agent trong agent-runner.ts */
function sleeper() {
  const c = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 120000)'], { detached: true, stdio: 'ignore' });
  children.push(c); return c;
}
const event = () => ({ preventDefault() {}, defaultPrevented: false });

/** Nạp main.ts như một lần mở app, chờ cửa sổ chính */
async function boot() {
  const MAIN = '../../electron/main'; // qua biến: typecheck gốc (lib DOM) không kéo electron/main.ts vào
  await import(/* @vite-ignore */ MAIN);
  await vi.waitFor(() => expect(h.win).toBeTruthy());
}
beforeEach(() => {
  vi.resetModules();
  h.app = Object.assign(new EventEmitter().setMaxListeners(0), {
    isPackaged: true, commandLine: { removeSwitch() {}, hasSwitch: () => false }, setPath() {}, getPath: () => tmp, getName: () => 'Tawny', getAppPath: () => tmp,
    getLocale: () => 'en-US', requestSingleInstanceLock: () => true, quit() {}, exit() {}, whenReady: async () => {}, dock: { setIcon() {} },
  });
  h.win = null as unknown as EventEmitter; h.installing = false; h.groups = null; h.seen = [];
  (process as any).resourcesPath = tmp;
});
afterEach(() => {
  h.installing = true; h.app.emit('quit'); // bỏ hẹn giờ 10 giây của lần thoát trong test
  for (const c of children.splice(0)) c.kill('SIGKILL');
  // Mỗi lần nạp main.ts gắn thêm listener exit
  for (const l of process.listeners('exit')) if (!exitListeners.includes(l)) process.removeListener('exit', l);
});
afterAll(() => { rmSync(tmp, { recursive: true, force: true }); });

describe('script buộc thoát nhận đúng thứ từ main.ts', () => {
  it('nhóm tiến trình đăng ký bằng ownGroup tới script; tiến trình đã thoát thì không', async () => {
    await boot();
    const { ownGroup } = await import('../../electron/child-groups');
    const gone = ownGroup(sleeper()), agent = ownGroup(sleeper());
    gone.kill('SIGKILL'); await once(gone, 'exit');
    h.app.emit('before-quit', event());
    expect(h.groups).toEqual([agent.pid]);
  });

  it.each([[true, 'stop'], [false, 'Chromium shutdown (after quit)']])('sự kiện quit, bản mới đang được chép: %s → %s', async (installing, last) => {
    await boot();
    h.app.emit('before-quit', event());
    h.installing = installing; h.app.emit('quit');
    expect(h.seen).toEqual(['start: before-quit', last]);
  });
});

describe('bước ghi vào quit.log lúc cửa sổ chính đóng', () => {
  const LAST = 'main window closed (listeners done)';
  it('bước "listeners done" tới sau mọi listener closed, kể cả listener gắn sau', async () => {
    await boot();
    h.app.emit('before-quit', event());
    h.win.on('closed', () => { h.seen.push('a later listener'); });
    h.win.emit('closed'); await Promise.resolve();
    expect(h.seen).toEqual(['start: before-quit', 'main window closed', 'destroying another window', 'main window closed', 'a later listener', LAST]);
  });

  it('will-quit đã tới trong lúc các listener closed chạy (renderer đã crash: cửa sổ đóng đồng bộ trong app.quit()): không ghi đè', async () => {
    await boot();
    h.app.emit('before-quit', event());
    h.win.on('closed', () => { h.app.emit('will-quit', event()); });
    h.win.emit('closed'); await Promise.resolve();
    expect(h.seen.at(-1)).toBe('will-quit');
  });

  it('e2e chỉ bỏ qua lần đứng trong Chromium (chromiumStall)', () => {
    const line = (stage: string) => `2027-01-01T00:00:00Z quit stalled 12000 ms at: ${stage}; main thread blocked, killing the app\n`;
    for (const s of ['destroying another window', LAST, 'Chromium shutdown (after quit)']) expect(chromiumStall(line(s)), s).not.toBeNull();
    for (const s of ['before-quit', 'closing main window (beforeunload)', 'main window closed', 'will-quit']) expect(chromiumStall(line(s)), s).toBeNull();
  });
});
