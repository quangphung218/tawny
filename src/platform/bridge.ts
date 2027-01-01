/* =====================================================================
   window.tawny: cầu nối preload của bản desktop (electron/preload.ts). Bản web không có.
   ===================================================================== */

/** Request gửi sang tiến trình chính: body đã đọc thành byte (chuỗi JSON hoặc form có file WAV). */
/** Một model whisper trong danh mục (electron/whisper-download.ts ModelRow) */
export interface WModelRow { id: string; file: string; sizeMB: number; quality: number; speed: number; recommended?: boolean; state: 'none' | 'partial' | 'ready' | 'downloading'; have: number; total: number; active: boolean; error?: string }
/** translate: model dịch trực tiếp (#287), null khi app không có llama-server.
    ready: whisper-server đóng gói đã có model (chưa có thì ghi chú vào hàng chờ, #56) */
export interface WModelsList { models: WModelRow[]; bundled: { file: string; active: boolean } | null; free: number | null; dir: string; ready: boolean; translate?: WModelRow | null }
/** Model tách người nói tải theo nhu cầu (#56, electron/diarize-models.ts) */
export interface DModelState { state: 'none' | 'partial' | 'downloading' | 'ready'; have: number; total: number; error?: string }

export interface BridgeHttpRequest { url: string; method: string; headers: [string, string][]; body?: Uint8Array }
export interface BridgeHttpHead { status: number; statusText: string; headers: [string, string][] }
/** Phần thân trả về từng mẩu, để chat hiện dần từng chữ (HD-05). */
export type BridgeHttpBody = { chunk: Uint8Array } | { done: true } | { error: string };

/** Kết quả tawny:ai-connect (electron/main.ts, lỗi lấy từ electron/cloud-models.ts). Không bao giờ chứa key.
    stored=false: kết nối được bằng key mới nhưng không mã hoá để lưu được. */
export type AiConnectResult =
  | { ok: true; models: string[]; hint: string; stored: boolean }
  | { ok: false; kind: 'nokey' | 'auth' | 'quota' | 'net' | 'server' | 'unsupported'; status?: number; hint: string };

/** Request tóm tắt/hỏi đáp gửi sang tiến trình chính (electron/cloud-chat.ts). Không có key: main dùng key đã lưu. */
export interface AiChatRequest { provider: string; model: string; messages: { role: string; content: string }[]; json?: boolean; temperature?: number }
/** Kết quả tawny:ai-chat. Không bao giờ chứa key hay body thô của nhà cung cấp. */
export type AiChatResult =
  | { ok: true; text: string }
  | { ok: false; kind: 'nokey' | 'auth' | 'quota' | 'net' | 'server' | 'busy' | 'ctx' | 'model' | 'unsupported' | 'timeout' | 'incomplete' | 'length' | 'filtered'; status?: number; received?: number };

/** CLI agent làm model (#213, electron/cli-llm.ts). found null: không có trên PATH. login: lệnh đăng nhập gợi ý. */
export interface CliLlmInfo { id: string; found: { path: string; version: string } | null; models: string[]; login: string }
export interface CliLlmRequest { provider: string; model: string; messages: { role: string; content: string }[] }
/** detail: chữ lỗi kỹ thuật của CLI (stderr cuối), chỉ để hiện trong "Chi tiết", không ghi log */
export type CliLlmResult =
  | { ok: true; text: string }
  | { ok: false; kind: 'auth' | 'timeout' | 'empty' | 'missing' | 'version' | 'model' | 'busy' | 'stopped' | 'unsupported' | 'error'; detail?: string };

/** Âm thanh của máy qua tawny-helper (electron/system-audio.ts). missing: app không có helper (quay về getDisplayMedia);
    nodata: helper chạy mà 2 giây không có dữ liệu. */
export type SysAudioKind = 'missing' | 'permission' | 'unsupported' | 'nodata' | 'error';
export type SysAudioResult = { ok: true; sampleRate: number } | { ok: false; kind: SysAudioKind };
/** Kết quả thử quyền (#284). prompt: chưa hỏi, không đọc được, hoặc helper cũ không báo. Bị từ chối là kind permission. */
export type SysAudioProbe = { ok: true; permission?: 'granted' | 'prompt' } | { ok: false; kind: SysAudioKind };
/** Một phiên thu. PCM không đi qua đối tượng này: preload gửi MessagePort mang PCM sang trang bằng window.postMessage({ tawnySysAudio: key }). */
export interface SysAudioPort {
  sampleRate: number;
  key: number;
  /** Helper dừng giữa chừng. Đã dừng trước khi đăng ký thì gọi ngay */
  onEnded(cb: () => void): void;
  close(): void;
}

/** Lịch trên máy Mac qua tawny-helper events (electron/calendar.ts). missing: app không có helper; denied: macOS chặn quyền lịch. */
export type CalendarKind = 'missing' | 'denied' | 'error';
/** Một sự kiện: id là calendarItemExternalIdentifier (sự kiện lặp lại dùng chung id), start/end dạng ISO 8601.
    meetApp: app họp theo link trong sự kiện (Google Meet, Zoom, Microsoft Teams, Webex).
    occurrence: giờ gốc của lần này trong chuỗi lặp, không đổi khi lần này dời giờ; thiếu là sự kiện không lặp. */
