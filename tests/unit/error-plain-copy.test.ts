import { mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { chatErrorHtml } from '../../src/ai/chat';
import { llmErrorHtml } from '../../src/ai/providers';
import { aiCfg } from '../../src/config/ai';
import { replaceState } from '../../src/core/state';
import { fresh } from '../../src/data/store';
import { setLocale } from '../../src/i18n';
import { WHISPER_CMD, whisperHelpHtml } from '../../src/transcript/whisper';

/* #191: lỗi "không gọi được model" nói bằng lời người dùng. Câu hiện ra không có URL, cổng hay đường dẫn API;
   địa chỉ thật nằm trong phần Chi tiết thu gọn (<details>). */
const URLISH = /https?:\/\/|localhost|127\.0\.0\.1|:\d{2,5}\b|\/v1|\/api/;
/** Chữ người dùng thấy khi chưa mở Chi tiết: bỏ mọi <details> */
function shown(html: string) { const d = document.createElement('div'); d.innerHTML = html; d.querySelectorAll('details').forEach(x => x.remove()); return d.textContent || ''; }
function details(html: string) { const d = document.createElement('div'); d.innerHTML = html; return d.querySelector('details.err-details'); }

beforeEach(() => { replaceState(fresh()); mountApp(); });
afterEach(() => { setLocale('en'); });

const CASES: [string, () => void, RegExp, RegExp][] = [
  ['Ollama trên máy', () => {}, /Ollama isn't running\./, /Ollama chưa chạy\./],
  ['LM Studio trên máy', () => { const c = aiCfg().llm; c.provider = 'oai-local'; c.endpoint = 'http://localhost:1234/v1'; }, /LM Studio isn't running\./, /LM Studio chưa chạy\./],
  ['Ollama ở máy khác', () => { aiCfg().llm.endpoint = 'http://10.0.0.5:11434'; }, /Couldn't connect to Ollama\./, /Chưa kết nối được Ollama\./],
];

describe.each(CASES)('%s', (_name, setup, en, vi) => {
  beforeEach(setup);

  it('Hỏi đáp: một câu dễ hiểu, link Mở Cài đặt › Model AI, địa chỉ trong Chi tiết', () => {
    for (const [loc, want, link] of [['en', en, 'Open Settings › AI models'], ['vi', vi, 'Mở Cài đặt › Model AI']] as const) {
      setLocale(loc);
      const h = chatErrorHtml({ kind: 'net' });
      expect(shown(h)).toMatch(want);
      expect(shown(h)).not.toMatch(URLISH);
      expect(shown(h)).toContain(link);
      const det = details(h)!;
      expect(det).not.toBeNull();
      expect(det.hasAttribute('open')).toBe(false);
      expect(det.querySelector('code')!.textContent).toBe(aiCfg().llm.endpoint.replace(/\/+$/, ''));
    }
  });

  it('hộp lỗi tóm tắt: câu dễ hiểu trước, địa chỉ trong Chi tiết', () => {
    for (const [loc, want] of [['en', en], ['vi', vi]] as const) {
      setLocale(loc);
      const h = llmErrorHtml({});
      expect(shown(h)).toMatch(want);
      expect(shown(h)).not.toMatch(URLISH);
      expect(details(h)!.textContent).toContain(aiCfg().llm.endpoint.replace(/\/+$/, ''));
    }
  });
});

it('lỗi đã phân loại (HTTP, ngữ cảnh) không có phần Chi tiết', () => {
  expect(details(chatErrorHtml({ kind: 'http', status: 500 }))).toBeNull();
  expect(details(chatErrorHtml({ kind: 'ctx', max: 4096 }))).toBeNull();
});

/* #191: hộp lỗi whisper.cpp. Câu hiện ra không nói cổng, lệnh hay địa chỉ /inference; phần Chi tiết giữ đủ như trước. */
describe('whisperHelpHtml', () => {
  const BUNDLED = 'http://127.0.0.1:51234';
  const desktop = (whisper: { endpoint: string; log?: string } | null) => { (window as any).tawny = { platform: 'darwin', askMicrophone: async () => true, whisper }; };
  afterEach(() => { delete (window as any).tawny; });
  const reason = 'REASON-TEXT';

  it.each([
    ['web', () => {}, /Couldn’t connect to whisper\.cpp\. Start the server, then click Try again\./, true, false],
    ['desktop, whisper.cpp đi kèm app', () => desktop({ endpoint: BUNDLED, log: '/x/whisper-server.log' }), /Tawny couldn’t start transcription\. Click Try again\./, false, true],
    ['desktop, server tự chạy', () => desktop(null), /Couldn’t connect to whisper\.cpp\./, false, false],
  ] as const)('%s: một câu dễ hiểu, lý do và các bước trong Chi tiết đang đóng', (_n, setup, want, web, bundled) => {
    setup();
    const h = whisperHelpHtml(reason);
    expect(shown(h)).toMatch(want);
    expect(shown(h)).not.toMatch(URLISH);
    expect(shown(h)).not.toContain(WHISPER_CMD);
    expect(shown(h)).not.toContain('--port');
    expect(shown(h)).not.toContain(reason);
    const det = details(h)!;
    expect(det.hasAttribute('open')).toBe(false);
    expect(det.textContent).toContain(reason);
    // Server đóng gói chỉ còn bước Mở lại Tawny (#281: không có dòng địa chỉ)
    expect(det.querySelectorAll('.w-help > li').length).toBe(web ? 3 : bundled ? 1 : 2);
  });

  it('bản tiếng Việt', () => {
    setLocale('vi'); desktop({ endpoint: BUNDLED });
    expect(shown(whisperHelpHtml(reason))).toBe('Tawny chưa chạy được phần chép lời. Bấm Thử lại. Nếu vẫn lỗi, thoát hẳn Tawny (⌘Q) rồi mở lại.');
    delete (window as any).tawny;
    expect(shown(whisperHelpHtml(reason))).toBe('Chưa kết nối được whisper.cpp. Mở server rồi bấm Thử lại.');
  });

  it('#208 server tự chạy ở máy khác: câu khác server trên máy (#222: không lặp "trên máy này")', () => {
    desktop(null); aiCfg().stt.endpoint = 'http://192.168.1.20:8080';
    expect(shown(whisperHelpHtml(reason))).toBe('Couldn’t connect to the whisper.cpp server. Check that the computer running it is on, then click Try again.');
    aiCfg().stt.endpoint = 'http://127.0.0.1:8080';
    expect(shown(whisperHelpHtml(reason))).toBe('Couldn’t connect to whisper.cpp. Start the server, then click Try again.');
  });

  it('lỗi server: mã lỗi và nội dung trả về nằm trong Chi tiết', () => {
    const h = whisperHelpHtml(reason, 'PLAIN', '<p>Error <strong>500</strong></p><pre class="w-err">boom</pre>');
    expect(shown(h)).toBe('PLAIN');
    expect(details(h)!.querySelector('pre.w-err')!.textContent).toBe('boom');
  });
});
