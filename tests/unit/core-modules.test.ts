import { beforeEach, describe, expect, it, vi } from 'vitest';
import { detectCfg } from '../../src/config/detect';
import { isCloud, privCfg } from '../../src/config/privacy';
import { DEFAULT_CONSENT, recCfg } from '../../src/config/recording';
import { esc, icon } from '../../src/core/dom';
import { fmtBytes, fmtDate, fmtTimer } from '../../src/core/format';
import { replaceState, state } from '../../src/core/state';
import { todayISO } from '../../src/core/clock';
import { TEMPLATES } from '../../src/data/sample';
import { save } from '../../src/data/save';
import { fresh, load, STORE_KEY } from '../../src/data/store';
import { setLocale } from '../../src/i18n';

// Node 22+ có localStorage riêng (cần --localstorage-file), đè lên bản của jsdom. Dùng kho tạm trong bộ nhớ.
const mem = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null),
  setItem: (k: string, v: string) => { mem.set(k, String(v)); },
  removeItem: (k: string) => { mem.delete(k); },
  clear: () => mem.clear(),
});

describe('core: định dạng và DOM', () => {
  it('fmtTimer, fmtDate, fmtBytes giữ cách hiển thị của prototype', () => {
    expect(fmtTimer(0)).toBe('00:00');
    expect(fmtTimer(754)).toBe('12:34');
    // #68: từ một giờ trở lên là H:MM:SS
    expect(fmtTimer(3599)).toBe('59:59');
    expect(fmtTimer(3600)).toBe('1:00:00');
    expect(fmtTimer(7184)).toBe('1:59:44');
    expect(fmtTimer(7184.7)).toBe('1:59:44');
    expect(fmtTimer(36000)).toBe('10:00:00');
    expect(fmtDate('2026-10-02')).toBe('Friday, Oct 2');
    expect(fmtDate('2026-10-02', false)).toBe('Oct 2');
    expect(fmtBytes(0)).toBe('0 KB');
    expect(fmtBytes(500)).toBe('1 KB');
    expect(fmtBytes(1.5 * 1024 * 1024)).toBe('1.5 MB');
    // Cách hiển thị của prototype là tiếng Việt: giao diện tiếng Việt vẫn phải ra y như cũ
    setLocale('vi');
    try {
      expect(fmtDate('2026-10-02')).toBe('Thứ Sáu, 2/10');
      expect(fmtDate('2026-10-02', false)).toBe('2/10');
      expect(fmtBytes(1.5 * 1024 * 1024)).toBe('1,5 MB');
    } finally { setLocale('en'); }
  });

  it('esc thoát ký tự HTML, icon trỏ vào sprite', () => {
    expect(esc(`<a href="x">'&'</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
    expect(esc(null)).toBe('');
    expect(icon('mic', 'icon icon-sm')).toBe('<svg class="icon icon-sm" aria-hidden="true"><use href="#i-mic"/></svg>');
  });
});

describe('data: lưu trữ', () => {
  beforeEach(() => localStorage.clear());

  it('load trả dữ liệu mẫu khi chưa có hoặc dữ liệu hỏng', () => {
    expect(load().notes.length).toBe(9);
    localStorage.setItem(STORE_KEY, '{hỏng');
    expect(load().templates.map(t => t.id)).toEqual(TEMPLATES.map(t => t.id));
    expect(load().notes.filter(n => n.date === todayISO()).length).toBe(4);
  });

  it('fresh tạo bản sao mới, không dùng chung mảng với TEMPLATES', () => {
    const a = fresh();
    a.templates[0].sections.push('x');
    expect(TEMPLATES[0].sections).not.toContain('x');
    expect(a.settings.onboarded).toBe(false);
  });

  it('save ghi state hiện tại, replaceState giữ nguyên đối tượng state', () => {
    const ref = state;
    replaceState({ ...fresh(), settings: { ...fresh().settings, name: 'Thử' } });
    expect(state).toBe(ref);
    save();
    expect(JSON.parse(localStorage.getItem(STORE_KEY)!).settings.name).toBe('Thử');
    expect(load().settings.name).toBe('Thử');
  });
});

describe('config: tạo nhóm cấu hình còn thiếu', () => {
  beforeEach(() => { localStorage.clear(); replaceState(fresh()); });

  it('recCfg, privCfg, detectCfg điền mặc định', () => {
    expect(recCfg().consentText).toBe(DEFAULT_CONSENT);
    expect(privCfg()).toEqual({ cloudSpeech: 'ask', persistAsked: false });
    expect(detectCfg().lead).toBe(15);
    expect(state.settings.ai!.llm.provider).toBe('ollama');
  });

  it('recCfg bổ sung trường mới cho dữ liệu cũ mà không ghi đè giá trị đã có', () => {
    state.settings.recording = { quality: 'high' } as any;
    const r = recCfg();
    expect(r.quality).toBe('high');
    expect(r.maxMin).toBe(180);
  });

  it('privCfg tạo nhóm privacy, giữ nhà cung cấp đám mây đã chọn (#275)', () => {
    state.settings.ai = { stt: { provider: 'deepgram', model: 'nova-3', key: '', endpoint: '' }, llm: { provider: 'openai', model: 'gpt-4.1', key: '', endpoint: '' } } as any;
    delete (state.settings as any).privacy;
    expect(privCfg()).toEqual({ cloudSpeech: 'ask', persistAsked: false });
    expect(isCloud('llm', 'openai')).toBe(true);
    expect(state.settings.ai!.llm).toMatchObject({ provider: 'openai', model: 'gpt-4.1' });
  });
});
