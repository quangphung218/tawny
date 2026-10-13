import { mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { provList, provOf } from '../../src/ai/providers';
import { aiCfg } from '../../src/config/ai';
import { defaultAI, dropHiddenStt, isCloud, STT_PROVIDERS } from '../../src/config/defaults';
import { replaceState, state, ui } from '../../src/core/state';
import { fresh } from '../../src/data/store';
import { getWebKey, hasKey } from '../../src/platform/secrets';
import { renderAI } from '../../src/screens/ai';

/* Lời thoại qua OpenAI (Whisper), Deepgram chưa nối: ẩn khỏi Model AI, cấu hình cũ đang chọn chúng chuyển sang whisper.cpp. */
const HIDDEN = ['openai-stt', 'deepgram'];
const desktop = () => { (window as any).cuNot = { platform: 'darwin', askMicrophone: async () => true, whisper: { endpoint: 'http://127.0.0.1:51234' } }; };
const sttCards = () => [...document.querySelectorAll('[data-action="ai-provider"][data-slot="stt"]')].map(b => (b as HTMLElement).dataset.value);
const sttBlock = () => (document.querySelector('section.ai-slot[aria-labelledby="ai-stt-title"]') as HTMLElement).textContent || '';
const stored = () => JSON.parse(localStorage.getItem('hat-ghi-chu-proto-v1') as string).settings.ai;

beforeEach(() => { replaceState(fresh()); mountApp(); ui.aiDraft = null; });
afterEach(() => { delete (window as any).cuNot; });

describe('danh sách nguồn lời thoại', () => {
  it('giữ OpenAI, Deepgram trong STT_PROVIDERS (isCloud, migration key) nhưng provList bỏ', () => {
    for (const id of HIDDEN) {
      expect(STT_PROVIDERS.some(p => p.id === id)).toBe(true);
      expect(isCloud('stt', id)).toBe(true);
    }
    expect(provList('stt').map(p => p.id)).toEqual(['browser', 'local-stt']);
  });
  /* Desktop lọc thêm 'Trình duyệt' nên chỉ còn whisper.cpp. */
  for (const [name, setup, want] of [['web', () => {}, ['browser', 'local-stt']], ['desktop', desktop, ['local-stt']]] as const) {
    it(`Model AI (${name}): Bước 1 chỉ có ${want.join(', ')}, không có thẻ OpenAI, Deepgram`, () => {
      setup();
      document.querySelector('#view')!.innerHTML = renderAI();
      const cards = sttCards();
      expect(cards).toEqual(want);
      for (const id of HIDDEN) expect(cards).not.toContain(id);
      expect(sttBlock()).not.toMatch(/Deepgram|Whisper/);
      expect(document.querySelector('.ai-real-note')!.textContent).not.toContain('Deepgram');
    });
  }
  it('bản nháp trỏ tới mục ẩn thì bỏ qua, form vẫn là nhà cung cấp đang dùng', () => {
    ui.aiDraft = { stt: 'deepgram' };
    document.querySelector('#view')!.innerHTML = renderAI();
    expect((document.querySelector('[data-form="ai"][data-slot="stt"]') as HTMLFormElement).dataset.provider).toBe('browser');
  });
});

describe('cấu hình cũ chọn OpenAI, Deepgram', () => {
  for (const id of HIDDEN) {
    it(`${id} → whisper.cpp, model rỗng, đã lưu, key cũ còn nguyên`, () => {
      const a = defaultAI();
      a.stt = { provider: id, model: 'nova-3', key: '', endpoint: '' };
      a.profiles = { [id]: { model: 'nova-3', key: `sk-old-${id}` }, 'local-stt': { endpoint: 'http://localhost:9000' } };
      a.status.stt = { ok: true };
      state.settings.ai = a;
      const c = aiCfg();
      expect(c.stt).toMatchObject({ provider: 'local-stt', model: '', endpoint: 'http://localhost:9000' });
      expect(c.status.stt).toBeNull();
      expect(provOf('stt').id).toBe('local-stt');
      expect(stored().stt.provider).toBe('local-stt');
      expect(stored().stt.model).toBe('');
      expect(hasKey(c.profiles, id)).toBe(true);
      expect(getWebKey(c.profiles, id)).toBe(`sk-old-${id}`);
    });
  }
  it('dropHiddenStt không đụng tới nhà cung cấp hiện có', () => {
    for (const id of ['browser', 'local-stt']) {
      const a = defaultAI(); a.stt.provider = id;
      expect(dropHiddenStt(a)).toBe(false);
      expect(a.stt.provider).toBe(id);
    }
  });
});