export interface CalendarEvent { id: string; title: string; start: string; end: string; allDay: boolean; calendar: string; attendees: string[]; occurrence?: string; meetApp?: string }
export type CalendarStatus = { ok: true; status: 'granted' | 'prompt' | 'denied'; calendars?: number } | { ok: false; kind: CalendarKind };
export type CalendarFetch = { ok: true; calendars: number; events: CalendarEvent[] } | { ok: false; kind: CalendarKind };
/** Lời nhắc của macOS (#156, electron/reminders.ts). key: khoá Tawny sinh cho một việc (ActionItem.reminderId); due: YYYY-MM-DD hoặc rỗng. */
export type RemindersFail = { ok: false; kind: CalendarKind };
export type RemindersStatus = { ok: true; status: 'granted' | 'prompt' | 'denied' } | RemindersFail;
export interface ReminderItem { key: string; note: string; title: string; due: string; done: boolean }
export type RemindersRead = { ok: true; lists: { id: string; title: string }[]; items: ReminderItem[] } | RemindersFail;
/** update: chỉ các trường có mặt mới được ghi */
export type ReminderOp =
  | { op: 'add'; key: string; note: string; title: string; due: string; done: boolean; notes: string }
  | { op: 'update'; key: string; title?: string; due?: string; done?: boolean }
  | { op: 'remove'; key: string };
/** existed: add gặp lời nhắc đã có cùng khoá nên không tạo; list: danh sách đã chọn không còn */
export type ReminderResult = { key: string; ok: boolean; existed?: boolean; kind?: 'missing' | 'list' | 'error' };
export type RemindersApply = { ok: true; results: ReminderResult[] } | RemindersFail;

/** Theo dõi app họp dùng micro (electron/meeting-detect.ts). unsupported: app không có tawny-helper; error: helper thoát ngang.
    apps: tên hiện cho người dùng, ví dụ 'Zoom', 'Google Chrome (có thể là Google Meet)'. */
export type MeetingWatchStatus = 'off' | 'watching' | 'unsupported' | 'error';
export interface MeetingWatchEvent { status: MeetingWatchStatus; apps: string[] }

/** Máy ngủ/thức, từ powerMonitor của tiến trình chính (electron/main.ts). */
export type PowerEvent = 'suspend' | 'resume';

/** Trạng thái ghi gửi icon menubar (electron/tray.ts); title là tiêu đề ghi chú đang ghi. */
export interface TrayRecState { active: boolean; paused: boolean; seconds: number; title: string; companion?: TrayCompanion }
/** Phần menu của cửa sổ nổi (#328). ask: đang hỏi ghi ('always': có nút Luôn ghi) hay hỏi kết thúc; hidden: đã ẩn cho cuộc họp này;
    last: kết quả gần nhất mở lại được; next: tên cuộc họp cho Dừng và ghi */
export interface TrayCompanion { ask: '' | 'card' | 'always' | 'end'; hidden: boolean; last: '' | 'notes' | 'transcript' | 'failed'; next?: string }
/** Mục đã bấm trên icon menubar. pause/resume là trạng thái muốn có, không phải lệnh đảo; show/hide: cửa sổ lời thoại; open/retry: kết quả gần nhất */
export type TrayAction = 'start' | 'stop' | 'pause' | 'resume' | 'mark' | 'show' | 'hide' | 'switch' | 'keep' | 'rec' | 'dismiss' | 'always' | 'open' | 'retry';
/** Cửa sổ chính có focus, mất focus, hay ẩn/thu nhỏ */
export type WindowFront = 'front' | 'blur' | 'hidden';

/** Phím tắt toàn cục bắt đầu/dừng ghi (electron/shortcut.ts). accelerator null = đang tắt; registered=false nếu hệ điều hành không giữ phím.
    Thất bại thì ok:false, error là câu tiếng Việt hiện cho người dùng, accelerator là phím vẫn đang dùng (giữ nguyên). */
/** Kết quả phím chụp màn hình (electron/shortcut.ts ShotResult) */
export type ShotTaken = { ok: true; png: Uint8Array } | { ok: false; error: string };
/** Một màn hình hay cửa sổ chụp được (electron/capture-source.ts); thumb là data URL PNG */
export interface CaptureSource { id: string; name: string; kind: 'screen' | 'window'; thumb: string; own?: true }
export type CaptureList = { ok: true; sources: CaptureSource[]; chosen: string | null } | { ok: false; error: 'permission' | 'capture' };
export interface ShortcutState { accelerator: string | null; registered: boolean }
export type ShortcutResult = { ok: true; accelerator: string | null } | { ok: false; error: string; accelerator: string | null };

/** Nội dung cửa sổ nổi (#288, #328; electron/meeting-popup.ts, trang popup.html).
    card: hỏi ghi. app rỗng: chỉ có lịch; title: cuộc họp trong lịch, rỗng khi không khớp; always: có nút Luôn ghi.
    bar: đang ghi. live: có chép lời trực tiếp; other, quiet: kênh Người khác (recording/sources.ts); remind: nhắc báo mọi người; end: app họp vừa tắt micro, hỏi kết thúc;
    warn: micro im lặng tuyệt đối ('zero'), gần như im lặng ('quiet'), hay đã bị ngắt mà vẫn ghi người khác ('lost', #361; đóng rồi thì other là 'them').
    disk: ổ đĩa sắp đầy, hay chưa lưu được xuống đĩa (#405).
    next: tên cuộc họp khác đã bắt đầu, kèm câu hỏi kết thúc (#398). note: id ghi chú đang ghi, trang chỉ hiện câu của ghi chú này (#399).
    after: đã dừng ghi. unsaved: ghi chú hay file ghi âm chưa ở trên đĩa, why là lý do nếu app tự dừng ghi. line: một dòng của bản tóm tắt; step: số bước đã xong (lời thoại, biên bản); kept: phần chắc chắn đã lưu trên đĩa.
    StopState: bản ghi tự dừng, người dùng không bấm. lost-mic, lost-both: mất micro, hay mất cả micro lẫn âm thanh của người khác. */
