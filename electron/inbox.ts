import { spawn, type ChildProcess } from 'node:child_process';
import { watch, type FSWatcher } from 'node:fs';
import { mkdir, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { app, BrowserWindow, dialog, ipcMain, powerMonitor } from 'electron';
import { t } from './i18n.js';
import { Inbox, type InboxFail, type InboxState } from './inbox-core.js';
import { devEnv } from './launch-guard.js';

/* IPC tawny:inbox (#157): thư mục nhập tự động. Chọn thư mục bằng hộp native, theo dõi, đưa từng file cho renderer theo mã lượt nhập.
   Cách nhận file đủ điều kiện và chuyển vào Imported/ nằm ở inbox-core.ts. Thư mục đã chọn ở userData/inbox.json, không ở localStorage:
   renderer và file sao lưu không đặt được đường dẫn cho tiến trình chính đọc.
   Quét khi: mở app, fs.watch báo đổi, máy thức dậy, và mỗi POLL_MS (fs.watch không báo đủ mọi thay đổi của iCloud, ổ mạng). */

const POLL_MS = 60_000;
const SOON_MS = 1000;
const ICLOUD_NAME = 'Tawny Inbox';
/** Xin iCloud tải lại một file sau chừng này nếu lần trước chưa xong */
const ASK_AGAIN_MS = 5 * 60_000;

let box: Inbox | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let watcher: FSWatcher | null = null;
let watched = '';
let child: ChildProcess | null = null;
const asked = new Map<string, number>();

/** Thư mục gốc iCloud Drive trên máy này; '' khi không có (kể cả Linux, Windows) */
async function icloudRoot(): Promise<string> {
  if (process.platform !== 'darwin') return '';
  const dir = devEnv('TAWNY_ICLOUD_DIR') ?? path.join(app.getPath('home'), 'Library/Mobile Documents/com~apple~CloudDocs');
  return dir && (await stat(dir).catch(() => null))?.isDirectory() ? dir : '';
}

function unwatch() { watcher?.close(); watcher = null; watched = ''; }
function rewatch(s: InboxState) {
  const dir = s.status === 'ok' ? s.dir : '';
  if (dir === watched) return;
  unwatch(); if (!dir) return;
  try {
    watcher = watch(dir, () => soon(300)); watched = dir;
    watcher.on('error', () => { unwatch(); soon(SOON_MS); });
  } catch { unwatch(); /* còn quét theo POLL_MS */ }
}
/** Quét sau ms; đã hẹn lượt sớm hơn thì giữ lượt đó */
let due = 0;
function soon(ms: number) {
  const at = Date.now() + ms;
  if (timer && due <= at) return;
  if (timer) clearTimeout(timer);
  due = at; timer = setTimeout(() => { timer = null; void tick(); }, ms);
}
async function tick() {
  if (!box) return;
  const again = await box.scan().catch(() => false);
  const s = box.state(); rewatch(s);
  if (s.status !== 'off') soon(again ? SOON_MS : POLL_MS);
}

/** Nhờ iCloud tải file về bằng tiến trình con: lệnh đọc file chưa tải đứng chờ tới khi tải xong, không được chạy trong tiến trình chính.
    File "dataless" (macOS 14 trở lên): đọc 1 byte thì macOS tải cả file. File giữ chỗ .icloud (macOS cũ): brctl download. */
function download(files: string[]) {
  if (child || process.platform !== 'darwin') return;
  const now = Date.now();
  const file = files.find(f => now - (asked.get(f) ?? -ASK_AGAIN_MS) >= ASK_AGAIN_MS); if (!file) return;
  asked.set(file, now);
  const [cmd, args] = file.endsWith('.icloud') ? ['/usr/bin/brctl', ['download', file]] : ['/usr/bin/head', ['-c', '1', file]];
  const c = spawn(cmd as string, args as string[], { stdio: 'ignore', timeout: ASK_AGAIN_MS }); child = c;
  const end = () => { if (child === c) { child = null; soon(SOON_MS); } };
  c.on('error', end); c.on('close', end);
}

/** App thoát: dừng theo dõi và tiến trình con đang chờ iCloud */
export function stopInbox() { if (timer) clearTimeout(timer); timer = null; unwatch(); const c = child; child = null; c?.kill('SIGKILL'); void box?.drop(); }
/** Xoá toàn bộ dữ liệu (#93): dừng theo dõi, xoá thư mục đã chọn và danh sách hash. File trong thư mục giữ nguyên. */
export async function resetInbox() { stopInbox(); asked.clear(); await box?.reset(); }

async function use(dir: string): Promise<{ error: 'app-data' } | InboxState | null> {
  let real: string; try { real = await realpath(dir); if (!(await stat(real)).isDirectory()) return null; } catch { return null; }
  // Không nhập từ thư mục dữ liệu của app
  const ud = await realpath(app.getPath('userData'));
  if (real === ud || real.startsWith(ud + path.sep) || ud.startsWith(real + path.sep)) return { error: 'app-data' };
  await box!.setDir(real); asked.clear();
  soon(0);
  return box!.state();
}

const FAILS: InboxFail[] = ['corrupt', 'too-big', 'no-audio'];
export function setupInbox(o: { isAppUrl: (url: string) => boolean; window: () => BrowserWindow | null }) {
  const b = box = new Inbox({
    storeFile: path.join(app.getPath('userData'), 'inbox.json'), download,
    onChange(s) { const w = o.window(); if (w && !w.isDestroyed()) w.webContents.send('tawny:inbox-file', s); },
  });
  ipcMain.handle('tawny:inbox', async (e, op: unknown, ...args: unknown[]) => {
    if (!o.isAppUrl(e.senderFrame?.url || '')) throw new Error('Not allowed');
    switch (op) {
      case 'pick': {
        const win = BrowserWindow.fromWebContents(e.sender);
        const opts = { title: t('inbox.pick'), buttonLabel: t('inbox.pickButton'), properties: ['openDirectory', 'createDirectory'] as ('openDirectory' | 'createDirectory')[] };
        const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
        return r.canceled || !r.filePaths[0] ? null : use(r.filePaths[0]);
      }
      case 'icloud': {
        const root = await icloudRoot(); if (!root) return null;
        const dir = path.join(root, ICLOUD_NAME);
        await mkdir(dir, { recursive: true });
        return use(dir);
      }
      case 'state': { if (b.state().status !== 'ok') await b.scan(); return { ...b.state(), icloud: !!(await icloudRoot()) }; }
      case 'off': await b.off(); stopInbox(); return null;
      case 'next': return b.next();
      case 'read': return b.read(args[0], args[1], args[2]);
      case 'done': return b.done(args[0]);
      case 'fail': if (!FAILS.includes(args[1] as InboxFail)) throw new Error('Bad request'); return b.fail(args[0], args[1] as InboxFail);
      case 'release': return b.release(args[0]);
      default: throw new Error('Unknown op');
    }
  });
  powerMonitor.on('resume', () => soon(SOON_MS));
  soon(0);
}
