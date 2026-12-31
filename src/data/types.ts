/* Mô hình dữ liệu theo docs/spec/ban-giao-dev.md mục 6. Dữ liệu cũ trong localStorage có thể thiếu
   trường, nên phần lớn trường để tuỳ chọn; các nhóm cấu hình được tạo dần qua recCfg, privCfg, aiCfg, detectCfg. */
import type { NotionLink } from '../platform/bridge';

export interface Person { name: string; short: string; color: string; role: string }
/** Thư mục do người dùng tự tạo (data/folders.ts). Dữ liệu mẫu có bốn thư mục riêng của nó (SAMPLE_FOLDERS). */
export interface Folder { id: string; name: string; color: string }
/** guide: hướng dẫn cho AI theo tên mục, style: văn phong (#57, "Viết tài liệu" ở src/docs). Mẫu cũ không có hai trường này. */
export interface Template { id: string; name: string; desc: string; sections: string[]; builtin?: boolean; guide?: Record<string, string>; style?: string;
  /** Tự áp dụng cho ghi chú mới khi tiêu đề chứa một từ khoá (so không dấu) hoặc ghi chú nằm trong thư mục này (#159, docs/templates.ts pickTemplate) */
  match?: string[]; folder?: string }

/** Một mục của tài liệu viết theo mẫu (#57). empty: model báo cuộc họp không có thông tin cho mục này (không bịa). */
export interface DocSection { title: string; body: string; empty?: boolean }
/** Tài liệu viết từ cuộc họp theo một mẫu (src/docs/write.ts). tpl: id mẫu; name: tên mẫu lúc viết; by: model đã viết. */
export interface NoteDoc { tpl: string; name: string; sections: DocSection[]; by?: { provider: string; model: string }; at: number }

/** Một dòng lời thoại: [người_nói, câu, giây_bắt_đầu, giây_kết_thúc]. Mốc giữ tới 0,01 giây; end chỉ có với lời thoại của whisper
    (#86), dòng cũ và lời thoại mẫu chỉ có 3 phần tử */
/** edit: cờ sửa tay (#153, transcript/edit.ts): 1 chữ đã sửa, 2 người nói đã đổi. tr: bản dịch của dòng (#287) */
export type TranscriptLine = [speaker: string, text: string, t?: number, end?: number, edit?: number, tr?: LineTranslation];
/** Bản dịch sau cuộc họp của một dòng (#287, transcript/translated.ts). s: chữ của dòng lúc dịch, khác chữ hiện tại thì bản dịch không còn dùng.
    t: bản dịch, rỗng khi model không dịch được. c: khác phụ đề đã hiện lúc họp. old: chờ dịch lại, bản này vẫn hiện tới khi có bản mới. Không sửa object này tại chỗ: kho file so bằng tham chiếu. */
export interface LineTranslation { s: string; t: string; c?: 1; old?: 1 }
/** Dịch lời thoại của ghi chú (#287, transcript/translate-note.ts). on: người dùng muốn có bản dịch. stopped: người dùng đã dừng giữa chừng.
    done: đã dịch hết ít nhất một lần. view: cách xem đang chọn, thiếu là bản gốc */
export interface NoteTranslation { on?: true; stopped?: true; done?: true; /** người dùng đã dừng rồi dịch tiếp: công tắc cách xem ở lại */ open?: true; view?: 'tr' | 'both' }
/** import: file ghi âm tải lên ở bản web (lời thoại mẫu); file: lời thoại nhập từ file .vtt/.srt/.txt (#164, note.transcriptFile) */
export type TranscriptSource = 'browser-local' | 'browser' | 'whisper-local' | 'whisper-pending' | 'model-sample' | 'sample' | 'import' | 'file';

export interface NoteAudio { id: string; mime: string; size: number; duration: number; createdAt: number | string; imported?: boolean; recovered?: boolean; /** tên file đã nhập */ name?: string;
  /** 'mic+system': kênh 0 là micro, kênh 1 là âm thanh của máy (recording/capture.ts); thiếu là file mono hoặc file cũ */
  channels?: 'mic+system';
  /** Bản ghi chỉ có giọng người dùng dù cần cả người khác: thiếu quyền, máy không thu được (#284) */
  micOnly?: true }