export type PopupView =
  | { kind: 'card'; app: string; title: string; always: boolean; theme: 'light' | 'dark' }
  | { kind: 'bar'; title: string; live: boolean; other: string; quiet: boolean; remind: boolean; end: string; next?: string; note?: string; warn: '' | BarWarn; tr?: boolean; disk?: 'low' | 'fail'; theme: 'light' | 'dark' }
  | { kind: 'after'; state: AfterState; title: string; line: string; kept: '' | 'audio' | 'all'; step: number; why?: StopState; theme: 'light' | 'dark' };
export type BarWarn = 'zero' | 'quiet' | 'lost';
export type StopState = 'lost-mic' | 'lost-both' | 'stop-error' | 'stop-max' | 'stop-silence' | 'stop-calendar' | 'stop-sleep';
export type AfterState = 'busy' | 'notes' | 'transcript' | 'saved' | 'failed' | 'unsaved' | StopState;
/** Đồng hồ, mức âm (0..1), kênh đang nói; writing: đã ngừng nói mà chữ chưa có. Tối đa 10 lần mỗi giây, không đổi thì không gửi */
export interface PopupLive { seconds: number; paused: boolean; mic: number; sys: number; who: Who; writing: boolean }
export type Who = '' | 'me' | 'them' | 'both';
/** Một câu đã chép. voice, who: màu và tên của người nói, '' khi chưa biết ai nói. tr (bản dịch) để trống: chờ mảnh 6 của #328 */
export interface PopupLine { id: number; text: string; t: number; voice: '' | 'me' | 'them'; who: string; tr: string; wait?: boolean; note?: string }
/** Chữ của thông báo macOS thay cho thẻ nổi */
export interface PopupNotice { title: string; body: string; record: string; dismiss: string }
/** always: đặt Luôn ghi cho app rồi ghi luôn; switch: dừng rồi ghi cuộc họp vừa bắt đầu; keep: Ghi tiếp; hide: ẩn cho cuộc họp này; open, later, retry: nút của kết quả;
    timeout: thẻ hay kết quả tự ẩn, thông báo bị đóng; fallback: thông báo macOS không hiện được */
export type PopupAction = 'rec' | 'dismiss' | 'always' | 'stop' | 'switch' | 'keep' | 'mark' | 'hide' | 'warn-close' | 'open' | 'later' | 'retry' | 'timeout' | 'fallback';

/** Kết quả tawny-helper ocr (electron/ocr.ts). unsupported: không có helper đọc được chữ; error: không đọc được ảnh này. */
export type OcrResult = { ok: true; text: string } | { ok: false; kind: 'unsupported' | 'error' };
/** Kết quả tawny-helper decode (electron/audio-decode.ts). no-audio: file không có track âm thanh; unsupported: không có helper,
    helper cũ, hay AVFoundation không đọc được định dạng (webm, ogg); cancel: đã gọi end. */
export type DecodeResult = { ok: true; samples: number; channels: number } | { ok: false; kind: 'unsupported' | 'no-audio' | 'error' | 'crash' | 'cancel' };
/** Tách người nói trên máy (electron/diarize.ts). missing: app không có model hay sherpa-onnx; cancel: đã huỷ.
    segments: [bắt đầu, kết thúc (giây), số thứ tự người nói từ 0]. */
export type DiarizeKind = 'missing' | 'cancel' | 'timeout' | 'error';
export type DiarizeResult = { ok: true; segments: [number, number, number][] } | { ok: false; kind: DiarizeKind };

/** Hồ sơ giọng nói (#154, electron/voice-store.ts): renderer không bao giờ nhận embedding. broken: không đọc được voices.json */
export interface VoiceState { on: boolean; broken: boolean; profiles: { id: string; name: string; count: number; updatedAt: number }[] }
/** to: các dòng của id vừa gộp hết sang người này. back: hoàn tác lần gộp từ id sang to. redo: giọng đã nhớ của id
    có thể lẫn người khác, cần tính lại. keep (cùng redo): tên đang là gợi ý, giữ mẫu ở hồ sơ của nó. heard: vừa tính lại xong. Chỉ lệnh không có các cờ này là người dùng đặt tên. name null: không còn tên do người dùng đặt */
export interface VoiceChange { id: string; to?: string; back?: boolean; redo?: boolean; keep?: boolean; heard?: boolean; name: string | null }

/** Cập nhật tự động (electron/update-policy.ts): install = tải nền rồi hỏi khởi động lại (Windows, AppImage); notify = chỉ báo,
    nút Download mở trang release (macOS, deb). disabled: bản này không cập nhật được (chạy từ mã nguồn, thiếu app-update.yml) */
export type UpdateStatus = 'disabled' | 'idle' | 'checking' | 'none' | 'available' | 'downloading' | 'verifying' | 'ready' | 'error';
/** electron/update-policy.ts UpdateState: progress là % nguyên lúc downloading; error là lý do lỗi tải hay cài */
export interface UpdateState { auto: boolean; mode: 'install' | 'notify'; status: UpdateStatus; current: string; version?: string; progress?: number; error?: 'network' | 'verify' | 'disk' | 'install' | 'signature' }
export type UpdateRestart = 'restarting' | 'recording' | 'saving' | 'unsaved' | 'not-ready';

/** Lệnh từ menu ứng dụng (electron/app-menu.ts MENU_ACTIONS) */
export type MenuAction =
  | 'settings' | 'new-note' | 'new-recording' | 'import' | 'export-md' | 'export-txt' | 'export-srt' | 'find'
  | 'go-home' | 'go-notes' | 'go-tasks' | 'go-ai' | 'back' | 'forward' | 'palette' | 'toggle-theme'
  | 'rec-toggle' | 'rec-pause' | 'rec-mark' | 'summarize' | 'chat' | 'jump' | 'undo-delete' | 'shortcuts';

/** File mở từ Finder (thả lên Dock, Mở bằng → Tawny), electron/open-files.ts. data thiếu khi file quá lớn (size), không đọc được
    hay không phải file âm thanh: renderer báo lỗi như khi chọn file. */
