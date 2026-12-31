import { mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { replaceState } from '../../src/core/state';
import { fresh } from '../../src/data/store';
import { closeModal } from '../../src/overlays/modal';
import { browserGuide } from '../../src/recording/devices';
import { micProblemModal, permExplainModal } from '../../src/recording/errors';
import { WHISPER_CMD, whisperHelpHtml } from '../../src/transcript/whisper';
import { clearAudioAllText, deleteAudioText } from '../../src/events/click';
import { audioMissingText } from '../../src/screens/editor';
import { renderSettings } from '../../src/screens/settings';
import { recoverFailText } from '../../src/recording/recovery';
import { importFailText } from '../../src/transcript/import';
import { state } from '../../src/core/state';
import { precheckModal } from '../../src/recording/precheck';
import { renderAI } from '../../src/screens/ai';
import { aiCfg } from '../../src/config/ai';
import { desktopStt } from '../../src/config/platform';
import { setLocale, type Locale } from '../../src/i18n';
import { en } from '../../src/i18n/en';
import { vi as viDict } from '../../src/i18n/vi';
import { en as mainEn } from '../../electron/i18n/en';
import { vi as mainVi } from '../../electron/i18n/vi';

/* Bản desktop (có window.tawny) không nói tới trình duyệt, index.html hay CORS; bản web giữ nguyên chữ của prototype.
   Chữ nằm trong từ điển src/i18n/{en,vi} và electron/i18n/{en,vi}: luật áp cho cả hai ngôn ngữ.
   Bản desktop kiểm ở cả en và vi (chữ tiếng Việt là câu chữ đã duyệt); bản web kiểm ở en. */
const BUNDLED = 'http://127.0.0.1:51234';
// Đường dẫn do tiến trình chính báo (app.getPath('userData'), có thể là TAWNY_USER_DATA), hộp lỗi không được viết cứng theo tên app
const LOG = '/Users/test/tawny-data-rieng/logs/whisper-server.log';
function desktop(whisper: { endpoint: string; log?: string } | null = { endpoint: BUNDLED, log: LOG }) {
  (window as any).tawny = { platform: 'darwin', askMicrophone: async () => true, whisper };
}
const WEB_ONLY = /trình duyệt|browser|index\.html|Chrome|CORS/i;
const KINDS = ['unsupported', 'denied', 'nomic', 'busy', 'insecure'];
const modalText = () => document.querySelector('#modal-root .modal')!.textContent || '';

/* Chữ mong đợi của bản desktop theo ngôn ngữ (lấy nguyên văn từ từ điển) */
const DESK: Record<Locale, {
  guide: string; whereFileGone: string; macAsks: string; privacyMic: string;
  reopen: string; quit: string; logAt: string; bundled: string;
  onThisMachine: string; deleteAudio: string; clearAll: string; audioMissing: string; recoverFail: string; importFail: string;
  micSystem: string; micSystemSub: string; micSystemOff: string;
  webPackNote: string; sourceHint: string; sourceMicSystem: string; sysAudioRow: string; permsNote: string;
}> = {
  en: {
    guide: 'Open System Settings › Privacy & Security › Microphone, turn on Tawny, then reopen the app.',
    whereFileGone: 'Files are stored only on this computer.',
    macAsks: 'macOS will ask',
    privacyMic: 'Privacy & Security › Microphone',
    reopen: 'The whisper.cpp bundled with the app isn’t running. Quit Tawny completely (⌘Q) and open it again.',
    quit: 'Quit Tawny completely (⌘Q) and open it again.',
    logAt: `Log: <code>${LOG}</code>.`,
    bundled: 'bundled with the app',
    onThisMachine: 'on this Mac',
    deleteAudio: 'The recording file of “Họp nhóm” will be deleted. The transcript and notes stay. This can’t be undone.',
    clearAll: 'All recording files will be deleted. Transcripts and notes stay. This can’t be undone.',
    audioMissing: 'Recording not found.',
    recoverFail: 'Couldn’t save it back to Tawny. Downloading the file to your computer. Tawny keeps the recording and asks again next time.',
    importFail: 'Couldn’t save the file in Tawny. Storage may be full.',
    micSystem: 'Microphone and system audio',
    micSystemSub: 'Also captures Zoom, Meet, Teams…',
    micSystemOff: 'Not supported on Linux yet',
    webPackNote: 'As a desktop app',
    sourceHint: 'Select Microphone only for in-person meetings without a meeting app.',
    sourceMicSystem: 'Microphone and system audio',
    sysAudioRow: 'System audioThe other people in the meeting',
    permsNote: 'macOS asks for microphone access once. Change it in System Settings › Privacy & Security.',
  },
  vi: {
    guide: 'Mở Cài đặt hệ thống › Quyền riêng tư và bảo mật › Micro, bật Tawny rồi mở lại app.',
    whereFileGone: 'File chỉ lưu trên máy này.',
    macAsks: 'macOS sẽ hỏi',
    privacyMic: 'Quyền riêng tư và bảo mật › Micro',
    reopen: 'whisper.cpp đi kèm app chưa chạy. Thoát hẳn Tawny (⌘Q) rồi mở lại.',
    quit: 'Thoát hẳn Tawny (⌘Q) rồi mở lại.',
    logAt: `Log ở <code>${LOG}</code>.`,
    bundled: 'đi kèm app',
    onThisMachine: 'trên máy này',
    deleteAudio: 'File ghi âm của “Họp nhóm” sẽ bị xoá. Lời thoại và ghi chú vẫn giữ nguyên. Không thể hoàn tác.',
    clearAll: 'Toàn bộ file ghi âm sẽ bị xoá. Lời thoại và ghi chú vẫn giữ nguyên. Không thể hoàn tác.',
    audioMissing: 'Không tìm thấy file ghi âm.',
    recoverFail: 'Không lưu lại được vào Tawny. Mình đang tải file về máy. Bản ghi vẫn còn trong Tawny, lần sau mình hỏi lại.',
    importFail: 'Không lưu được file vào Tawny, có thể bộ nhớ đã đầy.',
    micSystem: 'Micro và âm thanh máy',
    micSystemSub: 'Thu thêm tiếng từ Zoom, Meet, Teams…',
    micSystemOff: 'Chưa hỗ trợ trên Linux',
    webPackNote: 'Khi đóng gói thành app desktop',
    sourceHint: 'Chọn Chỉ micro khi họp trực tiếp, không dùng app họp.',
    sourceMicSystem: 'Micro và âm thanh máy',
    sysAudioRow: 'Âm thanh máyGiọng người khác trong cuộc họp',
    permsNote: 'macOS hỏi quyền micro một lần. Đổi lại ở Cài đặt hệ thống › Quyền riêng tư và bảo mật.',
  },
};

beforeEach(() => { replaceState(fresh()); mountApp(); });
afterEach(() => { closeModal(true); delete (window as any).tawny; setLocale('en'); });

describe('từ điển: chữ chỉ dành cho bản desktop không nhắc trình duyệt', () => {
  /* Chuỗi chỉ hiện ở bản desktop: key có chữ desktop (…Desktop, guide.desktop), cả vùng desktop, và mọi chữ của tiến trình chính.
     Bỏ tham số {…} trước khi so: tham số có thể là tên app trình duyệt đang dùng micro, không bảo người dùng mở trình duyệt. */
  const desktopOnly = (dict: Record<string, Record<string, string>>) =>
    Object.entries(dict).flatMap(([area, keys]) => Object.entries(keys)
      .filter(([k]) => area === 'desktop' || /desktop/i.test(k))
      .map(([k, v]) => [`${area}.${k}`, v] as const));
  const strip = (s: string) => s.replace(/\{[^{}]*\}/g, '');

  it.each([['en', en], ['vi', viDict]] as const)('src/i18n/%s', (_l, dict) => {
    const rows = desktopOnly(dict as any);
    expect(rows.length).toBeGreaterThan(20);
    for (const [k, v] of rows) expect(strip(v), k).not.toMatch(WEB_ONLY);
  });
  it.each([['en', mainEn], ['vi', mainVi]] as const)('electron/i18n/%s', (_l, dict) => {
    for (const [k, v] of Object.entries(dict)) expect(strip(v), k).not.toMatch(WEB_ONLY);
  });
});

describe.each(['en', 'vi'] as const)('desktop (%s): chữ ghi âm và whisper.cpp không nhắm tới trình duyệt', locale => {
  const L = DESK[locale];
  beforeEach(() => { setLocale(locale); desktop(); });

  it('browserGuide chỉ đường tới Cài đặt hệ thống của macOS', () => {
    expect(browserGuide()).toBe(L.guide);
  });
  it('hộp giải thích quyền micro: macOS sẽ hỏi; bỏ dòng "file chỉ lưu trên máy" (#222)', () => {
    permExplainModal('n1');
    const t = modalText();
    expect(t).not.toMatch(WEB_ONLY);
    expect(t).not.toContain(L.whereFileGone);
    expect(document.querySelectorAll('#modal-root .perm-list li')).toHaveLength(2);
    expect(t).toContain(L.macAsks);
  });
  it('mọi hộp lỗi micro', () => {
    for (const k of KINDS) { micProblemModal(k, 'n1'); expect(modalText(), k).not.toMatch(WEB_ONLY); }
    micProblemModal('denied', 'n1');
    expect(modalText()).toContain(L.privacyMic);
  });
  it('whisper.cpp lỗi: bảo mở lại app, không có đường dẫn log, địa chỉ server hay lệnh build', () => {
    const h = whisperHelpHtml('Couldn\'t reach the server.');
    expect(h).not.toMatch(WEB_ONLY);
    expect(h).not.toContain(WHISPER_CMD);
    expect(h).toContain(L.reopen);
    // #281: không hiện đường dẫn log và địa chỉ của server đóng gói
    expect(h).not.toContain(L.logAt);
    expect(h).not.toContain(LOG);
    expect(h).not.toMatch(/Tawny\/logs/);
    expect(h).not.toContain(BUNDLED);
  });
  it('whisper.cpp lỗi, tiến trình chính không báo đường dẫn log: không bịa đường dẫn', () => {
    delete (window as any).tawny; desktop({ endpoint: BUNDLED });
    const h = whisperHelpHtml('Couldn\'t reach the server.');
    expect(h).toContain(L.quit);
    expect(h).not.toContain(L.logAt.split('<code>')[0] + '<code>');
  });
  it('desktop không đóng gói whisper.cpp: không bảo mở lại app, vẫn không nhắc CORS hay lệnh build', () => {
    delete (window as any).tawny; desktop(null);
    const h = whisperHelpHtml('Couldn\'t reach the server.');
    expect(h).not.toMatch(WEB_ONLY);
    expect(h).not.toContain(WHISPER_CMD);
    expect(h).not.toContain(L.bundled);
  });
});

/* Một ghi chú có file ghi âm để màn Ghi âm vẽ danh sách và dòng File ghi âm có dung lượng */
const withAudio = () => { state.notes[0].audio = { id: 'a1', mime: 'audio/webm', size: 2048, duration: 30, createdAt: Date.now() }; };
const settingsData = () => { const d = document.createElement('div'); d.innerHTML = renderSettings(); return d.querySelector('#s-data')!.textContent || ''; };
const storageTexts = () => [deleteAudioText('Họp nhóm'), clearAudioAllText(), audioMissingText(), recoverFailText(), importFailText()];

describe.each(['en', 'vi'] as const)('desktop (%s): chữ lưu trữ file ghi âm không nhắc trình duyệt', locale => {
  const L = DESK[locale];
  beforeEach(() => { setLocale(locale); desktop(); withAudio(); });

  it('Cài đặt › Dữ liệu: dòng file ghi âm không nhắc "trên máy này" (#222)', () => {
    const t = settingsData();
    expect(t).not.toMatch(WEB_ONLY);
    expect(t).not.toContain(L.onThisMachine);
  });
  it('hộp xoá file, mất file, lỗi khôi phục và tải lên', () => {
    for (const t of storageTexts()) expect(t).not.toMatch(WEB_ONLY);
    expect(deleteAudioText('Họp nhóm')).toBe(L.deleteAudio);
    expect(clearAudioAllText()).toBe(L.clearAll);
    expect(audioMissingText()).toBe(L.audioMissing);
    expect(recoverFailText()).toBe(L.recoverFail);
    expect(importFailText()).toBe(L.importFail);
  });
});

describe('bản web giữ nguyên chữ lưu trữ cũ', () => {
  beforeEach(withAudio);

  it('Cài đặt › Dữ liệu', () => {
    expect(settingsData()).toContain('in the browser');
  });
  it('hộp xoá file, mất file, lỗi khôi phục và tải lên', () => {
    expect(deleteAudioText('Họp nhóm')).toBe('The recording file of “Họp nhóm” will be deleted from the browser. The transcript and notes stay. This can’t be undone.');
    expect(clearAudioAllText()).toBe('All recording files in the browser will be deleted. Transcripts and notes stay. This can’t be undone.');
    expect(audioMissingText()).toBe('Recording not found in this browser (site data may have been cleared).');
    expect(recoverFailText()).toBe('Couldn’t save it back to the browser. Downloading the file to your computer. Tawny keeps the recording and asks again next time.');
    expect(importFailText()).toBe('Couldn’t save the file in the browser. Storage may be full.');
  });
});

/* Kiểm tra trước khi ghi, Model AI và Cài đặt: chữ về nguồn thu, model chạy thật và quyền của app */
const NO_BROWSER = /trình duyệt|bản web|browser|on the web|Chrome/i;
const precheckText = () => { precheckModal(state.notes[0], null); return modalText(); };
const settingsText = () => { const d = document.createElement('div'); d.innerHTML = renderSettings(); return d.textContent || ''; };
const withDisplayMedia = () => Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getDisplayMedia: async () => null, enumerateDevices: async () => [] } });