export interface ActionItem { text: string; owner: string; done: boolean;
  /** Hạn YYYY-MM-DD đọc được từ câu hạn model trả (ai/due.ts); thiếu là không có hoặc không chắc */
  due?: string;
  /** Tên người model giao việc mà không khớp người dự nào: owner lùi về 'me', nhưng không tự gửi sang Lời nhắc */
  otherOwner?: string;
  /** Model không trả tên người làm (#350): owner vẫn là 'me' nên việc ở lại Việc cần làm, bản xuất ghi "Chưa giao". Thiếu ở ghi chú cũ */
  noOwner?: true;
  /** Khoá của lời nhắc (#156, reminders/link.ts), có từ trước khi lời nhắc được tạo */
  reminderId?: string;
  /** Giá trị hai bên thống nhất ở lần đồng bộ gần nhất; thiếu là chưa tạo xong lời nhắc */
  reminderSync?: { title: string; due: string; done: boolean };
  /** Lời nhắc có thể đã có mà chưa có reminderSync: lệnh tạo đã gửi nhưng chưa biết kết quả */
  reminderSent?: boolean;
  /** Đã tạo nhưng lần đọc gần nhất không còn thấy (người dùng xoá trong Lời nhắc): không tự tạo lại */
  reminderGone?: boolean;
  [k: string]: any }
export interface Enhanced { summary: string; points: string[]; decisions: string[]; actions: ActionItem[]; questions: string[]; [k: string]: any }

/** Thư mục AI gợi ý sau khi tóm tắt (data/folders.ts): folderId là thư mục đã có, thiếu là tên thư mục mới. by: model đã gợi ý. */
export interface FolderSuggest { folderId?: string; name: string; by?: { provider: string; model: string }; at: number }

/** Ngôn ngữ của một track từ giây `from` của file ghi. auto: app tự nhận, không phải người dùng chọn */
export interface LangSpan { from: number; lang: MeetLang; auto?: true }
/** Ngôn ngữ chép lời. Giao diện chỉ có vi và en */
export type MeetLang = 'vi' | 'en' | 'ja';