export interface OpenedFile { name: string; size: number; data?: Uint8Array }

/** Thông báo hệ thống khi xử lý nền xong hay lỗi lúc cửa sổ ẩn (electron/notify.ts) */
export interface DoneNotice { noteId: string; title: string; body: string }

/** Một ghi chú gửi cho tiến trình chính (#165): content và assets chỉ có khi tiến trình chính cần ghi (need) */
export interface MdSyncNote { id: string; date: string; title: string; hash: string; content?: string; assets?: { name: string; data: Uint8Array }[] }
export type MdSyncResult = { ok: true; written: string[]; renamed: string[]; trashed: string[]; need: string[]; held: number; failed: string[] } | { ok: false; kind: 'not-picked' | 'missing' | 'unsafe' };
/** Agent CLI trên máy (#55, electron/agents.ts). found null: không tìm thấy lệnh. install: lệnh cài gợi ý (agent có sẵn). */
export interface AgentInfo { id: string; name: string; template: string; builtin?: boolean; install?: string; found: { path: string; version: string } | null }
export interface AgentList { supported: boolean; warned: boolean; agents: AgentInfo[] }
export interface AgentChanged { path: string; kind: 'added' | 'modified' | 'deleted' }
/** Kết quả một lần chạy. ok: agent đã chạy và thoát (code khác 0, kind stopped/timeout vẫn là ok, output dở vẫn lưu được).
    result: câu trả lời cuối (Claude Code stream-json), rỗng thì dùng toàn bộ output. complete=false: thư mục quá lớn, danh sách file đổi có thể thiếu.
    Lỗi: missing (lệnh không còn), template (lệnh mẫu hỏng), too-long (prompt quá dài cho tham số dòng lệnh), dir (thư mục chưa chọn qua hộp
    chọn thư mục), warn (chưa đồng ý cảnh báo), busy (id đang chạy), stopped (dừng trước khi agent kịp chạy). */
export type AgentRunResult =
  | { ok: true; code: number | null; kind?: 'stopped' | 'timeout'; result: string; changed: AgentChanged[]; complete: boolean }
  | { ok: false; kind: 'missing' | 'template' | 'too-long' | 'dir' | 'warn' | 'busy' | 'error' | 'stopped' };