describe.each(['en', 'vi'] as const)('desktop (%s): kiểm tra trước khi ghi, Model AI và Cài đặt không nhắc trình duyệt', locale => {
  const L = DESK[locale];
  // App desktop đổi Nhận dạng của trình duyệt sang whisper.cpp lúc khởi động (desktopStt)
  beforeEach(() => { setLocale(locale); desktop(); desktopStt(aiCfg(), true); });
  afterEach(() => { delete (navigator as any).mediaDevices; });

  it('hộp kiểm tra trước khi ghi: máy có âm thanh hệ thống', () => {
    withDisplayMedia();
    const t = precheckText();
    expect(t).not.toMatch(NO_BROWSER);
    expect(t).toContain(L.micSystem);
    expect(t).toContain(L.micSystemSub);
  });
  it('hộp kiểm tra trước khi ghi: chưa có getDisplayMedia', () => {
    const t = precheckText();
    expect(t).not.toMatch(NO_BROWSER);
    expect(t).toContain(L.micSystemOff);
  });
  it('Model AI', () => {
    // #189: câu giải thích "Chạy thật: …" đầu trang bỏ; dữ liệu rời máy ghi ở dòng Tóm tắt (llmDataNote)
    expect(renderAI()).not.toMatch(NO_BROWSER);
  });
  it('Cài đặt: Nguồn thu và Quyền của app', () => {
    const t = settingsText();
    expect(t).not.toMatch(NO_BROWSER);
    expect(t).not.toContain(L.webPackNote);
    expect(t).toContain(L.sourceHint);
    expect(t).toContain(L.sourceMicSystem);
    expect(t).toContain(L.sysAudioRow);
    expect(t).toContain(L.permsNote);
  });
});