export interface Note {
  id: string; title: string; date: string; start: string; end: string; calendar: boolean;
  /** Ngày kết thúc YYYY-MM-DD, chỉ có khi khác date (#304). Thiếu mà end nhỏ hơn start (ghi chú cũ): kết thúc vào ngày hôm sau.
      So giờ kết thúc qua minutesPastEnd (data/query.ts), không so thẳng end */
  endDate?: string;
  /** folder: id trong state.folders; rỗng là không thư mục.
      tags: nhãn chữ thường, không trùng, tối đa 20 ký tự (data/tags.ts) */
  attendees: string[]; folder: string; tags: string[]; template: string;
  /** Lý do mẫu được chọn lúc tạo (#159): từ khoá trong tiêu đề, thư mục của mẫu, mẫu đã nhớ cho cuộc họp lặp, mẫu mặc định. Thiếu: ghi chú cũ hoặc người dùng tự chọn */
  tplBy?: 'title' | 'folder' | 'recurring' | 'default';
  /** Gợi ý thư mục đang chờ người dùng nhận hoặc bỏ; null hoặc thiếu là không có gợi ý */
  folderSuggest?: FolderSuggest | null;
  raw: string;
  transcript: TranscriptLine[];
  tsource?: TranscriptSource | null;
  /** File lời thoại đã nhập (#164): tên file gốc */
  transcriptFile?: { name: string; at: number };
  audio?: NoteAudio;
  enhanced: Enhanced | null;
  versions?: any[]; vActive?: number;
  /** next: id cuộc họp khác bắt đầu lúc này (#398) */
  marks?: { t: number; label?: string; next?: string }[];
  speakers?: Record<string, string>;
  /** Tên app điền mà người dùng chưa xác nhận (#154, transcript/voices.ts): còn là gợi ý khi vẫn trùng tên ở speakers */
  guessed?: Record<string, string>;
  /** Id file ghi âm đã tách người nói xong: từ đó mỗi spkN là một người. Chép lại thì bỏ */
  diarized?: string;
  /** Lượt tách hiện tại, và lượt mà người dùng đã đặt tên của từng spkN (#154, transcript/voice-names.ts). Thiếu: ghi chú cũ hoặc chưa tách lần nào */
  split?: string;
  namedIn?: Record<string, string>;
  /** Chỉ còn ở ghi chú cũ: tên spkN của lần tách trước, khi app đóng giữa lúc chép lại và tách xong */
  splitNames?: Record<string, string>;
  chat?: any[];
  whisper?: any;
  /** settings.language lúc ghi hay nhập file ghi âm (#318, data/meeting-lang.ts). Thiếu: ghi chú cũ, dùng settings.language */
  recLang?: string;
  /** Ngôn ngữ riêng của micro (me) và âm thanh của máy (them) trong bản ghi hai kênh (#287, data/meeting-lang.ts). Thiếu: theo ngôn ngữ cuộc họp */
  trackLang?: { me?: LangSpan[]; them?: LangSpan[] };
  /** Dịch lời thoại sau cuộc họp (#287) */
  tr?: NoteTranslation;
  /** Phụ đề đã hiện lúc họp (#287): [giây bắt đầu, giây kết thúc, bản dịch]. Để biết dòng nào của bản dịch cuối khác phụ đề */
  captions?: [from: number, to: number, text: string][];
  /** Tên và thuật ngữ giữ nguyên khi dịch (#287, data/terms.ts): từ người dùng thêm và từ đã bỏ khỏi danh sách app tự lấy */
  terms?: { add?: string[]; del?: string[] };
  /** File ghi âm chưa có đủ lời thoại (#56, #358): ghi cùng lần lưu với `audio`, bỏ khi lời thoại xong. Model sẵn sàng, hay app mở lại
      sau khi tắt giữa chừng, thì transcript/queue.ts chép với các lựa chọn này. */
  whisperQueue?: { then?: string; drop?: boolean; at: number;
    /** id file ghi âm: lời thoại trực tiếp đã có, chờ chép lại cả file (#330, transcript/live.ts needsRedo) */
    redo?: string;
    /** Số lượt tự chép đã bắt đầu (transcript/queue.ts AUTO_TRIES) */
    tries?: number;
    /** Người dùng đã huỷ lượt chép: không tự chép nữa, chờ người dùng bấm Tạo lời thoại */
    stopped?: true };
  /** whisper.cpp chép file ghi âm có id này mà không nghe thấy lời nói nào (#236): khung lời thoại báo không có lời nói */
  noSpeech?: string;
  /** Lần viết biên bản gần nhất bị lỗi và ghi chú chưa có biên bản nào (#351) */
  sumFail?: boolean;
  /** Tài liệu viết theo mẫu (#57); thiếu là chưa viết */
  doc?: NoteDoc | null;
  /** SHA-256 của file nhập từ thư mục nhập tự động (#157): file đó được đưa lại thì không tạo ghi chú thứ hai */
  inbox?: string;
  /** Trang Notion đã gửi biên bản tới (#155): gửi lại thì cập nhật đúng trang này. Thiếu là chưa gửi */
  links?: { notion?: NotionLink };
  /** Ảnh chụp và clip quay màn hình trong lúc ghi (#58): id trong kho ảnh (data/media-db.ts), mốc giây của bản ghi;
      kind 'video' là clip WebM (thiếu là ảnh PNG).
      text: chữ đọc được trong ảnh (#265, media/ocr.ts); thiếu là chưa đọc, rỗng là ảnh không có chữ.
      auto: ảnh tự chụp khi slide đổi (#266, media/auto-shot.ts); thiếu là người dùng tự chụp. slide: id của ảnh đầu tiên của slide đó,
      giữ qua các lần thay bằng bản đủ dòng hơn (media/store.ts slideOf) */
  shots?: { id: string; t: number; kind?: 'video'; text?: string; auto?: true; slide?: string }[];
  duration: number;
  /** Lời thoại mẫu phát khi ghi ở chế độ mô phỏng */
  script?: TranscriptLine[];
  /** Khoảng [từ, tới] giây và người nói của các dòng người dùng xoá khi bản ghi còn chờ chép lại cả file (#330); chép xong thì bỏ.
      Bản cũ không có người nói */
  tGone?: [from: number, to: number, who?: string][];
  /** Số dòng lời thoại sửa sau bản tóm tắt v (#153): nhiều hơn STALE_LINES thì tab Tóm tắt nhắc tóm tắt lại */
  tStale?: { v: string; lines: number };
  /** Id sự kiện lịch (calendar/sync.ts): mọi lần của một cuộc họp lặp có cùng id. Thiếu: ghi chú không từ lịch hoặc ghi chú cũ */
  series?: string;
  /** App họp theo link trong sự kiện lịch (#288): Google Meet, Zoom, Microsoft Teams, Webex. Thiếu: sự kiện không có link họp */
  meetApp?: string;
  /** Tên lịch đã ghi vào ghi chú (#306). title khác tên này là người dùng đã đổi tên: đồng bộ giữ title. Thiếu: ghi chú cũ, chưa biết */
  calTitle?: string;
  /** Giờ gốc của lần họp trong chuỗi lặp (CalendarEvent.occurrence), không đổi khi lần đó dời giờ. Thiếu: sự kiện không lặp, ghi chú cũ */
  occurrence?: string;
  /** Id ghi chú buổi trước đã chép việc còn mở vào ghi chú này (#276, data/last-time.ts): đã chép thì không chép lần nữa */
  fromLast?: string;
  [k: string]: any;
}