export interface TawnyBridge {
  platform: string;
  /** Ngôn ngữ giao diện cho menubar, popup họp và hộp thoại của tiến trình chính (tawny:set-locale) */
  locale?: { set(l: 'en' | 'vi'): void };
  /** Trang vừa được tải lại vì renderer cũ bị crash hay treo (electron/main.ts onRendererGone); recording: lúc đó đang ghi âm */
  crashNotice?: { recording: boolean } | null;
  askMicrophone(): Promise<boolean>;
  /** Model whisper tải theo nhu cầu (#56); chỉ bản desktop */
  whisperModels?: {
    list(): Promise<WModelsList>;
    download(id: string): Promise<WModelsList>;
    pause(id: string): Promise<WModelsList>;
    cancel(id: string): Promise<WModelsList>;
    remove(id: string): Promise<{ result: 'ok' | 'active' | 'busy' | 'missing'; list: WModelsList }>;
    use(id: string): Promise<{ result: 'ok' | 'missing' | 'no-server'; list: WModelsList }>;
    /** Nhập file model từ đĩa (#129, electron/whisper-download.ts importModel); used: app vừa chuyển sang dùng file này */
    import?(): Promise<{ result: 'ok' | 'exists' | 'checksum' | 'unknown' | 'error' | 'busy' | 'canceled'; file: string; used: boolean; list: WModelsList }>;
    onProgress(cb: (row: WModelRow) => void): void;
  };
  /** Dịch trực tiếp (#287, electron/translate.ts). line trả '' khi không dịch được */
  translate?: { start(who?: 'live' | 'note'): Promise<boolean>; line(a: { id: number; text: string; before: string[]; names: string[]; alias?: [from: string, name: string, read: string][]; to?: 'vi' | 'en'; note?: true }): Promise<string | null>; abort(id: number): void; stop(who?: 'live' | 'note'): void };
  /** Mở mục quyền micro của hệ điều hành (macOS, Windows); không có trên Linux và bản web */
  openMicSettings?(): Promise<boolean>;
  /** Mở mục Âm thanh của hệ điều hành (macOS, Windows) khi micro gửi im lặng lúc ghi (#67) */
  openSoundSettings?(): Promise<boolean>;
  /** Mở mục Ghi màn hình và âm thanh hệ thống của macOS (#284) */
  openSysAudioSettings?(): Promise<boolean>;
  /** Quyền micro theo macOS: 'granted' | 'not-determined' | 'denied' | 'restricted' | 'unknown' (#284) */
  micAccess?(): Promise<string>;
  http?: {
    /** Gọi bằng net.fetch ở tiến trình chính. `id` do renderer đặt, dùng để huỷ và nhận thân trả về. */
    fetch: (id: number, req: BridgeHttpRequest, onBody: (ev: BridgeHttpBody) => void) => Promise<BridgeHttpHead>;
    abort(id: number): void;
  };
  ai?: {
    /** Tiến trình chính gọi API liệt kê model bằng `key` (mới) hoặc key đã lưu. Key mới chỉ được lưu khi thành công. */
    connect(provider: string, key?: string): Promise<AiConnectResult>;
    /** Tiến trình chính gọi API tóm tắt/hỏi đáp; từng mẩu văn bản về qua onText. `key` chỉ gửi khi máy không mã hoá được (key nằm trong hồ sơ).
        Máy chủ quá tải thì tiến trình chính tự gọi lại, mỗi lần báo onRetry(lần thứ, tối đa) để hiện "Đang thử lại…". */
    chat?(id: number, req: AiChatRequest, onText: (piece: string) => void, key?: string, onRetry?: (attempt: number, max: number) => void): Promise<AiChatResult>;
    abortChat?(id: number): void;
  };
  secrets?: {
    /** safeStorage dùng được (Keychain trên macOS) */
    available(): boolean;
    /** Đã có key trong Keychain chưa; hint là '••••' + 4 ký tự cuối. Renderer không đọc được key. */
    has(id: string): { has: boolean; hint: string; unreadable?: boolean };
    /** Id các key đã lưu mà không giải mã được (khoá safeStorage trong Keychain đổi): cần nhập lại. Bản cũ không có. */
    unreadable?(): string[];
    /** Trả false khi không mã hoá được */
    set(id: string, value: string): boolean;
    /** Trả false khi key vẫn còn trên đĩa */
    delete(id: string): boolean;
  };
  /** Xoá toàn bộ dữ liệu (#93): tiến trình chính xoá localStorage, IndexedDB, bộ nhớ đệm khỏi đĩa (session.clearStorageData) và cắt log */
  wipe?(): Promise<boolean>;
  /** #136 (electron/storage-compact.ts): bản chụp localStorage còn lại khi lần viết lại trước bị ngắt, null là không có */
  storageRescue?: Record<string, string> | null;
  /** Ghi bản chụp vào file rescue rồi xoá localStorage khỏi đĩa; renderer ghi lại các khoá rồi gọi compactDone */
  compactStorage?(snap: Record<string, string>): Promise<boolean>;
  /** Đã ghi lại: flush xuống đĩa và xoá file rescue */
  compactDone?(): Promise<boolean>;
  /** Ghi localStorage xuống đĩa ngay (session.flushStorageData), gọi sau mỗi lần lưu gộp khi gõ (#71, QA-001) */
  flushStorage?(): void;
  /** Số byte còn trống của ổ đĩa chứa dữ liệu; null khi không đọc được (#405) */
  diskFree?(): Promise<number | null>;
  /** Báo còn thứ chưa lưu được, và bản ghi vừa dừng đang được lưu: tiến trình chính hỏi trước khi thoát */
  unsaved?(on: boolean, saving: boolean): void;
  /** File tải về bị lỗi giữa chừng (đĩa đầy); gọi lại thì thay hàm nghe cũ */
  onDownloadFailed?(cb: (name: string) => void): void;
  /** Kho ghi chú dạng file của bản desktop (#160, electron/notes-store.ts, src/data/notes-store.ts) */
  notes?: NotesBridge;
  sysAudio?: {
    /** Thử tạo tap rồi xoá ngay, kiểm quyền thu âm thanh hệ thống */
    probe(): Promise<SysAudioProbe>;
    /** Chạy helper; khi có dữ liệu thì port tới qua onPort trước hoặc ngay sau khi Promise trả về */
    start(onPort: (port: SysAudioPort) => void, ask?: boolean): Promise<SysAudioResult>;
    /** Dừng helper (SIGTERM, quá 2 giây thì SIGKILL) và đóng port */
    stop(): Promise<void>;
  };
  calendar?: {
    /** Trạng thái quyền lịch, không hỏi. granted thì kèm số lịch */
    status(): Promise<CalendarStatus>;
    /** Chưa hỏi thì macOS hiện hộp xin quyền lịch, rồi trả sự kiện trong [from, to) (ISO 8601) */
    fetch: (from: string, to: string) => Promise<CalendarFetch>;
  };
  reminders?: {
    /** Trạng thái quyền Lời nhắc, không hỏi */
    status(): Promise<RemindersStatus>;
    /** Chưa hỏi thì macOS hiện hộp xin quyền */
    ask(): Promise<RemindersStatus>;
    /** Danh sách ghi được và các lời nhắc do Tawny tạo */
    read(): Promise<RemindersRead>;
    /** list: id danh sách cho lời nhắc mới, rỗng là danh sách "Tawny" */
    apply(list: string, ops: ReminderOp[]): Promise<RemindersApply>;
  };
  meetingDetect?: {
    /** Bật/tắt theo dõi cho cửa sổ này. Trả trạng thái hiện tại; thay đổi sau đó (danh sách app, lỗi) tới qua onEvent */
    watch(on: boolean, onEvent?: (ev: MeetingWatchEvent) => void): Promise<MeetingWatchEvent>;
  };
  window?: {
    /** Cửa sổ chính hiện (true) hay ẩn, thu nhỏ (false); gọi ngay khi trang nạp xong. Gọi lại thì thay hàm nghe cũ */
    onShown(cb: (shown: boolean) => void): void;
    /** Cửa sổ chính có focus hay không (#328); gọi lại thì thay hàm nghe cũ */
    onFront?(cb: (s: WindowFront) => void): void;
  };
  power?: {
    /** Nghe máy ngủ/thức; gọi lại thì thay hàm nghe cũ */
    onEvent(cb: (ev: PowerEvent) => void): void;
  };
  tray?: {
    /** Báo trạng thái ghi cho icon menubar (chỉ macOS có icon) */
    state(s: TrayRecState): void;
    /** Nghe Bắt đầu/Dừng ghi từ icon menubar; gọi lại thì thay hàm nghe cũ */
    onAction(cb: (a: TrayAction) => void): void;
  };
  shortcut?: {
    /** Phím đang đăng ký (chưa có cho tới khi renderer gửi phím đã lưu lúc app mở) */
    get(): Promise<ShortcutState>;
    /** Đổi sang accelerator của Electron (vd 'CommandOrControl+Alt+R'), hoặc null để tắt. Lỗi thì giữ phím cũ */
    set(accelerator: string | null): Promise<ShortcutResult>;
    /** Nghe lần bấm phím tắt; gọi lại thì thay hàm nghe cũ */
    onToggle(cb: () => void): void;
    /** Phím chụp màn hình khi đang ghi (#58, ⌘⌥⇧S / Ctrl+Alt+Shift+S): tiến trình chính gửi PNG đã chụp hoặc lỗi */
    onShot?(cb: (r: ShotTaken) => void): void;
  };
  /** Hộp chọn màn hình hay cửa sổ cho Chụp/Quay màn hình (#125). Không có (bản web) thì trình duyệt tự hỏi */
  capture?: {
    /** Nguồn chụp được kèm ảnh thu nhỏ, và nguồn đã chọn trong bản ghi này */
    sources(): Promise<CaptureList>;
    /** Chọn nguồn cho getDisplayMedia chỉ hình kế tiếp và phím chụp; false nếu id không có trong lần liệt kê gần nhất */
    choose(id: string): Promise<boolean>;
    /** Tự chụp slide (#266): getDisplayMedia chỉ hình kế tiếp lấy đúng cửa sổ này, không còn thì lỗi (không thay bằng màn hình). null: bỏ cửa sổ đã dành */
    arm?(id: string | null): Promise<boolean>;
    /** Cửa sổ còn thấy được trên màn hình (chưa thu nhỏ, chưa đóng) */
    visible?(id: string): Promise<boolean>;
  };
  updates?: {
    state(): Promise<UpdateState>;
    setAuto(on: boolean): Promise<UpdateState>;
    check(): Promise<UpdateState>;
    restart(): Promise<UpdateRestart>;
    download(): Promise<boolean>;
    /** Nghe trạng thái mới; gọi lại thì thay hàm nghe cũ */
    onState(cb: (s: UpdateState) => void): void;
  };
  popup?: {
    /** Hiện mà không lấy focus; đang hiện thì thay nội dung tại chỗ. Thẻ hỏi ghi tự ẩn sau 10 giây, kết quả sau 20 giây */
    show(view: PopupView): void;
    live(v: PopupLive): void;
    lines?(v: PopupLine[]): void;
    /** Thông báo macOS với nút Ghi lại, Bỏ qua; null là gỡ */
    notify(n: PopupNotice | null): void;
    /** Ẩn cửa sổ nổi, không gỡ thông báo */
    hide(): void;
    /** Hiện cửa sổ chính: bước ghi cần người dùng */
    openMain(): void;
    /** Nghe nút bấm trên popup hay thông báo ('open' thì cửa sổ chính đã được hiện); gọi lại thì thay hàm nghe cũ */
    onAction(cb: (a: PopupAction) => void): void;
  };
  menu?: {
    /** Nghe lệnh menu ứng dụng; gọi lại thì thay hàm nghe cũ */
    onAction(cb: (a: MenuAction) => void): void;
    /** Báo có đang mở ghi chú không (#177): menu tắt Xuất, Tóm tắt, Hỏi về ghi chú, Chuyển ghi chú/lời thoại khi không có */
    context?(c: { note: boolean }): void;
  };
  files?: {
    /** Nghe file mở từ Finder/Dock; file đến trước khi đăng ký nằm chờ rồi gửi ngay khi đăng ký */
    onOpen(cb: (files: OpenedFile[]) => void): void;
  };
  notify?: {
    /** Tiến trình chính chỉ hiện khi cửa sổ ẩn hoặc không focus; trả true nếu đã hiện */
    show(n: DoneNotice): Promise<boolean>;
    /** Bấm vào thông báo: cửa sổ đã hiện, renderer mở ghi chú */
    onOpen(cb: (noteId: string) => void): void;
  };
  agents?: {
    /** Danh sách agent có sẵn và tự thêm kèm kết quả dò (dò một lần mỗi phiên; refresh để dò lại) */
    list(refresh?: boolean): Promise<AgentList>;
    /** Thêm (không id) hoặc sửa lệnh tự thêm; tiến trình chính hỏi xác nhận bằng hộp native hiện đúng lệnh */
    save(a: { id?: string; name: string; template: string }): Promise<{ ok: boolean; id?: string; kind?: 'invalid' | 'cancel' }>;
    remove(id: string): Promise<boolean>;
    /** Hộp chọn thư mục native; thư mục đã chọn mới được dùng làm thư mục làm việc */
    pickDir(): Promise<string | null>;
    /** Thư mục đã được chọn qua pickDir và còn tồn tại */
    dirOk(dir: string): Promise<boolean>;
    /** Cảnh báo lần chạy đầu (hộp native); true khi đã đồng ý, lần này hay trước đó */
    warn(): Promise<boolean>;
    run(id: number, req: { agent: string; cwd: string; prompt: string }, onOut: (text: string, stream: 'out' | 'err') => void): Promise<AgentRunResult>;
    /** Dừng: SIGINT cả nhóm tiến trình của agent, 5 giây sau SIGKILL */
    stop(id: number): Promise<boolean>;
    /** Mở trong Finder một file trong danh sách file đổi của lần chạy id */
    reveal(id: number, file: string): Promise<boolean>;
  };
  /** CLI agent làm model tóm tắt và hỏi đáp (#213, electron/agents.ts). Bản web và Windows không có CLI nào. */
  cliLlm?: {
    /** CLI có trong app kèm kết quả dò (dùng chung với agents.list, dò một lần mỗi phiên) */
    list(refresh?: boolean): Promise<CliLlmInfo[]>;
    /** id: số do renderer tăng mỗi lần gọi; chữ tới dần qua onText */
    run(id: number, req: CliLlmRequest, onText: (text: string) => void): Promise<CliLlmResult>;
    /** Dừng: SIGINT cả nhóm tiến trình, 2 giây sau SIGKILL */
    stop(id: number): Promise<boolean>;
  };
  /** Bản Markdown trong thư mục (#165, electron/md-folder.ts) */
  mdFolder?: {
    /** Hộp chọn thư mục native; null khi đóng hộp; error 'app-data' khi chọn thư mục dữ liệu của app */
    pick(): Promise<{ dir: string } | { error: 'app-data' } | null>;
    state(): Promise<{ dir: string; missing: boolean } | null>;
    sync(dir: string, notes: MdSyncNote[], allowTrash?: boolean): Promise<MdSyncResult>;
    /** Xoá toàn bộ dữ liệu: deleteFiles thì xoá các file app đã ghi; luôn bỏ chỉ mục. Trả số file đã xoá. */
    wipe(deleteFiles: boolean): Promise<number>;
    /** Tắt (#216): lần ghi đang chạy ở tiến trình chính dừng, không ghi thêm. Bản cũ không có. */
    stop?(): Promise<null>;
  };
  /** Đọc chữ trong ảnh PNG/JPEG trên máy (#265, electron/ocr.ts); chỉ bản macOS */
  ocr?: (image: Uint8Array) => Promise<OcrResult>;
  /** Thư mục nhập tự động (#157, electron/inbox.ts). Không hàm nào nhận đường dẫn: thư mục do hộp chọn native hay tiến trình chính đặt. */
  inbox?: {
    pick(): Promise<InboxState | { error: 'app-data' } | null>;
    /** Tạo (nếu chưa có) và dùng iCloud Drive/Tawny Inbox; null khi máy không có iCloud Drive */
    icloud(): Promise<InboxState | { error: 'app-data' } | null>;
    state(): Promise<InboxState>;
    off(): Promise<null>;
    /** File kế tiếp; dup: file đã nhập trước đó, đã chuyển vào Imported/; null: hết file */
    next(): Promise<InboxFile | { kind: 'dup'; name: string } | null>;
    /** Byte [from, to), tối đa 8 MB một lần */
    read(id: string, from: number, to: number): Promise<Uint8Array>;
    /** Gọi sau khi ghi chú và âm thanh đã lưu xuống đĩa: file được chuyển vào Imported/ */
    done(id: string): Promise<boolean>;
    fail(id: string, kind: InboxFail): Promise<boolean>;
    /** Chưa lưu được: file được đưa lại sau */
    release(id: string): Promise<boolean>;
    onChange(cb: (s: InboxState) => void): void;
  };
  /** Gửi biên bản tới Slack, Notion (#155, electron/send.ts). Không hàm nào trả webhook hay token. */
  send?: {
    state(): Promise<SendState>;
    addSlack(url: string, name: string): Promise<{ ok: true; id: string } | { ok: false; kind: 'invalid' | 'duplicate' | 'nostore' }>;
    connectNotion(token: string): Promise<{ ok: true } | SendFail>;
    searchNotion(query: string): Promise<{ ok: true; found: NotionTarget[] } | SendFail>;
    setTarget(target: NotionTarget): Promise<boolean>;
    /** Trả false khi bí mật vẫn còn trên đĩa */
    remove(id: string): Promise<boolean>;
    test(id: string, doc: SendDoc): Promise<{ ok: true } | SendFail>;
    run(job: { id: string; note: string; doc: SendDoc; link?: NotionLink | null; /** người dùng vừa bấm gửi ở bước xác nhận */ confirm: boolean; /** tạo trang Notion mới */ fresh?: boolean }): Promise<{ ok: true; total?: number; url?: string; updated?: boolean; kept?: number } | SendFail>;
    /** Xoá toàn bộ: huỷ mọi lần gửi, bỏ mọi webhook và token. Trả false khi còn bí mật trên đĩa */
    reset(): Promise<boolean>;
    /** Trang Notion của ghi chú vừa đổi (trước và sau mỗi lô). cb trả true khi link đã nằm trên đĩa; tiến trình chính chờ rồi mới gửi tiếp */
    onLink(cb: (note: string, link: NotionLink | null) => Promise<boolean>): void;
  };
  /** PDF của trang chia sẻ (#158, electron/share-pdf.ts): html là trang tự chứa, trả byte của file PDF */
  sharePdf?(html: string): Promise<Uint8Array>;
  /** Giải mã file nhập theo luồng (#224, electron/audio-decode.ts); chỉ bản desktop. Mã job do tiến trình chính cấp. */
  decode?: {
    /** Có tawny-helper (bản macOS) */
    available: boolean;
    /** ext: đuôi file gốc (m4a, mp4…): AVFoundation chọn bộ đọc theo đuôi */
    begin(ext?: string): Promise<string>;
    /** Nối một mẩu (≤ 16 MB) vào file nguồn */
    write(id: string, bytes: Uint8Array): Promise<boolean>;
    /** Giải mã file nguồn ra WAV 16 kHz mono trên đĩa; onProgress: giây đã giải mã, độ dài (giây, 0 nếu không biết) */
    run(id: string, onProgress?: (seconds: number, duration: number) => void): Promise<DecodeResult>;
    /** PCM s16le của mẫu [from, to), tối đa 2 phút một lần */
    read(id: string, from: number, to: number): Promise<Uint8Array>;
    /** Tắt helper, xoá file tạm */
    end(id: string): Promise<boolean>;
  };
  /** Nhận giọng người đã đặt tên (#154, electron/voices.ts). Bản web và bản cũ không có. */
  voices?: {
    state(): Promise<VoiceState>;
    /** Bật tạo voices.json trống; tắt xoá file cùng mọi hồ sơ */
    enable(on: boolean): Promise<VoiceState>;
    remove(id: string): Promise<VoiceState>;
    clear(): Promise<VoiceState>;
    /** Sau diarize.run(run): người nói của ghi chú ứng với số thứ tự nào. names: tên gợi ý; kept: vẫn đúng giọng đã đặt tên ở lần tách
        trước. taken: tên của người nói không qua tách. split: lượt tách (transcript/voice-names.ts). named: note.namedIn. null khi đang tắt */
    bind(run: number, note: string, speakers: Record<string, number>, taken: string[], split?: string, named?: Record<string, string>): Promise<{ names: Record<string, string>; kept: string[] } | null>;
    /** Người dùng vừa đặt, đổi, xoá tên hay gộp người nói. need: người có tên mà app chưa có giọng, cần listen */
    set(note: string, changes: VoiceChange[], split?: string): Promise<{ need: string[] }>;
    /** Nghe lại kênh máy (WAV 16 kHz mono) theo giờ các dòng của từng người. false khi không nghe được */
    listen(note: string, wav: Uint8Array, seconds: number, people: Record<string, [number, number][]>, split?: string): Promise<boolean>;
  };
  diarize?: {
    /** Chạy sherpa-onnx trên WAV 16 kHz mono (seconds: độ dài, để tính quá giờ). `id` do renderer đặt, dùng để huỷ */
    run(id: number, wav: Uint8Array, seconds: number): Promise<DiarizeResult>;
    abort(id: number): void;
    models?: {
      state(): Promise<DModelState>;
      download(): Promise<DModelState>;
      cancel(): Promise<DModelState>;
      /** Nhập file .onnx từ đĩa (#129); result null khi người dùng đóng hộp chọn file */
      import?(): Promise<{ result: { ok: number; exists: number; failed: number; busy: boolean } | null; state: DModelState }>;
      onProgress(cb: (st: DModelState) => void): void;
    };
  };
}

