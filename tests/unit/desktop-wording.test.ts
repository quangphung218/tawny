import { mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { replaceState } from '../../src/core/state';
import { fresh } from '../../src/data/store';
import { closeModal } from '../../src/overlays/modal';
import { browserGuide } from '../../src/recording/devices';
import { micProblemModal, permExplainModal } from '../../src/recording/errors';
import { WHISPER_CMD, whisperHelpHtml } from '../../src/transcript/whisper';

/* Bản desktop (có window.cuNot) không nói tới trình duyệt, index.html hay CORS; bản web giữ nguyên chữ của prototype. */
const BUNDLED = 'http://127.0.0.1:51234';
function desktop(whisper: { endpoint: string } | null = { endpoint: BUNDLED }) {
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
    expect(h).toContain('~/Library/Application Support/Cú Nốt/logs/whisper-server.log');
    expect(h).toContain(`${BUNDLED}/inference`);
  });
  it('desktop không đóng gói whisper.cpp: không bảo mở lại app, vẫn không nhắc CORS hay lệnh build', () => {
    delete (window as any).cuNot; desktop(null);
    const h = whisperHelpHtml('Không gọi được server.');
    expect(h).not.toMatch(WEB_ONLY);
    expect(h).not.toContain(WHISPER_CMD);
    expect(h).not.toContain('đi kèm app');
  });
});

describe('bản web giữ nguyên chữ cũ', () => {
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
