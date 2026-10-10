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
import { fileMissingText, renderRecordings } from '../../src/screens/recordings';
import { renderSettings } from '../../src/screens/settings';
import { recoverFailText } from '../../src/recording/recovery';
import { importFailText } from '../../src/transcript/import';
import { state } from '../../src/core/state';
import { precheckModal } from '../../src/recording/precheck';
import { renderAI } from '../../src/screens/ai';
import { aiCfg } from '../../src/config/ai';
import { desktopStt } from '../../src/config/platform';

/* Bản desktop (có window.cuNot) không nói tới trình duyệt, index.html hay CORS; bản web giữ nguyên chữ của prototype. */
const BUNDLED = 'http://127.0.0.1:51234';
// Đường dẫn do tiến trình chính báo (app.getPath('userData') theo name trong package.json), hộp lỗi không được viết cứng
const LOG = '/Users/test/Library/Application Support/hootnote/logs/whisper-server.log';
function desktop(whisper: { endpoint: string; log?: string } | null = { endpoint: BUNDLED, log: LOG }) {
  (window as any).cuNot = { platform: 'darwin', askMicrophone: async () => true, whisper };
}
const WEB_ONLY = /trình duyệt|index\.html|Chrome|CORS/i;
const KINDS = ['unsupported', 'denied', 'nomic', 'busy', 'insecure'];
const modalText = () => document.querySelector('#modal-root .modal')!.textContent || '';

beforeEach(() => { replaceState(fresh()); mountApp(); });
afterEach(() => { closeModal(true); delete (window as any).cuNot; });

describe('desktop: chữ ghi âm và whisper.cpp không nhắm tới trình duyệt', () => {
  beforeEach(() => desktop());

  it('browserGuide chỉ đường tới Cài đặt hệ thống của macOS', () => {
    expect(browserGuide()).toBe('Mở Cài đặt hệ thống › Quyền riêng tư và bảo mật › Micro, bật Cú Nốt rồi mở lại app.');
  });
  it('hộp giải thích quyền micro: file lưu trên máy, macOS sẽ hỏi', () => {
    permExplainModal('n1');
    const t = modalText();
    expect(t).not.toMatch(WEB_ONLY);
    expect(t).toContain('File chỉ lưu trên máy này.');
    expect(t).toContain('macOS sẽ hỏi');
  });
  it('mọi hộp lỗi micro', () => {
    for (const k of KINDS) { micProblemModal(k, 'n1'); expect(modalText(), k).not.toMatch(WEB_ONLY); }
    micProblemModal('denied', 'n1');
    expect(modalText()).toContain('Quyền riêng tư và bảo mật › Micro');
  });
  it('whisper.cpp lỗi: bảo mở lại app, chỉ chỗ log, không có lệnh build', () => {
    const h = whisperHelpHtml('Không gọi được server.');
    expect(h).not.toMatch(WEB_ONLY);
    expect(h).not.toContain(WHISPER_CMD);
    expect(h).toContain('whisper.cpp đi kèm app chưa chạy. Thoát hẳn Cú Nốt (⌘Q) rồi mở lại.');
    expect(h).toContain(`Log ở <code>${LOG}</code>.`);
    expect(h).not.toContain('Cú Nốt/logs');
    expect(h).toContain(`${BUNDLED}/inference`);
  });
  it('whisper.cpp lỗi, tiến trình chính không báo đường dẫn log: không bịa đường dẫn', () => {
    delete (window as any).cuNot; desktop({ endpoint: BUNDLED });
    const h = whisperHelpHtml('Không gọi được server.');
    expect(h).toContain('Thoát hẳn Cú Nốt (⌘Q) rồi mở lại.');
    expect(h).not.toContain('Log ở');
  });
  it('desktop không đóng gói whisper.cpp: không bảo mở lại app, vẫn không nhắc CORS hay lệnh build', () => {
    delete (window as any).cuNot; desktop(null);
    const h = whisperHelpHtml('Không gọi được server.');
    expect(h).not.toMatch(WEB_ONLY);
    expect(h).not.toContain(WHISPER_CMD);
    expect(h).not.toContain('đi kèm app');
  });
});