/** Ghi chú trong thùng rác (#316, data/trash.ts). deletedAt: lúc xoá (ms), tự xoá hẳn sau 30 ngày.
    unreminded: lúc xoá, người dùng chọn xoá cả lời nhắc của các việc trong app Lời nhắc; khôi phục thì tạo lại */
export type TrashedNote = Note & { deletedAt: number; unreminded?: true };

/** Một lần họp đã xoá: các trường nhận ra sự kiện của ghi chú đã xoá (calendar/match.ts), không có nội dung ghi chú */
export type CalDeleted = Pick<Note, 'id' | 'date' | 'start' | 'series' | 'occurrence'>;

export interface RecordingSettings {
  micId: string; source: string; quality: string; noise: boolean; echo: boolean; agc: boolean;
  precheck: boolean; countdown: boolean; silenceMin: number; maxMin: number;
  consentAsk: boolean; consentText: string; keepDays: number; diarize: boolean; vocab: string; lastOk?: any;
  /** Tách người nói trên máy bằng sherpa-onnx sau khi ghi (transcript/diarize.ts), chỉ bản desktop; diarize là chọn người nói khi ghi */
  diarizeLocal: boolean;
  /** Tự chụp slide (#266): bắt đầu ghi thì hỏi cửa sổ cuộc họp. Mặc định tắt */
  autoShot: boolean;
  /** Dịch trực tiếp câu tiếng Anh, tiếng Nhật của "Người khác" sang tiếng Việt (#287, recording/live-translate.ts) */
  translate: boolean;
  /** Ngày (YYYY-MM-DD) gần nhất đã hiện tờ xin quyền âm thanh hệ thống (#284): mỗi ngày tối đa một lần */
  sysAskedOn?: string;
  [k: string]: any;
}
export interface PrivacySettings { cloudSpeech: 'ask' | 'always' | 'never'; persistAsked: boolean }
export interface AiSlot { provider: string; model: string; key: string; endpoint: string; [k: string]: any }
export interface AiSettings {
  stt: AiSlot;
  llm: AiSlot & { temperature?: number; prompt?: string; chat?: any };
  status: { stt: any; llm: any };
  profiles: Record<string, any>;
  pstatus: Record<string, any>;
}
/** Cách xử lý khi app họp bật micro hay cuộc họp trong lịch bắt đầu (#288) */
export type MeetChoice = 'ask' | 'always' | 'never';
/** on: Hỏi khi có cuộc họp. choices: theo tên app họp, hoặc 'calendar' (config/detect.ts); Hỏi thì không lưu.
    popup=false: hỏi bằng thông báo macOS thay cho thẻ nổi. lead: số phút nhắc trước, chỉ bản web dùng. */
export interface DetectSettings { on: boolean; choices: Record<string, 'always' | 'never'>; popup?: boolean; lead: number; micSwitch: boolean; dismissed?: { date: string; ids: string[] } }

/** Phím tắt toàn cục bắt đầu/dừng ghi (bản desktop). accelerator theo chuẩn của Electron; enabled=false thì không đăng ký phím nào */
export interface ShortcutSettings { enabled: boolean; accelerator: string }

/** Kiểu giấy ghi chú (#211): dotted = Dòng chấm (C, mặc định), ruled = Vở kẻ (A), grid = Giấy chấm (B), plain = Trơn */
export type NotePaper = 'dotted' | 'ruled' | 'grid' | 'plain';