describe('bản web giữ nguyên chữ cũ', () => {
  it('hộp kiểm tra trước khi ghi', () => {
    expect(precheckText()).toContain('This browser doesn’t support it');
    withDisplayMedia();
    try { expect(precheckText()).toContain('Mic and tab audioMeet, Zoom, Teams on the web. Needs Chrome or Edge'); }
    finally { delete (navigator as any).mediaDevices; }
  });
  it('Cài đặt: Nguồn thu và Quyền của app', () => {
    const t = settingsText();
    expect(t).toContain('Microphone and tab audio');
    expect(t).toContain('Tab and audio sharingCapture sound from Meet and Zoom on the web');
    expect(t).toContain('As a desktop app, macOS and Windows will also ask once for system microphone access.');
  });
  it('browserGuide theo trình duyệt', () => {
    expect(browserGuide()).toMatch(/browser|Chrome|Firefox|Safari|Edge/);
  });
  it('hộp giải thích quyền micro', () => {
    permExplainModal('n1');
    const t = modalText();
    expect(t).toContain('Files are stored only in this browser on this computer.');
    expect(t).toContain('You can turn off access anytime in your browser settings.');
    expect(t).toContain('Next, your browser will ask. Choose Allow.');
  });
  it('hộp lỗi micro', () => {
    micProblemModal('unsupported', 'n1');
    expect(modalText()).toContain('This browser can’t record audio');
    micProblemModal('insecure', 'n1');
    expect(modalText()).toContain('Browsers only allow recording over https or from a file opened directly. Open index.html in Chrome.');
    micProblemModal('denied', 'n1');
    expect(modalText()).toContain(browserGuide() + ' If you’re viewing this in a preview pane, open index.html directly in Chrome.');
  });
  it('whisper.cpp lỗi: lệnh chạy server và nhắc CORS', () => {
    const h = whisperHelpHtml('Couldn\'t reach the server.');
    expect(h).toContain('Run the whisper.cpp server on this computer');
    expect(h).toContain('./build/bin/whisper-server');
    expect(h).toContain('The browser may be blocking it because of CORS. Use the desktop app or open the app via localhost.');
  });
});