/* Một ghi chú có file ghi âm để màn Ghi âm vẽ danh sách và dòng File ghi âm có dung lượng */
const withAudio = () => { state.notes[0].audio = { id: 'a1', mime: 'audio/webm', size: 2048, duration: 30, createdAt: Date.now() }; };
const settingsData = () => { const d = document.createElement('div'); d.innerHTML = renderSettings(); return d.querySelector('#s-data')!.textContent || ''; };
const storageTexts = () => [deleteAudioText('Họp nhóm'), clearAudioAllText(), audioMissingText(), fileMissingText(), recoverFailText(), importFailText()];

describe('desktop: chữ lưu trữ file ghi âm không nhắc trình duyệt', () => {
  beforeEach(() => { desktop(); withAudio(); });

  it('Cài đặt › Dữ liệu: file ghi âm lưu trên máy này', () => {
    const t = settingsData();
    expect(t).not.toMatch(WEB_ONLY);
    expect(t).toContain('trên máy này');
  });
  it('màn Ghi âm', () => {
    expect(renderRecordings()).not.toMatch(WEB_ONLY);
  });
  it('hộp xoá file, mất file, lỗi khôi phục và tải lên', () => {
    for (const t of storageTexts()) expect(t).not.toMatch(WEB_ONLY);
    expect(deleteAudioText('Họp nhóm')).toBe('File ghi âm của “Họp nhóm” sẽ bị xoá khỏi máy này. Lời thoại và ghi chú vẫn giữ nguyên. Không thể hoàn tác.');
    expect(clearAudioAllText()).toBe('Toàn bộ file ghi âm trên máy này sẽ bị xoá. Lời thoại và ghi chú vẫn giữ nguyên. Không thể hoàn tác.');
    expect(audioMissingText()).toBe('Không tìm thấy file ghi âm trên máy này.');
    expect(fileMissingText()).toBe('Không tìm thấy file trên máy này.');
    expect(recoverFailText()).toBe('Không lưu lại được vào Cú Nốt. Mình đã tải file về máy.');
    expect(importFailText()).toBe('Không lưu được file vào Cú Nốt, có thể bộ nhớ đã đầy.');
  });
});

describe('bản web giữ nguyên chữ lưu trữ cũ', () => {
  beforeEach(withAudio);

  it('Cài đặt › Dữ liệu và màn Ghi âm', () => {
    expect(settingsData()).toContain('trong trình duyệt');
    expect(renderRecordings()).toContain('Lưu trong trình duyệt trên máy này');
  });
  it('hộp xoá file, mất file, lỗi khôi phục và tải lên', () => {
    expect(deleteAudioText('Họp nhóm')).toBe('File ghi âm của “Họp nhóm” sẽ bị xoá khỏi trình duyệt. Lời thoại và ghi chú vẫn giữ nguyên. Không thể hoàn tác.');
    expect(clearAudioAllText()).toBe('Toàn bộ file ghi âm trong trình duyệt sẽ bị xoá. Lời thoại và ghi chú vẫn giữ nguyên. Không thể hoàn tác.');
    expect(audioMissingText()).toBe('Không tìm thấy file ghi âm trong trình duyệt này (có thể đã bị xoá dữ liệu trang).');
    expect(fileMissingText()).toBe('Không tìm thấy file trong trình duyệt này.');
    expect(recoverFailText()).toBe('Không lưu lại được vào trình duyệt. Mình đã tải file về máy.');
    expect(importFailText()).toBe('Không lưu được file vào trình duyệt, có thể bộ nhớ đã đầy.');
  });
});

/* Kiểm tra trước khi ghi, Model AI và Cài đặt: chữ về nguồn thu, model chạy thật và quyền của app */
const NO_BROWSER = /trình duyệt|Chrome|bản web/i;
const precheckText = () => { precheckModal(state.notes[0], null); return modalText(); };
const settingsText = () => { const d = document.createElement('div'); d.innerHTML = renderSettings(); return d.textContent || ''; };
const withDisplayMedia = () => Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getDisplayMedia: async () => null, enumerateDevices: async () => [] } });

