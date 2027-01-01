/* Preload chạy trong sandbox: không dùng được import ESM, nên lấy module electron bằng require. */
const { contextBridge, ipcRenderer } = require('electron') as typeof import('electron');

// Kiểu dữ liệu khớp với src/platform/bridge.ts
type HttpBody = { chunk: Uint8Array } | { done: true } | { error: string };
const bodies = new Map<number, (ev: HttpBody) => void>();
ipcRenderer.on('tawny:http-body', (_e, id: number, ev: HttpBody) => {
  const cb = bodies.get(id); if (!cb) return;
  if (!('chunk' in ev)) bodies.delete(id);
  cb(ev);
});
const chatTexts = new Map<number, (piece: string) => void>();
ipcRenderer.on('tawny:ai-chat-text', (_e, id: number, piece: string) => { chatTexts.get(id)?.(piece); });
// Âm thanh của máy: MessagePort mang PCM không qua được contextBridge, nên chuyển sang trang bằng window.postMessage; trang đưa nó thẳng vào
// AudioWorklet (src/recording/sysaudio.ts). key ghép port đó với phiên. Helper dừng giữa chừng thì tiến trình chính báo riêng.
declare const window: { location: { origin: string }; postMessage(m: unknown, origin: string, transfer: unknown[]): void };
type SysAudioPort = { sampleRate: number; key: number; onEnded(cb: () => void): void; close(): void };
let sysAudioOnPort: ((port: SysAudioPort) => void) | null = null;
let sysAudioNow: { key: number; ended: boolean; cb: (() => void) | null } | null = null;
ipcRenderer.on('tawny:sysaudio-port', (e, info: { sampleRate: number; key: number }) => {
  const port = e.ports[0]; if (!port) return;
  // Phiên đã bị dừng trong lúc port đang tới
  if (!sysAudioOnPort) { port.close(); return; }
  const now = sysAudioNow = { key: info.key, ended: false, cb: null as (() => void) | null };
  window.postMessage({ tawnySysAudio: info.key }, window.location.origin, [port]);
  sysAudioOnPort({
    sampleRate: info.sampleRate, key: info.key,
    // Dừng trước khi trang đăng ký (đang đếm ngược) thì báo ngay lúc đăng ký
    onEnded(cb) { now.cb = cb; if (now.ended) cb(); },
    close() { now.cb = null; if (sysAudioNow === now) sysAudioNow = null; },
  });
});
ipcRenderer.on('tawny:sysaudio-ended', (_e, key: number) => { if (sysAudioNow?.key !== key || sysAudioNow.ended) return; sysAudioNow.ended = true; sysAudioNow.cb?.(); });
// App họp đang dùng micro: tiến trình chính gửi { status, apps } mỗi khi trạng thái hay danh sách đổi
type MeetingWatchEvent = { status: 'off' | 'watching' | 'unsupported' | 'error'; apps: string[] };
let meetingListener: ((ev: MeetingWatchEvent) => void) | null = null;
ipcRenderer.on('tawny:meeting-apps', (_e, ev: MeetingWatchEvent) => { meetingListener?.(ev); });
// Máy ngủ/thức: tiến trình chính gửi 'suspend' hoặc 'resume' theo powerMonitor
type PowerEvent = 'suspend' | 'resume';
let powerListener: ((ev: PowerEvent) => void) | null = null;
ipcRenderer.on('tawny:power', (_e, ev: PowerEvent) => { powerListener?.(ev); });
// Cửa sổ chính hiện hay ẩn (#70): tiến trình chính gửi khi show/hide/minimize/restore và khi trang nạp xong
let downloadListener: ((name: string) => void) | null = null;
ipcRenderer.on('tawny:download-failed', (_e, name: string) => downloadListener?.(name));
let shownListener: ((shown: boolean) => void) | null = null;
let lastShown: boolean | null = null;
ipcRenderer.on('tawny:window-shown', (_e, shown: boolean) => { lastShown = shown; shownListener?.(shown); });
// Cửa sổ chính có focus, mất focus, hay ẩn/thu nhỏ (#328): cửa sổ nổi hiện lời thoại theo tin này
type WindowFront = 'front' | 'blur' | 'hidden';
let frontListener: ((s: WindowFront) => void) | null = null;
let lastFront: WindowFront | null = null;
ipcRenderer.on('tawny:window-front', (_e, s: WindowFront) => { lastFront = s; frontListener?.(s); });
// Icon menubar: tiến trình chính gửi mục người dùng bấm trong menu
type TrayAction = 'start' | 'stop' | 'pause' | 'resume' | 'mark' | 'show' | 'hide' | 'switch' | 'keep' | 'rec' | 'dismiss' | 'always' | 'open' | 'retry';
let trayListener: ((a: TrayAction) => void) | null = null;
ipcRenderer.on('tawny:tray-action', (_e, a: TrayAction) => { trayListener?.(a); });
// Popup họp nổi: tiến trình chính gửi nút người dùng bấm trên popup hoặc trên thông báo macOS
type PopupAction = 'rec' | 'dismiss' | 'always' | 'stop' | 'switch' | 'keep' | 'mark' | 'hide' | 'warn-close' | 'open' | 'later' | 'retry' | 'timeout' | 'fallback';
let popupListener: ((a: PopupAction) => void) | null = null;
ipcRenderer.on('tawny:popup-action', (_e, a: PopupAction) => { popupListener?.(a); });
// Phím chụp màn hình khi đang ghi (#58): tiến trình chính gửi PNG đã chụp hoặc lỗi (electron/shortcut.ts captureShot)
let shotListener: ((r: unknown) => void) | null = null;
ipcRenderer.on('tawny:shot-taken', (_e, r: unknown) => { shotListener?.(r); });
// Phím tắt toàn cục: tiến trình chính gửi khi người dùng bấm phím (electron/shortcut.ts)
let shortcutListener: (() => void) | null = null;
ipcRenderer.on('tawny:shortcut-toggle', () => { shortcutListener?.(); });
// Cập nhật tự động (electron/updater.ts): tiến trình chính gửi trạng thái mới mỗi khi kiểm, tải xong hay đổi công tắc
type UpdateState = { auto: boolean; mode: 'install' | 'notify'; status: string; current: string; version?: string; progress?: number; error?: string };
let updatesListener: ((s: UpdateState) => void) | null = null;
ipcRenderer.on('tawny:updates-state', (_e, s: UpdateState) => { updatesListener?.(s); });
// Menu ứng dụng (electron/app-menu.ts): tiến trình chính gửi lệnh người dùng chọn
let menuListener: ((a: string) => void) | null = null;
ipcRenderer.on('tawny:menu-action', (_e, a: string) => { menuListener?.(a); });
// File mở từ Finder/Dock (electron/open-files.ts): tới trước khi renderer đăng ký thì giữ lại
type OpenedFile = { name: string; size: number; data?: Uint8Array };
let filesListener: ((f: OpenedFile[]) => void) | null = null;
let filesWaiting: OpenedFile[] = [];
// Thư mục nhập tự động (#157): tiến trình chính gửi trạng thái khi nó đổi hay khi có file chờ nhập
let inboxListener: ((s: unknown) => void) | null = null;
let sendLink: ((note: string, link: unknown) => Promise<boolean>) | null = null;
ipcRenderer.on('tawny:send-link', async (_e, n: number, note: string, link: unknown) => { let ok = false; try { ok = await sendLink?.(note, link) === true; } catch { /* chưa ghi được */ } ipcRenderer.send('tawny:send-linked', n, ok); });
ipcRenderer.on('tawny:inbox-file', (_e, s: unknown) => { inboxListener?.(s); });
ipcRenderer.on('tawny:open-files', (_e, f: OpenedFile[]) => { if (filesListener) filesListener(f); else filesWaiting.push(...f); });
// Bấm thông báo xử lý xong (electron/notify.ts)
let notifyListener: ((noteId: string) => void) | null = null;
ipcRenderer.on('tawny:notify-open', (_e, id: string) => { notifyListener?.(id); });
// Model whisper (#56): tiến độ tải từ electron/whisper-download.ts
let wmodelsListener: ((row: unknown) => void) | null = null;
ipcRenderer.on('tawny:wmodels-progress', (_e, row: unknown) => { wmodelsListener?.(row); });
// Model tách người nói (#56): tiến độ tải từ electron/diarize-models.ts
let dmodelsListener: ((st: unknown) => void) | null = null;
ipcRenderer.on('tawny:dmodels-progress', (_e, st: unknown) => { dmodelsListener?.(st); });
// Agent trên máy (electron/agents.ts): output của lần chạy id tới dần qua tawny:agent-out
const agentOuts = new Map<number, (text: string, stream: 'out' | 'err') => void>();
ipcRenderer.on('tawny:agent-out', (_e, id: number, text: string, stream: 'out' | 'err') => { agentOuts.get(id)?.(text, stream); });
// CLI làm model tóm tắt (#213, electron/agents.ts): chữ của lần chạy id tới dần qua tawny:cli-llm-out
const cliOuts = new Map<number, (text: string) => void>();
ipcRenderer.on('tawny:cli-llm-out', (_e, id: number, text: string) => { cliOuts.get(id)?.(text); });
const chatRetries = new Map<number, (attempt: number, max: number) => void>();
ipcRenderer.on('tawny:ai-chat-retry', (_e, id: number, attempt: number, max: number) => { chatRetries.get(id)?.(attempt, max); });

