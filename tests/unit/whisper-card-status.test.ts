import { mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { corsHelp, endpointHint } from '../../src/ai/providers';
import { aiCfg } from '../../src/config/ai';
import { replaceState, ui } from '../../src/core/state';
import { fresh } from '../../src/data/store';
import { models, setList } from '../../src/desktop/model-status';
import type { WModelsList } from '../../src/platform/bridge';
import { resetSecretsForTest } from '../../src/platform/secrets';
import { setLocale, t } from '../../src/i18n';
import { renderAI } from '../../src/screens/ai';

/* #226: thẻ whisper.cpp ở Model AI. whisper-server có sẵn chạy theo nhu cầu (#88) và tắt khi rảnh, nên "chưa chạy" không phải lỗi:
   - có binary (bridge().whisper) và có model: nhãn "Sẵn sàng", không chờ lần chép lời đầu;
   - gợi ý dưới ô địa chỉ là câu trung tính; câu "thoát hẳn Tawny rồi mở lại" chỉ đi kèm lỗi thật (Kết nối không gọi được server). */
const BUNDLED = 'http://127.0.0.1:51234/s3cr3t';
const OWN = 'http://127.0.0.1:9000';
const QUIT = /Quit Tawny|Thoát hẳn Tawny/;
const list = (ready: boolean): WModelsList => ({ models: [], bundled: null, free: null, dir: '/tmp/m', ready });

function desktop(whisper: { endpoint: string } | null = { endpoint: BUNDLED }) {
  const secrets = { available: () => true, has: () => ({ has: false, hint: '' }), set: () => true, delete: () => {} };
  // list() không trả lời: models.list chỉ đổi khi test gọi setList
  const whisperModels = { list: () => new Promise(() => {}), onProgress: () => {} };
  (window as any).tawny = { platform: 'darwin', askMicrophone: async () => true, whisper, secrets, whisperModels };
  resetSecretsForTest();
}
/** Vẽ màn Model AI vào trang (để onModels vá được nhãn) và trả nhãn trạng thái của thẻ chép lời */
function paint() { document.querySelector('#app-test')?.remove(); document.body.insertAdjacentHTML('beforeend', `<div id="app-test">${renderAI()}</div>`); }
const badge = () => document.querySelector('#ai-stt-status')!.textContent!.trim();
const sttCard = () => document.querySelector('#ai-stt-title')!.closest('section')!.textContent!;
const hint = () => document.querySelector('#ai-stt-endpoint')!.parentElement!.querySelector('.hint')!.textContent!;

beforeEach(() => {
  replaceState(fresh()); mountApp(); setLocale('en');
  aiCfg().stt.provider = 'local-stt'; models.list = null;
});
afterEach(() => { delete (window as any).tawny; resetSecretsForTest(); ui.aiDraft = undefined; models.list = null; setLocale('en'); document.querySelector('#app-test')?.remove(); });

describe('#226 thẻ whisper.cpp: trạng thái và gợi ý', () => {
  it('có binary + có model: "Ready", gợi ý trung tính, không bảo thoát app', () => {
    desktop(); setList(list(true)); paint();
    expect(badge()).toBe('Ready');
    expect(hint()).toBe('whisper.cpp starts when you record or upload a file.');
    expect(sttCard()).not.toMatch(QUIT);
    setLocale('vi'); paint();
    expect(badge()).toBe('Sẵn sàng');
    expect(hint()).toBe('whisper.cpp tự chạy khi bạn ghi âm hay tải file lên.');
    expect(sttCard()).not.toMatch(/Chưa kết nối|Thoát hẳn/);
  });

  it('#228: sự kiện model lặp lại cùng giá trị không thay node trong vùng aria-live', () => {
    desktop(); setList(list(true)); paint(); setList(list(true));
    const first = document.querySelector('#ai-stt-status')!.firstElementChild;
    setList(list(true)); setList(list(true));
    expect(document.querySelector('#ai-stt-status')!.firstElementChild).toBe(first);
  });

  it('có binary, chưa có model: vẫn "Not connected", gợi ý vẫn trung tính', () => {
    desktop(); setList(list(false)); paint();
    expect(badge()).toBe('Not connected');
    expect(hint()).toBe('whisper.cpp starts when you record or upload a file.');
  });

  it('chưa đọc xong danh sách model: "Not connected"; đọc xong thì chỉ vá nhãn thành "Ready", chữ đang gõ còn nguyên', () => {
    desktop(); paint();
    expect(badge()).toBe('Not connected');
    const input = document.querySelector<HTMLInputElement>('#ai-stt-endpoint')!;
    input.value = 'http://127.0.0.1:91';
    setList(list(true));
    expect(badge()).toBe('Ready');
    expect(document.querySelector<HTMLInputElement>('#ai-stt-endpoint')).toBe(input);
    expect(input.value).toBe('http://127.0.0.1:91');
    // Xoá model đang dùng: nhãn về lại
    setList(list(false));
    expect(badge()).toBe('Not connected');
  });

  it('khởi động lỗi thật (Kết nối không gọi được server): nhãn Lỗi, hộp lỗi có câu thoát hẳn Tawny rồi mở lại', () => {
    desktop(); setList(list(true));
    aiCfg().pstatus['local-stt'] = { ok: false, error: t('ai.err.cantReach', { url: '127.0.0.1:51234' }) + ' ' + corsHelp('local-stt') };
    paint();
    expect(badge()).toBe('Error');
    expect(document.querySelector('#app-test [role="alert"]')!.textContent).toContain('Quit Tawny (⌘Q) and open it again.');
    // Gợi ý dưới ô địa chỉ vẫn trung tính: câu thoát app chỉ nằm trong hộp lỗi
    expect(hint()).not.toMatch(QUIT);
  });

  it('server người dùng tự chạy (không phải bản có sẵn): không "Ready" dù có model, gợi ý nói về server tự chạy', () => {
    desktop(); setList(list(true));
    aiCfg().profiles['local-stt'] = { endpoint: OWN };
    paint();
    expect(badge()).toBe('Not connected');
    expect(hint()).toBe('Check the whisper.cpp server you run yourself: it must be running on this computer.');
    expect(hint()).not.toMatch(QUIT);
  });

  it('bản desktop không đóng gói whisper.cpp (không có binary): không "Ready"', () => {
    desktop(null); setList(list(true)); paint();
    expect(badge()).toBe('Not connected');
    expect(hint()).not.toMatch(QUIT);
  });
});

describe('#226 corsHelp và endpointHint', () => {
  it('lỗi với server có sẵn vẫn bảo thoát app; server tự chạy thì không', () => {
    desktop();
    expect(corsHelp('local-stt')).toContain('Quit Tawny (⌘Q) and open it again.');
    expect(corsHelp('local-stt', BUNDLED)).toContain('Quit Tawny (⌘Q) and open it again.');
    expect(corsHelp('local-stt', OWN)).not.toMatch(QUIT);
    expect(endpointHint('local-stt')).toBe('whisper.cpp starts when you record or upload a file.');
    expect(endpointHint('local-stt', OWN)).toBe(corsHelp('local-stt', OWN));
    expect(endpointHint('ollama')).toBe(corsHelp('ollama'));
  });
  it('bản web giữ gợi ý cũ (lệnh chạy server)', () => {
    expect(endpointHint('local-stt')).toBe(corsHelp('local-stt'));
    expect(endpointHint('local-stt')).toContain('whisper-server');
  });
});
