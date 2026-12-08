import { mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { aiCfg } from '../../src/config/ai';
import { defaultAI } from '../../src/config/defaults';
import { bundledWhisper, desktopStt, isDefaultWhisper, isDesktop, LEGACY_WHISPER_ENDPOINT, WEB_WHISPER_ENDPOINT, whisperEndpoint } from '../../src/config/platform';
import { replaceState, state } from '../../src/core/state';
import { fresh } from '../../src/data/store';
import { renderAI } from '../../src/screens/ai';
import { renderSettings } from '../../src/screens/settings';
import { usesWhisper, whisperURL } from '../../src/transcript/whisper';

/* Chọn cách tạo lời thoại theo nền tảng: bản desktop dùng whisper-server đóng gói (electron/whisper.ts), bản web như prototype. */
const BUNDLED = 'http://127.0.0.1:51234';
function desktop(whisper: { endpoint: string } | null = { endpoint: BUNDLED }) {
  (window as any).tawny = { platform: 'darwin', askMicrophone: async () => true, whisper };
}

beforeEach(() => { replaceState(fresh()); mountApp(); });
afterEach(() => { delete (window as any).tawny; });

describe('config/platform: địa chỉ whisper.cpp', () => {
  it('chưa tự đổi địa chỉ (trống, mặc định của bản web, chính địa chỉ đóng gói) thì gọi server đóng gói', () => {
    for (const e of ['', '  ', WEB_WHISPER_ENDPOINT, WEB_WHISPER_ENDPOINT + '/', BUNDLED]) {
      expect(isDefaultWhisper(e, BUNDLED)).toBe(true);
      expect(whisperEndpoint(e, BUNDLED)).toBe(BUNDLED);
    }
  });
  it('địa chỉ đóng gói có đường dẫn bí mật của lần mở app trước (#77) vẫn coi là mặc định, gọi server đóng gói lần này', () => {
    const now = 'http://127.0.0.1:17821/' + 'a'.repeat(32);
    for (const old of ['http://127.0.0.1:17821/' + '0123456789abcdef'.repeat(2), 'http://127.0.0.1:40001/' + 'f'.repeat(32) + '/']) {
      expect(isDefaultWhisper(old, now)).toBe(true);
      expect(whisperEndpoint(old, now)).toBe(now);
    }
    // Đường dẫn khác dạng bí mật là địa chỉ người dùng tự đặt
    for (const own of ['http://127.0.0.1:17821/whisper', 'http://localhost:17821/' + 'a'.repeat(32), 'http://127.0.0.1:17821/' + 'A'.repeat(32)]) {
      expect(isDefaultWhisper(own, now)).toBe(false);
    }
  });
  it('địa chỉ người dùng tự đặt được giữ nguyên', () => {
    expect(isDefaultWhisper('http://localhost:9000', BUNDLED)).toBe(false);
    expect(whisperEndpoint('http://localhost:9000/', BUNDLED)).toBe('http://localhost:9000');
  });
  it('địa chỉ mặc định cũ localhost:8080 đã lưu vẫn coi là mặc định, gọi server đóng gói', () => {
    expect(LEGACY_WHISPER_ENDPOINT).toBe('http://localhost:8080');
    for (const e of [LEGACY_WHISPER_ENDPOINT, LEGACY_WHISPER_ENDPOINT + '/']) {
      expect(isDefaultWhisper(e, BUNDLED)).toBe(true);
      expect(whisperEndpoint(e, BUNDLED)).toBe(BUNDLED);
    }
  });
  it('bản web hoặc desktop không đóng gói whisper.cpp: mặc định 127.0.0.1:17821', () => {
    expect(WEB_WHISPER_ENDPOINT).toBe('http://127.0.0.1:17821');
    expect(whisperEndpoint('', '')).toBe(WEB_WHISPER_ENDPOINT);
    expect(whisperEndpoint('http://localhost:9000', '')).toBe('http://localhost:9000');
  });
});

describe('config/platform: model chuyển giọng nói mặc định', () => {
  it('bản web giữ Nhận dạng của trình duyệt', () => {
    const a = defaultAI();
    expect(desktopStt(a, false)).toBe(false);
    expect(a.stt.provider).toBe('browser');
  });
  it('desktop đổi Nhận dạng của trình duyệt sang whisper.cpp, giữ địa chỉ đã lưu trong hồ sơ', () => {
    const a = defaultAI();
    expect(desktopStt(a, true)).toBe(true);
    expect(a.stt).toMatchObject({ provider: 'local-stt', model: '', endpoint: '' });
    const b = defaultAI(); b.profiles['local-stt'] = { endpoint: 'http://localhost:9000' };
    desktopStt(b, true);
    expect(b.stt.endpoint).toBe('http://localhost:9000');
  });
  it('desktop không đụng tới nhà cung cấp khác người dùng đã chọn', () => {
    const a = defaultAI(); a.stt = { provider: 'deepgram', model: 'nova-3', key: '', endpoint: '' };
    expect(desktopStt(a, true)).toBe(false);
    expect(a.stt.provider).toBe('deepgram');
  });
});

describe('desktop: whisper.cpp đóng gói là mặc định', () => {
  it('bản web: không có window.tawny, Nhận dạng của trình duyệt, whisper.cpp ở 127.0.0.1:17821', () => {
    expect(isDesktop()).toBe(false);
    expect(bundledWhisper()).toBe('');
    expect(aiCfg().stt.provider).toBe('browser');
    expect(usesWhisper()).toBe(false);
    expect(whisperURL()).toBe(WEB_WHISPER_ENDPOINT);
  });
  it('desktop: dữ liệu cũ đang dùng trình duyệt chuyển sang whisper.cpp, gọi server đóng gói, lưu lại', () => {
    state.settings.ai = defaultAI();
    desktop();
    expect(usesWhisper()).toBe(true);
    expect(whisperURL()).toBe(BUNDLED);
    expect(JSON.parse(localStorage.getItem('tawny-v1') as string).settings.ai.stt.provider).toBe('local-stt');
  });
  it('desktop: người dùng tự đổi địa chỉ whisper.cpp thì dùng địa chỉ đó', () => {
    desktop();
    aiCfg().stt = { provider: 'local-stt', model: '', key: '', endpoint: 'http://localhost:9000' };
    expect(whisperURL()).toBe('http://localhost:9000');
  });
  it('desktop không đóng gói whisper.cpp: vẫn dùng whisper.cpp, gọi 127.0.0.1:17821', () => {
    desktop(null);
    expect(usesWhisper()).toBe(true);
    expect(whisperURL()).toBe(WEB_WHISPER_ENDPOINT);
  });
  it('Model AI trên desktop: ẩn Nhận dạng của trình duyệt, ô địa chỉ trống, gợi ý server đóng gói, lưu thì không ghi cổng', async () => {
    desktop();
    document.querySelector('#view')!.innerHTML = renderAI();
    const cards = [...document.querySelectorAll('[data-action="ai-provider"][data-slot="stt"]')].map(b => (b as HTMLElement).dataset.value);
    expect(cards).not.toContain('browser');
    expect(cards).toContain('local-stt');
    const f = document.querySelector('[data-form="ai"][data-slot="stt"]') as HTMLFormElement;
    expect(f.dataset.provider).toBe('local-stt');
    // #178: ô trống, gợi ý máy và cổng (địa chỉ thật có đường dẫn bí mật không hiện ra)
    expect((f.querySelector('#ai-stt-endpoint') as HTMLInputElement).value).toBe('');
    expect((f.querySelector('#ai-stt-endpoint') as HTMLInputElement).placeholder).toBe(BUNDLED);
    const { saveAIForm } = await import('../../src/screens/ai');
    expect(saveAIForm(f)).toBe(true);
    expect(aiCfg().stt.endpoint).toBe('');
    expect(aiCfg().profiles['local-stt'].endpoint).toBe('');
    expect(whisperURL()).toBe(BUNDLED);
  });
  it('Model AI trên web: vẫn có Nhận dạng của trình duyệt như prototype', () => {
    document.querySelector('#view')!.innerHTML = renderAI();
    const cards = [...document.querySelectorAll('[data-action="ai-provider"][data-slot="stt"]')].map(b => (b as HTMLElement).dataset.value);
    expect(cards[0]).toBe('browser');
  });
  it('Cài đặt trên desktop: không có gói nhận dạng của trình duyệt và Recognition via Google', () => {
    document.querySelector('#view')!.innerHTML = renderSettings();
    expect(document.querySelector('#cloud-speech-select')).not.toBeNull();
    expect(document.querySelector('#pack-status')).not.toBeNull();
    desktop();
    document.querySelector('#view')!.innerHTML = renderSettings();
    expect(document.querySelector('#cloud-speech-select')).toBeNull();
    expect(document.querySelector('#pack-status')).toBeNull();
  });
});

describe('desktop: không gọi Web Speech', () => {
  afterEach(() => { vi.resetModules(); delete (window as any).webkitSpeechRecognition; });
  it('có webkitSpeechRecognition nhưng desktop coi như không có, resolveSpeech không chọn trình duyệt', async () => {
    const ctor = vi.fn();
    (window as any).webkitSpeechRecognition = ctor;
    desktop();
    vi.resetModules();
    const speech = await import('../../src/transcript/speech');
    const pack = await import('../../src/transcript/pack');
    const cfg = await import('../../src/config/ai');
    expect(speech.SpeechRec).toBeNull();
    cfg.aiCfg().stt.provider = 'browser';
    expect(await pack.resolveSpeech()).toBe('sample');
    expect(ctor).not.toHaveBeenCalled();
  });
  it('bản web vẫn dùng webkitSpeechRecognition', async () => {
    (window as any).webkitSpeechRecognition = vi.fn();
    vi.resetModules();
    const speech = await import('../../src/transcript/speech');
    expect(speech.SpeechRec).toBe((window as any).webkitSpeechRecognition);
  });
});