/* Gửi biên bản (#155): cùng kiểu với electron/send-doc.ts, send-http.ts, send-notion.ts, send.ts (electron/ không import được src/) */
export interface SendTask { same?: string; text: string; owner: string; due: string; done: boolean }
export type SendSection =
  | { kind: 'text' | 'bullets'; title: string; items: string[]; /** câu gốc của từng item, cùng thứ tự (#394) */ quotes?: ({ time: string; who: string; text: string } | null)[] }
  | { kind: 'tasks'; title: string; tasks: SendTask[] }
  | { kind: 'lines'; title: string; lines: { time: string; who: string; text: string }[] };
export interface SendDoc { title: string; meta: string[]; people: string[]; when: { start: string; end?: string; zone?: string } | null; sections: SendSection[] }
export interface NotionTarget { id: string; type: 'page' | 'data_source'; title: string }
/** Trang Notion của ghi chú. page rỗng: đã yêu cầu tạo mà chưa nhận được phản hồi */
export interface NotionLink { page: string; url: string; title: string; target: NotionTarget; blocks: { id: string; k: string; d?: true; r?: string }[]; pending?: string[]; cols?: Record<string, { s: string; g: string }> }
export interface SendPlace { id: string; kind: 'slack' | 'notion'; name: string; target?: NotionTarget | null; confirmed: boolean; unreadable?: true }
export interface SendState { available: boolean; places: SendPlace[] }
export type SendFailKind = 'auth' | 'forbidden' | 'missing' | 'archived' | 'rate' | 'server' | 'bad' | 'net' | 'unsure' | 'target' | 'page' | 'notarget' | 'nokey' | 'running' | 'stopped' | 'unsaved' | 'confirm' | 'invalid' | 'nostore';
export interface SendFail { ok: false; kind: SendFailKind; status?: number; partial?: true; done?: number; total?: number }

