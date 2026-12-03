import { spawn, type ChildProcess } from 'node:child_process';
import { app, ipcMain, type WebContents } from 'electron';
import { t } from './i18n.js';
import { findHelper } from './system-audio.js';

/* Tự phát hiện app họp đang dùng micro qua cunot-helper mic-users --watch (native/cunot-helper/MicUsers.swift, Core Audio, macOS 14+).
   Helper in một dòng JSON {apps:[{pid, bundleId, name}]} mỗi khi danh sách app đang thu micro đổi. Renderer bật theo dõi khi
   settings.detect.apps bật và đã qua onboarding (src/detect/index.ts); tiến trình chính chỉ chạy một helper cho mọi cửa sổ đã bật. */

/** watching: helper đang chạy; unsupported: không có helper (không phải macOS, thiếu file, CU_NOT_HELPER=off); error: helper thoát ngang */
export type MeetingWatchStatus = 'off' | 'watching' | 'unsupported' | 'error';
/** Tin gửi renderer qua cu-not:meeting-apps: tên các app họp đang dùng micro (không trùng). */
export interface MeetingWatchEvent { status: MeetingWatchStatus; apps: string[] }
export interface MicUser { pid: number; bundleId: string; name: string }

// App họp có app riêng
const APPS: Record<string, string> = {
  'us.zoom.xos': 'Zoom',
  'com.microsoft.teams2': 'Microsoft Teams',
  'com.microsoft.teams': 'Microsoft Teams',
  'com.tinyspeck.slackmacgap': 'Slack',
  'Cisco-Systems.Spark': 'Webex',
  'com.apple.FaceTime': 'FaceTime',
};
// Trình duyệt: không biết tab nào dùng micro, đoán là Google Meet
const BROWSERS: Record<string, string> = {
  'com.google.Chrome': 'Google Chrome',
  'com.microsoft.edgemac': 'Microsoft Edge',
  'com.apple.Safari': 'Safari',
  'company.thebrowser.Browser': 'Arc',
  'org.mozilla.firefox': 'Firefox',
  'com.brave.Browser': 'Brave',
};
const STOP_GRACE_MS = 2000;

/** bundleId (kể cả tiến trình phụ như com.google.Chrome.helper, nơi Chrome thu micro) → tên hiện cho người dùng; app khác trả ''. */
export function meetingAppName(bundleId: string): string {
  const match = (key: string) => bundleId === key || bundleId.startsWith(key + '.');
  const appKey = Object.keys(APPS).find(match);
  if (appKey) return APPS[appKey];
  const browserKey = Object.keys(BROWSERS).find(match);
  return browserKey ? t('detect.browserMeet', { browser: BROWSERS[browserKey] }) : '';
}

/** Một dòng helper → danh sách; dòng hỏng trả null. */
export function parseMicUsers(line: string): MicUser[] | null {
  let raw: any;
  try { raw = JSON.parse(line); } catch { return null; }
  if (!raw || !Array.isArray(raw.apps)) return null;
  return raw.apps.filter((a: any) => a && Number.isInteger(a.pid) && typeof a.bundleId === 'string')
    .map((a: any) => ({ pid: a.pid, bundleId: a.bundleId, name: typeof a.name === 'string' ? a.name : '' }));
}

/** Tên các app họp trong danh sách, bỏ tiến trình của chính Cú Nốt và helper (`ownPids`), mỗi tên một lần. */
export function meetingApps(users: MicUser[], ownPids: Set<number>): string[] {
  const names = users.filter(u => !ownPids.has(u.pid)).map(u => meetingAppName(u.bundleId)).filter(Boolean);
  return [...new Set(names)];
}

export interface MicWatch { readonly pid: number | undefined; stop(): Promise<void> }

/** Chạy `mic-users --watch`; mỗi dòng hợp lệ gọi onUsers, helper thoát mà không do stop() thì gọi onExit. */
export function watchMicUsers(bin: string, onUsers: (users: MicUser[]) => void, onExit: () => void): MicWatch {
  // stdin để mở: tiến trình chính chết thì pipe đóng, helper tự thoát
  const proc: ChildProcess = spawn(bin, ['mic-users', '--watch'], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
  let stopping = false;
  let buf = '';
  proc.stdin?.on('error', () => { /* helper đã thoát */ });
  proc.stdout?.on('data', (b: Buffer) => {
    buf += b.toString('utf8');
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const users = parseMicUsers(buf.slice(0, i)); buf = buf.slice(i + 1);
      if (users && !stopping) onUsers(users);
    }
  });
  let exited = false;
  const done = () => { if (exited) return; exited = true; if (!stopping) onExit(); };
  proc.on('error', done);
  proc.on('exit', done);
  return {
    get pid() { return proc.pid; },
    stop() {
      stopping = true;
      if (exited || proc.exitCode !== null || proc.signalCode !== null) return Promise.resolve();
      return new Promise(resolve => {
        const timer = setTimeout(() => { proc.kill('SIGKILL'); }, STOP_GRACE_MS);
        proc.once('exit', () => { clearTimeout(timer); resolve(); });
        proc.kill('SIGTERM');
      });
    },
  };
}

let current: MicWatch | null = null;

/** Tắt helper khi app thoát */
export function killMeetingDetectNow() {
  void current?.stop(); current = null;
}

export function setupMeetingDetect(isAppUrl: (url: string) => boolean) {
  const subscribers = new Map<number, WebContents>();
  let last: MeetingWatchEvent = { status: 'off', apps: [] };
  const send = (ev: MeetingWatchEvent) => {
    last = ev;
    for (const wc of subscribers.values()) if (!wc.isDestroyed()) wc.send('cu-not:meeting-apps', ev);
  };
  const ownPids = () => new Set([process.pid, ...app.getAppMetrics().map(m => m.pid), ...(current?.pid ? [current.pid] : [])]);

  const start = () => {
    if (current) return;
    const bin = findHelper();
    if (!bin) { send({ status: 'unsupported', apps: [] }); return; }
    const w = watchMicUsers(bin, users => {
      if (current !== w) return;
      send({ status: 'watching', apps: meetingApps(users, ownPids()) });
    }, () => {
      if (current !== w) return;
      current = null;
      send({ status: 'error', apps: [] });
    });
    current = w;
    send({ status: 'watching', apps: [] });
  };
  const stop = () => {
    const w = current; current = null;
    void w?.stop();
    last = { status: 'off', apps: [] };
  };
  const unsubscribe = (id: number) => {
    if (!subscribers.delete(id)) return;
    if (!subscribers.size) stop();
  };

  // on: bật/tắt theo dõi cho cửa sổ gửi lệnh. Trả trạng thái hiện tại; thay đổi sau đó tới qua cu-not:meeting-apps.
  ipcMain.handle('cu-not:meeting-detect', (e, on: unknown): MeetingWatchEvent => {
    if (!isAppUrl(e.senderFrame?.url || '')) throw new Error('Not allowed');
    const id = e.sender.id;
    if (on !== true) { unsubscribe(id); return { status: 'off', apps: [] }; }
    if (!subscribers.has(id)) {
      subscribers.set(id, e.sender);
      e.sender.once('destroyed', () => unsubscribe(id));
    }
    // Lần trước lỗi thì bật lại là thử chạy lại
    if (last.status === 'error' || last.status === 'unsupported') last = { status: 'off', apps: [] };
    start();
    return last;
  });
}