describe('desktop: kiểm tra trước khi ghi, Model AI và Cài đặt không nhắc trình duyệt', () => {
  // App desktop đổi Nhận dạng của trình duyệt sang whisper.cpp lúc khởi động (desktopStt)
  beforeEach(() => { desktop(); desktopStt(aiCfg(), true); });
  afterEach(() => { delete (navigator as any).mediaDevices; });

  it('hộp kiểm tra trước khi ghi: máy có âm thanh hệ thống', () => {
    withDisplayMedia();
    const t = precheckText();
    expect(t).not.toMatch(NO_BROWSER);
    expect(t).toContain('Micro và âm thanh của máy');
    expect(t).toContain('Thu thêm tiếng từ Zoom, Meet, Teams…');
  });
  it('hộp kiểm tra trước khi ghi: chưa có getDisplayMedia', () => {
    const t = precheckText();
    expect(t).not.toMatch(NO_BROWSER);
    expect(t).toContain('Chưa dùng được trên máy này');
  });
  it('Model AI', () => {
    const h = renderAI();
    expect(h).not.toMatch(NO_BROWSER);
    expect(h).toContain('Chạy thật: whisper.cpp đi kèm app, Ollama, LM Studio · OpenAI, Anthropic, Google: tóm tắt và hỏi đáp gọi thật, lời thoại và ghi chú gửi lên nhà cung cấp, tính phí theo tài khoản · Lời thoại qua OpenAI, Deepgram chưa nối, đang dùng kết quả mẫu.');
  });
  it('Cài đặt: Nguồn thu và Quyền của app', () => {
    const t = settingsText();
    expect(t).not.toMatch(NO_BROWSER);
    expect(t).not.toContain('Khi đóng gói thành app desktop');
    expect(t).toContain('Thêm tiếng từ app họp');
    expect(t).toContain('Micro và âm thanh của máy');
    expect(t).toContain('Âm thanh của máyThu tiếng từ app họp');
    expect(t).toContain('macOS hỏi quyền micro một lần. Đổi lại ở Cài đặt hệ thống › Quyền riêng tư và bảo mật.');
  });
});

describe('bản web giữ nguyên chữ cũ', () => {
  it('hộp kiểm tra trước khi ghi', () => {
    expect(precheckText()).toContain('Trình duyệt này chưa hỗ trợ');
    withDisplayMedia();
    try { expect(precheckText()).toContain('Micro và âm thanh tabMeet, Zoom, Teams bản web. Cần Chrome hoặc Edge'); }
    finally { delete (navigator as any).mediaDevices; }
  });
  it('Model AI', () => {
    expect(renderAI()).toContain('Chạy thật: Chrome, whisper.cpp, Ollama, LM Studio · OpenAI, Anthropic, Google: tóm tắt và hỏi đáp gọi thật ở bản desktop');
  });
  it('Cài đặt: Nguồn thu và Quyền của app', () => {
    const t = settingsText();
    expect(t).toContain('Thêm âm thanh tab cho họp online');
    expect(t).toContain('Chia sẻ tab và âm thanhThu tiếng từ Meet, Zoom bản web');
    expect(t).toContain('Khi đóng gói thành app desktop, macOS và Windows sẽ hỏi thêm quyền micro của hệ điều hành một lần.');
  });
  it('browserGuide theo trình duyệt', () => {
    expect(browserGuide()).toMatch(/trình duyệt|Chrome|Firefox|Safari|Edge/);
  });
  it('hộp giải thích quyền micro', () => {
    permExplainModal('n1');
    const t = modalText();
    expect(t).toContain('File chỉ lưu trong trình duyệt trên máy này.');
    expect(t).toContain('Bạn tắt quyền lúc nào cũng được trong cài đặt trình duyệt.');
    expect(t).toContain('Bước tiếp theo, trình duyệt sẽ hỏi. Hãy chọn Cho phép.');
  });
  it('hộp lỗi micro', () => {
    micProblemModal('unsupported', 'n1');
    expect(modalText()).toContain('Trình duyệt chưa hỗ trợ ghi âm');
    micProblemModal('insecure', 'n1');
    expect(modalText()).toContain('Trình duyệt chỉ cho ghi âm trên https hoặc file mở trực tiếp. Hãy mở index.html bằng Chrome.');
    micProblemModal('denied', 'n1');
    expect(modalText()).toContain(browserGuide() + ' Nếu đang xem trong khung preview, hãy mở file index.html trực tiếp bằng Chrome.');
  });
  it('whisper.cpp lỗi: lệnh chạy server và nhắc CORS', () => {
    const h = whisperHelpHtml('Không gọi được server.');
    expect(h).toContain('Chạy whisper.cpp server trên máy');
    expect(h).toContain('./build/bin/whisper-server');
    expect(h).toContain('Trình duyệt có thể đang chặn vì CORS. Chạy app bằng bản desktop hoặc mở qua localhost.');
  });
});