// tawny-helper (âm thanh của máy qua Core Audio tap, lịch EventKit, app họp dùng micro) chỉ có trên macOS. Windows, Linux không
// có các API này: renderer không vẽ nút, không hỏi lịch định kỳ, nguồn "Micro và âm thanh của máy" quay về getDisplayMedia.
const IS_MAC = process.platform === 'darwin';

contextBridge.exposeInMainWorld('tawny', {
  platform: process.platform,
  // whisper-server đóng gói do tiến trình chính chạy ({ endpoint: 'http://127.0.0.1:cổng/<đường dẫn bí mật>', log: '<userData>/logs/whisper-server.log' }),
  // null nếu app không có whisper.cpp
  whisper: ipcRenderer.sendSync('tawny:whisper') as { endpoint: string; log: string } | null,
  // whisper-server chạy theo nhu cầu (#88): chạy sẵn và chờ nạp model xong; true khi sẵn sàng
  whisperStart: (): Promise<boolean> => ipcRenderer.invoke('tawny:whisper-start'),
  // Lời thoại trực tiếp khi model đang chọn không theo kịp (#330): địa chỉ whisper-server chạy model nhỏ đã tải, '' khi không có
  whisperLive: (): Promise<string> => ipcRenderer.invoke('tawny:whisper-live'),
  // Lần nạp này là sau khi renderer cũ bị crash hay treo ({ recording: lúc đó đang ghi }); null nếu không. Tiến trình chính chỉ trả một lần.
  crashNotice: ipcRenderer.sendSync('tawny:crash-notice') as { recording: boolean } | null,
  // macOS: hiện hộp xin quyền micro của hệ điều hành (systemPreferences.askForMediaAccess). Trả về true nếu được phép.
  askMicrophone: (): Promise<boolean> => ipcRenderer.invoke('tawny:ask-microphone'),
  // Model whisper tải theo nhu cầu (#56, electron/whisper-download.ts). id là id trong danh mục, 'bundled' là model đóng gói
  whisperModels: {
    list: () => ipcRenderer.invoke('tawny:wmodels-list'),
    download: (id: string) => ipcRenderer.invoke('tawny:wmodels-download', id),
    pause: (id: string) => ipcRenderer.invoke('tawny:wmodels-pause', id),
    cancel: (id: string) => ipcRenderer.invoke('tawny:wmodels-cancel', id),
    remove: (id: string) => ipcRenderer.invoke('tawny:wmodels-remove', id),
    use: (id: string) => ipcRenderer.invoke('tawny:wmodels-use', id),
    // Nhập file model từ đĩa (#129): tiến trình chính mở hộp chọn file
    import: () => ipcRenderer.invoke('tawny:wmodels-import'),
    onProgress: (cb: (row: unknown) => void) => { wmodelsListener = cb; },
  },
  // Dịch trực tiếp trên máy (#287, electron/translate.ts): who: 'live' lúc ghi, 'note' khi dịch lời thoại của ghi chú; line trả '' khi model trả câu không dùng được, null khi chưa có câu trả lời
  translate: {
    start: (who?: string): Promise<boolean> => ipcRenderer.invoke('tawny:translate-start', who),
    line: (ask: unknown): Promise<string> => ipcRenderer.invoke('tawny:translate-line', ask),
    abort(id: number) { ipcRenderer.send('tawny:translate-abort', id); },
    stop(who?: string) { ipcRenderer.send('tawny:translate-stop', who); },
  },
  // Mở mục quyền micro của macOS hay Windows (onboarding, #65). Linux không có trang chung: không có hàm này.
  // Mục Âm thanh (thiết bị vào, mức micro) khi micro gửi im lặng trong lúc ghi (#67), cùng điều kiện nền tảng.
  ...(process.platform === 'darwin' || process.platform === 'win32' ? {
    openMicSettings: (): Promise<boolean> => ipcRenderer.invoke('tawny:open-mic-settings'),
    openSoundSettings: (): Promise<boolean> => ipcRenderer.invoke('tawny:open-sound-settings'),
  } : {}),
  // Quyền thu âm thanh hệ thống của macOS và trạng thái quyền micro (#284)
  ...(IS_MAC ? {
    openSysAudioSettings: (): Promise<boolean> => ipcRenderer.invoke('tawny:open-sysaudio-settings'),
    micAccess: (): Promise<string> => ipcRenderer.invoke('tawny:mic-access'),
  } : {}),
  // Ngôn ngữ giao diện cho menubar, popup họp và hộp thoại của tiến trình chính (electron/i18n.ts)
  locale: { set: (l: 'en' | 'vi') => ipcRenderer.send('tawny:set-locale', l) },
  // Gọi server AI trên máy qua tiến trình chính (net.fetch), không vướng CORS. Thân trả về gửi dần qua onBody.
  http: {
    fetch(id: number, req: unknown, onBody: (ev: HttpBody) => void) {
      bodies.set(id, onBody);
      return ipcRenderer.invoke('tawny:http', id, req).catch(e => { bodies.delete(id); throw e; });
    },
    abort(id: number) { bodies.delete(id); ipcRenderer.send('tawny:http-abort', id); },
  },
  // Kết nối nhà cung cấp đám mây: tiến trình chính gọi API bằng key (mới hoặc đã lưu), trả danh sách model, không trả key.
  // Tóm tắt và hỏi đáp qua đám mây cũng gọi ở tiến trình chính; từng mẩu văn bản về qua onText, mỗi lần tự thử lại vì máy chủ quá tải báo qua onRetry.
  ai: {
    connect: (provider: string, key?: string) => ipcRenderer.invoke('tawny:ai-connect', provider, key),
    chat(id: number, req: unknown, onText: (piece: string) => void, key?: string, onRetry?: (attempt: number, max: number) => void) {
      chatTexts.set(id, onText);
      if (onRetry) chatRetries.set(id, onRetry);
      return ipcRenderer.invoke('tawny:ai-chat', id, req, key).finally(() => { chatTexts.delete(id); chatRetries.delete(id); });
    },
    abortChat(id: number) { chatTexts.delete(id); chatRetries.delete(id); ipcRenderer.send('tawny:ai-chat-abort', id); },
  },
  // API key mã hoá bằng safeStorage (Keychain trên macOS). Không có cách đọc key ra renderer; gọi đồng bộ vì màn Model AI cần biết đã có key lúc vẽ.
  secrets: {
    available: (): boolean => ipcRenderer.sendSync('tawny:secret', 'available'),
    has: (id: string): { has: boolean; hint: string; unreadable?: boolean } => ipcRenderer.sendSync('tawny:secret', 'has', id),
    unreadable: (): string[] => ipcRenderer.sendSync('tawny:secret', 'unreadable'),
    set: (id: string, value: string): boolean => ipcRenderer.sendSync('tawny:secret', 'set', id, value),
    delete: (id: string): boolean => ipcRenderer.sendSync('tawny:secret', 'delete', id),
  },
  // Gửi biên bản tới Slack, Notion (#155, electron/send.ts). Không có cách đọc webhook hay token ra renderer.
  send: {
    state: () => ipcRenderer.invoke('tawny:send', 'state'),
    addSlack: (url: string, name: string) => ipcRenderer.invoke('tawny:send', 'slack-add', url, name),
    connectNotion: (token: string) => ipcRenderer.invoke('tawny:send', 'notion-connect', token),
    searchNotion: (query: string) => ipcRenderer.invoke('tawny:send', 'notion-search', query),
    setTarget: (target: unknown) => ipcRenderer.invoke('tawny:send', 'notion-target', target),
    remove: (id: string) => ipcRenderer.invoke('tawny:send', 'remove', id),
    test: (id: string, doc: unknown) => ipcRenderer.invoke('tawny:send', 'test', id, doc),
    run: (job: unknown) => ipcRenderer.invoke('tawny:send', 'send', job),
    reset: () => ipcRenderer.invoke('tawny:send', 'reset'),
    onLink(cb: (note: string, link: unknown) => Promise<boolean>) { sendLink = cb; },
  },
  // Xoá toàn bộ dữ liệu: tiến trình chính xoá localStorage, IndexedDB, bộ nhớ đệm khỏi đĩa và cắt log (electron/wipe.ts)
  wipe: (): Promise<boolean> => ipcRenderer.invoke('tawny:wipe'),
  // Viết lại Local Storage sau khi xoá ghi chú (#136, electron/storage-compact.ts): bản chụp còn lại từ lần viết lại bị ngắt (đọc một lần lúc mở)
  storageRescue: ipcRenderer.sendSync('tawny:storage-rescue') as Record<string, string> | null,
  compactStorage: (snap: Record<string, string>): Promise<boolean> => ipcRenderer.invoke('tawny:compact-storage', snap),
  compactDone: (): Promise<boolean> => ipcRenderer.invoke('tawny:compact-done'),
  // Kho ghi chú dạng file (#160, electron/notes-store.ts): đọc cả kho lúc mở (đồng bộ), ghi từng lô, lô cuối lúc đóng trang ghi đồng bộ
  notes: {
    load: () => ipcRenderer.sendSync('tawny:notes-load'),
    write: (b: unknown): Promise<boolean> => ipcRenderer.invoke('tawny:notes-write', b),
    writeSync: (b: unknown): boolean => ipcRenderer.sendSync('tawny:notes-write-sync', b),
    importAll: (list: unknown[], raw: string, trash: unknown[] = []): boolean => ipcRenderer.sendSync('tawny:notes-import', list, raw, trash),
    premigrateIs: (raw: string): boolean => ipcRenderer.sendSync('tawny:notes-premigrate-is', raw),
    dropPremigrate: (): boolean => ipcRenderer.sendSync('tawny:notes-drop-premigrate'),
  },
  // Ghi localStorage xuống đĩa ngay sau lần lưu gộp khi gõ (#71, QA-001): Chromium tự ghi sau một quãng trễ, tắt ngang trong quãng đó là mất chữ
  flushStorage: (): void => { ipcRenderer.send('tawny:flush-storage'); },
  // Ổ đĩa đầy (#405, electron/disk.ts)
  diskFree: (): Promise<number | null> => ipcRenderer.invoke('tawny:disk-free'),
  unsaved: (on: boolean, saving: boolean): void => { ipcRenderer.send('tawny:unsaved', on === true, saving === true); },
  onDownloadFailed(cb: (name: string) => void) { downloadListener = cb; },
  // Âm thanh của máy qua tawny-helper (Core Audio tap). start trả { ok, sampleRate } hoặc { ok:false, kind }; port tới qua onPort.
  ...(IS_MAC ? { sysAudio: {
    probe: () => ipcRenderer.invoke('tawny:sysaudio-probe'),
    // ask: mở để macOS hỏi quyền, chờ lâu hơn (#284)
    start(onPort: NonNullable<typeof sysAudioOnPort>, ask = false) {
      sysAudioOnPort = onPort;
      return ipcRenderer.invoke('tawny:sysaudio-start', ask);
    },
    stop() {
      sysAudioOnPort = null;
      sysAudioNow = null;
      return ipcRenderer.invoke('tawny:sysaudio-stop');
    },
  } } : {}),
  // Lịch trên máy Mac qua tawny-helper events (EventKit). fetch xin quyền lịch nếu chưa hỏi rồi trả sự kiện trong [from, to).
  ...(IS_MAC ? { calendar: {
    status: () => ipcRenderer.invoke('tawny:calendar', 'status'),
    fetch: (from: string, to: string) => ipcRenderer.invoke('tawny:calendar', 'fetch', from, to),
  } } : {}),
  // Việc cần làm sang Lời nhắc (#156, electron/reminders.ts). Chỉ ask hiện hộp xin quyền.
  ...(IS_MAC ? { reminders: {
    status: () => ipcRenderer.invoke('tawny:reminders', 'status'),
    ask: () => ipcRenderer.invoke('tawny:reminders', 'ask'),
    read: () => ipcRenderer.invoke('tawny:reminders', 'read'),
    apply: (list: string, ops: unknown[]) => ipcRenderer.invoke('tawny:reminders', 'apply', list, ops),
  } } : {}),
  // Đọc chữ trong ảnh chụp màn hình trên máy (#265, electron/ocr.ts)
  ...(IS_MAC ? { ocr: (image: Uint8Array) => ipcRenderer.invoke('tawny:ocr', image) } : {}),
  // Giải mã file nhập theo luồng (#224, electron/audio-decode.ts): chép file sang theo mẩu, tawny-helper giải mã ra WAV 16 kHz
  // trên đĩa, renderer đọc PCM từng đoạn. available: có helper (bản macOS); helper cũ không có lệnh decode thì run trả unsupported.
  decode: {
    available: ipcRenderer.sendSync('tawny:decode-available') === true,
    begin: (ext?: string) => ipcRenderer.invoke('tawny:decode-begin', ext || ''),
    write: (id: string, bytes: Uint8Array) => ipcRenderer.invoke('tawny:decode-write', id, bytes),
    run: (id: string, onProgress?: (seconds: number, duration: number) => void) => {
      const cb = (_e: unknown, jid: string, s: number, d: number) => { if (jid === id) onProgress?.(s, d); };
      ipcRenderer.on('tawny:decode-progress', cb);
      return ipcRenderer.invoke('tawny:decode-run', id).finally(() => ipcRenderer.off('tawny:decode-progress', cb));
    },
    read: (id: string, from: number, to: number) => ipcRenderer.invoke('tawny:decode-read', id, from, to),
    end: (id: string) => ipcRenderer.invoke('tawny:decode-end', id),
  },
  // Nhận giọng người đã đặt tên (#154, electron/voices.ts): chỉ gửi và nhận tên, embedding ở lại tiến trình chính
  voices: {
    state: () => ipcRenderer.invoke('tawny:voices', 'state'),
    enable: (on: boolean) => ipcRenderer.invoke('tawny:voices', 'enable', on === true),
    remove: (id: string) => ipcRenderer.invoke('tawny:voices', 'remove', id),
    clear: () => ipcRenderer.invoke('tawny:voices', 'clear'),
    bind: (run: number, note: string, speakers: Record<string, number>, taken: string[], split?: string, named?: Record<string, string>) => ipcRenderer.invoke('tawny:voices', 'bind', run, note, speakers, taken, split, named),
    set: (note: string, changes: unknown[], split?: string) => ipcRenderer.invoke('tawny:voices', 'set', note, changes, split),
    listen: (note: string, wav: Uint8Array, seconds: number, people: Record<string, [number, number][]>, split?: string) => ipcRenderer.invoke('tawny:voices', 'listen', note, wav, seconds, people, split),
  },
  // Tách người nói trên máy (electron/diarize.ts): wav là WAV 16 kHz mono của kênh máy. abort(id) dừng việc đang chạy.
  diarize: {
    run: (id: number, wav: Uint8Array, seconds: number) => ipcRenderer.invoke('tawny:diarize', id, wav, seconds),
    abort: (id: number) => { ipcRenderer.send('tawny:diarize-abort', id); },
    // Model tải theo nhu cầu (#56): trạng thái, tải (hay tải tiếp), huỷ; tiến độ qua onProgress
    models: {
      state: () => ipcRenderer.invoke('tawny:dmodels-state'),
      download: () => ipcRenderer.invoke('tawny:dmodels-download'),
      cancel: () => ipcRenderer.invoke('tawny:dmodels-cancel'),
      import: () => ipcRenderer.invoke('tawny:dmodels-import'),
      onProgress: (cb: (st: unknown) => void) => { dmodelsListener = cb; },
    },
  },
  // Theo dõi app họp dùng micro qua tawny-helper mic-users --watch. watch(true, cb) trả trạng thái hiện tại, thay đổi sau đó tới qua cb.
  ...(IS_MAC ? { meetingDetect: {
    watch(on: boolean, onEvent?: (ev: MeetingWatchEvent) => void): Promise<MeetingWatchEvent> {
      meetingListener = on ? onEvent || null : null;
      return ipcRenderer.invoke('tawny:meeting-detect', on);
    },
  } } : {}),
  // Cửa sổ chính hiện hay ẩn: onShown nhận ngay trạng thái đã biết, rồi mỗi lần đổi. Gọi lại thì thay hàm nghe cũ.
  window: {
    onShown(cb: (shown: boolean) => void) { shownListener = cb; if (lastShown !== null) cb(lastShown); },
    onFront(cb: (s: WindowFront) => void) { frontListener = cb; if (lastFront !== null) cb(lastFront); },
  },
  // Máy ngủ/thức (powerMonitor). Gọi lại thì thay hàm nghe cũ.
  power: {
    onEvent(cb: (ev: PowerEvent) => void) { powerListener = cb; },
  },
  // Icon menubar (electron/tray.ts): state báo trạng thái ghi và cửa sổ nổi (TrayRecState); onAction nhận mục đã bấm
  tray: {
    state(s: unknown) { ipcRenderer.send('tawny:rec-state', s); },
    onAction(cb: (a: TrayAction) => void) { trayListener = cb; },
  },
  // Phím tắt toàn cục bắt đầu/dừng ghi (electron/shortcut.ts). get: phím đang đăng ký; set(phím | null): đổi hoặc tắt (null),
  // thất bại thì giữ phím cũ và trả error tiếng Việt; onToggle nhận lần bấm phím
  shortcut: {
    get: () => ipcRenderer.invoke('tawny:shortcut-get'),
    set: (accelerator: string | null) => ipcRenderer.invoke('tawny:shortcut-set', accelerator),
    onToggle(cb: () => void) { shortcutListener = cb; },
    onShot(cb: (r: unknown) => void) { shotListener = cb; },
  },
  // Hộp chọn màn hình hay cửa sổ cho Chụp/Quay màn hình (#125, electron/capture-source.ts): sources liệt kê nguồn kèm ảnh thu nhỏ
  // và nguồn đã chọn trong bản ghi này; choose(id) chọn nguồn cho getDisplayMedia kế tiếp và phím chụp
  capture: {
    sources: () => ipcRenderer.invoke('tawny:capture-sources'),
    choose: (id: string) => ipcRenderer.invoke('tawny:capture-choose', id),
    // Tự chụp slide (#266): arm dành getDisplayMedia kế tiếp cho đúng một cửa sổ; visible hỏi cửa sổ đó còn thấy được không
    arm: (id: string | null) => ipcRenderer.invoke('tawny:capture-arm', id),
    visible: (id: string) => ipcRenderer.invoke('tawny:capture-visible', id),
  },
  // Cập nhật qua GitHub Releases (electron/updater.ts): state đọc trạng thái; setAuto bật/tắt tự kiểm; check kiểm ngay;
  // restart cài bản đã tải (trả 'recording' khi đang ghi âm); download mở trang release (macOS, deb); onState nhận thay đổi
  updates: {
    state: () => ipcRenderer.invoke('tawny:updates', 'state'),
    setAuto: (on: boolean) => ipcRenderer.invoke('tawny:updates', 'set-auto', on),
    check: () => ipcRenderer.invoke('tawny:updates', 'check'),
    restart: () => ipcRenderer.invoke('tawny:updates', 'restart'),
    download: () => ipcRenderer.invoke('tawny:updates', 'download'),
    onState(cb: (s: UpdateState) => void) { updatesListener = cb; },
  },
  // Menu ứng dụng: onAction nhận lệnh ('new-note', 'go-home'…)
  menu: {
    onAction(cb: (a: string) => void) { menuListener = cb; },
    // Đang mở một ghi chú hay không (#177): lệnh menu cần ghi chú tắt khi không có
    context(c: { note: boolean }) { ipcRenderer.send('tawny:menu-context', { note: c?.note === true }); },
  },
  // File âm thanh mở từ Finder/Dock: onOpen nhận { name, size, data? }; file tới trước lúc đăng ký gửi ngay khi đăng ký
  files: {
    onOpen(cb: (f: OpenedFile[]) => void) {
      filesListener = cb;
      if (filesWaiting.length) { const f = filesWaiting; filesWaiting = []; cb(f); }
      ipcRenderer.send('tawny:open-files-ready');
    },
  },
  // Thông báo hệ thống khi xử lý nền xong hay lỗi: show chỉ hiện khi cửa sổ ẩn hoặc không focus; onOpen nhận ghi chú cần mở khi bấm
  notify: {
    show: (n: { noteId: string; title: string; body: string }) => ipcRenderer.invoke('tawny:notify', n),
    onOpen(cb: (noteId: string) => void) { notifyListener = cb; },
  },
  // Agent CLI trên máy (#55, electron/agents.ts): dò CLI, lệnh tự thêm (Lưu qua hộp xác nhận native), chọn thư mục, chạy và dừng.
  // run trả kết quả khi agent thoát; output tới dần qua onOut. Windows chưa hỗ trợ (list trả supported:false).
  agents: {
    list: (refresh?: boolean) => ipcRenderer.invoke('tawny:agents', 'list', refresh === true),
    save: (a: unknown) => ipcRenderer.invoke('tawny:agents', 'save', a),
    remove: (id: string) => ipcRenderer.invoke('tawny:agents', 'remove', id),
    pickDir: () => ipcRenderer.invoke('tawny:agents', 'pick-dir'),
    dirOk: (dir: string) => ipcRenderer.invoke('tawny:agents', 'dir-ok', dir),
    warn: () => ipcRenderer.invoke('tawny:agents', 'warn'),
    run(id: number, req: unknown, onOut: (text: string, stream: 'out' | 'err') => void) {
      agentOuts.set(id, onOut);
      return ipcRenderer.invoke('tawny:agents', 'run', id, req).finally(() => { agentOuts.delete(id); });
    },
    stop: (id: number) => ipcRenderer.invoke('tawny:agents', 'stop', id),
    reveal: (id: number, file: string) => ipcRenderer.invoke('tawny:agents', 'reveal', id, file),
  },
  // CLI agent làm model tóm tắt và hỏi đáp (#213, electron/agents.ts + cli-llm.ts): list dùng chung kết quả dò với agents;
  // run trả câu trả lời khi CLI thoát, chữ tới dần qua onText; stop dừng cả nhóm tiến trình. Windows: list trả rỗng.
  cliLlm: {
    list: (refresh?: boolean) => ipcRenderer.invoke('tawny:cli-llm', 'list', refresh === true),
    run(id: number, req: unknown, onText: (text: string) => void) {
      cliOuts.set(id, onText);
      return ipcRenderer.invoke('tawny:cli-llm', 'run', id, req).finally(() => { cliOuts.delete(id); });
    },
    stop: (id: number) => ipcRenderer.invoke('tawny:cli-llm', 'stop', id),
  },
  // Bản Markdown của ghi chú trong thư mục người dùng chọn (#165, electron/md-folder.ts)
  mdFolder: {
    pick: () => ipcRenderer.invoke('tawny:md-folder', 'pick'),
    state: () => ipcRenderer.invoke('tawny:md-folder', 'state'),
    sync: (dir: string, notes: unknown[], allowTrash?: boolean) => ipcRenderer.invoke('tawny:md-folder', 'sync', dir, notes, allowTrash === true),
    wipe: (deleteFiles: boolean) => ipcRenderer.invoke('tawny:md-folder', 'wipe', deleteFiles === true),
    stop: () => ipcRenderer.invoke('tawny:md-folder', 'stop'),
  },
  // Thư mục nhập tự động (#157, electron/inbox.ts): renderer chỉ dùng mã lượt nhập do tiến trình chính cấp, không gửi đường dẫn
  inbox: {
    pick: () => ipcRenderer.invoke('tawny:inbox', 'pick'),
    icloud: () => ipcRenderer.invoke('tawny:inbox', 'icloud'),
    state: () => ipcRenderer.invoke('tawny:inbox', 'state'),
    off: () => ipcRenderer.invoke('tawny:inbox', 'off'),
    next: () => ipcRenderer.invoke('tawny:inbox', 'next'),
    read: (id: string, from: number, to: number) => ipcRenderer.invoke('tawny:inbox', 'read', id, from, to),
    done: (id: string) => ipcRenderer.invoke('tawny:inbox', 'done', id),
    fail: (id: string, kind: string) => ipcRenderer.invoke('tawny:inbox', 'fail', id, kind),
    release: (id: string) => ipcRenderer.invoke('tawny:inbox', 'release', id),
    onChange(cb: (s: unknown) => void) { inboxListener = cb; },
  },
  // PDF của trang chia sẻ (#158, electron/share-pdf.ts): nhận HTML tự chứa, trả byte của file PDF
  sharePdf: (html: string): Promise<Uint8Array> => ipcRenderer.invoke('tawny:share-pdf', html),
  // Cửa sổ nổi đi cùng cuộc họp (electron/meeting-popup.ts): show hiện nội dung mà không lấy focus, live gửi đồng hồ và mức âm,
  // lines gửi lời thoại đã chép, notify hiện thông báo macOS thay cho thẻ (null là gỡ), hide ẩn cửa sổ; onAction nhận nút bấm
  popup: {
    show(view: unknown) { ipcRenderer.send('tawny:popup-show', view); },
    live(v: unknown) { ipcRenderer.send('tawny:popup-live', v); },
    lines(v: unknown) { ipcRenderer.send('tawny:popup-lines', v); },
    notify(n: unknown) { ipcRenderer.send('tawny:popup-notice', n); },
    openMain() { ipcRenderer.send('tawny:popup-main'); },
    hide() { ipcRenderer.send('tawny:popup-hide'); },
    onAction(cb: (a: PopupAction) => void) { popupListener = cb; },
  },
});
