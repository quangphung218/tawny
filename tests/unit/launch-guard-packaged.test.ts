// @vitest-environment node
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

/* #78: nạp thật electron/main.ts, whisper.ts, system-audio.ts, diarize.ts như bản đóng gói (app.isPackaged = true) với
   biến dev và switch Chromium do tiến trình khác truyền vào. Tiến trình chính không được dùng chúng. */

const tmp = mkdtempSync(path.join(tmpdir(), 'cu-not-packaged-'));
const el = vi.hoisted(() => ({
  packaged: true,
  setPath: [] as [string, string][],
  removed: [] as string[],
  loaded: [] as string[],
  ready: null as null | (() => void),
}));

vi.mock('electron', () => {
  const noop = () => {};
  class Win {
    webContents = { setWindowOpenHandler: noop, on: noop, send: noop, isDestroyed: () => false };
    once = noop; on = noop; show = noop; isDestroyed = () => false;
    loadURL(u: string) { el.loaded.push(u); return Promise.resolve(); }
  }
  const app = {
    get isPackaged() { return el.packaged; },
    commandLine: { removeSwitch: (n: string) => { el.removed.push(n); }, hasSwitch: () => false },
    setPath: (k: string, v: string) => { el.setPath.push([k, v]); },
    getPath: () => tmp,
    getName: () => 'Tawny',
    getAppPath: () => tmp,
    on: noop,
    requestSingleInstanceLock: () => true,
    quit: noop,
    whenReady: () => new Promise<void>(r => { el.ready = r; }),
    dock: { setIcon: noop },
  };
  const stub = new Proxy({}, { get: () => noop });
  return {
    app,
    BrowserWindow: Win,
    protocol: { registerSchemesAsPrivileged: noop, handle: noop },
    ipcMain: { on: noop, handle: noop },
    session: { defaultSession: stub },
    Menu: { buildFromTemplate: noop, setApplicationMenu: noop },
    powerMonitor: { on: noop },
    systemPreferences: stub, desktopCapturer: stub, dialog: stub, net: stub, safeStorage: stub, shell: stub,
    globalShortcut: stub, nativeImage: { createFromPath: () => stub }, Tray: class { setImage = noop; setToolTip = noop; on = noop; setContextMenu = noop; setTitle = noop; },
    screen: stub, MessageChannelMain: class {},
  };
});
// Phần còn lại của whenReady (tray, popup, phím tắt) không thuộc bài này
vi.mock('../../electron/tray', () => ({ createTray: () => {}, setTrayState: () => {}, trayRecording: () => false }));
vi.mock('../../electron/meeting-popup', () => ({ destroyPopup() {}, hidePopup() {}, isPopupAction: () => false, isPopupSender: () => false, popupHover() {}, popupResize() {}, setupMeetingPopup() {}, showPopup() {} }));
vi.mock('../../electron/shortcut', () => ({ setupShortcut() {} }));
vi.mock('../../electron/calendar', () => ({ setupCalendar() {} }));
vi.mock('../../electron/meeting-detect', () => ({ setupMeetingDetect() {}, killMeetingDetectNow() {} }));

const ATTACK = path.join(tmp, 'ke-gian');
const argv = process.argv;
beforeAll(() => {
  writeFileSync(ATTACK, '#!/bin/sh\n', { mode: 0o755 });
  // Bản đóng gói đọc Contents/Resources: trỏ vào thư mục tạm không có whisper, diarize, helper
  (process as any).resourcesPath = tmp;
  for (const [k, v] of Object.entries({
    VITE_DEV_SERVER_URL: 'http://127.0.0.1:9/', CU_NOT_USER_DATA: path.join(tmp, 'data-ke-gian'), CU_NOT_HELPER: ATTACK,
    CU_NOT_WHISPER_BIN: ATTACK, CU_NOT_WHISPER_MODEL: ATTACK, CU_NOT_WHISPER_VAD: ATTACK, CU_NOT_DIARIZE_DIR: tmp,
    CU_NOT_APP_DATA: path.join(tmp, 'appdata-ke-gian'),
  })) vi.stubEnv(k, v);
  process.argv = ['/Applications/CuNot.app/Contents/MacOS/CuNot', '--remote-debugging-port=9222', `--gpu-launcher=${ATTACK}`, '--user-data-dir=/tmp/u'];
});
afterAll(() => { process.argv = argv; vi.unstubAllEnvs(); rmSync(tmp, { recursive: true, force: true }); });

describe('bản đóng gói nhận biến dev và switch từ tiến trình khác', () => {
  it('main.ts: gỡ switch Chromium, không đổi userData, cửa sổ nạp app://cu-not chứ không nạp VITE_DEV_SERVER_URL', async () => {
    // Tên module qua biến: typecheck gốc (lib DOM) không kéo electron/main.ts vào, file này đã có tsc -p electron kiểm
    const MAIN = '../../electron/main';
    await import(/* @vite-ignore */ MAIN);
    expect(el.removed).toEqual(['remote-debugging-port', 'gpu-launcher']);
    expect(el.setPath).toEqual([]);
    el.ready!();
    await vi.waitFor(() => expect(el.loaded).toEqual(['app://cu-not/index.html']));
  });

  it('system-audio: CU_NOT_HELPER không được chạy', async () => {
    const { findHelper } = await import('../../electron/system-audio');
    expect(findHelper()).not.toBe(ATTACK);
  });

  it('whisper: CU_NOT_WHISPER_BIN/MODEL không được chạy (bản đóng gói không có whisper thì không có địa chỉ)', async () => {
    const { startWhisper } = await import('../../electron/whisper');
    expect(await startWhisper()).toBe('');
  });

  it('diarize: CU_NOT_DIARIZE_DIR không được dùng', async () => {
    writeFileSync(path.join(tmp, 'pyannote-segmentation-3-0.onnx'), '');
    writeFileSync(path.join(tmp, '3dspeaker_speech_campplus_sv_en_voxceleb_16k.onnx'), '');
    const { mkdirSync } = await import('node:fs');
    mkdirSync(path.join(tmp, 'bin'), { recursive: true });
    writeFileSync(path.join(tmp, 'bin', 'sherpa-onnx-offline-speaker-diarization'), '#!/bin/sh\n', { mode: 0o755 });
    const { findDiarizer } = await import('../../electron/diarize');
    // Bản đóng gói tìm ở Contents/Resources/diarize (tmp/diarize, không có), không theo CU_NOT_DIARIZE_DIR (tmp)
    expect(findDiarizer()).toBeNull();
  });
});