export interface Settings {
  name: string; language: MeetLang | 'auto' | string;
  /** Ngôn ngữ giao diện (src/i18n). Thiếu (dữ liệu cũ) là English */
  uiLang?: 'en' | 'vi';
  /** Người dùng chưa tự chọn ngôn ngữ cuộc họp: đổi ngôn ngữ giao diện thì `language` đổi theo (core/locale.ts, #318).
      Thiếu là đã tự chọn, hoặc dữ liệu cũ không biết đã chọn hay chưa: giữ `language` */
  languageFollowsUi?: boolean;
  /** Ngôn ngữ của bộ dữ liệu mẫu tạo lúc cài (data/store fresh). Thiếu (dữ liệu cũ) là bộ tiếng Việt */
  sampleLang?: 'en' | 'vi';
  theme: 'system' | 'light' | 'dark' | string;
  /** Giấy của Ghi chú của tôi và Bản tóm tắt (#211). Thiếu (bản cài mới, dữ liệu 0.3.0) hay giá trị lạ là 'dotted': đọc qua notePaper() */
  notePaper?: NotePaper | string;
  defaultTemplate: string; autoEnhance: boolean; autoV2?: boolean; onboarded: boolean;
  /** Thông báo hệ thống khi xử lý nền xong hay lỗi lúc cửa sổ ẩn (bản desktop, #76). Thiếu là bật */
  notifyDone?: boolean;
  calendars: Record<string, boolean>;
  /** Các lần họp trong lịch mà người dùng đã xoá ghi chú (#307): đồng bộ không tạo lại. Chỉ giữ các ngày trong khung đồng bộ */
  calDeleted?: CalDeleted[];
  /** Việc cần làm sang Lời nhắc của macOS (#156), của riêng máy này. list: id danh sách, rỗng là "Tawny"; since: lúc bật, bản tóm tắt
      cũ hơn không tự gửi; del: khoá các lời nhắc chờ xoá */
  reminders?: { on: boolean; list: string; since: number; del: string[] };
  /** Bản Markdown của ghi chú trong thư mục (#165, bản desktop): thư mục đã chọn; thiếu là tắt */
  mdFolder?: { dir: string };
  /** Mẫu đã nhớ cho cuộc họp lặp (#159): tiêu đề đã chuẩn hoá (docs/templates.ts titleKey) → id mẫu */
  tplRecurring?: Record<string, string>;
  mic?: string; systemAudio?: boolean;
  recording?: RecordingSettings;
  privacy?: PrivacySettings;
  ai?: AiSettings;
  detect?: DetectSettings;
  shortcut?: ShortcutSettings;
  /** Bề rộng (px) của Ghi chú của tôi trên màn đang ghi (#329, recording/live-stage.ts). Thiếu là 340 */
  recNotesW?: number;
  /** Đã thấy dòng gợi ý sửa bản tóm tắt (#186): từ lần sau không hiện */
  enhHintSeen?: boolean;
  /** Người dùng đã qua màn chào (ob-finish): dải dữ liệu mẫu, nhãn Mẫu. Chỉ tạo ở ob-finish, nên dữ liệu cũ không có.
      done: lần đầu ghi âm, tóm tắt, mở Việc cần làm trên ghi chú tự tạo (lần tóm tắt đầu có thông báo chúc mừng). */
  firstRun?: {
    /** Thẻ Bắt đầu 3 bước (bỏ ở #190): dữ liệu cũ còn hai trường này, không còn đọc */
    dismissed?: boolean;
    done: { record?: boolean; summary?: boolean; tasks?: boolean };
    celebrated?: boolean;
    /** Kết quả hai bước thiết lập ở onboarding (#65); thiếu ở dữ liệu cũ (coi như không bỏ qua bước nào) */
    setup?: { mic: 'ok' | 'skipped'; ai: 'ok' | 'skipped' };
  };
  [k: string]: any;
}

/** Nội dung lưu ở localStorage khoá `tawny-v1`. schemaVersion: xem DATA_VERSION trong data/migrate.ts, thiếu là v0. */
/** ask: lịch sử Hỏi nhiều cuộc họp theo phạm vi (screens/ask.ts, #64); thiếu là chưa hỏi gì */
/** trash: ghi chú trong thùng rác, danh sách riêng (thiếu: chưa xoá ghi chú nào). Đọc qua data/trash.ts */
export interface AppState { notes: Note[]; trash?: TrashedNote[]; folders: Folder[]; templates: Template[]; settings: Settings; schemaVersion?: number; ask?: Record<string, any[]> }