/** Thư mục nhập tự động (electron/inbox-core.ts) */
export type InboxFail = 'corrupt' | 'too-big' | 'no-audio' | 'move';
export interface InboxState { dir: string; status: 'off' | 'ok' | 'missing' | 'denied'; ready: number; downloading: number; bad: { name: string; kind: InboxFail }[]; /** Máy có iCloud Drive (chỉ state() trả) */ icloud?: boolean }
export interface InboxFile { kind: 'file'; id: string; name: string; size: number; hash: string; recordedAt: number }

export function bridge(): TawnyBridge | undefined {
  return typeof window === 'undefined' ? undefined : (window as any).tawny;
}

/** Một lô ghi ghi chú (electron/notes-store.ts Batch) */
export interface NotesBatch { put: NotesPut[]; del: string[]; order: string[]; trash?: { put: NotesPut[]; del: string[] } }
export interface NotesPut { id: string; meta?: Record<string, unknown>; transcript?: unknown[] }
/** Ghi chú load() trả về: transcript là chữ JSON của file lời thoại, chưa parse (#290) */
export type LoadedNote = Record<string, any> & { transcript: string };
export type NotesLoad =
  | { kind: 'none' }
  | { kind: 'ok'; notes: LoadedNote[]; trash?: LoadedNote[]; trashBad?: number; premigrate: boolean; dropped: number }
  | { kind: 'error'; message: string };
export interface NotesBridge {
  /** Đọc cả kho, đồng bộ; lời thoại còn là chữ JSON, chỗ gọi tự parse. none: chưa chuyển sang file; error: có mà đọc lỗi (không được ghi đè) */
  load(): NotesLoad;
  write(b: NotesBatch): Promise<boolean>;
  /** Ghi đồng bộ (sendSync): lần lưu cuối lúc đóng trang */
  writeSync(b: NotesBatch): boolean;
  /** Chuyển một lần từ tawny-v1 cũ: ghi, đếm lại rồi mới dùng. raw: chuỗi tawny-v1 cũ, giữ ở notes-premigrate.json */
  importAll(list: unknown[], raw: string, trash?: unknown[]): boolean;
  /** raw đúng là chuỗi tawny-v1 cũ đã giữ lúc chuyển (app tắt giữa lúc chuyển và lúc ghi tawny-v1 rút gọn) */
  premigrateIs(raw: string): boolean;
  dropPremigrate(): boolean;
}
